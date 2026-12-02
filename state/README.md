# state/

Runtime state of the core. Everything here except this README is created at run time and
ignored by git (see `.gitignore`). Every JSON file is written atomically through
`hitl/safe_json.py` (Rule 8).

| Path | Written by | What it holds |
|---|---|---|
| `queue.json` | `python -m hitl.queue`, and the other tools when a stage changes | every work item, its stage and history |
| `reviews/<id>.json` | `python -m hitl.validate`, `python -m hitl.review` | validator and reviewer verdicts with the file hashes they judged |
| `approvals/<id>.json` | `python -m hitl.gate` only | the human's approval: how it was given and the hashes approved |
| `gate-log.jsonl` | `python -m hitl.gate` only | every approval, refusal and revocation, append-only |
| `review-packets/<date>.md` | `python -m hitl.packet build` | the page the human reads |
| `needs-human.md` | agents, `python -m hitl.review` | open questions, one line each, for the packet |
| `incidents.jsonl` | `python -m hitl.incidents` | incidents and the rules they propose, append-only |
| `runs/<stamp>.log` | `scripts/schedule/run.sh` | the log of each unattended run |
| `paused` | the human (`touch state/paused`) | while it exists, scheduled runs skip |

`approvals/`, `reviews/` and `gate-log.jsonl` are protected: an agent cannot edit them
directly (`.claude/hooks/protect_records.py`, Rule 11).
