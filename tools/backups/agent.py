"""Privileged local backup agent. No HTTP listener and no user-supplied commands."""

import argparse
import copy
import datetime as dt
import json
import os
from pathlib import Path
import time
import threading
import traceback
import uuid
from zoneinfo import ZoneInfo
import backup

CONTROL = Path(os.environ.get("BACKUP_CONTROL_DIR", backup.ROOT / ".local/backup-control"))
UTC = dt.timezone.utc
ZONE = ZoneInfo("Europe/Warsaw")


def now():
    """Wyznaczam bieżący czas w UTC do zapisów harmonogramu i dzienników.

    Nie przyjmuję argumentów.

    Returns:
        obiekt datetime ze strefą UTC.
    """
    return dt.datetime.now(UTC)


def read(name, default=None):
    """Odczytuję dokument JSON ze stanu sterującego; przy braku pliku korzystam z wartości domyślnej.

    Args:
        name: nazwa elementu.
        default: wartość przy braku danych.

    Returns:
        odczytany dokument albo wartość domyślna.
    """
    path = CONTROL / name
    return json.loads(path.read_text("utf-8-sig")) if path.exists() else (default or {})


def write(name, value):
    """Zapisuję stan JSON przez plik tymczasowy i atomową podmianę, zachowując dostęp wymagany przez backend.

    Args:
        name: nazwa elementu.
        value: wartość wejściowa do sprawdzenia lub przekształcenia.

    Returns:
        brak wartości; aktualizuję plik stanu.
    """
    target = CONTROL / name
    existed = target.parent.exists()
    target.parent.mkdir(parents=True, exist_ok=True)
    if not existed and os.name != "nt" and os.geteuid() == 0:
        os.chown(target.parent, CONTROL.stat().st_uid, 10001)
        target.parent.chmod(0o770)
    temp = target.with_name(target.name + "." + uuid.uuid4().hex + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False), "utf-8")
    temp.chmod(0o644)
    os.replace(temp, target)


def slot(settings, instant):
    """Wyznaczam ostatni termin harmonogramu w strefie Europe/Warsaw i przeliczam go na UTC.

    Args:
        settings: ustawienia mechanizmu.
        instant: chwila, dla której sprawdzam harmonogram.

    Returns:
        chwila rozpoczęcia właściwego okna technicznego.
    """
    hour, minute = map(int, settings.get("time", "00:00").split(":"))
    local = instant.astimezone(ZONE)
    candidate = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate > local:
        candidate = (local - dt.timedelta(days=1)).replace(
            hour=hour, minute=minute, second=0, microsecond=0
        )
    return candidate.astimezone(UTC)


def due(settings, ledger, instant):
    """Sprawdzam aktywność harmonogramu, bieżące okno, odroczenie i rejestr wykonanego terminu.

    Args:
        settings: ustawienia mechanizmu.
        ledger: rejestr wykonanych terminów.
        instant: chwila, dla której sprawdzam harmonogram.

    Returns:
        True, gdy należy rozpocząć zaplanowaną operację.
    """
    start = slot(settings, instant)
    end = start + dt.timedelta(minutes=settings.get("windowMinutes", 60))
    # Do not catch up a missed midnight pause in working hours.
    return bool(
        settings.get("enabled", True)
        and start <= instant < end
        and ledger.get("lastSlot") != start.isoformat()
        and settings.get("deferredSlot", "").replace("Z", "+00:00") != start.isoformat()
    )


def maintenance(active, end=None, admin=False, failed=False):
    """Zapisuję stan przerwy technicznej, epokę sesji i publiczny komunikat dla ekranu logowania.

    Args:
        active: informacja o aktywności.
        end: koniec okresu lub okna technicznego.
        admin: flaga dopuszczenia administratora.
        failed: informacja o błędzie operacji.

    Returns:
        brak wartości; aktualizuję prywatny i publiczny stan przerwy.
    """
    previous = read("maintenance.json")
    epoch = previous.get("epoch", "") if previous.get("active") else uuid.uuid4().hex
    value = {
        "active": active,
        "adminAllowed": admin,
        "epoch": epoch,
        "endsAt": end.isoformat() if end else previous.get("endsAt", ""),
        "failed": failed,
        "message": "Trwa przerwa techniczna. Dostęp zostanie przywrócony po zakończeniu prac."
        if active
        else "",
    }
    write("maintenance.json", value)
    write("public/maintenance.json", value)


