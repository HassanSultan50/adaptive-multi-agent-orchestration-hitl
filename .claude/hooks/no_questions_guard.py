#!/usr/bin/env python3
"""PreToolUse hook (AskUserQuestion): an unattended run never asks (Rule 6).

scripts/schedule/run.sh exports HITL_SCHEDULED_RUN=1. Nobody is there to answer, so a
question would only stall the run. The agent writes it to state/needs-human.md instead,
and the review packet carries it to the human. Interactive sessions ask freely.
Exit 0 allows; exit 2 blocks.
"""
import json
import os
import sys


def main() -> int:
    try:
        json.load(sys.stdin)
    except ValueError:
        pass
    if os.environ.get("HITL_SCHEDULED_RUN"):
        print("BLOCKED: this is an unattended run (HITL_SCHEDULED_RUN is set), so nobody can answer. "
              "Append the question to state/needs-human.md as one line: '- [ ] <date> <item id>: <question> "
              "(options: ...)', take the safe default or skip that item, and go on with the next one (Rule 6).",
              file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
