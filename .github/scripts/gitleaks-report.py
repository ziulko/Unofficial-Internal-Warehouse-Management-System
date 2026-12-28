"""Publish finding locations without matches, secret values or author identities."""

import argparse
import json
import os
from pathlib import Path
import re


def main():
    """Wczytuję wynik skanera i tworzę raport bez sekretów oraz danych autorów; niepełny skan kończę błędem.

    Nie przyjmuję argumentów.

    Returns:
        brak wartości; wynik przekazuję przez wykonane operacje i komunikaty konsoli.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    args = parser.parse_args()
    outcome = os.environ.get("SCAN_OUTCOME", "")
    commit = os.environ.get("GITHUB_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40,64}", commit):
        commit = "unknown"
    version = os.environ.get("GITLEAKS_VERSION", "unknown")
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        version = "unknown"
    try:
        findings = json.loads(args.input.read_text(encoding="utf-8"))
        if not isinstance(findings, list) or not all(isinstance(item, dict) for item in findings):
            raise ValueError("Invalid report format")
        if outcome not in ("success", "failure"):
            raise ValueError("Scan did not complete")
        if outcome == "success" and findings:
            raise ValueError("Successful scan contains findings")
        # A scanner failure without findings is an execution error, not a clean scan.
        if outcome == "failure" and not findings:
            raise ValueError("Scanner execution failed")
    except (OSError, ValueError):
        with args.summary.open("a", encoding="utf-8") as stream:
            stream.write(
                "## Gitleaks\n\nScan unavailable or incomplete. No clean result was recorded.\n"
            )
        raise SystemExit(1)

    safe = []
    for item in findings:
        safe.append(
            {
                key: item[key]
                for key in ("RuleID", "File", "StartLine", "EndLine", "Commit")
                if key in item
            }
        )
    report = {
        "tool": "Gitleaks",
        "version": version,
        "commit": commit,
        "scope": "all fetched Git references",
        "status": "findings" if findings else "passed",
        "finding_count": len(safe),
        "findings": safe,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    with args.summary.open("a", encoding="utf-8") as stream:
        stream.write(
            f"## Gitleaks\n\nVersion: {version}\n\nCommit: `{commit}`\n\n"
            f"Scope: all fetched Git references\n\nFindings: {len(safe)}\n\n"
            f"Result: {report['status']}.\n\n"
            "The artifact contains finding locations only; secret values and author identities are omitted.\n"
        )


if __name__ == "__main__":
    main()
