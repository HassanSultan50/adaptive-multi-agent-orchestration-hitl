"""The staged work queue.

Every work item is a row in state/queue.json with its stage, its history and its notes.
A stage changes only along TRANSITIONS, so an item cannot jump from new to done, and
`approved` is reached only through hitl.gate, the human's approval (Rule 3). A run that
stops halfway (a usage limit, a crash) leaves the queue consistent; the next run picks up
each item where it stood.

    python -m hitl.queue add <id> --title "..." [--note "..."]
    python -m hitl.queue set <id> --stage <stage> [--note "..."]
    python -m hitl.queue list [--stage <stage>]
    python -m hitl.queue show <id>
    python -m hitl.queue summary [--json]

Main line:  new -> building -> built -> validated -> reviewed -> ready -> approved -> done
Side exits: revise (back to building), needs_human, skipped, withdrawn, failed
"""
from __future__ import annotations

import argparse
import json
import re
import sys

from hitl import config
from hitl.safe_json import atomic_save, load, locked

STAGES = ("new", "building", "built", "validated", "reviewed", "ready", "approved", "done",
          "revise", "needs_human", "skipped", "withdrawn", "failed")

_EXITS = {"needs_human", "withdrawn"}
TRANSITIONS = {
    "new": {"building", "built", "skipped"} | _EXITS,
    "building": {"built", "failed"} | _EXITS,
    "built": {"building", "validated", "revise"} | _EXITS,
    "validated": {"building", "reviewed", "revise"} | _EXITS,
    "reviewed": {"building", "validated", "ready", "approved", "revise"} | _EXITS,
    "ready": {"building", "validated", "approved", "revise"} | _EXITS,
    "approved": {"done", "failed", "revise", "validated"} | _EXITS,
    "revise": {"building", "built"} | _EXITS,
    "needs_human": {"building", "built", "revise", "skipped", "withdrawn"},
    "failed": {"building", "done", "revise"} | _EXITS,
    "skipped": {"new", "withdrawn"},
    "done": set(),
    "withdrawn": set(),
}

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
EMPTY = {"version": 1, "items": {}}


class QueueError(Exception):
    """A refused queue operation; the message says why and what is allowed."""


def check_id(item_id: str) -> str:
    if not ID_RE.match(item_id or ""):
        raise QueueError(f"bad id {item_id!r}: use lowercase letters, digits and hyphens (at most 64)")
    return item_id


def _load(p) -> dict:
    q = load(p.queue, EMPTY)
    q.setdefault("items", {})
    return q


def get(item_id: str, root=None) -> dict | None:
    return _load(config.paths(root))["items"].get(item_id)


def items(root=None, stage: str | None = None) -> list:
    rows = _load(config.paths(root))["items"].values()
    return sorted((r for r in rows if stage is None or r["stage"] == stage), key=lambda r: r["id"])


def add(item_id: str, title: str, note: str | None = None, root=None) -> tuple:
    """(item, created). Adding an id that exists returns it unchanged."""
    check_id(item_id)
    if not (title or "").strip():
        raise QueueError("a title is needed")
    p = config.paths(root)
    with locked(p.queue):
        q = _load(p)
        if item_id in q["items"]:
            return q["items"][item_id], False
        ts = config.now()
        entry = {"stage": "new", "at": ts, **({"note": note} if note else {})}
        item = {"id": item_id, "title": title.strip(), "stage": "new", "created_at": ts, "updated_at": ts,
                "history": [entry], "notes": [f"{ts} {note}"] if note else []}
        q["items"][item_id] = item
        atomic_save(p.queue, q)
    return item, True


def move(item_id: str, stage: str, note: str | None = None, root=None, by_gate: bool = False) -> dict:
    """Move an item to `stage` along TRANSITIONS. Only hitl.gate passes by_gate=True."""
    if stage not in STAGES:
        raise QueueError(f"unknown stage {stage!r}; stages: {', '.join(STAGES)}")
    if stage == "approved" and not by_gate:
        raise QueueError("approval is the human's: use python -m hitl.gate (Rule 3)")
    p = config.paths(root)
    with locked(p.queue):
        q = _load(p)
        item = q["items"].get(item_id)
        if item is None:
            raise QueueError(f"no item {item_id!r} in the queue; add it first")
        current = item["stage"]
        if stage != current and stage not in TRANSITIONS[current]:
            allowed = ", ".join(sorted(TRANSITIONS[current])) or "nothing (final stage)"
            raise QueueError(f"{item_id}: {current} -> {stage} is not allowed; from {current}: {allowed}")
        ts = config.now()
        item["stage"], item["updated_at"] = stage, ts
        item["history"].append({"stage": stage, "at": ts, **({"note": note} if note else {})})
        if note:
            item.setdefault("notes", []).append(f"{ts} {note}")
        atomic_save(p.queue, q)
    return item


def move_if_queued(item_id: str, stage: str, note: str | None = None, root=None, by_gate: bool = False) -> str:
    """Move the item when it is in the queue; returns a line saying what happened."""
    try:
        if get(item_id, root) is None:
            return f"queue: {item_id} is not in the queue (nothing moved)"
        move(item_id, stage, note, root, by_gate)
        return f"queue: {item_id} -> {stage}"
    except QueueError as e:
        return f"queue: stage unchanged ({e})"


def summary(root=None) -> dict:
    counts: dict = {}
    for item in items(root):
        counts[item["stage"]] = counts.get(item["stage"], 0) + 1
    return {stage: counts[stage] for stage in STAGES if stage in counts}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m hitl.queue", description="The staged work queue.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add", help="add a work item")
    a.add_argument("id")
    a.add_argument("--title", required=True)
    a.add_argument("--note")
    s = sub.add_parser("set", help="move an item to another stage")
    s.add_argument("id")
    s.add_argument("--stage", required=True, choices=STAGES)
    s.add_argument("--note")
    ls = sub.add_parser("list", help="list items")
    ls.add_argument("--stage", choices=STAGES)
    sh = sub.add_parser("show", help="one item as JSON")
    sh.add_argument("id")
    sm = sub.add_parser("summary", help="counts by stage")
    sm.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    try:
        if args.cmd == "add":
            item, created = add(args.id, args.title, args.note)
            print(f"{'added' if created else 'exists'}: {item['id']} ({item['stage']}) {item['title']}")
        elif args.cmd == "set":
            item = move(args.id, args.stage, args.note)
            print(f"{item['id']} -> {item['stage']}")
        elif args.cmd == "list":
            rows = items(stage=args.stage)
            for r in rows:
                print(f"{r['stage']:<12} {r['id']:<28} {r['title']}")
            print(f"{len(rows)} item(s)")
        elif args.cmd == "show":
            item = get(args.id)
            if item is None:
                print(f"no item {args.id!r}")
                return 1
            print(json.dumps(item, indent=2, ensure_ascii=False))
        elif args.cmd == "summary":
            counts = summary()
            print(json.dumps(counts) if args.json else "\n".join(f"{k}: {v}" for k, v in counts.items()) or "queue is empty")
    except QueueError as e:
        print(f"REFUSED: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
