#!/usr/bin/env python3
"""Structural checks: run before and after any change to rules, hooks or state handling.

    python scripts/run_all_checks.py

Runs each check in scripts/checks/ and prints PASS or FAIL with its output. Exit 0 only when
all pass. The unit tests are separate: python -m unittest discover -s tests
"""
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
CHECKS = [
    ("rulebook", "scripts/checks/rulebook_check.py"),
    ("hooks", "scripts/checks/hooks_check.py"),
    ("state", "scripts/checks/state_check.py"),
    ("leak scan", "scripts/checks/leak_scan.py"),
]


def main() -> int:
    failed = 0
    for name, script in CHECKS:
        r = subprocess.run([sys.executable, str(REPO / script)], cwd=REPO, capture_output=True, text=True)
        out = (r.stdout + r.stderr).strip()
        if r.returncode == 0:
            print(f"PASS  {name}: {out.splitlines()[-1] if out else ''}")
        else:
            failed += 1
            print(f"FAIL  {name}")
            print("\n".join(f"      {line}" for line in out.splitlines()))
    print(f"{len(CHECKS) - failed}/{len(CHECKS)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
