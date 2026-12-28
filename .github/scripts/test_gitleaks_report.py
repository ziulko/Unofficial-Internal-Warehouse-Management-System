import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class GitleaksReportTests(unittest.TestCase):
    def run_report(self, source, outcome):
        """Uruchamiam generator raportu na odizolowanych danych testowych i zbieram jego pliki wynikowe.

        Args:
            source: źródło danych.
            outcome: status zakończenia skanu.

        Returns:
            wynik procesu oraz ścieżki raportu i podsumowania.
        """
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        raw, public, summary = (root / name for name in ("raw.json", "public.json", "summary.md"))
        if source is not None:
            raw.write_text(source, encoding="utf-8")
        env = dict(os.environ, SCAN_OUTCOME=outcome, GITLEAKS_VERSION="8.30.1", GITHUB_SHA="a" * 40)
        result = subprocess.run(
            [
                sys.executable,
                str(Path(__file__).with_name("gitleaks-report.py")),
                "--input",
                str(raw),
                "--output",
                str(public),
                "--summary",
                str(summary),
            ],
            env=env,
            capture_output=True,
        )
        return result, public, summary

    def test_findings_omit_values_matches_and_author_details(self):
        """Sprawdzam pomijanie wartości sekretów, fragmentów kodu i danych autorów w raporcie.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        fixture = {
            "RuleID": "fixture-rule",
            "File": "sample.txt",
            "StartLine": 2,
            "Secret": "fixture-only-value",
            "Match": "fixture-only-value",
            "Author": "Fixture author",
            "Email": "fixture@example.invalid",
            "UnexpectedField": "fixture-only-value",
        }
        result, public, summary = self.run_report(json.dumps([fixture]), "failure")
        self.assertEqual(result.returncode, 0)
        report = json.loads(public.read_text(encoding="utf-8"))
        self.assertEqual(report["status"], "findings")
        self.assertEqual(report["finding_count"], 1)
        self.assertEqual(
            report["findings"], [{"RuleID": "fixture-rule", "File": "sample.txt", "StartLine": 2}]
        )
        for value in ("fixture-only-value", "fixture@example.invalid", "Fixture author"):
            self.assertNotIn(
                value, public.read_text(encoding="utf-8") + summary.read_text(encoding="utf-8")
            )

    def test_successful_empty_report_is_passed(self):
        """Sprawdzam poprawne oznaczenie zakończonego skanu bez zgłoszeń.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        result, public, _ = self.run_report("[]", "success")
        self.assertEqual(result.returncode, 0)
        self.assertEqual(json.loads(public.read_text(encoding="utf-8"))["status"], "passed")

    def test_execution_failure_is_not_reported_as_clean(self):
        """Sprawdzam odróżnianie awarii skanera od wyniku bez zgłoszeń.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        for source, outcome in (
            (None, "failure"),
            ("[]", "failure"),
            ("broken", "failure"),
            ("{}", "success"),
            ("[]", "skipped"),
            ('[{"RuleID":"fixture"}]', "success"),
        ):
            with self.subTest(source=source, outcome=outcome):
                result, public, summary = self.run_report(source, outcome)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(public.exists())
                self.assertIn("incomplete", summary.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
