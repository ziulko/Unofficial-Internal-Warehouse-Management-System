"""Operator-only, encrypted SQL Server + uploads snapshots. Python 3.11+."""

import argparse
import copy
import contextlib
import datetime as dt
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import time
import uuid

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

ROOT = Path(__file__).resolve().parents[2]
MAGIC = b"UIWMSBK1"
CHUNK = 1024 * 1024
COMMAND_TIMEOUT_SECONDS = None


@contextlib.contextmanager
def command_timeout(seconds):
    """Ograniczam czas procesów w bloku with i przy wyjściu przywracam poprzedni limit; zwykłe kopie zachowują domyślny brak tego limitu.

    Args:
        seconds: limit czasu w sekundach.

    Returns:
        kontekst z czasowo ustawionym limitem poleceń.
    """
    if seconds <= 0:
        raise ValueError("Command timeout must be positive")
    global COMMAND_TIMEOUT_SECONDS
    previous = COMMAND_TIMEOUT_SECONDS
    COMMAND_TIMEOUT_SECONDS = seconds
    try:
        yield
    finally:
        COMMAND_TIMEOUT_SECONDS = previous


def _run_process(command, **kwargs):
    """Uruchamiam proces z aktualnym limitem czasu; przy przekroczeniu ukrywam argumenty, wejście i częściowe wyjście.

    Args:
        command: polecenie procesu.
        **kwargs: nazwane opcje wywołania.

    Returns:
        obiekt CompletedProcess z wynikiem procesu.
    """
    try:
        return subprocess.run(command, timeout=COMMAND_TIMEOUT_SECONDS, **kwargs)
    except subprocess.TimeoutExpired:
        # Never include arguments, stdin or partial output in a public CI error.
        raise TimeoutError(
            f"{command[0]} {command[1] if len(command) > 1 else ''} operation exceeded {COMMAND_TIMEOUT_SECONDS}s"
        ) from None


def run(*args, data=None):
    """Uruchamiam polecenie i przechwytuję jego wynik; nieudane zakończenie zamieniam na bezpieczny komunikat błędu.

    Args:
        data: dane wejściowe operacji.
        *args: pozycyjne argumenty wywołania.

    Returns:
        bajty standardowego wyjścia procesu.
    """
    result = _run_process(args, input=data, capture_output=True)
    if result.returncode:
        # Docker/SQL output may contain private configuration. Keep it off logs.
        error = RuntimeError(
            f"{args[0]} {args[1] if len(args) > 1 else ''} operation failed (exit {result.returncode})"
        )
        error.private_details = (result.stderr + result.stdout).decode("utf-8", errors="replace")
        raise error
    return result.stdout


def docker(*args, data=None):
    """Wywołuję Docker przez wspólną obsługę procesów, ograniczeń czasu i błędów.

    Args:
        data: dane wejściowe operacji.
        *args: pozycyjne argumenty wywołania.

    Returns:
        bajty odpowiedzi polecenia Docker.
    """
    return run("docker", *args, data=data)


def inspect(name):
    """Odczytuję metadane wskazanego obiektu Dockera i dekoduję odpowiedź JSON.

    Args:
        name: nazwa elementu.

    Returns:
        słownik metadanych pierwszego obiektu.
    """
    return json.loads(docker("inspect", name))[0]


def sql(container, statement):
    """Wykonuję SQL we wskazanym kontenerze; hasło sa pobieram wewnątrz kontenera i nie przekazuję go w argumentach procesu.

    Args:
        container: nazwa kontenera SQL.
        statement: polecenie SQL.

    Returns:
        tekst wyniku sqlcmd po usunięciu skrajnych białych znaków.
    """
    command = (
        'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec '
        '/opt/mssql-tools18/bin/sqlcmd -S tcp:127.0.0.1,1433 -U sa -C -I -b -r 1 -l 3 -y 0 -w 65535 -s "|"'
    )
    return (
        docker("exec", "-i", container, "sh", "-c", command, data=(statement + "\nGO\n").encode())
        .decode("utf-8")
        .strip()
    )


