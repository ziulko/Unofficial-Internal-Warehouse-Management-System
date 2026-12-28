"""Full admin/maintenance/live-restore lab. Disposable resources only."""

import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import socket
import tempfile
import time
import urllib.request
import urllib.error
import urllib.parse
import uuid
import backup


class Client:
    def __init__(self, base):
        """Przygotowuję klienta testowego dla adresu bazowego z osobnym magazynem ciasteczek i obsługą sesji HTTP.

        Args:
            base: bazowy adres API.

        Returns:
            brak wartości; przygotowuję obiekt.
        """
        self.base = base
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

    def request(self, path, body=None, form=False):
        """Wysyłam żądanie testowego API, uzupełniam CSRF dla zapisu i dekoduję odpowiedź JSON.

        Args:
            path: ścieżka pliku lub adres zasobu.
            body: treść żądania.
            form: flaga kodowania formularza.

        Returns:
            para: status HTTP oraz zdekodowana treść odpowiedzi.
        """
        headers = {}
        if body is not None:
            code, csrf = self.request("/auth/csrf")
            if code != 200:
                return code, csrf
            headers[csrf["headerName"]] = csrf["token"]
            headers["Content-Type"] = (
                "application/x-www-form-urlencoded" if form else "application/json"
            )
        data = (
            (urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode())
            if body is not None
            else None
        )
        try:
            response = self.opener.open(
                urllib.request.Request(self.base + "/api/v1" + path, data=data, headers=headers),
                timeout=15,
            )
        except urllib.error.HTTPError as error:
            response = error
        text = response.read()
        try:
            value = json.loads(text)
        except Exception:
            value = {}
        return response.code, value

    def login(self, password, user="admin"):
        """Wysyłam dane logowania i obsługuję otrzymany stan sesji.

        Args:
            password: hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach.
            user: bieżący użytkownik lub login.

        Returns:
            wynik odczytu lub przetworzenia danych wykonywanego w tej funkcji.
        """
        return self.request("/auth/login", {"username": user, "password": password}, True)


def wait(predicate, attempts=90):
    """Ponawiam sprawdzanie warunku z przerwami i kończę oczekiwanie po sukcesie lub wyczerpaniu prób.

    Args:
        predicate: warunek sprawdzany podczas oczekiwania.
        attempts: maksymalna liczba prób.

    Returns:
        pierwsza prawdziwa wartość zwrócona przez warunek.
    """
    for _ in range(attempts):
        try:
            value = predicate()
            if value:
                return value
        except Exception:
            pass
        time.sleep(2)
    raise RuntimeError("Timed out waiting for isolated lab condition")


