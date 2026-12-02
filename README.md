# Adaptive Multi-Agent Orchestration with Human-in-the-Loop Governance

AI agents do the work; a human approves the exact result before anything leaves the repository.

This is a small reference implementation for Claude Code:
narrow agents, hooks that enforce the rules at the moment of action, approvals bound to file
hashes, a validator → reviewer → human pipeline, a rulebook in which every rule names what
enforces it, and scheduled runs that never approve anything. The core is plain Python with no
dependencies. A full example applies the same ideas to Playwright tests for an online shop:
agents write and heal the tests, and a person owns every expectation.

## Why

Agents are fast, tireless and confident, and that is the problem: when they are wrong they are
wrong at speed, and an instruction in a prompt is only advice to an agent deep in a long task.
This system makes "a person looked at exactly this" a fact the machine checks. Every outward
action is blocked unless a human approved the exact bytes; every rule has an enforcement
behind it; every incident becomes a new rule. Agents keep the speed, people keep the decisions.

## Architecture

```mermaid
flowchart LR
  subgraph run["/pipeline run (scheduled or interactive): never approves"]
    Q[("Staged queue<br/>state/queue.json")] --> B["Builder agents<br/>(a few at a time)"]
    B --> V["Validator<br/>deterministic"]
    V --> R["Reviewer agent<br/>two rounds at most"]
    R --> P["Review packet<br/>one page a day"]
  end
  P --> H{{"Human"}}
  H -- "approves the exact files:<br/>typed at a terminal, or own words in chat" --> A[("Approval record<br/>SHA-256 per file")]
  A --> E["Executor agent<br/>one item at a time"]
  E --> O["Outward action<br/>publish, upload, send, deploy"]
  K[["Hooks (PreToolUse)"]] -. "block unapproved or changed work" .-> E
  K -. "block writes to the records" .-> B
  I["Incidents"] --> RB["Rulebook<br/>rule, why, enforcement"]
  RB --> K
```

| Pattern | What it does | Where |
|---|---|---|
| Narrow agent roles | One job per agent, limited tools, a written "never" list | `.claude/agents/`, `.claude/skills/pipeline/` |
| Gates enforced by hooks | A PreToolUse hook exits 2 and the tool call does not happen | `.claude/hooks/`, `.claude/settings.json`, `.claude/HOOKS.md` |
| Human approval bound to a hash | One changed byte voids the approval | `hitl/gate.py`, `.claude/hooks/approval_gate.py` |
| Validator, then reviewer, then human | Exact checks first, judgement second, the decision last | `hitl/validate.py`, `hitl/review.py`, `.claude/agents/reviewer.md` |
| Numbered rules with reason and enforcement | A rule without teeth is guidance; a check enforces that | `RULEBOOK.md`, `scripts/checks/rulebook_check.py` |
| Adaptive loop | An incident proposes a rule; the human accepts it | `hitl/incidents.py`, the packet's rule proposals |
| Atomic state writes | Temp file, fsync, rename, lock | `hitl/safe_json.py` |
| A staged queue | A stopped run resumes where it was | `hitl/queue.py` |
| A review packet | Everything the human must decide, on one page | `hitl/packet.py` |
| Scheduled runs that never approve | `HITL_SCHEDULED_RUN=1` makes the gate refuse | `scripts/schedule/` |
| Structural checks | Rulebook, hooks, state and leaks in one command | `scripts/run_all_checks.py`, `scripts/checks/` |

[docs/patterns.md](docs/patterns.md) explains each pattern: the problem, the mechanism and how to
adapt it. [ARCHITECTURE.md](ARCHITECTURE.md) has the details.

## Quick start

### The core (Python 3.10 or newer, nothing to install)

Use `python3` wherever these docs say `python` if that is how Python 3 is called on your system
(the hooks already call `python3`).

```bash
python scripts/run_all_checks.py
python -m unittest discover -s tests
```

Then walk the whole loop by hand in five minutes, without Claude: add a work item, validate it,
record a review, approve it at your terminal, publish it, change one line and watch every gate
refuse. See [docs/core-quickstart.md](docs/core-quickstart.md). With Claude Code, open it at
the repository root and run `/pipeline run`, then `/pipeline review`.

### The e-commerce example (Node 20 or newer)

```bash
cd examples/ecommerce-playwright
npm ci
npx playwright install --with-deps
npx playwright test
```

This starts a small demo shop and runs the tests in Chromium, Firefox, WebKit and two mobile
viewports. See [examples/ecommerce-playwright/README.md](examples/ecommerce-playwright/README.md),
and [ADAPTING.md](examples/ecommerce-playwright/ADAPTING.md) to point it at your own staging shop.

## The e-commerce example

Playwright's own test agents (planner, generator and healer) write test plans and tests, and
fix them when the shop's markup changes. Left alone, a healer that "fixes" a failing test can
turn a real shop bug into a passing test. Here it cannot:

- a human approves each test plan, and generated tests must name an approved plan;
- the gate reads every test with the TypeScript compiler and lists what it checks (assertions,
  expected values, the data it types, the mocks it installs, any skip). An agent may change
  locators and waits; a change to what a test checks is blocked by a hook and fails CI until a
  human approves it;
- screenshot baselines and test data change only with a human's approval;
- a lint and a test-reviewer agent check every new test for hard waits, brittle selectors and
  weak assertions before a human sees it;
- the HTML report plus a short review packet tell the human what failed and what waits.

It covers search, the product page, the cart and quantities, coupons, checkout with test cards
(success, decline, 3-D Secure), sign-in with a saved session, and out-of-stock products, plus
axe-core accessibility checks, masked screenshots, mocked third-party services, traces on
failure and a GitHub Actions workflow.

## Layout

| Path | What |
|---|---|
| `hitl/` | the core library and its command-line tools (queue, validate, review, gate, packet, incidents) |
| `.claude/` | agents, the pipeline skill, hooks and their settings |
| `RULEBOOK.md` | the rules, each with why and what enforces it |
| `hitl.config.json`, `facts/facts.md` | settings, and the single source of truth agents may state |
| `scripts/` | structural checks, the leak scan, the scheduled run, the quick start's demo action |
| `tests/` | unit tests of the core |
| `docs/` | the patterns, and the quick start |
| `examples/ecommerce-playwright/` | the Playwright example, self-contained |
| `.github/workflows/` | CI for the core and for the example |

## Limits

- A hook is a guard at the tool call, not a sandbox. It catches the routes it knows; the
  structural checks and CI are the backstop.
- When a session enters a human's approval given in chat, the record says an agent entered
  it, with the words; nothing can prove from inside the repository that the words were said.
  Review the approval history like any other change.
- Built and tested with Claude Code's hooks (`PreToolUse`, `SessionStart`). The patterns carry
  over to other agent runtimes that can veto a tool call.

## License

MIT, see [LICENSE](LICENSE).