def identifier(value):
    """Sprawdzam dozwolony format nazwy bazy lub identyfikatora SQL przed użyciem w poleceniu.

    Args:
        value: wartość wejściowa do sprawdzenia lub przekształcenia.

    Returns:
        zweryfikowana nazwa; przy błędnym formacie zgłaszam ValueError.
    """
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", value):
        raise ValueError("Invalid database identifier")
    return value


def literal(value):
    """Koduję tekst jako literał Unicode SQL, podwajając apostrofy.

    Args:
        value: wartość wejściowa do sprawdzenia lub przekształcenia.

    Returns:
        literał SQL gotowy do wstawienia do polecenia.
    """
    return "N'" + value.replace("'", "''") + "'"


def digest(path):
    """Odczytuję plik strumieniowo i obliczam jego SHA-256.

    Args:
        path: ścieżka pliku lub adres zasobu.

    Returns:
        szesnastkowa suma kontrolna pliku.
    """
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def protect(path, directory=False):
    """Ograniczam dostęp do pliku lub katalogu przez ACL Windows albo uprawnienia POSIX.

    Args:
        path: ścieżka pliku lub adres zasobu.
        directory: katalog operacji.

    Returns:
        brak wartości; zmieniam uprawnienia zasobu.
    """
    if os.name == "nt":
        user = run("whoami").decode().strip()
        rights = "(OI)(CI)F" if directory else "F"
        run(
            "icacls",
            str(path),
            "/inheritance:r",
            "/grant:r",
            f"{user}:{rights}",
            "*S-1-5-18:" + rights,
        )
    else:
        path.chmod(0o700 if directory else 0o600)


@contextlib.contextmanager
def workspace():
    """Udostępniam prywatny katalog roboczy w bloku with i usuwam go po zakończeniu operacji.

    Nie przyjmuję argumentów.

    Returns:
        zarządzany kontekst z obiektem Path katalogu roboczego.
    """
    parent = ROOT / ".local" / "backup-work"
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as name:
        path = Path(name)
        protect(path, True)
        yield path


def key_bytes(path):
    """Odczytuję i sprawdzam klucz szyfrowania kopii.

    Args:
        path: ścieżka pliku lub adres zasobu.

    Returns:
        32 bajty klucza AES; niepoprawny klucz odrzucam.
    """
    value = Path(path).read_bytes()
    if len(value) != 32:
        raise ValueError("Expected a 32-byte backup key")
    return value


def encrypt(source, target, key):
    # NIST GCM limit per nonce: 2^39 - 256 bits. Never silently exceed it.
    """Szyfruję pakiet strumieniowo przez AES-GCM, zapisując nagłówek i dane potrzebne do sprawdzenia autentyczności.

    Args:
        source: źródło danych.
        target: miejsce docelowe lub wskazany zasób.
        key: 32-bajtowy klucz AES-GCM.

    Returns:
        brak wartości; zapisuję zaszyfrowany plik docelowy.
    """
    if source.stat().st_size > (1 << 36) - 32:
        raise ValueError("Compressed snapshot exceeds the 64 GiB GCM format limit")
    nonce = secrets.token_bytes(12)
    header = MAGIC + nonce
    enc = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    enc.authenticate_additional_data(header)
    with source.open("rb") as src, target.open("xb") as dst:
        dst.write(header)
        while block := src.read(CHUNK):
            dst.write(enc.update(block))
        dst.write(enc.finalize())
        dst.write(enc.tag)


def decrypt(source, target, key):
    """Odszyfrowuję pakiet i sprawdzam jego format oraz tag autentyczności AES-GCM.

    Args:
        source: źródło danych.
        target: miejsce docelowe lub wskazany zasób.
        key: 32-bajtowy klucz AES-GCM.

    Returns:
        brak wartości; zapisuję odszyfrowany plik po wykonaniu operacji.
    """
    size = source.stat().st_size
    if size < 36:
        raise ValueError("Truncated backup")
    with source.open("rb") as src, target.open("xb") as dst:
        header = src.read(20)
        if header[:8] != MAGIC:
            raise ValueError("Unsupported backup format")
        src.seek(-16, 2)
        dec = Cipher(algorithms.AES(key), modes.GCM(header[8:], src.read(16))).decryptor()
        dec.authenticate_additional_data(header)
        src.seek(20)
        remaining = size - 36
        while remaining:
            block = src.read(min(CHUNK, remaining))
            remaining -= len(block)
            dst.write(dec.update(block))
        dst.write(dec.finalize())  # Authenticate before parsing or extracting.


