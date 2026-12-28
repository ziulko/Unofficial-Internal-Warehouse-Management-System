import json
import os
import datetime as dt
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import agent
from integration_operations import prepare_lab_control, require_login, write_control_state


class ControlStateTests(unittest.TestCase):
    def test_lab_disables_scheduled_backup_at_midnight_but_allows_manual_job(self):
        """Sprawdzam brak nocnej kopii w laboratorium i dalszą obsługę ręcznego zlecenia.

        Nie przyjmuję argumentów. Symuluję północ zimą i latem w Europe/Warsaw.
        Nie zwracam wartości; nieudana asercja kończy test błędem.
        """
        for midnight in (
            dt.datetime(2026, 12, 16, 23, 30, tzinfo=dt.timezone.utc),
            dt.datetime(2026, 6, 16, 22, 30, tzinfo=dt.timezone.utc),
        ):
            with self.subTest(midnight=midnight), tempfile.TemporaryDirectory() as name:
                control = Path(name)
                prepare_lab_control(control)
                # The default production schedule would start a backup at these times.
                self.assertTrue(agent.due({"enabled": True}, {}, midnight))
                with (
                    patch.object(agent, "CONTROL", control),
                    patch.object(agent, "now", return_value=midnight),
                    patch.object(agent, "perform") as perform,
                    patch("updates.tick") as update_tick,
                ):
                    agent.tick()
                    perform.assert_not_called()
                    update_tick.assert_called_once()
                    self.assertFalse((control / "running.json").exists())
                    self.assertFalse((control / "ledger.json").exists())
                    request = {"id": "fixture-job", "type": "create", "actor": {"id": 1}}
                    write_control_state(control / "pending.json", request)
                    agent.tick()
                    perform.assert_called_once_with(request)
                    self.assertFalse((control / "pending.json").exists())

    def test_login_diagnostic_reports_status_and_flags_without_response_secrets(self):
        """Sprawdzam diagnostykę odmowy logowania bez treści odpowiedzi i danych dostępowych.

        Nie przyjmuję argumentów i nie zwracam wartości; używam wyłącznie fikcyjnych danych.
        """
        client = Mock()
        client.login.return_value = (503, {"message": "fixture-response-secret"})
        client.request.return_value = (
            200,
            {"active": True, "adminAllowed": False, "message": "fixture-maintenance-secret"},
        )
        with self.assertRaises(RuntimeError) as error:
            require_login(client, "fixture-password")
        message = str(error.exception)
        self.assertIn("expected HTTP 204, received HTTP 503", message)
        self.assertIn("maintenance.active=True, maintenance.adminAllowed=False", message)
        self.assertNotIn("secret", message)
        self.assertNotIn("fixture-password", message)
        client.login.assert_called_once_with("fixture-password", "admin")

    def test_login_diagnostic_ignores_invalid_or_unavailable_maintenance_details(self):
        """Sprawdzam bezpieczny opis błędu także bez poprawnego publicznego stanu przerwy.

        Nie przyjmuję argumentów i nie zwracam wartości.
        """
        for state in ({"active": "fixture-secret", "adminAllowed": "fixture-secret"}, None):
            with self.subTest(state=state):
                client = Mock()
                client.login.return_value = (401, {})
                client.request.return_value = (200, state)
                with self.assertRaisesRegex(
                    RuntimeError, "maintenance.active=unknown, maintenance.adminAllowed=unknown"
                ):
                    require_login(client, "fixture-password")
        client.request.side_effect = OSError("fixture-secret")
        with self.assertRaisesRegex(
            RuntimeError, "maintenance.active=unknown, maintenance.adminAllowed=unknown"
        ):
            require_login(client, "fixture-password")

    def test_expected_login_status_does_not_fetch_diagnostics(self):
        """Sprawdzam udane logowanie i oczekiwaną blokadę 503 bez dodatkowego odpytywania.

        Nie przyjmuję argumentów i nie zwracam wartości.
        """
        for status in (204, 503):
            with self.subTest(status=status):
                client = Mock()
                client.login.return_value = (status, {})
                require_login(client, "fixture-password", expected_status=status)
                client.request.assert_not_called()

    def test_atomically_replaces_read_only_status_file(self):
        """Sprawdzam atomową podmianę pliku stanu tylko do odczytu.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "maintenance.json"
            path.write_text('{"active":false}', encoding="utf-8")
            if os.name == "nt":
                # Windows read-only attributes also prevent rename, unlike POSIX.
                self.skipTest("POSIX ownership is exercised by the Linux runner")
            path.chmod(0o444)
            write_control_state(path, {"active": True, "message": "Przerwa techniczna"})
            self.assertTrue(json.loads(path.read_text(encoding="utf-8"))["active"])
            self.assertEqual(path.stat().st_mode & 0o777, 0o644)
            self.assertEqual(list(Path(name).glob("*.tmp")), [])

    def test_failed_replace_preserves_previous_state_and_cleans_temp_file(self):
        """Sprawdzam zachowanie wcześniejszego stanu i usunięcie pliku tymczasowego po błędzie.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "maintenance.json"
            original = '{"active":false}'
            path.write_text(original, encoding="utf-8")
            with patch("integration_operations.os.replace", side_effect=OSError("injected")):
                with self.assertRaises(OSError):
                    write_control_state(path, {"active": True})
            self.assertEqual(path.read_text(encoding="utf-8"), original)
            self.assertEqual(list(Path(name).glob("*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
