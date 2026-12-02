# Architecture

Two parts share one idea. The **core** (`hitl/`, `.claude/`, `scripts/`) runs any recurring
agent workflow whose output must not leave the repository until a human approved it. The
**example** (`examples/ecommerce-playwright/`) applies the idea to end-to-end tests, where the
thing a human approves is what each test checks.

## Core

### Roles

| Role | Does | Never |
|---|---|---|
| `pipeline` skill (orchestrator) | reads the queue, launches agents, writes the packet | builds, approves, acts outward |
| `builder` agent | writes one work item into `work/<id>/` from its brief and `facts/facts.md`, runs the validator | approves, acts outward, invents facts |
| `reviewer` agent | grades one validated item cold against the rubric, two rounds at most | edits the work, approves |
| `executor` agent | acts on one approved item after `hitl.gate check` | acts on anything unapproved |
| human | answers questions, approves exact files, accepts or declines proposed rules | |

### The life of a work item

```mermaid
stateDiagram-v2
  [*] --> new
  new --> building
  building --> built
  built --> validated: validator pass
  built --> revise: validator fail
  validated --> reviewed: reviewer verdict
  reviewed --> ready: pass (packet)
  reviewed --> revise: revise
  revise --> building
  reviewed --> needs_human: third round refused
  ready --> approved: the human, through the gate only
  approved --> done: executor, after the hash check
  approved --> revise: approval revoked
```

Side exits: `skipped`, `withdrawn`, `failed`. `hitl/queue.py` whitelists every transition, and
only `hitl/gate.py` can set `approved`.

### An approval, step by step

```mermaid
sequenceDiagram
  participant V as validate.py
  participant R as reviewer agent
  participant H as human
  participant G as gate.py
  participant E as executor / hook
  V->>V: hash every file, record pass in state/reviews/<id>.json
  R->>R: verdict on the same hashes (review.py refuses otherwise)
  H->>G: approve <id> at a terminal, or own words in chat (approve-from-chat)
  G->>G: readiness: validator pass and reviewer pass on the current hashes
  G->>G: write state/approvals/<id>.json (SHA-256 per file), append state/gate-log.jsonl
  E->>G: check <id> before any outward action
  G-->>E: OK only if approved by a human and every byte unchanged
```

### Enforcement map

| When | What runs | Blocks |
|---|---|---|
| Every session start | `.claude/hooks/session_start.py` | nothing; prints the mode and what waits |
| Before `AskUserQuestion` | `no_questions_guard.py` | questions in unattended runs (Rule 6) |
| Before `Write`, `Edit`, `Bash` | `protect_records.py` | agent writes to approvals, reviews and the gate log (Rule 11) |
| Before `Bash` and upload, send or publish tools | `approval_gate.py` | an outward action on an unapproved or changed item (Rules 2, 9) |
| Approving | `hitl/gate.py` | no terminal and no chat words, a scheduled run, a stale review (Rules 3, 4, 7) |
| Reviewing | `hitl/review.py` | a verdict without a validator pass on the same hashes, a third round (Rules 4, 5) |
| Any time, and in CI | `scripts/run_all_checks.py` | a rule without enforcement, an unwired hook, inconsistent state, a leak (Rules 8, 10, 11, 12) |

### State

Everything a run needs to resume lives in `state/` (ignored by git), written atomically through
`hitl/safe_json.py`. See `state/README.md` for each file. A run stopped by a crash or a usage
limit leaves every item at its stage; the next run continues from there.

### Unattended runs

`scripts/schedule/run.sh` takes a lock, exports `HITL_SCHEDULED_RUN=1`, runs
`claude -p "/pipeline run"`, and builds the packet afterwards as a safety net. Under that
variable the gate refuses approvals and the no-questions hook turns questions into lines in
`state/needs-human.md`. `state/paused` stops all runs.

## Example: approval of what a test checks

```mermaid
flowchart LR
  PL["Planner agent<br/>specs/*.md"] -->|human approves the plan| GEN["Generator agent<br/>tests/*.spec.ts"]
  GEN --> LINT["Lint<br/>hitl/lint.mjs"] --> TR["test-reviewer agent<br/>hitl/reviews.json"]
  TR -->|human approves| AP[("hitl/approvals.json<br/>per-test meaning, hashes")]
  AP --> CI["CI: hitl check, lint, tests, packet"]
  HE["Healer agent"] -->|locators, waits: allowed| T["tests"]
  HE -.->|assertions, values, data, skips: blocked| GT[["guard-tests.mjs"]]
```

- `hitl/manifest.mjs` parses each test file with the TypeScript compiler and lists, per test,
  its meaning: assertions (matcher, `.not`, expected value), data steps (typed text, chosen
  options, opened URLs, helper calls with arguments), mocks and annotations. Locators are left
  out, so healing a locator never needs approval, while any change to the meaning does.
- `hitl/approvals.json` stores, per file, the approved meaning of each test, plus the SHA-256 of
  every plan, test data file and screenshot baseline, and the history of approvals (who, how,
  the words when entered from chat).
- `.claude/hooks/guard-tests.mjs` compares a proposed write (from `Write`, `Edit`, `MultiEdit`
  or Playwright's `generator_write_test`) with the approved meaning and blocks any change to an
  approved test; it also guards plans, test data, baselines and the records.
  `.claude/hooks/guard-commands.mjs` blocks `--update-snapshots` and shell writes to the records,
  baselines, test data and configuration.
- The gate protects itself: its code (`hitl/*.mjs`), hooks, settings and the test-reviewer agent
  are approved as whole files, so an agent cannot switch the gate off by editing it.
- `npm run hitl -- check` fails CI on anything unapproved, whoever changed it. The review packet
  (`hitl/packet.mjs`) puts failures, skips with reasons, pending approvals, healed tests, lint
  findings and the agents' findings on one page next to the HTML report.

The example's rules, with their reasons and enforcement, are in
`examples/ecommerce-playwright/RULES.md`.
