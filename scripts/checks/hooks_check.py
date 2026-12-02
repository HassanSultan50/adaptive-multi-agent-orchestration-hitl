#!/usr/bin/env python3
"""Hooks check: the guards are wired, present and still bite.

    python scripts/checks/hooks_check.py

1. .claude/settings.json is valid JSON and every hook it runs exists.
2. Every .claude/hooks/*.py is wired in settings.json (an unwired hook guards nothing).
3. Smoke payloads: each hook gets tool calls it must block and calls it must allow, in a
   throwaway state root, so this never touches the real state/.
Exit 0 when all hold; 1 with one line per problem otherwise.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
HOOKS = REPO / ".claude" / "hooks"

# (hook, payload, extra env, expected exit code, what it proves)
SMOKE = [
    ("no_questions_guard.py", {"tool_name": "AskUserQuestion", "tool_input": {}}, {"HITL_SCHEDULED_RUN": "1"}, 2,
     "an unattended run cannot ask"),
    ("no_questions_guard.py", {"tool_name": "AskUserQuestion", "tool_input": {}}, {}, 0,
     "an interactive session may ask"),
    ("protect_records.py", {"tool_name": "Write", "tool_input": {"file_path": "state/approvals/x.json", "content": "{}"}},
     {}, 2, "an agent cannot write an approval"),
    ("protect_records.py", {"tool_name": "Edit", "tool_input": {"file_path": "state/reviews/x.json"}}, {}, 2,
     "an agent cannot edit a review record"),
    ("protect_records.py", {"tool_name": "Write", "tool_input": {"file_path": "work/x/artifact.md", "content": "hi"}},
     {}, 0, "work items stay writable"),
    ("protect_records.py", {"tool_name": "Bash", "tool_input": {"command": "echo {} > state/approvals/x.json"}}, {}, 2,
     "no shell redirect into an approval"),
    ("protect_records.py", {"tool_name": "Bash", "tool_input": {"command": "cat state/gate-log.jsonl"}}, {}, 0,
     "reading the gate log is fine"),
    ("approval_gate.py", {"tool_name": "Bash", "tool_input": {"command": "python scripts/publish_demo.py work/x/artifact.md"}},
     {}, 2, "an unapproved item is not published"),
    ("approval_gate.py", {"tool_name": "Bash", "tool_input": {"command": "python scripts/publish_demo.py"}}, {}, 2,
     "an action must name its item"),
    ("approval_gate.py", {"tool_name": "Bash", "tool_input": {"command": "ls work"}}, {}, 0,
     "ordinary commands pass"),
    ("approval_gate.py", {"tool_name": "mcp__files__upload_file", "tool_input": {"path": "report.txt"}}, {}, 2,
     "an MCP upload needs an approved item"),
    ("session_start.py", {"hook_event_name": "SessionStart", "source": "startup"}, {}, 0,
     "the session start hook never blocks"),
]


def wired(settings: dict) -> set:
    names = set()
    for groups in settings.get("hooks", {}).values():
        for group in groups:
            for hook in group.get("hooks", []):
                names.update(re.findall(r"\.claude/hooks/([\w-]+\.py)", hook.get("command", "")))
    return names


def run_hook(name: str, payload: dict, extra_env: dict, root: str) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if k not in ("HITL_SCHEDULED_RUN", "CLAUDE_PROJECT_DIR")}
    env.update(HITL_ROOT=root, **extra_env)
    return subprocess.run([sys.executable, str(HOOKS / name)], input=json.dumps(payload), text=True,
                          capture_output=True, env=env, cwd=root, timeout=30)


def check() -> list:
    try:
        settings = json.loads((REPO / ".claude" / "settings.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        return [f".claude/settings.json cannot be read: {e}"]
    names = wired(settings)
    problems = [f"settings.json runs .claude/hooks/{n}, which does not exist" for n in sorted(names) if not (HOOKS / n).exists()]
    problems += [f".claude/hooks/{f.name} is not wired in settings.json" for f in sorted(HOOKS.glob("*.py")) if f.name not in names]
    with tempfile.TemporaryDirectory() as root:
        for name, payload, extra_env, expected, why in SMOKE:
            if not (HOOKS / name).exists():
                continue
            r = run_hook(name, payload, extra_env, root)
            if r.returncode != expected:
                problems.append(f"{name}: expected exit {expected} ({why}), got {r.returncode}: {(r.stderr or r.stdout).strip()[:200]}")
    return problems


def main() -> int:
    problems = check()
    if problems:
        print("\n".join(f"- {p}" for p in problems))
        return 1
    print(f"hooks: wired, present, {len(SMOKE)} smoke payloads behave")
    return 0


if __name__ == "__main__":
    sys.exit(main())
