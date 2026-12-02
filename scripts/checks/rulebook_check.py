#!/usr/bin/env python3
"""Rulebook check (Rule 10): every rule has a reason and teeth.

    python scripts/checks/rulebook_check.py [--root DIR]

Rules in RULEBOOK.md are headings '### Rule <n>. <title>'. Each rule's section carries a
'*Why:*' line and an '*Enforced by:*' line whose backticked paths all exist. Numbers are
unique, and a number listed under '## Retired numbers' as '- Rule <n>: ...' is never reused.
Exit 0 when the rulebook is sound; 1 with one line per problem otherwise.
"""
import argparse
import os
import re
import sys
from pathlib import Path

RULE = re.compile(r"^### Rule (\d+)\. (.+)$", re.M)
RETIRED = re.compile(r"^- Rule (\d+):", re.M)
TOKEN = re.compile(r"`([^`\s]+)`")
FILE_LIKE = re.compile(r"^\.|/|\.(py|md|json|jsonl|sh|ts|mjs|js|yml|yaml|toml|txt|template)$")


def check(root: Path) -> tuple:
    """(problems, number of rules)."""
    path = root / "RULEBOOK.md"
    if not path.exists():
        return ["RULEBOOK.md is missing"], 0
    text = path.read_text(encoding="utf-8")
    rules = list(RULE.finditer(text))
    problems = [] if rules else ["no rules found: expected headings like '### Rule 1. Title'"]
    numbers = [int(m.group(1)) for m in rules]
    problems += [f"Rule {n} is defined more than once" for n in sorted({n for n in numbers if numbers.count(n) > 1})]
    start = text.find("\n## Retired numbers")
    retired = {int(n) for n in RETIRED.findall(text[start:])} if start >= 0 else set()
    problems += [f"Rule {n} is retired and must not be reused" for n in sorted(retired & set(numbers))]
    for i, m in enumerate(rules):
        n = m.group(1)
        end = rules[i + 1].start() if i + 1 < len(rules) else len(text)
        next_part = text.find("\n## ", m.end())
        body = text[m.end():next_part if 0 <= next_part < end else end]
        if "*Why:*" not in body:
            problems.append(f"Rule {n} has no *Why:* line")
        enforced = re.search(r"\*Enforced by:\*(.*?)(?:\n\s*\n|\Z)", body, re.S)
        if not enforced:
            problems.append(f"Rule {n} has no *Enforced by:* line")
            continue
        files = [t for t in TOKEN.findall(enforced.group(1)) if FILE_LIKE.search(t)]
        if not files:
            problems.append(f"Rule {n} names no file under *Enforced by:* (a rule without enforcement is guidance)")
        problems += [f"Rule {n}: {t} does not exist" for t in files if not (root / t).exists()]
    return problems, len(rules)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=os.environ.get("HITL_ROOT") or Path(__file__).resolve().parents[2])
    args = ap.parse_args(argv)
    problems, count = check(Path(args.root))
    if problems:
        print("\n".join(f"- {p}" for p in problems))
        return 1
    print(f"rulebook: {count} rules, each with a reason and an enforcement file that exists")
    return 0


if __name__ == "__main__":
    sys.exit(main())
