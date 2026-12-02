#!/usr/bin/env python3
"""PreToolUse hook (Bash, and MCP tools whose name says upload, send or publish): an outward
action runs only on a work item a human approved and nobody changed since (Rules 2 and 9).

A Bash command is an outward action when it matches a pattern in hitl.config.json "actions";
an MCP tool that .claude/settings.json routes here always is. The action must name files of
exactly one work item (work/<id>/...), and the gate check must pass for those files.

Exit 0 allows the call; exit 2 blocks it and stderr tells the agent why.
"""
import json
import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO))
os.environ.setdefault("HITL_ROOT", os.environ.get("CLAUDE_PROJECT_DIR") or str(REPO))


def block(reason: str) -> int:
    print(reason, file=sys.stderr)
    return 2


def main() -> int:
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return 0
    tool, tool_input = data.get("tool_name", ""), data.get("tool_input") or {}
    try:
        from hitl import config, gate
        cfg = config.load_config(config.resolve_root())
    except Exception as e:  # fail closed: no outward action gets past a broken gate
        return block(f"BLOCKED: the approval gate could not load ({e}); fix hitl/ before any outward action (Rule 2).")

    if tool == "Bash":
        text = tool_input.get("command", "")
        action = next((a for a in cfg["actions"] if re.search(a["pattern"], text)), None)
        if action is None:
            return 0
        name = action["name"]
    else:
        text, name = json.dumps(tool_input, ensure_ascii=False), tool

    work = re.escape(cfg["work_dir"].strip("/"))
    ref = re.compile(r"(?<![\w.-])" + work + r"/([a-z0-9][a-z0-9-]*)/([^\s\"'`,;|&<>()\[\]{}\\]*)")
    refs: dict = {}
    for m in ref.finditer(text):
        refs.setdefault(m.group(1), set())
        if m.group(2):
            refs[m.group(1)].add(m.group(2))
    if not refs:
        return block(f"BLOCKED: {name} is an outward action; name the approved item's files "
                     f"({cfg['work_dir']}/<id>/...) so the gate can check them (Rules 2 and 9).")
    if len(refs) > 1:
        return block(f"BLOCKED: {name} names {len(refs)} items ({', '.join(sorted(refs))}); "
                     "act on one approved item at a time (Rule 9).")
    item_id, files = next(iter(refs.items()))
    ok, msg = gate.check(item_id, sorted(files))
    if not ok:
        return block(f"BLOCKED: {msg}. Approval is the human's; do not look for a way around the gate (Rules 2 and 3).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