def safe_name(name):
    """Sprawdzam ścieżkę wpisu archiwum, aby nie mogła wyjść poza katalog odtwarzania.

    Args:
        name: nazwa elementu.

    Returns:
        zweryfikowana względna nazwa wpisu.
    """
    parts = name.split("/")
    if not name or "\\" in name or ":" in name or any(p in ("", ".", "..") for p in parts):
        raise ValueError("Unsafe archive path")
    return name


def unpack(archive, destination):
    """Rozpakowuję zweryfikowane wpisy archiwum i porównuję je z manifestem, odrzucając niebezpieczne ścieżki i duplikaty.

    Args:
        archive: plik archiwum kopii.
        destination: katalog docelowy.

    Returns:
        manifest kopii po sprawdzeniu plików.
    """
    seen = set()
    with tarfile.open(archive, "r:gz") as tar:
        for item in tar:
            name = safe_name(item.name.rstrip("/"))
            if name in seen or not (item.isfile() or item.isdir()):
                raise ValueError("Duplicate path or unsupported archive entry")
            seen.add(name)
            target = destination / name
            if item.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(item) as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst, CHUNK)
                os.utime(target, (item.mtime, item.mtime))
    manifest = json.loads((destination / "manifest.json").read_text("utf-8"))
    if manifest.get("format") != 1:
        raise ValueError("Unsupported manifest")
    actual = {p.relative_to(destination).as_posix() for p in destination.rglob("*") if p.is_file()}
    if actual != set(manifest["files"]) | {"manifest.json"}:
        raise ValueError("Missing or unexpected files")
    for name, info in manifest["files"].items():
        path = destination / safe_name(name)
        if path.stat().st_size != info["size"] or digest(path) != info["sha256"]:
            raise ValueError("File integrity check failed")
    return manifest


def inventory(container, database):
    # Exact per-table row counts complement DBCC and the native byte-preserving backup.
    """Odczytuję liczniki tabel bazy do porównania przed wykonaniem kopii i po odtworzeniu.

    Args:
        container: nazwa kontenera SQL.
        database: nazwa bazy danych.

    Returns:
        zestaw liczników tabel.
    """
    statement = f"""SET NOCOUNT ON; USE [{database}];
    DECLARE @q nvarchar(max) = N'';
    SELECT @q = @q + CASE WHEN @q = N'' THEN N'' ELSE N' UNION ALL ' END +
      N'SELECT ' + QUOTENAME(s.name + '.' + t.name, '''') + N' AS [name], COUNT_BIG(*) AS [rows] FROM '
      + QUOTENAME(s.name) + N'.' + QUOTENAME(t.name)
    FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id;
    SET @q=N'SELECT * FROM ('+@q+N') x ORDER BY [name] FOR JSON PATH'; EXEC(@q);"""
    return json.loads("".join(sql(container, statement).splitlines()))


@contextlib.contextmanager
def source_lock(args):
    # Atomic Docker name reservation also serializes operators on different hosts
    # using the same Docker daemon. An interrupted run leaves a visible lock.
    """Rezerwuję blokadę pary kontener SQL i baza; przy wyjściu z bloku with zwalniam własną blokadę.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        kontekst chroniący źródło przed równoczesną operacją.
    """
    identifier(args.database)
    key_bytes(args.key)
    lock_name = (
        "uiwms-backup-lock-"
        + hashlib.sha256((args.sql_container + "/" + args.database.lower()).encode()).hexdigest()[
            :20
        ]
    )
    image = inspect(args.sql_container)["Image"]
    lock = (
        docker(
            "create",
            "--name",
            lock_name,
            "--network",
            "none",
            "--label",
            "uiwms.backup.lock=true",
            image,
        )
        .decode()
        .strip()
    )
    try:
        yield
    finally:
        docker("rm", "-v", lock)


def create(args):
    """Rezerwuję blokadę źródła i przygotowuję spójną kopię bazy, załączników oraz konfiguracji.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        metadane utworzonego archiwum.
    """
    with source_lock(args):
        return create_locked(args)


