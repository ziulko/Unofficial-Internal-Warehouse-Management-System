import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidTag
import backup


class BackupTests(unittest.TestCase):
    def test_encryption_roundtrip_tamper_and_wrong_key(self):
        """Sprawdzam szyfrowanie i odtwarzanie oraz odrzucenie uszkodzonych danych i błędnego klucza.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            source = root / "source"
            source.write_bytes(bytes(range(256)) * 10000)
            encrypted = root / "encrypted"
            backup.encrypt(source, encrypted, b"a" * 32)
            backup.decrypt(encrypted, root / "restored", b"a" * 32)
            self.assertEqual(source.read_bytes(), (root / "restored").read_bytes())
            with self.assertRaises(InvalidTag):
                backup.decrypt(encrypted, root / "wrong", b"b" * 32)
            data = bytearray(encrypted.read_bytes())
            data[100] ^= 1
            encrypted.write_bytes(data)
            with self.assertRaises(InvalidTag):
                backup.decrypt(encrypted, root / "tampered", b"a" * 32)

    def archive(self, root, entries):
        """Buduję niewielkie archiwum ze wskazanych wpisów do sprawdzenia mechanizmu kopii.

        Args:
            root: katalog roboczy testu.
            entries: wpisy tworzonego archiwum.

        Returns:
            ścieżka archiwum testowego.
        """
        target = root / "archive"
        with tarfile.open(target, "w:gz") as tar:
            for name, value in entries:
                info = tarfile.TarInfo(name)
                info.size = len(value)
                tar.addfile(info, io.BytesIO(value))
        return target

    def test_manifest_and_missing_files(self):
        """Sprawdzam spójność manifestu i wykrywanie brakujących plików.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            metadata = {
                "format": 1,
                "files": {
                    "database.bak": {"size": 3, "sha256": backup.hashlib.sha256(b"abc").hexdigest()}
                },
            }
            archive = self.archive(
                root, [("manifest.json", json.dumps(metadata).encode()), ("database.bak", b"abc")]
            )
            target = root / "valid"
            target.mkdir()
            self.assertEqual(backup.unpack(archive, target), metadata)
            archive.unlink()
            archive = self.archive(
                root, [("manifest.json", json.dumps(metadata).encode()), ("database.bak", b"abd")]
            )
            target = root / "invalid"
            target.mkdir()
            with self.assertRaises(ValueError):
                backup.unpack(archive, target)

    def test_unsafe_duplicate_and_link_paths(self):
        """Sprawdzam odrzucenie niebezpiecznych ścieżek, duplikatów i dowiązań w archiwum.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        for path in ("../outside", "/absolute", "x/../../x", "C:/x", "x\\y", "x//y"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                backup.safe_name(path)
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            archive = self.archive(root, [("same", b"a"), ("same", b"b")])
            with self.assertRaises(ValueError):
                backup.unpack(archive, root / "out")
            archive.unlink()
            with tarfile.open(archive, "w:gz") as tar:
                link = tarfile.TarInfo("link")
                link.type = tarfile.SYMTYPE
                link.linkname = "../outside"
                tar.addfile(link)
            with self.assertRaises(ValueError):
                backup.unpack(archive, root / "out-link")

    def test_database_identifiers(self):
        """Sprawdzam walidację nazw baz danych.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        self.assertEqual(backup.identifier("uiwms_schema_test"), "uiwms_schema_test")
        with self.assertRaises(ValueError):
            backup.identifier("uiwms]; DROP DATABASE uiwms;--")

    def test_retention_preserves_unverified_copies_and_two_newest(self):
        """Sprawdzam zachowanie niesprawdzonych kopii i co najmniej dwóch najnowszych.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            key = root / "key"
            key.write_bytes(b"a" * 32)
            for index in range(4):
                metadata = {
                    "format": 1,
                    "id": str(index),
                    "created_at_utc": f"2026-12-0{index + 1}T00:00:00+00:00",
                    "files": {},
                }
                packed = self.archive(root, [("manifest.json", json.dumps(metadata).encode())])
                target = root / f"{index}.uiwms-backup"
                backup.encrypt(packed, target, key.read_bytes())
                packed.unlink()
                if index != 3:  # Latest untested copy must never be pruned.
                    target.with_suffix(".verified.json").write_text(
                        json.dumps(
                            {
                                "backup_id": str(index),
                                "key_fingerprint": backup.hashlib.sha256(
                                    key.read_bytes()
                                ).hexdigest()[:16],
                                "archive_sha256": backup.digest(target),
                                "checks": ["DBCC CHECKDB", "restored volume hashes"],
                            }
                        )
                    )
            self.assertEqual(backup.prune(root, 2, key), 1)
            self.assertFalse((root / "0.uiwms-backup").exists())
            self.assertTrue(all((root / f"{index}.uiwms-backup").exists() for index in (1, 2, 3)))
            with self.assertRaises(ValueError):
                backup.prune(root, 1, key)

    def test_maintenance_lock_is_released_after_failure(self):
        """Sprawdzam zwolnienie blokady kopii po błędzie.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        args = backup.argparse.Namespace(database="uiwms", key="ignored", sql_container="sqlserver")
        with (
            patch.object(backup, "key_bytes"),
            patch.object(backup, "inspect", return_value={"Image": "image"}),
            patch.object(backup, "docker", return_value=b"owned-lock"),
            patch.object(backup, "create_locked", side_effect=ValueError("failed")),
        ):
            with self.assertRaises(ValueError):
                backup.create(args)
            backup.docker.assert_called_with("rm", "-v", "owned-lock")

    def test_snapshot_failure_restores_database_before_restarting_backend(self):
        """Sprawdzam przywrócenie zapisu bazy po błędzie przed ponownym uruchomieniem backendu.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        for fail_readwrite in (False, True):
            with self.subTest(fail_readwrite=fail_readwrite), tempfile.TemporaryDirectory() as name:
                root = Path(name)
                config = root / ".env"
                config.write_text("fixture")
                work = root / "work"
                work.mkdir()
                args = backup.argparse.Namespace(
                    config=str(config),
                    database="uiwms",
                    backend="backend",
                    sql_container="sqlserver",
                    allow_maintenance=True,
                    output=str(root / "out"),
                )
                backend = {
                    "Mounts": [{"Destination": "/app/uploads", "Type": "volume", "Name": "files"}],
                    "Config": {
                        "Env": ["DATABASE_URL=jdbc:sqlserver://sqlserver:1433;databaseName=uiwms"]
                    },
                    "State": {"Running": True},
                }
                server = {"NetworkSettings": {"Ports": {}}, "Config": {"Hostname": "sqlserver"}}
                events = []

                def query(container, statement):
                    """Rejestruję wywołanie zależności testowej i zwracam odpowiedź wymaganą przez scenariusz.

                    Args:
                        container: nazwa kontenera SQL.
                        statement: polecenie SQL.

                    Returns:
                        kontrolowana odpowiedź SQL scenariusza testowego.
                    """
                    events.append(statement)
                    if statement.startswith("BACKUP") or (
                        fail_readwrite and "SET READ_WRITE" in statement
                    ):
                        raise RuntimeError("Injected failure")
                    return "0"

                def docker(*arguments, **kwargs):
                    """Rejestruję wywołanie zależności testowej i zwracam odpowiedź wymaganą przez scenariusz.

                    Args:
                        *arguments: pozycyjne argumenty wywołania.
                        **kwargs: nazwane opcje wywołania.

                    Returns:
                        bajty odpowiedzi polecenia Docker.
                    """
                    events.append(arguments)
                    return b""

                with (
                    patch.object(backup, "inspect", side_effect=[backend, server]),
                    patch.object(backup, "protect"),
                    patch.object(backup, "sql", side_effect=query),
                    patch.object(backup, "docker", side_effect=docker),
                    patch.object(
                        backup, "workspace", return_value=backup.contextlib.nullcontext(work)
                    ),
                ):
                    with self.assertRaises(RuntimeError):
                        backup.create_locked(args)
                reset = "ALTER DATABASE [uiwms] SET READ_WRITE WITH NO_WAIT;"
                self.assertIn(reset, events)
                if fail_readwrite:
                    self.assertNotIn(("start", "backend"), events)
                else:
                    self.assertLess(events.index(reset), events.index(("start", "backend")))


if __name__ == "__main__":
    unittest.main()
