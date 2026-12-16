import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from integration_operations import write_control_state


class ControlStateTests(unittest.TestCase):
    def test_atomically_replaces_read_only_status_file(self):
        """Sprawdzam atomową podmianę pliku stanu tylko do odczytu.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / 'maintenance.json'
            path.write_text('{"active":false}', encoding='utf-8')
            if os.name == 'nt':
                # Windows read-only attributes also prevent rename, unlike POSIX.
                self.skipTest('POSIX ownership is exercised by the Linux runner')
            path.chmod(0o444)
            write_control_state(path, {'active': True, 'message': 'Przerwa techniczna'})
            self.assertTrue(json.loads(path.read_text(encoding='utf-8'))['active'])
            self.assertEqual(path.stat().st_mode & 0o777, 0o644)
            self.assertEqual(list(Path(name).glob('*.tmp')), [])

    def test_failed_replace_preserves_previous_state_and_cleans_temp_file(self):
        """Sprawdzam zachowanie wcześniejszego stanu i usunięcie pliku tymczasowego po błędzie.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / 'maintenance.json'
            original = '{"active":false}'
            path.write_text(original, encoding='utf-8')
            with patch('integration_operations.os.replace', side_effect=OSError('injected')):
                with self.assertRaises(OSError):
                    write_control_state(path, {'active': True})
            self.assertEqual(path.read_text(encoding='utf-8'), original)
            self.assertEqual(list(Path(name).glob('*.tmp')), [])


if __name__ == '__main__':
    unittest.main()