def create_locked(args):
    """Przy zatrzymanym zapisie aplikacji tworzę kopię SQL i plików, zapisuję manifest, kompresuję pakiet i szyfruję go.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        identyfikator, ścieżka i metadane gotowej kopii.
    """
    if not Path(args.config).is_file():
        raise ValueError("Private configuration file is missing")
    database = identifier(args.database)
    backend = inspect(args.backend)
    sql_info = inspect(args.sql_container)
    mount = [
        m for m in backend["Mounts"] if m["Destination"] == "/app/uploads" and m["Type"] == "volume"
    ]
    if len(mount) != 1:
        raise ValueError("Expected a named volume mounted at /app/uploads")
    volume = mount[0]["Name"]
    env = dict(x.split("=", 1) for x in backend["Config"]["Env"] if "=" in x)
    if not re.search(
        r"databaseName=" + re.escape(database) + r"(;|$)", env.get("DATABASE_URL", ""), re.I
    ):
        raise ValueError("Backend database differs from requested database")
    # Caller must identify the SQL container explicitly; require matching endpoint port/name.
    endpoint = re.search(r"jdbc:sqlserver://([^;]+)", env.get("DATABASE_URL", ""))
    ports = sql_info["NetworkSettings"]["Ports"].get("1433/tcp") or []
    allowed = {args.sql_container + ":1433", sql_info["Config"]["Hostname"] + ":1433"}
    allowed.update("host.docker.internal:" + p["HostPort"] for p in ports)
    if not endpoint or endpoint[1] not in allowed:
        raise ValueError("Cannot prove that SQL container matches backend endpoint")
    for name in docker("ps", "--format", "{{.Names}}").decode().splitlines():
        other = inspect(name)
        if name != args.backend and any(
            m.get("Name") == volume and m["RW"] for m in other["Mounts"]
        ):
            raise ValueError("Another running container writes the uploads volume")
    running = backend["State"]["Running"]
    if running and not args.allow_maintenance:
        raise ValueError("Running backend requires --allow-maintenance")
    token = uuid.uuid4().hex
    remote = "/var/opt/mssql/backup/uiwms-" + token + ".bak"
    destination = Path(args.output).resolve()
    if destination == ROOT or destination in ROOT.parents:
        raise ValueError("Choose a dedicated backup directory, not the repository or its parents")
    destination.mkdir(parents=True, exist_ok=True)
    protect(destination, True)
    archive_path = destination / (
        dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + token + ".uiwms-backup"
    )
    with workspace() as work:
        content = work / "content"
        content.mkdir()
        readonly = False
        try:
            if running:
                docker("stop", "--time", "60", args.backend)
            state = sql(
                args.sql_container,
                f"SET NOCOUNT ON; SELECT is_read_only FROM sys.databases WHERE name={literal(database)}",
            )
            if state != "0":
                raise ValueError(
                    "Database missing or already read-only; refusing concurrent snapshot"
                )
            if (
                sql(
                    args.sql_container,
                    f"SET NOCOUNT ON; SELECT is_encrypted FROM sys.databases WHERE name={literal(database)}",
                )
                != "0"
            ):
                raise ValueError("TDE backup requires separate certificate recovery; unsupported")
            sql(args.sql_container, f"ALTER DATABASE [{database}] SET READ_ONLY WITH NO_WAIT;")
            readonly = True
            docker("exec", args.sql_container, "mkdir", "-p", "/var/opt/mssql/backup")
            sql(
                args.sql_container,
                f"BACKUP DATABASE [{database}] TO DISK={literal(remote)} WITH COPY_ONLY, COMPRESSION, CHECKSUM; RESTORE VERIFYONLY FROM DISK={literal(remote)} WITH CHECKSUM;",
            )
            docker("cp", args.sql_container + ":" + remote, str(content / "database.bak"))
            # Docker cp includes mounted volume contents, even with backend stopped.
            uploads_tar = work / "uploads.tar"
            with uploads_tar.open("wb") as stream:
                result = _run_process(
                    ["docker", "cp", args.backend + ":/app/uploads/.", "-"],
                    stdout=stream,
                    stderr=subprocess.PIPE,
                )
                if result.returncode:
                    raise RuntimeError("Cannot copy upload volume")
            uploads = content / "uploads"
            uploads.mkdir()
            with tarfile.open(uploads_tar) as tar:
                for item in tar:
                    name = item.name.removeprefix("./").rstrip("/")
                    if name in ("", "."):
                        continue
                    safe_name(name)
                    if not (item.isfile() or item.isdir()):
                        raise ValueError("Unsupported upload entry")
                    target = uploads / name
                    if item.isdir():
                        target.mkdir(parents=True, exist_ok=True)
                    else:
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with tar.extractfile(item) as src, target.open("xb") as dst:
                            shutil.copyfileobj(src, dst, CHUNK)
                        os.utime(target, (item.mtime, item.mtime))
            shutil.copyfile(args.config, content / "private.env")
            (content / "runtime-environment.json").write_text(
                json.dumps(env, separators=(",", ":")), "utf-8"
            )
            manifest = {
                "format": 1,
                "id": token,
                "created_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
                "actor": run("whoami").decode().strip() if os.name == "nt" else getpass.getuser(),
                "actor_label": args.actor,
                "host": os.environ.get(
                    "COMPUTERNAME", os.uname().nodename if os.name != "nt" else ""
                ),
                "database": database,
                "sql_image": sql_info["Config"]["Image"],
                "backend_image_id": backend["Image"],
                "inventory": inventory(args.sql_container, database),
            }
            manifest["database_allocated_bytes"] = int(
                sql(
                    args.sql_container,
                    f"SET NOCOUNT ON; USE [{database}]; SELECT SUM(CONVERT(bigint,size))*8192 FROM sys.database_files;",
                )
            )
            if (
                sql(
                    args.sql_container,
                    f"SET NOCOUNT ON; SELECT is_read_only FROM sys.databases WHERE name={literal(database)}",
                )
                != "1"
            ):
                raise ValueError("Snapshot lost read-only protection")
        finally:
            if readonly:
                sql(args.sql_container, f"ALTER DATABASE [{database}] SET READ_WRITE WITH NO_WAIT;")
            if running:
                docker("start", args.backend)
            docker("exec", args.sql_container, "rm", "-f", remote)
        manifest["files"] = {
            p.relative_to(content).as_posix(): {"size": p.stat().st_size, "sha256": digest(p)}
            for p in content.rglob("*")
            if p.is_file()
        }
        (content / "manifest.json").write_text(
            json.dumps(manifest, separators=(",", ":"), ensure_ascii=False), "utf-8"
        )
        packed = work / "snapshot.tar.gz"
        with tarfile.open(packed, "w:gz", compresslevel=9) as tar:
            for path in sorted(content.rglob("*")):
                tar.add(path, arcname=path.relative_to(content).as_posix(), recursive=False)
        partial = archive_path.with_suffix(".partial")
        try:
            encrypt(packed, partial, key_bytes(args.key))
            partial.rename(archive_path)
        finally:
            partial.unlink(missing_ok=True)
    return {
        "status": "created",
        "path": str(archive_path),
        "id": token,
        "restore_tested": False,
        "archive_bytes": archive_path.stat().st_size,
        "database_allocated_bytes": manifest["database_allocated_bytes"],
    }


