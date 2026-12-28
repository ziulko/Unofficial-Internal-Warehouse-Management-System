"""Disposable Docker roundtrip. Never connects to the application's SQL container."""

import argparse
import json
import os
from pathlib import Path
import secrets
import time
import uuid

import backup


def main():
    """Sprawdzam pełny cykl kopii i odtworzenia na fikcyjnej bazie, plikach i późniejszych zmianach źródła.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wynik przekazuję przez wykonane operacje i komunikaty konsoli.
    """
    started = time.monotonic()

    def progress(message):
        """Wypisuję nazwę etapu testu i czas od jego rozpoczęcia bez danych dostępowych.

        Args:
            message: treść komunikatu.

        Returns:
            brak wartości; zapisuję komunikat diagnostyczny.
        """
        print(f"[backup-lab +{time.monotonic() - started:.0f}s] {message}", flush=True)

    token = uuid.uuid4().hex[:12]
    source = "uiwms-backup-test-" + token
    backend = source + "-backend"
    volume = source + "-files"
    image = "mcr.microsoft.com/mssql/server:2019-latest"
    owned = []
    restored = None
    previous = os.environ.get("MSSQL_SA_PASSWORD")
    try:
        progress("Starting isolated SQL Server")
        os.environ["MSSQL_SA_PASSWORD"] = secrets.token_urlsafe(32) + "!aA1"
        owned.append(
            backup.docker(
                "run",
                "-d",
                "--name",
                source,
                "--network",
                "none",
                "-e",
                "ACCEPT_EULA=Y",
                "-e",
                "MSSQL_SA_PASSWORD",
                image,
            )
            .decode()
            .strip()
        )
        ready_deadline = time.monotonic() + 180
        for attempt in range(90):
            try:
                backup.sql(source, "SELECT 1;")
                break
            except RuntimeError:
                if time.monotonic() >= ready_deadline:
                    raise RuntimeError("Fixture SQL Server startup timed out") from None
                time.sleep(2)
        else:
            raise RuntimeError("Fixture SQL Server startup timed out")
        progress("SQL Server ready; preparing fixture data and uploads")
        backup.docker("volume", "create", volume)
        owned.append(
            backup.docker(
                "create",
                "--name",
                backend,
                "--network",
                "none",
                "-e",
                "DATABASE_URL=jdbc:sqlserver://" + source + ":1433;databaseName=uiwms_fixture",
                "-v",
                volume + ":/app/uploads",
                image,
            )
            .decode()
            .strip()
        )
        backup.docker(
            "run",
            "--rm",
            "--network",
            "none",
            "--user",
            "0",
            "-v",
            volume + ":/app/uploads",
            "--entrypoint",
            "sh",
            image,
            "-c",
            "mkdir -p /app/uploads/chat",
        )
        with backup.workspace() as work:
            key = work / "key"
            key.write_bytes(secrets.token_bytes(32))
            config = work / ".env"
            config.write_text("FIXTURE_ONLY=true\n", "utf-8")
            blob = b"fixture-attachment\x00" * 10000
            blob_id = str(uuid.uuid4())
            attachment = work / blob_id
            attachment.write_bytes(blob)
            backup.docker("cp", str(attachment), backend + ":/app/uploads/chat/" + blob_id)
            sha = backup.hashlib.sha256(blob).hexdigest()
            backup.sql(
                source,
                f"""CREATE DATABASE [uiwms_fixture];
                GO
                USE [uiwms_fixture];
                GO
                CREATE SCHEMA messaging;
                GO
                CREATE SCHEMA billing;
                GO
                CREATE TABLE messaging.file_blobs(id uniqueidentifier PRIMARY KEY,byte_size bigint,sha256 char(64));
                INSERT messaging.file_blobs VALUES ('{blob_id}',{len(blob)},'{sha}');
                CREATE TABLE billing.invoice_documents(content varbinary(max),byte_size int,sha256 char(64));
                INSERT billing.invoice_documents VALUES(0x255044462D,5,CONVERT(varchar(64),HASHBYTES('SHA2_256',0x255044462D),2));
                CREATE TABLE dbo.stock(id int PRIMARY KEY, quantity decimal(19,6));
                INSERT dbo.stock VALUES(1,12.5);
                CREATE TABLE dbo.tool_issues(serial varchar(100),employee_id int);
                INSERT dbo.tool_issues VALUES('FIXTURE-001',42);
                """,
            )
            args = argparse.Namespace(
                database="uiwms_fixture",
                key=str(key),
                sql_container=source,
                backend=backend,
                config=str(config),
                output=str(work / "backups"),
                actor="isolated fixture",
                allow_maintenance=False,
            )
            progress("Creating encrypted fixture backup")
            created = backup.create(args)
            progress("Changing fixture source after the snapshot")
            backup.sql(source, "USE [uiwms_fixture]; UPDATE dbo.stock SET quantity=99;")
            attachment.write_bytes(b"changed after snapshot")
            backup.docker("cp", str(attachment), backend + ":/app/uploads/chat/" + blob_id)
            recovery_args = argparse.Namespace(
                command="restore",
                archive=created["path"],
                key=str(key),
                expected_id=created["id"],
                sql_image=image,
                output=str(work / "recovery"),
                keep=True,
            )
            progress("Restoring snapshot into an isolated SQL Server and checking files")
            restored = backup.restore(recovery_args)
            actual = backup.sql(
                restored["sql_container"],
                "SET NOCOUNT ON; USE [recovered]; SELECT quantity FROM dbo.stock WHERE id=1;",
            )
            assert actual == "12.500000", actual
            report = json.loads(
                (Path(restored["private_report"]) / "verification.json").read_text("utf-8")
            )
            assert report["files"] == 1 and report["tables"] == 4
            recovery_args.command = "verify"
            recovery_args.expected_id = "wrong-id"
            try:
                backup.restore(recovery_args)
                raise AssertionError("Expected ID mismatch to fail")
            except ValueError:
                pass
            # A fresh deployment may have an empty chat directory and no blobs.
            progress("Testing snapshot and restore with an empty uploads directory")
            backup.sql(source, "USE [uiwms_fixture]; DELETE FROM messaging.file_blobs;")
            backup.docker(
                "run",
                "--rm",
                "--network",
                "none",
                "--user",
                "0",
                "-v",
                volume + ":/app/uploads",
                "--entrypoint",
                "sh",
                image,
                "-c",
                "rm -f /app/uploads/chat/" + blob_id,
            )
            empty = backup.create(args)
            recovery_args.command = "restore"
            recovery_args.archive = empty["path"]
            recovery_args.expected_id = empty["id"]
            recovery_args.keep = False
            backup.restore(recovery_args)
        print(
            "PASS: isolated SQL backup/restore, snapshot isolation from later writes, invoice hashes, attachment bytes, stock values and expected-ID guard."
        )
    finally:
        progress("Cleaning up disposable test resources")
        if restored:
            backup.docker("rm", "-fv", restored["sql_container"])
            backup.docker("volume", "rm", restored["uploads_volume"])
        for container in reversed(owned):
            backup.docker("rm", "-fv", container)
        backup.docker("volume", "rm", volume)
        if previous is None:
            os.environ.pop("MSSQL_SA_PASSWORD", None)
        else:
            os.environ["MSSQL_SA_PASSWORD"] = previous


if __name__ == "__main__":
    with backup.command_timeout(180):
        main()
