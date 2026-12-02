#!/usr/bin/env python3
"""State check (Rules 8 and 11): the runtime state parses and hangs together.

    python scripts/checks/state_check.py [--root DIR]

Checks state/queue.json (ids, stages, history), every review record, every approval (a
human approved it, how, the words for a chat approval, the hashes) and the two append-only
logs. An approval with no matching entry in state/gate-log.jsonl was not made by the gate:
someone wrote it by hand. A fresh repository with no state passes.
Exit 0 when sound; 1 with one line per problem otherwise.
"""
import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from hitl import config, queue  # noqa: E402
from hitl.safe_json import StateFileError, load, read_jsonl  # noqa: E402


def check(root) -> list:
    p = config.paths(root)
    problems = []
    try:
        for key, item in load(p.queue, queue.EMPTY).get("items", {}).items():
            if item.get("id") != key:
                problems.append(f"queue: key {key} holds id {item.get('id')!r}")
            if item.get("stage") not in queue.STAGES:
                problems.append(f"queue: {key} has an unknown stage {item.get('stage')!r}")
            if not item.get("history"):
                problems.append(f"queue: {key} has no history")
    except StateFileError as e:
        problems.append(str(e))
    for f in sorted(p.reviews.glob("*.json")) if p.reviews.is_dir() else []:
        try:
            rec = load(f)
            for kind in ("validator", "reviewer"):
                block = rec.get(kind)
                if block and not isinstance(block.get("sha256"), dict):
                    problems.append(f"reviews/{f.name}: the {kind} block has no file hashes")
        except StateFileError as e:
            problems.append(str(e))
    try:
        log = read_jsonl(p.gate_log)
        read_jsonl(p.incidents)
    except StateFileError as e:
        problems.append(str(e))
        log = []
    logged = {(row.get("id"), row.get("confirmation")) for row in log if row.get("event") == "approved"}
    for f in sorted(p.approvals.glob("*.json")) if p.approvals.is_dir() else []:
        try:
            a = load(f)
        except StateFileError as e:
            problems.append(str(e))
            continue
        if a.get("status") != "approved":
            continue
        name = f"approvals/{f.name}"
        if a.get("approved_by") != "human":
            problems.append(f"{name}: approved_by is {a.get('approved_by')!r}, not human")
        if a.get("confirmation") not in ("tty", "chat"):
            problems.append(f"{name}: confirmation is {a.get('confirmation')!r}")
        if a.get("confirmation") == "chat" and not a.get("words"):
            problems.append(f"{name}: a chat approval without the human's words")
        if not a.get("sha256"):
            problems.append(f"{name}: no file hashes")
        if (a.get("id"), a.get("confirmation")) not in logged:
            problems.append(f"{name}: no matching approval in gate-log.jsonl (written outside the gate?)")
    return problems


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=os.environ.get("HITL_ROOT") or Path(__file__).resolve().parents[2])
    args = ap.parse_args(argv)
    problems = check(args.root)
    if problems:
        print("\n".join(f"- {x}" for x in problems))
        return 1
    print("state: parses and hangs together")
    return 0


if __name__ == "__main__":
    sys.exit(main())
