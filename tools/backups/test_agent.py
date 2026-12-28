import datetime as dt
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import agent


class ScheduleTests(unittest.TestCase):
    settings = {"enabled": True, "time": "00:00", "windowMinutes": 60}

    def test_midnight_and_one_hour_window_in_warsaw(self):
        """Sprawdzam godzinne okno kopii o północy w strefie Europe/Warsaw.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        midnight = dt.datetime(2026, 12, 13, 23, 0, tzinfo=dt.timezone.utc)
        self.assertTrue(agent.due(self.settings, {}, midnight))
        self.assertFalse(agent.due(self.settings, {}, midnight + dt.timedelta(hours=1)))
        self.assertFalse(agent.due(self.settings, {}, midnight - dt.timedelta(seconds=1)))

    def test_deferral_skips_one_slot_not_the_next_day(self):
        """Sprawdzam pominięcie tylko odroczonego terminu kopii.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        midnight = dt.datetime(2026, 12, 13, 23, 0, tzinfo=dt.timezone.utc)
        settings = {**self.settings, "deferredSlot": midnight.isoformat().replace("+00:00", "Z")}
        self.assertFalse(agent.due(settings, {}, midnight))
        self.assertTrue(agent.due(settings, {}, midnight + dt.timedelta(days=1)))

    def test_only_one_backup_per_slot_and_no_daytime_catchup(self):
        """Sprawdzam jedną kopię na termin i brak nadrabiania nocnej przerwy w dzień.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        midnight = dt.datetime(2026, 12, 13, 23, 0, tzinfo=dt.timezone.utc)
        self.assertFalse(agent.due(self.settings, {"lastSlot": midnight.isoformat()}, midnight))
        self.assertFalse(agent.due(self.settings, {}, midnight + dt.timedelta(hours=12)))

    def test_summer_timezone_and_disabled_schedule(self):
        """Sprawdzam czas letni i wyłączony harmonogram.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        midnight = dt.datetime(2026, 6, 13, 22, 0, tzinfo=dt.timezone.utc)
        self.assertTrue(agent.due(self.settings, {}, midnight))
        self.assertFalse(agent.due({**self.settings, "enabled": False}, {}, midnight))

    def test_custom_window_crossing_midnight(self):
        """Sprawdzam okno techniczne przechodzące przez północ.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        instant = dt.datetime(2026, 12, 13, 23, 10, tzinfo=dt.timezone.utc)  # 00:10 Warsaw
        settings = {**self.settings, "time": "23:30"}
        self.assertTrue(agent.due(settings, {}, instant))
        self.assertFalse(agent.due(settings, {}, instant + dt.timedelta(minutes=21)))

    def test_missing_actor_cannot_start_manual_maintenance(self):
        """Sprawdzam odrzucenie ręcznej przerwy bez rozpoznanego autora.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name, patch.object(agent, "CONTROL", Path(name)):
            agent.perform({"id": "rejected", "type": "create", "actor": {"id": 0}})
            self.assertEqual(agent.read("job.json")["status"], "failed")
            self.assertFalse((Path(name) / "maintenance.json").exists())

    def test_maintenance_epoch_survives_end_and_changes_next_pause(self):
        """Sprawdzam zachowanie epoki sesji po przerwie i jej zmianę przy następnej przerwie.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name, patch.object(agent, "CONTROL", Path(name)):
            agent.maintenance(True, agent.now(), False)
            epoch = agent.read("maintenance.json")["epoch"]
            agent.maintenance(True, agent.now(), True)
            self.assertEqual(agent.read("maintenance.json")["epoch"], epoch)
            agent.maintenance(False)
            self.assertEqual(agent.read("maintenance.json")["epoch"], epoch)
            agent.maintenance(True, agent.now(), False)
            self.assertNotEqual(agent.read("maintenance.json")["epoch"], epoch)

    def test_failed_or_running_work_never_unlocks_automatically(self):
        """Sprawdzam utrzymanie blokady przy trwającej lub nieudanej operacji.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name, patch.object(agent, "CONTROL", Path(name)):
            agent.maintenance(True, agent.now() - dt.timedelta(hours=1), False, True)
            agent.write("running.json", {"id": "interrupted"})
            agent.tick()
            self.assertTrue(agent.read("maintenance.json")["active"])
            self.assertFalse(agent.read("maintenance.json")["adminAllowed"])


if __name__ == "__main__":
    unittest.main()