def options(actor="system schedule"):
    """Składam argumenty mechanizmu kopii z konfiguracji środowiska i ustawień agenta.

    Args:
        actor: autor operacji.

    Returns:
        obiekt Namespace z parametrami operacji.
    """
    return argparse.Namespace(
        database=os.environ.get("BACKUP_DATABASE", "uiwms"),
        backend=os.environ.get("BACKUP_BACKEND", "uiwms-backend-1"),
        sql_container=os.environ.get("BACKUP_SQL_CONTAINER", "sqlserver"),
        key=os.environ.get("BACKUP_KEY", str(backup.ROOT / ".local/operator.backup-key")),
        config=os.environ.get("BACKUP_CONFIG", str(backup.ROOT / ".env")),
        output=os.environ.get("BACKUP_OUTPUT", str(backup.ROOT / "backups")),
        sql_image=os.environ.get("BACKUP_SQL_IMAGE", "mcr.microsoft.com/mssql/server:2019-latest"),
        keep_count=read("settings.json").get("keepCount", 14),
        allow_maintenance=True,
        actor=actor,
    )


def catalog(args):
    """Odczytuję lokalne archiwa, ich sumy i raporty weryfikacji, aby odświeżyć katalog panelu kopii.

    Args:
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        lista metadanych dostępnych archiwów.
    """
    key_fingerprint = backup.hashlib.sha256(backup.key_bytes(args.key)).hexdigest()[:16]
    prior = {item["file"]: item for item in read("catalog.json", {"items": []})["items"]}
    items = []
    for path in Path(args.output).glob("*.uiwms-backup"):
        if path.is_symlink():
            continue
        size = path.stat().st_size
        existing = prior.get(path.name)
        fingerprint = backup.digest(path)
        if (
            existing
            and existing.get("sha256") == fingerprint
            and existing.get("keyFingerprint") == key_fingerprint
        ):
            receipt_path = path.with_suffix(".verified.json")
            receipt = json.loads(receipt_path.read_text("utf-8")) if receipt_path.exists() else {}
            if (
                receipt.get("archive_sha256") == fingerprint
                and receipt.get("backup_id") == existing["id"]
            ):
                existing["validation"], existing["validatedAt"] = (
                    "passed",
                    receipt.get("verified_at_utc", ""),
                )
            items.append(existing)
            continue
        try:
            verify = copy.copy(args)
            verify.command, verify.archive, verify.expected_id = "verify", str(path), ""
            metadata = backup.restore(verify)
            receipt_path = path.with_suffix(".verified.json")
            receipt = json.loads(receipt_path.read_text("utf-8")) if receipt_path.exists() else {}
            valid = (
                receipt.get("archive_sha256") == fingerprint
                and receipt.get("backup_id") == metadata["id"]
            )
            items.append(
                {
                    "id": metadata["id"],
                    "file": path.name,
                    "createdAt": metadata["created_at_utc"],
                    "actor": metadata.get("actor_label") or metadata["actor"],
                    "database": metadata["database"],
                    "size": size,
                    "sha256": fingerprint,
                    "keyFingerprint": key_fingerprint,
                    "validation": "passed" if valid else "integrity_only",
                    "validatedAt": receipt.get("verified_at_utc", "") if valid else "",
                }
            )
        except Exception:
            # A damaged or unknown-key package is visible but cannot be selected for restore.
            items.append(
                {
                    "id": "",
                    "file": path.name,
                    "size": size,
                    "sha256": fingerprint,
                    "keyFingerprint": key_fingerprint,
                    "validation": "failed",
                }
            )
    write(
        "catalog.json", {"items": sorted(items, key=lambda x: x.get("createdAt", ""), reverse=True)}
    )


