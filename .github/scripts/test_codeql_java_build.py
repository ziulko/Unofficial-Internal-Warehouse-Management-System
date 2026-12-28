"""Sprawdzam rzeczywisty skrypt Bash na kontrolowanych wynikach Mavena bez sieci i pobierania zależności."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


@unittest.skipIf(os.name == "nt", "Skrypt uruchamiam i sprawdzam w środowisku Bash na Linuxie")
class CodeQLBuildTests(unittest.TestCase):
    def test_build_retries_only_fatal_rate_limits_and_preserves_failure(self):
        """Sprawdzam sukces, przejściowy i trwały limit 429 oraz brak ponowień błędów kodu lub uwierzytelnienia.

        Nie przyjmuję argumentów ani nie zwracam wartości. Dla każdej próby
        kontroluję kod wyjścia, argumenty Mavena, liczbę wywołań i opóźnienia.
        """
        rate_limit = "[ERROR] Could not transfer artifact: HTTP Status: 429"
        scenarios = [
            ("success", [(0, "[INFO] BUILD SUCCESS")], 0, []),
            ("transient", [(1, rate_limit), (0, "[INFO] BUILD SUCCESS")], 0, ["20"]),
            ("persistent", [(7, rate_limit)] * 3, 7, ["20", "40"]),
            ("compile", [(2, "[ERROR] COMPILATION ERROR")], 2, []),
            (
                "warning_then_compile",
                [(2, "[WARNING] HTTP Status: 429\n[ERROR] COMPILATION ERROR")],
                2,
                [],
            ),
            ("unauthorized", [(3, "[ERROR] Could not transfer artifact: HTTP Status: 401")], 3, []),
        ]
        script = Path(__file__).with_name("build-codeql-java.sh").resolve()
        for name, steps, expected, delays in scenarios:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                bin_dir = root / "bin"
                bin_dir.mkdir()
                mvn = bin_dir / "mvn"
                mvn.write_text(
                    """#!/usr/bin/env python3
import json, os, pathlib, sys
state = pathlib.Path(os.environ['FIXTURE_STATE'])
calls = json.loads(state.read_text()) if state.exists() else []
steps = json.loads(os.environ['FIXTURE_STEPS'])
code, text = steps[len(calls)]
calls.append(sys.argv[1:])
state.write_text(json.dumps(calls))
print(text)
sys.exit(code)
""",
                    encoding="utf-8",
                )
                sleep = bin_dir / "sleep"
                sleep.write_text(
                    """#!/usr/bin/env python3
import os, pathlib, sys
with pathlib.Path(os.environ['FIXTURE_DELAYS']).open('a') as stream:
    stream.write(sys.argv[1] + '\\n')
""",
                    encoding="utf-8",
                )
                mvn.chmod(0o755)
                sleep.chmod(0o755)
                environment = {
                    **os.environ,
                    "PATH": str(bin_dir) + os.pathsep + os.environ["PATH"],
                    "RUNNER_TEMP": str(root),
                    "FIXTURE_STATE": str(root / "calls.json"),
                    "FIXTURE_DELAYS": str(root / "delays.txt"),
                    "FIXTURE_STEPS": json.dumps(steps),
                }
                result = subprocess.run(
                    ["bash", str(script)],
                    cwd=root,
                    env=environment,
                    capture_output=True,
                    text=True,
                    timeout=10,
                )
                self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
                calls = json.loads((root / "calls.json").read_text())
                self.assertEqual(len(calls), len(steps))
                self.assertTrue(
                    all(
                        call == ["--batch-mode", "--no-transfer-progress", "-DskipTests", "compile"]
                        for call in calls
                    )
                )
                actual_delays = (
                    (root / "delays.txt").read_text().splitlines()
                    if (root / "delays.txt").exists()
                    else []
                )
                self.assertEqual(actual_delays, delays)
                self.assertEqual(list(root.glob("codeql-maven.*")), [])