def restore(args):
    """Weryfikuję zaszyfrowany pakiet; dla odtworzenia uruchamiam izolowany SQL i porównuję bazę, odwołania oraz bajty plików.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        wynik weryfikacji lub testu odtworzenia z lokalizacją prywatnego raportu.
    """
    with workspace() as work:
        packed = work / "archive.tar.gz"
        decrypt(Path(args.archive), packed, key_bytes(args.key))
        content = work / "content"
        content.mkdir()
        manifest = unpack(packed, content)
        if args.expected_id and manifest["id"] != args.expected_id:
            raise ValueError("Backup ID differs from expected ID")
        if args.command == "verify":
            return {
                "status": "integrity_verified",
                "id": manifest["id"],
                "restore_tested": False,
                "created_at_utc": manifest["created_at_utc"],
                "actor": manifest["actor"],
                "actor_label": manifest["actor_label"],
                "database": manifest["database"],
                "files": len(manifest["files"]),
            }
        # Always create a fresh, isolated server. No existing database can be overwritten.
        token = uuid.uuid4().hex[:12]
        name = "uiwms-restore-" + token
        volume = name + "-uploads"
        password = secrets.token_urlsafe(32) + "!aA1"
        old = os.environ.get("MSSQL_SA_PASSWORD")
        os.environ["MSSQL_SA_PASSWORD"] = password
        created = False
        volume_created = False
        success = False
        try:
            docker(
                "run",
                "-d",
                "--name",
                name,
                "--network",
                "none",
                "-e",
                "ACCEPT_EULA=Y",
                "-e",
                "MSSQL_SA_PASSWORD",
                args.sql_image,
            )
            created = True
            for attempt in range(90):
                try:
                    sql(name, "SELECT 1;")
                    break
                except RuntimeError:
                    time.sleep(2)
            else:
                raise RuntimeError("Recovery SQL Server did not become ready")
            docker("cp", str(content / "database.bak"), name + ":/var/opt/mssql/data/recovery.bak")
            remote = "/var/opt/mssql/data/recovery.bak"
            sql(name, f"RESTORE VERIFYONLY FROM DISK={literal(remote)} WITH CHECKSUM;")
            files = sql(name, f"RESTORE FILELISTONLY FROM DISK={literal(remote)};")
            # Explicit separator preserves spaces in logical and physical names.
            moves = []
            for line in files.splitlines():
                cols = [part.strip() for part in line.split("|")]
                if len(cols) > 3 and cols[2] in ("D", "L"):
                    suffix = ".ldf" if cols[2] == "L" else ".mdf"
                    moves.append(
                        "MOVE "
                        + literal(cols[0])
                        + " TO "
                        + literal(f"/var/opt/mssql/data/recovered_{len(moves)}{suffix}")
                    )
            if not moves:
                raise ValueError("Cannot parse backup logical files")
            sql(
                name,
                f"RESTORE DATABASE [recovered] FROM DISK={literal(remote)} WITH CHECKSUM, RECOVERY, "
                + ", ".join(moves)
                + ";",
            )
            sql(name, "ALTER DATABASE [recovered] SET READ_WRITE;")
            # SQL Server may finish deferred recovery after switching a restored
            # read-only snapshot to read/write. Retry only this transient error.
            for attempt in range(15):
                try:
                    sql(name, "DBCC CHECKDB ([recovered]) WITH NO_INFOMSGS;")
                    break
                except RuntimeError as error:
                    if "Msg 7929," not in error.private_details or attempt == 14:
                        raise
                    time.sleep(2)
            if inventory(name, "recovered") != manifest["inventory"]:
                raise ValueError("Restored table inventory differs")
            invalid_invoices = sql(
                name,
                """SET NOCOUNT ON; USE [recovered]; SELECT COUNT_BIG(*)
                FROM billing.invoice_documents WHERE DATALENGTH(content) <> byte_size
                OR LOWER(CONVERT(varchar(64), HASHBYTES('SHA2_256', content), 2)) <> LOWER(sha256);""",
            )
            if invalid_invoices != "0":
                raise ValueError("Restored invoice content differs from stored hash")
            docker("volume", "create", volume)
            volume_created = True
            # Reuse SQL image as an offline copy helper, no downloaded helper image.
            helper = name + "-copy"
            helper_id = (
                docker(
                    "create",
                    "--name",
                    helper,
                    "--network",
                    "none",
                    "--user",
                    "0",
                    "-v",
                    volume + ":/restore",
                    args.sql_image,
                )
                .decode()
                .strip()
            )
            try:
                docker("cp", str(content / "uploads") + "/.", helper + ":/restore")
                # The application runs as UID/GID 10001, not the SQL image user.
            finally:
                docker("rm", "-v", helper_id)
            docker(
                "run",
                "--rm",
                "--network",
                "none",
                "--user",
                "0",
                "-v",
                volume + ":/restore",
                "--entrypoint",
                "sh",
                args.sql_image,
                "-c",
                "chown -R 10001:10001 /restore && find /restore -type d -exec chmod 700 {} + && find /restore -type f -exec chmod 600 {} +",
            )
            # Validate actual restored volume bytes, not just extraction on the host.
            reader = (
                docker(
                    "create",
                    "--network",
                    "none",
                    "--user",
                    "0",
                    "-v",
                    volume + ":/restore:ro",
                    args.sql_image,
                )
                .decode()
                .strip()
            )
            try:
                volume_tar = work / "restored-volume.tar"
                with volume_tar.open("wb") as stream:
                    result = _run_process(
                        ["docker", "cp", reader + ":/restore/.", "-"],
                        stdout=stream,
                        stderr=subprocess.PIPE,
                    )
                    if result.returncode:
                        raise RuntimeError("Cannot validate restored volume")
                actual_files = {}
                with tarfile.open(volume_tar) as tar:
                    for entry in tar:
                        if entry.isfile():
                            key = "uploads/" + safe_name(entry.name.removeprefix("./"))
                            with tar.extractfile(entry) as stream:
                                actual_files[key] = {
                                    "size": entry.size,
                                    "sha256": hashlib.file_digest(stream, "sha256").hexdigest(),
                                }
                expected_files = {
                    k: v for k, v in manifest["files"].items() if k.startswith("uploads/")
                }
                if actual_files != expected_files:
                    raise ValueError("Restored volume differs from manifest")
            finally:
                docker("rm", "-v", reader)
            # Check every referenced blob against the captured bytes.
            blobs = sql(
                name,
                "SET NOCOUNT ON; USE [recovered]; SELECT LOWER(CONVERT(varchar(36),id)) id,byte_size,sha256 FROM messaging.file_blobs FOR JSON PATH;",
            )
            for blob in json.loads("".join(blobs.splitlines()) or "[]"):
                path = content / "uploads" / "chat" / blob["id"]
                if (
                    path.stat().st_size != blob["byte_size"]
                    or digest(path) != blob["sha256"].lower()
                ):
                    raise ValueError("Referenced attachment missing or corrupt")
            output = Path(args.output).resolve() / name
            output.mkdir(parents=True, exist_ok=False)
            protect(output, True)
            if args.keep:
                shutil.copyfile(content / "private.env", output / "original-private.env")
                if (content / "runtime-environment.json").is_file():
                    shutil.copyfile(
                        content / "runtime-environment.json",
                        output / "original-runtime-environment.json",
                    )
                (output / "recovery.json").write_text(
                    json.dumps(
                        {
                            "sql_container": name,
                            "database": "recovered",
                            "uploads_volume": volume,
                            "sa_password": password,
                            "backup_id": manifest["id"],
                            "network": "none",
                        },
                        indent=2,
                    ),
                    "utf-8",
                )
            report = {
                "backup_id": manifest["id"],
                "verified_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
                "key_fingerprint": hashlib.sha256(key_bytes(args.key)).hexdigest()[:16],
                "created_at_utc": manifest["created_at_utc"],
                "actor": manifest["actor"],
                "tables": len(manifest["inventory"]),
                "files": len(expected_files),
                "archive_sha256": digest(Path(args.archive)),
                "checks": [
                    "AES-GCM",
                    "SHA-256",
                    "RESTORE VERIFYONLY CHECKSUM",
                    "DBCC CHECKDB",
                    "table row counts",
                    "invoice hashes",
                    "attachment references",
                    "restored volume hashes",
                ],
            }
            (output / "verification.json").write_text(json.dumps(report, indent=2), "utf-8")
            success = True
            return {
                "status": "restore_test_passed",
                "id": manifest["id"],
                "sql_container": name,
                "uploads_volume": volume,
                "private_report": str(output),
                "kept": args.keep,
            }
        finally:
            if old is None:
                os.environ.pop("MSSQL_SA_PASSWORD", None)
            else:
                os.environ["MSSQL_SA_PASSWORD"] = old
            if created and not (success and args.keep):
                docker("rm", "-fv", name)
            if volume_created and not (success and args.keep):
                docker("volume", "rm", volume)