def archive_for(archive_id, args):
    """Odnajduję archiwum o wskazanym identyfikatorze w dostępnym katalogu kopii.

    Args:
        archive_id: identyfikator wybranej kopii.
        args: argumenty operacji: baza, kontenery, klucz, konfiguracja i katalog kopii.

    Returns:
        ścieżka wybranego archiwum albo błąd braku kopii.
    """
    if not isinstance(archive_id, str) or not backup.re.fullmatch("[a-f0-9]{32}", archive_id):
        raise ValueError("Invalid archive ID")
    matches = [
        item
        for item in read("catalog.json", {"items": []})["items"]
        if item["id"] == archive_id and item["validation"] != "failed"
    ]
    if len(matches) != 1:
        raise ValueError("Archive absent or ambiguous")
    if matches[0].get("database", "").lower() != args.database.lower():
        raise ValueError("Archive belongs to a different database")
    path = Path(args.output) / matches[0]["file"]
    if (
        path.is_symlink()
        or path.resolve().parent != Path(args.output).resolve()
        or backup.digest(path) != matches[0]["sha256"]
    ):
        raise ValueError("Archive changed since listing")
    return path


def perform(request, scheduled=False):
    """Obsługuję zlecenie agenta, zapisując jego przebieg, stan przerwy i wynik operacji.

    Args:
        request: żądanie operacji.
        scheduled: flaga uruchomienia z harmonogramu.

    Returns:
        brak wartości; zapisuję wynik zlecenia w katalogu sterującym.
    """
    import recovery

    actor = request.get("actor", {})
    args = options(
        "user:" + str(actor.get("id", 0)) + " " + str(actor.get("name", "system schedule"))
    )
    settings = read("settings.json")
    if not scheduled:
        permission = "backups.restore" if request["type"] == "restore" else "backups.create"
        actor_id = actor.get("id")
        permitted = False
        if isinstance(actor_id, int) and actor_id > 0:
            database = backup.identifier(args.database)
            permitted = (
                backup.sql(
                    args.sql_container,
                    f"SET NOCOUNT ON; USE [{database}]; SELECT CASE WHEN EXISTS(SELECT 1 FROM iam.users u WHERE u.id={actor_id} AND u.is_enabled=1 AND (EXISTS(SELECT 1 FROM iam.company_owner o WHERE o.user_id=u.id) OR EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND ur.department_id IS NULL AND r.code='ADMIN'))) AND iam.has_permission({actor_id},'backups.read',NULL)=1 AND iam.has_permission({actor_id},{backup.literal(permission)},NULL)=1 THEN 1 ELSE 0 END;",
                )
                == "1"
            )
        if not permitted:
            write(
                "job.json",
                {
                    **request,
                    "status": "failed",
                    "finishedAt": now().isoformat(),
                    "message": "Uprawnienia autora zlecenia zostały cofnięte.",
                },
            )
            (CONTROL / "running.json").unlink(missing_ok=True)
            return
    if request["type"] in ("validate", "restore"):
        # Reject a changed/missing archive before closing access to the application.
        try:
            archive_for(request.get("archiveId"), args)
        except Exception:
            write(
                "job.json",
                {
                    **request,
                    "status": "failed",
                    "finishedAt": now().isoformat(),
                    "message": "Wybrana kopia jest niedostępna lub zmieniła się.",
                },
            )
            (CONTROL / "running.json").unlink(missing_ok=True)
            return
    end = (
        slot(settings, now()) + dt.timedelta(minutes=settings.get("windowMinutes", 60))
        if scheduled
        else now()
    )
    write("job.json", {**request, "status": "running", "startedAt": now().isoformat()})
    if request["type"] != "validate":
        maintenance(True, end, False)
        time.sleep(3)  # Publish the maintenance epoch before stopping any service.
    try:
        if request["type"] == "create":
            result = backup.cycle(args)
        elif request["type"] == "validate":
            args.archive = str(archive_for(request["archiveId"], args))
            args.expected_id, args.command, args.keep = request["archiveId"], "restore", False
            args.output = str(backup.ROOT / ".local/recovery")
            result = backup.restore(args)
            path = Path(args.archive)
            receipt = Path(result["private_report"]) / "verification.json"
            path.with_suffix(".verified.json").write_bytes(receipt.read_bytes())
        elif request["type"] == "restore":
            selected = archive_for(request["archiveId"], args)
            result = recovery.replace_live(args, selected, request["archiveId"], CONTROL)
        else:
            raise ValueError("Unknown operation")
        write(
            "job.json",
            {
                **request,
                "status": "passed",
                "finishedAt": now().isoformat(),
                "result": {k: v for k, v in result.items() if k not in ("path", "private_report")},
            },
        )
        if request["type"] != "validate":
            maintenance(now() < end, end, True)
    except Exception as error:
        write(
            "diagnostics/" + request["id"] + ".json",
            {
                "type": type(error).__name__,
                "trace": traceback.format_exc(),
                "privateDetails": getattr(error, "private_details", ""),
            },
        )
        write(
            "job.json",
            {
                **request,
                "status": "failed",
                "finishedAt": now().isoformat(),
                "errorType": type(error).__name__,
                "message": "Operacja nie powiodła się. Sprawdź dziennik odzyskiwania i stan usług.",
            },
        )
        if request["type"] != "validate":
            maintenance(True, end, False, True)
    finally:
        record = read("job.json")
        history = read("history.json", {"items": []})["items"]
        write("history.json", {"items": [record] + history[:99]})
        (CONTROL / "running.json").unlink(missing_ok=True)
        catalog(options())