def write_control_state(path, state):
    """Zapisuję nowy plik stanu i atomowo zastępuję plik należący do agenta; pozostawiam tryb 0644 wymagany do odczytu przez backend UID 10001.

    Args:
        path: ścieżka pliku lub adres zasobu.
        state: stan zapisywany przez operację.

    Returns:
        brak wartości; aktualizuję stan bez otwierania poprzedniego pliku do zapisu.
    """
    fd, name = tempfile.mkstemp(prefix=".maintenance-", suffix=".tmp", dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(state, stream)
        temporary.chmod(0o644)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def prepare_lab_control(control):
    """Wyłączam automatyczny harmonogram wyłącznie w prywatnym katalogu laboratorium.

    Args:
        control: istniejący katalog sterujący nowego, izolowanego testu.

    Returns:
        brak wartości; zapisuję ustawienia przed uruchomieniem agenta, aby pora
        wykonania testu nie uruchomiła dodatkowej kopii i przerwy technicznej.
    """
    write_control_state(
        control / "settings.json",
        {
            "version": 0,
            "enabled": False,
            "time": "00:00",
            "zone": "Europe/Warsaw",
            "windowMinutes": 60,
            "keepCount": 14,
        },
    )


def require_login(client, password, expected_status=204, user="admin"):
    """Sprawdzam status logowania bez wypisywania hasła, ciasteczek i treści odpowiedzi.

    Args:
        client: klient HTTP izolowanego laboratorium.
        password: hasło testowe przekazywane wyłącznie do żądania logowania.
        expected_status: oczekiwany status, również 503 w próbie blokady logowania.
        user: login konta testowego.

    Returns:
        brak wartości przy zgodnym statusie; przy błędzie zgłaszam RuntimeError
        ze statusami HTTP i dozwolonymi flagami publicznego stanu przerwy.
    """
    status, _ = client.login(password, user)
    if status == expected_status:
        return
    active = admin_allowed = "unknown"
    try:
        code, state = client.request("/system/maintenance")
        if code == 200 and isinstance(state, dict):
            active = state.get("active") if isinstance(state.get("active"), bool) else "unknown"
            admin_allowed = (
                state.get("adminAllowed")
                if isinstance(state.get("adminAllowed"), bool)
                else "unknown"
            )
    except Exception:
        pass
    raise RuntimeError(
        f"Lab login: expected HTTP {expected_status}, received HTTP {status}; "
        f"maintenance.active={active}, maintenance.adminAllowed={admin_allowed}"
    )


def main():
    """Uruchamiam izolowane laboratorium uprawnień, przerwy technicznej, kopii, odtwarzania i awaryjnego powrotu.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wynik przekazuję przez wykonane operacje i komunikaty konsoli.
    """
    prefix = "uiwms-ops-lab-" + uuid.uuid4().hex[:8]
    sql_name, backend, agent_name = prefix + "-sql", prefix + "-backend", prefix + "-agent"
    network, volume = prefix + "-net", prefix + "-files"
    containers, volumes = [], []
    saved = dict(os.environ)
    with backup.workspace() as work:
        control = work / "control"
        control.mkdir()
        prepare_lab_control(control)
        files = work / "backups"
        files.mkdir()
        key = work / "operator.backup-key"
        key.write_bytes(secrets.token_bytes(32))
        sa, app, password = (secrets.token_urlsafe(24) + "!aA1" for _ in range(3))
        config = work / "private.env"
        config.write_text("FIXTURE_ONLY=true\n", "utf-8")
        try:
            backup.docker("network", "create", network)
            backup.docker("volume", "create", volume)
            volumes.append(volume)
            os.environ["MSSQL_SA_PASSWORD"] = sa
            containers.append(
                backup.docker(
                    "run",
                    "-d",
                    "--name",
                    sql_name,
                    "--network",
                    network,
                    "-e",
                    "ACCEPT_EULA=Y",
                    "-e",
                    "MSSQL_SA_PASSWORD",
                    "mcr.microsoft.com/mssql/server:2019-latest",
                )
                .decode()
                .strip()
            )
            wait(lambda: backup.sql(sql_name, "SELECT 1;"))
            backup.sql(
                sql_name, "CREATE DATABASE uiwms_schema_test COLLATE Latin1_General_100_CI_AS_SC;"
            )
            os.environ["FLYWAY_PASSWORD"] = sa
            backup.docker(
                "run",
                "--rm",
                "--network",
                "container:" + sql_name,
                "--mount",
                "type=bind,source="
                + str(backup.ROOT / "backend/src/main/resources/db/sqlserver")
                + ",target=/flyway/sql,readonly",
                "-e",
                "FLYWAY_PASSWORD",
                "redgate/flyway:13.12.0",
                "-url=jdbc:sqlserver://localhost:1433;databaseName=uiwms_schema_test;encrypt=true;trustServerCertificate=true",
                "-user=sa",
                "migrate",
            )
            backup.sql(
                sql_name,
                f"CREATE LOGIN ops_app WITH PASSWORD='{app}'; USE uiwms_schema_test; CREATE USER ops_app FOR LOGIN ops_app; ALTER ROLE uiwms_runtime ADD MEMBER ops_app;",
            )
            env = {
                "DATABASE_URL": f"jdbc:sqlserver://{sql_name}:1433;databaseName=uiwms_schema_test;encrypt=true;trustServerCertificate=true",
                "DATABASE_USER": "ops_app",
                "DATABASE_PASSWORD": app,
                "MIGRATION_USER": "sa",
                "MIGRATION_PASSWORD": sa,
                "APP_ADMIN_PASSWORD": password,
                "APP_BOOTSTRAP_ENABLED": "true",
                "CHAT_UPLOAD_DIR": "/app/uploads/chat",
                "BACKUP_CONTROL_DIR": "/app/backup-control",
            }
            os.environ.update(env)
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                host_port = listener.getsockname()[1]
            args = [
                "run",
                "-d",
                "--name",
                backend,
                "--network",
                network,
                "-p",
                f"127.0.0.1:{host_port}:8080",
                "-v",
                volume + ":/app/uploads",
                "-v",
                str(control) + ":/app/backup-control",
            ]
            for name in env:
                args += ["-e", name]
            containers.append(backup.docker(*args, "uiwms-backend").decode().strip())
            port = backup.inspect(backend)["NetworkSettings"]["Ports"]["8080/tcp"][0]["HostPort"]
            base = "http://127.0.0.1:" + port
            wait(lambda: urllib.request.urlopen(base + "/actuator/health", timeout=3).status == 200)
            limited = Client(base)
            require_login(limited, password)
            assert limited.request("/operations")[0] == 403  # ADMIN has no implicit backup rights.
            # Keep at least one actual attachment in the snapshot.
            blob_id = str(uuid.uuid4())
            blob = b"operations-lab-attachment"
            upload = work / blob_id
            upload.write_bytes(blob)
            backup.docker("cp", str(upload), backend + ":/app/uploads/chat/" + blob_id)
            backup.sql(
                sql_name,
                f"USE uiwms_schema_test; INSERT messaging.file_blobs(id,byte_size,sha256) VALUES('{blob_id}',{len(blob)},'{backup.hashlib.sha256(blob).hexdigest()}'); DECLARE @u bigint=(SELECT id FROM iam.users WHERE username='admin'); INSERT iam.company_owner(singleton_id,user_id) VALUES(1,@u);",
            )
            agent_env = {
                "BACKUP_SQL_CONTAINER": sql_name,
                "BACKUP_BACKEND": backend,
                "BACKUP_DATABASE": "uiwms_schema_test",
                "BACKUP_CONTROL_DIR": "/control",
                "BACKUP_KEY": "/app/.local/operator.backup-key",
                "BACKUP_CONFIG": "/app/.env",
                "BACKUP_OUTPUT": "/app/backups",
            }
            os.environ.update(agent_env)
            args = [
                "run",
                "-d",
                "--name",
                agent_name,
                "--network",
                "none",
                "-v",
                "/var/run/docker.sock:/var/run/docker.sock",
                "-v",
                str(control) + ":/control",
                "-v",
                str(key) + ":/app/.local/operator.backup-key:ro",
                "-v",
                str(config) + ":/app/.env:ro",
                "-v",
                str(files) + ":/app/backups",
            ]
            for name in agent_env:
                args += ["-e", name]
            containers.append(backup.docker(*args, "uiwms-backup-agent").decode().strip())
            wait(lambda: (control / "agent.json").exists())
            client = Client(base)
            require_login(client, password)
            code, panel = client.request("/operations")
            assert code == 200 and panel["online"], (code, panel)
            code, update = client.request("/operations/updates")
            assert code == 200 and update["mode"] == "scaffold"
            assert update["installationAvailable"] is False
            assert client.request("/operations/updates/check", {})[0] == 200
            wait(
                lambda: (
                    (control / "updates.json").exists()
                    and json.loads((control / "updates.json").read_text()).get("checkedAt")
                )
            )
            assert json.loads((control / "updates.json").read_text())["status"] == "not_configured"
            assert client.request("/operations/updates/install", {})[0] == 501
            assert not (control / "pending.json").exists()
            backup.sql(
                sql_name,
                "USE uiwms_schema_test; DECLARE @u bigint; INSERT iam.users(username,display_name) VALUES('ops.viewer',N'Lab viewer'); SET @u=SCOPE_IDENTITY(); INSERT iam.credentials(user_id,password_hash,must_change_password) SELECT @u,password_hash,0 FROM iam.credentials WHERE user_id=(SELECT id FROM iam.users WHERE username='admin');",
            )
            viewer = Client(base)
            require_login(viewer, password, user="ops.viewer")
            assert viewer.request("/operations/updates")[0] == 403
            # Simulate the remaining part of a midnight maintenance window.
            state = json.loads((control / "maintenance.json").read_text())
            state.update(
                active=True,
                adminAllowed=False,
                epoch=uuid.uuid4().hex,
                endsAt="2099-01-01T00:00:00+00:00",
            )
            write_control_state(control / "maintenance.json", state)
            assert client.request("/auth/me")[0] == 503
            require_login(client, password, expected_status=503)
            state["adminAllowed"] = True
            write_control_state(control / "maintenance.json", state)
            require_login(client, password)
            require_login(viewer, password, expected_status=503, user="ops.viewer")
            assert client.request("/operations")[0] == 200
            state["active"] = False
            write_control_state(control / "maintenance.json", state)
            # Wrong password and missing confirmation cannot enqueue anything.
            assert (
                client.request(
                    "/operations/jobs",
                    {"type": "create", "password": "wrong", "confirmation": "POTWIERDZ"},
                )[0]
                == 403
            )
            assert (
                client.request(
                    "/operations/jobs",
                    {"type": "create", "password": password, "confirmation": "wrong"},
                )[0]
                == 400
            )
            assert (
                client.request(
                    "/operations/jobs",
                    {"type": "create", "password": password, "confirmation": "POTWIERDZ"},
                )[0]
                == 200
            )
            wait(
                lambda: (
                    (control / "maintenance.json").exists()
                    and json.loads((control / "maintenance.json").read_text())["active"]
                )
            )
            assert client.request("/auth/me")[0] in (401, 503)
            wait(
                lambda: (
                    json.loads((control / "job.json").read_text()).get("status")
                    in ("passed", "failed")
                )
            )
            job = json.loads((control / "job.json").read_text())
            assert job["status"] == "passed", job
            wait(lambda: client.login(password)[0] == 204)
            code, panel = client.request("/operations")
            assert code == 200
            archive = panel["catalog"]["items"][0]
            assert archive["validation"] == "passed", archive
            # Add data only after the snapshot, then restore and prove it disappeared.
            backup.sql(
                sql_name,
                "USE uiwms_schema_test; INSERT audit.events(action,entity_type,entity_id) VALUES('fixture.after.snapshot','fixture','after');",
            )
            assert (
                client.request(
                    "/operations/jobs",
                    {
                        "type": "restore",
                        "archiveId": archive["id"],
                        "password": password,
                        "confirmation": "ODTWORZ " + archive["id"],
                    },
                )[0]
                == 200
            )
            wait(
                lambda: (
                    json.loads((control / "job.json").read_text()).get("type") == "restore"
                    and json.loads((control / "job.json").read_text()).get("status")
                    in ("passed", "failed")
                ),
                attempts=150,
            )
            job = json.loads((control / "job.json").read_text())
            if job["status"] != "passed":
                diagnostic = control / "diagnostics" / (job["id"] + ".json")
                if diagnostic.exists():
                    print(diagnostic.read_text())
            assert job["status"] == "passed", job
            assert (
                backup.sql(
                    sql_name,
                    "SET NOCOUNT ON; USE uiwms_schema_test; SELECT COUNT(*) FROM audit.events WHERE action='fixture.after.snapshot';",
                )
                == "0"
            )
            wait(lambda: client.login(password)[0] == 204)
            # Console plan B: rollback the completed restore to the protected prior state.
            latest = json.loads((control / "last-recovery.json").read_text())
            backup.docker(
                "exec",
                agent_name,
                "python",
                "tools/backups/recovery.py",
                "rollback",
                "--journal",
                "/control/" + latest["journal"],
                "--confirm",
                "COFNIJ ODTWARZANIE",
            )
            assert (
                backup.sql(
                    sql_name,
                    "SET NOCOUNT ON; USE uiwms_schema_test; SELECT COUNT(*) FROM audit.events WHERE action='fixture.after.snapshot';",
                )
                == "1"
            )
            print(
                "PASS: permissions, reauthentication, queue, forced logout, full backup, live restore and console rollback on isolated app."
            )
        finally:
            for item in reversed(containers):
                backup.docker("rm", "-fv", item)
            # Recovery retains rollback volumes intentionally; remove this lab's exact journals only.
            for path in control.glob("recovery-*.json"):
                record = json.loads(path.read_text())
                if record.get("backend") == backend:
                    volumes.append(record["rollbackVolume"])
            for item in volumes:
                backup.docker("volume", "rm", item)
            backup.docker("network", "rm", network)
            os.environ.clear()
            os.environ.update(saved)


if __name__ == "__main__":
    main()
