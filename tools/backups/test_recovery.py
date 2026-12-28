import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import recovery


class RollbackTests(unittest.TestCase):
    state = {
        "phase": "files_restored",
        "sqlContainer": "fixture",
        "database": "uiwms",
        "previousDatabase": "uiwms_previous_fixture",
        "previousDatabaseId": "7",
        "backend": "backend",
        "rollbackVolume": "saved",
        "uploadsVolume": "uploads",
    }

    def test_interrupted_file_rollback_can_be_repeated(self):
        """Sprawdzam możliwość ponowienia przerwanego wycofania plików.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "journal.json"
            path.write_text(json.dumps(self.state))
            with (
                patch.object(recovery, "db_id", side_effect=["0", "7", "0", "7"]),
                patch.object(recovery.backup, "docker"),
                patch.object(recovery.backup, "sql") as sql,
                patch.object(
                    recovery, "clone_volume", side_effect=[RuntimeError("copy interrupted"), None]
                ) as clone,
            ):
                with self.assertRaises(RuntimeError):
                    recovery.rollback(path, "helper")
                result = recovery.rollback(path, "helper")
                self.assertEqual(result["status"], "rolled_back")
                self.assertEqual(clone.call_count, 2)
                self.assertTrue(
                    all("MODIFY NAME" not in call.args[1] for call in sql.call_args_list)
                )
                self.assertEqual(recovery.rollback(path, "helper")["status"], "already_rolled_back")

    def test_unrelated_database_identity_is_never_replaced(self):
        """Sprawdzam ochronę przed zastąpieniem bazy o innej tożsamości.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "journal.json"
            path.write_text(json.dumps(self.state))
            with (
                patch.object(recovery, "db_id", side_effect=["8", "9"]),
                patch.object(recovery.backup, "docker") as docker,
            ):
                with self.assertRaises(ValueError):
                    recovery.rollback(path, "helper")
                docker.assert_not_called()


if __name__ == "__main__":
    unittest.main()