def initialize():
    """Przygotowuję brakujące ustawienia i pliki stanu mechanizmu.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; inicjalizuję stan na dysku.
    """
    CONTROL.mkdir(parents=True, exist_ok=True)
    # Missing key must disable the agent before it can begin a maintenance pause.
    backup.key_bytes(options().key)
    if os.name != "nt" and os.geteuid() == 0:
        os.chown(CONTROL, CONTROL.stat().st_uid, 10001)
        CONTROL.chmod(0o770)
    (CONTROL / "public").mkdir(exist_ok=True)
    if os.name != "nt" and os.geteuid() == 0:
        os.chown(CONTROL / "public", CONTROL.stat().st_uid, 10001)
    (CONTROL / "public").chmod(0o755)
    if not (CONTROL / "settings.json").exists():
        write(
            "settings.json",
            {
                "version": 0,
                "enabled": True,
                "time": "00:00",
                "zone": "Europe/Warsaw",
                "windowMinutes": 60,
                "keepCount": 14,
            },
        )
    if not (CONTROL / "maintenance.json").exists():
        maintenance(False)
    if (CONTROL / "running.json").exists():
        # A hard restart cannot prove whether the SQL/volume switch completed.
        maintenance(True, now(), False, True)
        write(
            "job.json",
            {
                **read("running.json"),
                "status": "interrupted",
                "message": "Agent został przerwany. Wymagam kontroli i odzyskiwania z konsoli.",
            },
        )
    catalog(options())
    import updates

    updates.initialize(read, write)


def tick():
    """Sprawdzam oczekujące zlecenia i aktualny stan mechanizmu podczas pojedynczego przebiegu agenta.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wykonuję potrzebne operacje i zapisuję ich stan.
    """
    instant = now()
    write("agent.json", {"heartbeatAt": instant.isoformat()})
    state = read("maintenance.json")
    if (
        state.get("active")
        and not state.get("failed")
        and state.get("adminAllowed")
        and state.get("endsAt")
        and instant >= dt.datetime.fromisoformat(state["endsAt"])
    ):
        maintenance(False)
    if (CONTROL / "running.json").exists():
        return
    if (CONTROL / "queue.lock").exists():
        return
    if (CONTROL / "pending.json").exists():
        os.replace(CONTROL / "pending.json", CONTROL / "running.json")
        perform(read("running.json"))
        return
    settings, ledger = read("settings.json"), read("ledger.json")
    if not state.get("failed") and due(settings, ledger, instant):
        write("ledger.json", {"lastSlot": slot(settings, instant).isoformat()})
        request = {
            "id": str(uuid.uuid4()),
            "type": "create",
            "actor": {"id": 0, "name": "Harmonogram"},
            "requestedAt": instant.isoformat(),
        }
        write("running.json", request)
        perform(request, scheduled=True)
        return
    import updates

    updates.tick(CONTROL, read, write)


if __name__ == "__main__":
    initialize()

    def heartbeat():
        """Zapisuję informację, że agent działa, wraz z aktualnym czasem.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; aktualizuję sygnał działania agenta.
        """
        while True:
            try:
                write("agent.json", {"heartbeatAt": now().isoformat()})
            except Exception:
                pass
            time.sleep(5)

    threading.Thread(target=heartbeat, daemon=True).start()
    while True:
        try:
            tick()
        except Exception as error:
            print(json.dumps({"status": "agent_error", "type": type(error).__name__}), flush=True)
        time.sleep(5)