def prune(directory, keep, key):
    """Usuwam najstarsze uwierzytelnione archiwa tylko wtedy, gdy mają zgodny raport udanego odtworzenia.

    Args:
        directory: katalog operacji.
        keep: liczba zachowywanych kopii.
        key: ścieżka pliku klucza do weryfikacji kopii.

    Returns:
        liczba usuniętych kopii.
    """
    if keep < 2:
        raise ValueError("Retention must keep at least two verified snapshots")
    candidates = []
    for path in directory.glob("*.uiwms-backup"):
        receipt = path.with_suffix(".verified.json")
        if path.is_symlink() or receipt.is_symlink() or not receipt.is_file():
            continue
        record = json.loads(receipt.read_text("utf-8"))
        if record.get("key_fingerprint") != hashlib.sha256(key_bytes(key)).hexdigest()[:16]:
            continue
        if "DBCC CHECKDB" not in record.get(
            "checks", []
        ) or "restored volume hashes" not in record.get("checks", []):
            continue
        if record.get("archive_sha256") != digest(path):
            continue
        with workspace() as work:
            packed = work / "archive"
            decrypt(path, packed, key_bytes(key))
            content = work / "content"
            content.mkdir()
            metadata = unpack(packed, content)
            if record.get("backup_id") != metadata["id"]:
                continue
            candidates.append(
                (dt.datetime.fromisoformat(metadata["created_at_utc"]), path, receipt)
            )
    candidates.sort(key=lambda item: item[0], reverse=True)
    for _, path, receipt in candidates[keep:]:
        path.unlink()
        receipt.unlink()
    return len(candidates[keep:])


