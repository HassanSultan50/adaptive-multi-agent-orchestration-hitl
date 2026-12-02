# Hooks

Wired in `.claude/settings.json`; each runs with `python` (3.10 or newer, standard library
only). A PreToolUse hook that exits 2 blocks the tool call, and its stderr tells the agent why
and what to do instead. `python scripts/checks/hooks_check.py` verifies that every hook is
wired, present and still blocks what it must.

| Hook | Event | Enforces | Rules |
|---|---|---|---|
| `session_start.py` | SessionStart (startup, resume, compact) | Prints the mode (interactive, unattended, paused), what waits for the human and what to read. Changes nothing, never blocks. | 3, 6 |
| `no_questions_guard.py` | PreToolUse `AskUserQuestion` | Blocks questions while HITL_SCHEDULED_RUN is set; the agent writes them to `state/needs-human.md` instead. | 6 |
| `protect_records.py` | PreToolUse `Write`, `Edit`, `MultiEdit`, `NotebookEdit`, `Bash` | Blocks agent writes to `state/approvals/`, `state/reviews/` and `state/gate-log.jsonl`, by tool or by shell (redirects, tee, sed -i, cp, mv, rm, interpreters with -c or -e). The hitl tools stay allowed. | 11 |
| `approval_gate.py` | PreToolUse `Bash`; MCP tools whose name says upload, send or publish | A Bash command matching an action pattern of `hitl.config.json`, or such an MCP call, must name files of exactly one work item, and that item must be approved by a human and unchanged since. Fails closed if the gate cannot load. | 2, 9 |

## Adding a hook

1. Write `.claude/hooks/<name>.py`: JSON on stdin (`tool_name`, `tool_input`), exit 0 to allow,
   exit 2 with a reason on stderr to block.
2. Wire it in `.claude/settings.json` under the right event and matcher.
3. Add smoke payloads to `scripts/checks/hooks_check.py` (one it must block, one it must
   allow) and tests to `tests/test_hooks.py`.
4. Add a row here, and name the hook under *Enforced by:* of the rule it serves in
   `RULEBOOK.md`.
5. Run `python scripts/run_all_checks.py`.

## When a hook blocks you

Read the message: it names the rule and the way forward. Fix the cause; never weaken or
bypass the hook. If the hook is wrong, that is an incident:
`python -m hitl.incidents add ...`, and the human decides.
