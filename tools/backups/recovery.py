"""Validated live recovery and console rollback. Keeps the pre-restore DB and files."""

import argparse
import copy
import datetime as dt
import json
from pathlib import Path
import time
import uuid
import backup


def atomic(path, value):
    """Zapisuję dokument JSON przez plik tymczasowy i atomową podmianę.

    Args:
        path: ścieżka pliku lub adres zasobu.
        value: wartość wejściowa do sprawdzenia lub przekształcenia.

    Returns:
        brak wartości; aktualizuję dokument na dysku.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value), "utf-8")
    temp.replace(path)


def db_id(container, database):
    """Odczytuję trwały identyfikator bazy, aby nie pomylić jej podczas odzyskiwania.

    Args:
        container: nazwa kontenera SQL.
        database: nazwa bazy danych.

    Returns:
        identyfikator wskazanej bazy.
    """
    return backup.sql(
        container, f"SET NOCOUNT ON; SELECT ISNULL(DB_ID({backup.literal(database)}),0);"
    )


def clone_volume(source, target, image):
    # source/target are resolved Docker volume names, never supplied filesystem paths.
    """Kopiuję zawartość nazwanego wolumenu do nowego wolumenu pomocniczego.

    Args:
        source: źródło danych.
        target: miejsce docelowe lub wskazany zasób.
        image: obraz kontenera.

    Returns:
        brak wartości; tworzę kopię danych wolumenu.
    """
    if source == target:
        raise ValueError("Refusing to overwrite the source volume")
    script = """import os,shutil
from pathlib import Path
source,target=Path('/source'),Path('/target')
for path in target.iterdir():
 if path.is_dir() and not path.is_symlink(): shutil.rmtree(path)
 else: path.unlink()
for path in source.iterdir():
 destination=target/path.name
 if path.is_dir(): shutil.copytree(path,destination,symlinks=False)
 else: shutil.copy2(path,destination)
for root,dirs,files in os.walk(target):
 os.chown(root,10001,10001);os.chmod(root,0o700)
 for name in files: os.chown(Path(root)/name,10001,10001);os.chmod(Path(root)/name,0o600)
