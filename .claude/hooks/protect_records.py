#!/usr/bin/env python3
"""PreToolUse hook (Write, Edit, MultiEdit, NotebookEdit, Bash): approval and review records
are written by the hitl command line tools only, never edited by an agent (Rule 11).

Protected: state/approvals/, state/reviews/ and state/gate-log.jsonl. A Write or Edit to them
is blocked. A Bash command that names one of them is blocked when it also writes: a redirect,
tee, sed -i, cp, mv, rm, touch, ln, dd, a git checkout or restore, or code passed to an
interpreter with -c or -e. Reading them stays allowed, and so do the hitl tools themselves
(python -m hitl.gate, hitl.review, hitl.validate), which are the only writers.

This is a guard against mistakes and shortcuts, not a sandbox: the gate's hash check, the
state check and the git history are the backstops. Exit 0 allows; exit 2 blocks.
"""
import json
import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
os.environ.setdefault("HITL_ROOT", os.environ.get("CLAUDE_PROJECT_DIR") or str(REPO))

MARKERS = ("state/approvals", "state/reviews", "gate-log.jsonl")
REDIRECT = re.compile(r"(?<![0-9&>])>{1,2}\|?\s*([^\s;|&<>]+)")
WRITERS = re.compile(
    r"(?:^|[\s;&|(`])(?:tee|cp|mv|rm|rmdir|truncate|touch|ln|dd|install|rsync|chmod|chown|unlink|shred)\b"
    r"|\bsed\s+(?:-[a-zA-Z]+\s+)*-[a-zA-Z]*i|\bperl\s+-[a-zA-Z]*i"
    r"|\b(?:python3?|node|ruby|perl|php|bash|sh|zsh)\s+(?:-[a-zA-Z]+\s+)*-[ce]\b"
    r"|\bgit\s+(?:checkout|restore|reset|stash|clean)\b")
HITL_CLI = re.compile(r"^\s*(?:[A-Z_]+=\S*\s+)*python3?\s+-m\s+hitl\.[a-z_]+\b")
WHY = ("Approval and review records are written only by the hitl tools (python -m hitl.gate, "
       "hitl.review, hitl.validate), so what the human approved stays what they approved (Rule 11).")


def is_protected(path_text: str, root: Path) -> bool:
    raw = path_text.strip("'\"")
    full = os.path.normpath(raw if os.path.isabs(raw) else os.path.join(root, raw))
    rel = os.path.relpath(full, root).replace(os.sep, "/").lower()
    if rel.startswith("../"):
        return False
    return rel in ("state/approvals", "state/reviews", "state/gate-log.jsonl") or rel.startswith(
        ("state/approvals/", "state/reviews/"))


def main() -> int:
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return 0
    tool, tool_input = data.get("tool_name", ""), data.get("tool_input") or {}
    root = Path(os.environ["HITL_ROOT"]).resolve()

    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        target = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
        if target and is_protected(target, root):
            print(f"BLOCKED: {target}. {WHY}", file=sys.stderr)
            return 2
        return 0

    if tool == "Bash":
        cmd = tool_input.get("command", "").replace("\\", "/")
        if not any(m in cmd.lower() for m in MARKERS):
            return 0
        targets = [m.group(1) for m in REDIRECT.finditer(cmd)]
        if any(is_protected(t, root) for t in targets):
            print(f"BLOCKED: the command redirects into a protected record. {WHY}", file=sys.stderr)
            return 2
        if WRITERS.search(cmd):
            print(f"BLOCKED: the command names a protected record and writes. {WHY} "
                  "Reading is fine (cat, less, jq without a redirect).", file=sys.stderr)
            return 2
        if HITL_CLI.match(cmd):
            return 0
        if any(t != "/dev/null" for t in targets):
            print("BLOCKED: a command that names a protected record may not also redirect output into a file. "
                  f"Read the record without a redirect. {WHY}", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
