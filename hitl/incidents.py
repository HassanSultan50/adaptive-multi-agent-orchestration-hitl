"""Incidents become rules (Rule 10): the adaptive loop.

When something goes wrong, record what happened, the impact, the cause, and the rule plus
the enforcement that would have stopped it. The review packet lists open proposals. The
human accepts one by adding the rule to RULEBOOK.md (with an *Enforced by:* file that
exists) and closing the incident with that rule number, or declines it with a reason.
The system changes its own rules only through that step.

    python -m hitl.incidents add --what "..." --impact "..." --cause "..."
        --proposed-rule "..." --enforcement "..."
    python -m hitl.incidents list [--open]
    python -m hitl.incidents close <n> --rule <number>
    python -m hitl.incidents close <n> --declined "<reason>"

state/incidents.jsonl is append-only: closing writes a new row, it never edits the old one.
"""
from __future__ import annotations

import argparse
import re
import sys

from hitl import config
from hitl.safe_json import append_jsonl, locked, read_jsonl

FIELDS = ("what", "impact", "cause", "proposed_rule", "enforcement")


class IncidentError(Exception):
    pass


def all_incidents(root=None) -> list:
    """Every incident with its current status, folded from the append-only log."""
    by_n: dict = {}
    for row in read_jsonl(config.paths(root).incidents):
        if row.get("event") == "opened":
            by_n[row["n"]] = {**row, "status": "open"}
        elif row.get("n") in by_n:
            by_n[row["n"]].update(status=row["event"], closed_at=row.get("at"),
                                  rule=row.get("rule"), reason=row.get("reason"))
    return [by_n[n] for n in sorted(by_n)]


def open_incidents(root=None) -> list:
    return [i for i in all_incidents(root) if i["status"] == "open"]


def add(root=None, **fields) -> int:
    missing = [f for f in FIELDS if not str(fields.get(f) or "").strip()]
    if missing:
        raise IncidentError("every field is needed: " + ", ".join(f"--{m.replace('_', '-')}" for m in missing))
    p = config.paths(root)
    with locked(p.incidents):
        n = max((i["n"] for i in all_incidents(root)), default=0) + 1
        append_jsonl(p.incidents, {"n": n, "event": "opened", "at": config.now(),
                                   **{f: str(fields[f]).strip() for f in FIELDS}})
    return n


def close(n: int, rule: int | None = None, declined: str | None = None, root=None) -> str:
    if (rule is None) == (declined is None):
        raise IncidentError("close needs exactly one of --rule <number> or --declined \"<reason>\"")
    p = config.paths(root)
    with locked(p.incidents):
        match = next((i for i in all_incidents(root) if i["n"] == n), None)
        if match is None:
            raise IncidentError(f"no incident #{n}")
        if match["status"] != "open":
            raise IncidentError(f"incident #{n} is already {match['status']}")
        if rule is not None:
            text = p.rulebook.read_text(encoding="utf-8") if p.rulebook.exists() else ""
            if not re.search(rf"^### Rule {rule}\. ", text, re.M):
                raise IncidentError(f"RULEBOOK.md has no '### Rule {rule}. ...' yet; add the rule and its enforcement first")
            append_jsonl(p.incidents, {"n": n, "event": "closed", "at": config.now(), "rule": rule})
            return f"incident #{n} closed by Rule {rule}"
        append_jsonl(p.incidents, {"n": n, "event": "declined", "at": config.now(), "reason": declined})
        return f"incident #{n} declined: {declined}"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m hitl.incidents", description="Incidents that become rules.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    for f in FIELDS:
        a.add_argument(f"--{f.replace('_', '-')}", dest=f, required=True)
    ls = sub.add_parser("list")
    ls.add_argument("--open", action="store_true")
    c = sub.add_parser("close")
    c.add_argument("n", type=int)
    c.add_argument("--rule", type=int)
    c.add_argument("--declined")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "add":
            n = add(**{f: getattr(args, f) for f in FIELDS})
            print(f"incident #{n} recorded; it appears under Rule proposals in the next review packet")
        elif args.cmd == "list":
            rows = open_incidents() if args.open else all_incidents()
            for i in rows:
                print(f"#{i['n']} [{i['status']}] {i['what']} -> {i['proposed_rule']}")
            print(f"{len(rows)} incident(s)")
        else:
            print(close(args.n, args.rule, args.declined))
    except IncidentError as e:
        print(f"REFUSED: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