def cycle(args):
    """Tworzę kopię, testuję jej odtworzenie i dopiero po sukcesie oznaczam ją jako sprawdzoną oraz stosuję retencję.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        status cyklu, identyfikator i ścieżka kopii oraz liczba usuniętych archiwów.
    """
    created = create(args)
    validation = copy.copy(args)
    validation.command = "restore"
    validation.archive = created["path"]
    validation.expected_id = created["id"]
    validation.output = str(ROOT / ".local" / "recovery")
    validation.keep = False
    result = restore(validation)
    archive = Path(created["path"])
    receipt = json.loads((Path(result["private_report"]) / "verification.json").read_text("utf-8"))
    archive.with_suffix(".verified.json").write_text(json.dumps(receipt, indent=2), "utf-8")
    removed = prune(archive.parent, args.keep_count, args.key)
    return {
        "status": "cycle_passed",
        "id": created["id"],
        "path": created["path"],
        "removed_old_verified_copies": removed,
    }


def main():
    """Odczytuję argumenty konsoli i uruchamiam wskazaną operację kopii lub weryfikacji archiwum.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wynik przekazuję przez wykonane operacje i komunikaty konsoli.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    key = sub.add_parser("keygen")
    key.add_argument("--key", required=True)
    for command in ("create", "cycle"):
        p = sub.add_parser(command)
        p.add_argument("--sql-container", default="sqlserver")
        p.add_argument("--backend", default="uiwms-backend-1")
        p.add_argument("--database", default="uiwms")
        p.add_argument("--config", default=str(ROOT / ".env"))
        p.add_argument(
            "--actor",
            default="",
            help="Optional operator description, not an authenticated app identity",
        )
        p.add_argument("--allow-maintenance", action="store_true")
        p.add_argument("--output", default=str(ROOT / "backups"))
        p.add_argument("--key", required=True)
        p.add_argument("--sql-image", default="mcr.microsoft.com/mssql/server:2019-latest")
        p.add_argument("--keep-count", type=int, default=14)
    for command in ("verify", "restore"):
        p = sub.add_parser(command)
        p.add_argument("archive")
        p.add_argument("--key", required=True)
        p.add_argument("--output", default=str(ROOT / ".local" / "recovery"))
        p.add_argument("--sql-image", default="mcr.microsoft.com/mssql/server:2019-latest")
        p.add_argument(
            "--keep", action="store_true", help="Keep isolated restored resources for inspection"
        )
        p.add_argument("--expected-id", default="")
    args = parser.parse_args()
    try:
        if args.command == "keygen":
            path = Path(args.key)
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as stream:
                protect(path)
                stream.write(secrets.token_bytes(32))
            result = {"status": "key_created"}
        elif args.command == "cycle":
            if args.keep_count < 2:
                raise ValueError("Retention must keep at least two snapshots")
            result = cycle(args)
        elif args.command == "create":
            result = create(args)
        else:
            result = restore(args)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        print(
            json.dumps(
                {"status": "failed", "error_type": type(error).__name__, "message": str(error)},
                ensure_ascii=False,
            )
        )
        raise SystemExit(1)


if __name__ == "__main__":
    main()