"""
    # Use this agent's Python image. On host, build tools/backups/Dockerfile first.
    backup.docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "0",
        "-v",
        source + ":/source:ro",
        "-v",
        target + ":/target",
        "--entrypoint",
        "python",
        image,
        "-c",
        script,
    )


def healthy(backend, timeout=180):
    """Oczekuję na dostępność endpointu health wskazanego backendu w zadanym limicie czasu.

    Args:
        backend: nazwa kontenera backendu.
        timeout: limit oczekiwania w sekundach.

    Returns:
        wynik potwierdzający dostępność albo błąd przekroczenia limitu.
    """
    for _ in range(timeout // 3):
        try:
            state = backup.inspect(backend)
            if not state["State"]["Running"]:
                return False
            backup.docker(
                "run",
                "--rm",
                "--network",
                "container:" + backend,
                "--entrypoint",
                "python",
                "uiwms-backup-agent",
                "-c",
                'import json,urllib.request; assert json.load(urllib.request.urlopen("http://127.0.0.1:8080/actuator/health",timeout=3))["status"]=="UP"',
            )
            return True
        except RuntimeError:
            time.sleep(3)
    return False


def rollback(journal_path, helper_image):
    """Odczytuję dziennik odzyskiwania i przywracam poprzednie powiązania bazy oraz plików, sprawdzając tożsamość zasobów.

    Args:
        journal_path: ścieżka dziennika odzyskiwania.
        helper_image: obraz pomocniczy używany przy odtwarzaniu.

    Returns:
        wynik awaryjnego powrotu do poprzedniego stanu.
    """
    path = Path(journal_path)
    state = json.loads(path.read_text("utf-8"))
    container, database = state["sqlContainer"], backup.identifier(state["database"])
    old = backup.identifier(state["previousDatabase"])
    if state.get("phase") == "rolled_back":
        return {"status": "already_rolled_back"}
    old_id = db_id(container, old)
    current_id = db_id(container, database)
    if old_id != state["previousDatabaseId"] and current_id != state["previousDatabaseId"]:
        raise ValueError("Previous database identity mismatch; refusing rollback")
    backup.docker("stop", "--time", "60", state["backend"])
    if old_id == state["previousDatabaseId"] and current_id != "0":
        # Preserve the unsuccessful restore too. Never DROP or overwrite an unrelated DB.
        failed = backup.identifier(database + "_replaced_" + uuid.uuid4().hex[:8])
        backup.sql(
            container,
            f"ALTER DATABASE [{database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; ALTER DATABASE [{database}] MODIFY NAME=[{failed}]; ALTER DATABASE [{failed}] SET MULTI_USER;",
        )
    if old_id == state["previousDatabaseId"]:
        backup.sql(
            container,
            f"ALTER DATABASE [{old}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; ALTER DATABASE [{old}] MODIFY NAME=[{database}];",
        )
    backup.sql(
        container,
        f"ALTER DATABASE [{database}] SET MULTI_USER; ALTER DATABASE [{database}] SET READ_WRITE;",
    )
    clone_volume(state["rollbackVolume"], state["uploadsVolume"], helper_image)
    backup.docker("start", state["backend"])
    state["phase"], state["rolledBackAt"] = (
        "rolled_back",
        dt.datetime.now(dt.timezone.utc).isoformat(),
    )
    atomic(path, state)
    return {"status": "rolled_back", "journal": str(path)}


def replace_live(args, archive, expected_id, control):
    """Rezerwuję blokadę źródła i uruchamiam kontrolowane odtworzenie działającej aplikacji.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.
        archive: plik archiwum kopii.
        expected_id: oczekiwany identyfikator kopii, chroniący wybór archiwum.
        control: katalog sterujący agenta.

    Returns:
        wynik odtworzenia wraz z informacją o dzienniku odzyskiwania.
    """
    with backup.source_lock(args):
        return replace_locked(args, archive, expected_id, control)


def replace_locked(args, archive, expected_id, control):
    # First prove recoverability without touching the live system.
    """Sprawdzam kopię, zabezpieczam obecny stan, przełączam bazę i pliki oraz sprawdzam backend; przy błędzie próbuję wycofać operację.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.
        archive: plik archiwum kopii.
        expected_id: oczekiwany identyfikator kopii, chroniący wybór archiwum.
        control: katalog sterujący agenta.

    Returns:
        wynik odtworzenia lub opis awarii wymagającej obsługi.
    """
    validation = copy.copy(args)
    validation.command, validation.archive, validation.expected_id = (
        "restore",
        str(archive),
        expected_id,
    )
    validation.output, validation.keep = str(backup.ROOT / ".local/recovery"), True
    staged = backup.restore(validation)
    helper_image = getattr(args, "helper_image", "uiwms-backup-agent")
    journal_path = Path(control) / ("recovery-" + uuid.uuid4().hex + ".json")
    rollback_volume = "uiwms-before-restore-" + uuid.uuid4().hex[:12]
    journal = None
    renamed = False
    try:
        # A fresh full snapshot is retained even if the selected older copy is used.
        safety = backup.create_locked(args)
        backend = backup.inspect(args.backend)
        volume = next(
            m["Name"]
            for m in backend["Mounts"]
            if m["Destination"] == "/app/uploads" and m["Type"] == "volume"
        )
        for name in backup.docker("ps", "--format", "{{.Names}}").decode().splitlines():
            if name != args.backend and any(
                m.get("Name") == volume and m["RW"] for m in backup.inspect(name)["Mounts"]
            ):
                raise ValueError("Another writer uses the live volume")
        backup.docker("stop", "--time", "60", args.backend)
        backup.docker("volume", "create", rollback_volume)
        clone_volume(volume, rollback_volume, helper_image)
        database = backup.identifier(args.database)
        previous = backup.identifier(database + "_previous_" + uuid.uuid4().hex[:8])
        journal = {
            "phase": "prepared",
            "sqlContainer": args.sql_container,
            "backend": args.backend,
            "database": database,
            "previousDatabase": previous,
            "previousDatabaseId": db_id(args.sql_container, database),
            "uploadsVolume": volume,
            "rollbackVolume": rollback_volume,
            "selectedBackupId": expected_id,
            "safetyBackupId": safety["id"],
            "createdAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        }
        atomic(journal_path, journal)
        with backup.workspace() as work:
            backup.decrypt(Path(archive), work / "archive", backup.key_bytes(args.key))
            content = work / "content"
            content.mkdir()
            manifest = backup.unpack(work / "archive", content)
            if manifest["database"].lower() != database.lower():
                raise ValueError("Backup belongs to a different database")
            remote = "/var/opt/mssql/backup/live-recovery-" + uuid.uuid4().hex + ".bak"
            backup.docker("cp", str(content / "database.bak"), args.sql_container + ":" + remote)
            try:
                files = backup.sql(
                    args.sql_container, f"RESTORE FILELISTONLY FROM DISK={backup.literal(remote)};"
                )
                moves = []
                for line in files.splitlines():
                    cols = [part.strip() for part in line.split("|")]
                    if len(cols) > 3 and cols[2] in ("D", "L"):
                        target = (
                            "/var/opt/mssql/data/"
                            + database
                            + "_"
                            + uuid.uuid4().hex
                            + (".ldf" if cols[2] == "L" else ".mdf")
                        )
                        moves.append(
                            "MOVE " + backup.literal(cols[0]) + " TO " + backup.literal(target)
                        )
                if not moves:
                    raise ValueError("Unsupported backup file list")
                backup.sql(
                    args.sql_container,
                    f"ALTER DATABASE [{database}] SET SINGLE_USER WITH NO_WAIT; ALTER DATABASE [{database}] MODIFY NAME=[{previous}]; ALTER DATABASE [{previous}] SET MULTI_USER;",
                )
                renamed = True
                journal["phase"] = "database_renamed"
                atomic(journal_path, journal)
                backup.sql(
                    args.sql_container,
                    f"RESTORE DATABASE [{database}] FROM DISK={backup.literal(remote)} WITH CHECKSUM, RECOVERY, "
                    + ", ".join(moves)
                    + ";",
                )
                backup.sql(args.sql_container, f"ALTER DATABASE [{database}] SET READ_WRITE;")
                for attempt in range(15):
                    try:
                        backup.sql(
                            args.sql_container, f"DBCC CHECKDB ([{database}]) WITH NO_INFOMSGS;"
                        )
                        break
                    except RuntimeError as error:
                        if "Msg 7929," not in error.private_details or attempt == 14:
                            raise
                        time.sleep(2)
                if backup.inventory(args.sql_container, database) != manifest["inventory"]:
                    raise ValueError("Live restore inventory differs")
                # Map current server logins, never restore old server credentials from .env.
                env = dict(x.split("=", 1) for x in backend["Config"]["Env"] if "=" in x)
                for variable, role in (
                    ("DATABASE_USER", "uiwms_runtime"),
                    ("MIGRATION_USER", "db_owner"),
                ):
                    login = backup.identifier(env[variable])
                    if (
                        backup.sql(
                            args.sql_container,
                            f"SET NOCOUNT ON; SELECT IS_SRVROLEMEMBER('sysadmin',{backup.literal(login)});",
                        )
                        == "1"
                    ):
                        if variable == "DATABASE_USER":
                            raise ValueError("Refusing to run the application as SQL sysadmin")
                        continue
                    backup.sql(
                        args.sql_container,
                        f"USE [{database}]; IF USER_ID({backup.literal(login)}) IS NULL CREATE USER [{login}] FOR LOGIN [{login}]; ELSE ALTER USER [{login}] WITH LOGIN=[{login}]; ALTER ROLE [{role}] ADD MEMBER [{login}];",
                    )
                clone_volume(staged["uploads_volume"], volume, helper_image)
                journal["phase"] = "files_restored"
                atomic(journal_path, journal)
                if getattr(args, "leave_stopped", False):
                    journal["phase"] = "completed_offline"
                    atomic(journal_path, journal)
                    atomic(
                        Path(control) / "last-recovery.json",
                        {"journal": journal_path.name, **journal},
                    )
                    return {
                        "status": "live_restore_prepared_offline",
                        "backupId": expected_id,
                        "journal": journal_path.name,
                    }
                backup.docker("start", args.backend)
                if not healthy(args.backend):
                    raise RuntimeError("Restored backend did not become healthy")
                journal["phase"], journal["completedAt"] = (
                    "completed",
                    dt.datetime.now(dt.timezone.utc).isoformat(),
                )
                atomic(journal_path, journal)
                atomic(
                    Path(control) / "last-recovery.json", {"journal": journal_path.name, **journal}
                )
                return {
                    "status": "live_restore_passed",
                    "backupId": expected_id,
                    "safetyBackupId": safety["id"],
                    "journal": journal_path.name,
                }
            finally:
                backup.docker("exec", args.sql_container, "rm", "-f", remote)
    except Exception:
        if renamed or (
            journal
            and db_id(args.sql_container, journal["previousDatabase"])
            == journal["previousDatabaseId"]
        ):
            rollback(journal_path, helper_image)
        else:
            if (
                journal
                and db_id(args.sql_container, journal["database"]) == journal["previousDatabaseId"]
            ):
                backup.sql(
                    args.sql_container,
                    f"ALTER DATABASE [{backup.identifier(journal['database'])}] SET MULTI_USER;",
                )
            backup.docker("start", args.backend)
        raise
    finally:
        backup.docker("rm", "-fv", staged["sql_container"])
        backup.docker("volume", "rm", staged["uploads_volume"])


def main():
    """Odczytuję argumenty konsoli i uruchamiam wskazaną operację odzyskiwania danych.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wynik przekazuję przez wykonane operacje i komunikaty konsoli.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["restore", "rollback", "release"])
    parser.add_argument("--archive")
    parser.add_argument("--expected-id")
    parser.add_argument("--journal")
    parser.add_argument("--confirm", required=True)
    parser.add_argument("--key", default=str(backup.ROOT / ".local/operator.backup-key"))
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Restore data and leave backend stopped for operator checks",
    )
    args = parser.parse_args()
    import agent

    if args.command == "release":
        if args.confirm != "PRZYWROC DOSTEP":
            raise ValueError('Expected --confirm "PRZYWROC DOSTEP"')
        options = agent.options()
        if not healthy(options.backend):
            raise ValueError("Backend is not healthy")
        if (
            backup.sql(
                options.sql_container,
                f"SET NOCOUNT ON; SELECT is_read_only FROM sys.databases WHERE name={backup.literal(options.database)};",
            )
            != "0"
        ):
            raise ValueError("Database is not writable")
        (agent.CONTROL / "running.json").unlink(missing_ok=True)
        agent.maintenance(False)
        print(json.dumps({"status": "access_released"}))
        return
    if args.command == "rollback":
        if args.confirm != "COFNIJ ODTWARZANIE" or not args.journal:
            raise ValueError('Expected journal and --confirm "COFNIJ ODTWARZANIE"')
        print(json.dumps(rollback(args.journal, "uiwms-backup-agent")))
        return
    if not args.archive or not args.expected_id or args.confirm != "ODTWORZ " + args.expected_id:
        raise ValueError('Expected selected archive, ID and --confirm "ODTWORZ <ID>"')
    options = agent.options("console operator")
    options.key = args.key
    options.leave_stopped = args.offline
    agent.maintenance(True, agent.now(), False)
    result = replace_live(options, Path(args.archive), args.expected_id, agent.CONTROL)
    if not args.offline:
        agent.maintenance(False)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
