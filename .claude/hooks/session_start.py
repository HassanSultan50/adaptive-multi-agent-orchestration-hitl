#!/usr/bin/env python3
"""SessionStart hook: tell the session what mode it is in and what waits for the human.

Prints a few lines that Claude Code adds to the session's context: the mode (interactive,
unattended, paused), the items ready for approval, the items that need a human, the open
rule proposals, and what to read first. It never changes anything. Exit 0 always.
"""
import os
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO))
os.environ.setdefault("HITL_ROOT", os.environ.get("CLAUDE_PROJECT_DIR") or str(REPO))


def main() -> int:
    try:
        sys.stdin.read()
    except OSError:
        pass
    try:
        from hitl import config, gate, incidents, queue
        p = config.paths()
    except Exception as e:  # never block a session start
        print(f"hitl: could not load the package ({e}); run python scripts/run_all_checks.py")
        return 0
    if p.paused.exists():
        mode = "paused (state/paused exists: scheduled runs skip until the human removes it)"
    elif config.scheduled_run():
        mode = "unattended (HITL_SCHEDULED_RUN is set: never ask, never approve; questions go to state/needs-human.md)"
    else:
        mode = "interactive (ask with options when a decision is the human's; approvals only in their own words)"
    print(f"hitl mode: {mode}")
    try:
        ready = [l for l in gate.pending() if l.startswith("ready to approve")]
        human = queue.items(stage="needs_human")
        proposals = incidents.open_incidents()
        print(f"Waiting for the human: {len(ready)} ready to approve, {len(human)} need a human, "
              f"{len(proposals)} rule proposal(s).")
    except Exception as e:
        print(f"hitl: the state could not be read ({e}); run python scripts/checks/state_check.py")
    print("Read first: CLAUDE.md, RULEBOOK.md, docs/patterns.md, and today's packet "
          f"state/review-packets/{date.today().isoformat()}.md (python -m hitl.packet build).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
