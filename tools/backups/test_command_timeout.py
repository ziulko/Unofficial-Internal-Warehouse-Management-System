import io
import subprocess
import unittest
from unittest.mock import patch

import backup


class CommandTimeoutTests(unittest.TestCase):
    def test_operator_commands_have_no_new_time_limit(self):
        """Sprawdzam brak nowego limitu czasu dla rzeczywistych operacji operatorskich.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with patch.object(
            backup.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"ok", b"")
        ) as run:
            self.assertEqual(backup.run("docker", "inspect"), b"ok")
            self.assertIsNone(run.call_args.kwargs["timeout"])

    def test_lab_limit_applies_to_capture_and_streaming_copy(self):
        """Sprawdzam limit procesów przechwytujących wynik i kopiujących dane strumieniowo.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with patch.object(
            backup.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"ok", b"")
        ) as run:
            with backup.command_timeout(3):
                backup.run("docker", "exec")
                self.assertEqual(run.call_args.kwargs["timeout"], 3)
                output = io.BytesIO()
                backup._run_process(["docker", "cp"], stdout=output, stderr=subprocess.PIPE)
                self.assertEqual(run.call_args.kwargs["timeout"], 3)
                self.assertIs(run.call_args.kwargs["stdout"], output)
            self.assertIsNone(backup.COMMAND_TIMEOUT_SECONDS)

    def test_timeout_does_not_expose_arguments_or_partial_output(self):
        """Sprawdzam ukrycie argumentów i częściowego wyjścia przy przekroczeniu czasu.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        failure = subprocess.TimeoutExpired(
            ["docker", "exec", "fixture-private-argument"],
            3,
            output=b"fixture-private-output",
            stderr=b"fixture-private-error",
        )
        with patch.object(backup.subprocess, "run", side_effect=failure):
            with self.assertRaises(TimeoutError) as caught:
                with backup.command_timeout(3):
                    backup.run("docker", "exec", "fixture-private-argument")
        self.assertIn("exceeded 3s", str(caught.exception))
        self.assertNotIn("fixture-private", str(caught.exception))
        self.assertIsNone(backup.COMMAND_TIMEOUT_SECONDS)


if __name__ == "__main__":
    unittest.main()
