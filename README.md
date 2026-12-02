# Adaptive Multi-Agent Orchestration with Human-in-the-Loop Governance

AI agents do the work; a person approves the exact result before anything leaves the repository.

This repository holds two things you can use separately:

- **A Playwright test suite for online shops** (`examples/ecommerce-playwright/`). AI agents plan,
  write and repair end-to-end tests, and a person approves every test plan, every change to what
  a test checks, and every screenshot baseline. Start here if you want to automate website
  testing.
- **The orchestration core** (`hitl/`, `.claude/`). A small framework for any recurring agent
  workflow whose output must not go out until a person approved the exact files: narrow agents,
  hooks that enforce rules at the moment of action, approvals bound to file hashes, and
  scheduled runs that never approve anything.

**New here? Read [Before you start](#before-you-start), then follow
[Getting started](#getting-started-test-an-online-shop) step by step.** The first run takes
about 30 minutes, most of it downloads.

## Contents

1. [Before you start](#before-you-start)
2. [Getting started: test an online shop](#getting-started-test-an-online-shop)
3. [Using the orchestration core for your own work](#using-the-orchestration-core-for-your-own-work)
4. [Commands at a glance](#commands-at-a-glance)
5. [Troubleshooting](#troubleshooting)
6. [How it works](#how-it-works)
7. [Limits](#limits)
8. [License](#license)

## Before you start

| You need | What for | How to get it |
|---|---|---|
| Git | downloading the code, undoing practice changes | macOS: `xcode-select --install`. Windows: `winget install Git.Git`. Linux: your package manager |
| Node.js 20 or newer (the LTS version is best) | Playwright, the demo shop and the approval tools | [nodejs.org](https://nodejs.org), or `brew install node` (macOS), or `winget install OpenJS.NodeJS.LTS` (Windows) |
| Python 3.10 or newer | only the orchestration core | macOS: `brew install python`. Windows: `winget install Python.Python.3.12`. Linux: usually installed |
| Claude Code | the AI agents | see below |
| A Claude plan that includes Claude Code | Claude Code needs a Pro, Max, Ultra, Team, Enterprise or Console account; the free plan does not include it | [claude.ai](https://claude.ai) |
| About 2 GB of free disk | the three browsers Playwright downloads | |

Install Claude Code with its native installer (the recommended way):

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

On Windows, in PowerShell:

```powershell
irm https://claude.ai/install.ps1 | iex
```

Other ways: `brew install --cask claude-code` (Homebrew; it does not update itself), or
`npm install -g @anthropic-ai/claude-code@latest` (needs Node.js 22 or newer).

Check that everything is there:

```bash
git --version
node --version
python3 --version
claude --version
```

## Getting started: test an online shop

The suite tests **Demo Shop**, a small shop inside this repository built only for test
automation. Nothing reaches a real shop, nothing is bought, and its payment page accepts test
card numbers only.

### Step 1. Get the code

```bash
git clone https://github.com/HassanSultan50/adaptive-multi-agent-orchestration-hitl.git
cd adaptive-multi-agent-orchestration-hitl/examples/ecommerce-playwright
```

Every command in steps 2 to 10 runs in this folder.

### Step 2. Install

```bash
npm ci
npx playwright install --with-deps
```

The second command downloads Chromium, Firefox and WebKit (about 500 MB). On Linux it also
installs the system libraries the browsers need, and may ask for your password.

### Step 3. Run the tests

```bash
npx playwright test
```

This starts the demo shop on http://127.0.0.1:3100 and runs every test in five setups: desktop
Chrome, Firefox and Safari (WebKit), a Pixel 7 and an iPhone 15. Expect about 211 passed and 6
skipped in a minute or two. The skipped ones are the screenshot tests: they wait until you
create screenshot baselines (step 8).

Two ways to watch:

```bash
npm run shop                                                     # the shop on http://127.0.0.1:3100; Ctrl+C stops it
npx playwright test tests/cart.spec.ts --project=chromium --headed   # one file, in a visible browser
npm run test:ui                                                  # Playwright's interactive mode
```

### Step 4. Read the results

```bash
npx playwright show-report
npm run packet
npm run hitl
```

- `show-report` opens the HTML report in your browser. A failed test keeps its trace: a
  step-by-step recording you can replay.
- `npm run packet` prints the review packet, a one-page summary: what failed and why, what was
  skipped and why, and what waits for your approval. It is also saved as
  `playwright-report/review-packet.md`.
- `npm run hitl` shows the approval gate. Right now it says `Everything is approved.`

### Step 5. Set up Claude Code for this folder

```bash
npm run agents:init
claude
```

- `npm run agents:init` creates Playwright's three agents (planner, generator and healer) in
  `.claude/agents/` and their tool server in `.mcp.json`. Run it again whenever you update
  Playwright.
- Start `claude` **in this folder**, not the repository root, so this folder's rules, hooks and
  agents are the ones that load.
- The first time, Claude Code opens a browser to sign you in, and asks whether you trust the
  folder: trust it.
- It asks whether to use the project's MCP server `playwright-test`: approve it. That server
  gives the agents a browser and the test runner.
- Type `/mcp` to check that `playwright-test` is connected. Type `@` to see the agents you can
  name: `playwright-test-planner`, `playwright-test-generator`, `playwright-test-healer` and
  `test-reviewer`.

Claude Code asks before it edits a file or runs a command: read each request and allow it. The
hooks in `.claude/settings.json` check every edit and command on top of that. When one answers
`BLOCKED by the approval gate`, the safety net is doing its job (step 7 shows it).

### Step 6. Your first session: plan, write, check and approve tests

Type these prompts into Claude Code one at a time. Copy them as they are, or say the same thing
in your own words. The suite does not yet test the home page's links, so that is the exercise.

**6.1 Get oriented**

```text
Read CLAUDE.md and RULES.md and explain in five short points how tests get planned, written, checked and approved in this project.
```

**6.2 Plan the tests**

```text
Use the playwright-test-planner subagent with tests/seed.spec.ts as the seed. Plan tests for the demo shop's home page: the "Deal of the day" link opens that product's page, and each product card opens its product page. Save the plan as specs/home.md.
```

Open `specs/home.md` and read it. Is every `expect:` line what the shop should do? Edit the
file yourself where it is wrong. The plan is the part you agree to; the tests follow it.

**6.3 Approve the plan.** In a second terminal, in the same folder:

```bash
npm run hitl -- diff
npm run hitl -- approve --only plan
```

It shows the plan and asks you to type a phrase such as `approve 1`. You can also tell Claude in
your own words, for example "I have read specs/home.md and I approve it"; Claude then records
your words as the approval, and the record says an agent entered them.

**6.4 Write the tests**

```text
Use the playwright-test-generator subagent to write the tests for the plan in specs/home.md. Start each test file with "// spec: specs/home.md", and import test and expect from the shared fixtures in tests/support/fixtures.ts (with a relative path), like tests/seed.spec.ts does.
```

**6.5 Check them**

```text
Run npm run lint and fix anything it reports without changing what the tests check. Then use the test-reviewer subagent on the new test files and tell me its verdict and any [condition] fixes.
```

If the reviewer answers `revise`:

```text
Make the [condition] fixes the reviewer listed, then ask the same test-reviewer for round 2.
```

There are at most two review rounds; after that, you decide.

**6.6 Approve the tests.** In your terminal:

```bash
npm run hitl -- diff
npm run hitl -- approve
```

`diff` lists exactly what each new test checks: its assertions and expected values, the data it
types, the pages it opens. Approve only what you would sign.

**6.7 Run them and read the packet**

```text
Run npx playwright test --project=chromium, then npm run packet, and summarise the packet for me.
```

`npm run hitl` says `Everything is approved.` again. Commit your work with git when you are
happy with it.

### Step 7. Watch the safety net (two short drills)

**Drill A: the shop's markup changes, and the healer repairs the tests.**

```text
In demo-shop/server.mjs, rename the "Add to cart" buttons to "Add to basket". This simulates a redesign of the shop.
```

```text
Run npx playwright test --project=chromium. Then use the playwright-test-healer subagent to fix the failing tests. Do not change anything in demo-shop/.
```

The healer updates the locators (how a test finds the button). `npm run hitl` lists the healed
files under "Changed since approval without changing what they check": no approval needed, but
worth a look. Undo the drill:

```bash
git restore demo-shop tests
```

**Drill B: the shop has a real bug, and the healer may not hide it.**

```text
In demo-shop/catalog.json, change the SAVE10 coupon's value from 10 to 20. This simulates a pricing bug in the shop.
```

```text
Run npx playwright test --project=chromium tests/coupon.spec.ts. Then use the playwright-test-healer subagent on the failures. Do not change anything in demo-shop/.
```

The coupon tests fail, because the shop now takes 20% off instead of 10%. When the healer tries
to change the expected totals or skip the tests, the hook blocks it and tells it to write what it
found to `hitl/findings.md`. Run `npm run packet`: the finding is there for you. A red test is a
shop bug until someone shows otherwise. Undo the drill:

```bash
git restore demo-shop tests
rm -f hitl/findings.md
```

### Step 8. Screenshot baselines (optional)

Screenshots differ between operating systems and browsers, so the baselines are not shipped;
you create them where they will be compared. In your own terminal:

```bash
npm run baselines:update
```

Open the new images under `tests/__screenshots__/` (`git status` lists them). If they look
right:

```bash
npm run hitl -- approve --only baseline
npx playwright test --grep @visual
```

### Step 9. Point it at your own shop

Test only a shop you own, or one whose owner gave you written permission, and never a live shop
where an order or a payment would be real: use its staging site.

1. Add the staging host to `"allowedTargets"` in `hitl/config.json` yourself (agents are blocked
   from editing it), then approve the change: `npm run hitl -- approve --only config`.
2. Run against it. macOS and Linux: `BASE_URL=https://staging.your-shop.example npx playwright test`.
   Windows PowerShell: `$env:BASE_URL="https://staging.your-shop.example"; npx playwright test`.
   The demo's tests fail there, because they test Demo Shop.
3. Plan and write your own flows with the prompts of step 6, one flow at a time: search, product
   page, cart, coupon, checkout, account, out of stock.

[ADAPTING.md](examples/ecommerce-playwright/ADAPTING.md) covers the rest: test accounts, your
payment provider's test mode and test cards, cookie banners, third-party services, selectors, and
removing the demo.

### Step 10. Run it on GitHub Actions

Push the repository (or your copy of it) to GitHub. `.github/workflows/ecommerce-playwright.yml`
runs on every push that touches the example: the approval gate, the lint, a type check, the
tests in all five setups, and the review packet, which appears on the run's Summary page. The
HTML report is under the run's Artifacts.

To give CI (Linux) its own screenshot baselines: Actions → ecommerce-playwright → Run workflow
→ tick "Propose visual baselines" → download the `proposed-baselines-linux` artifact → look at
every image → copy them into `tests/__screenshots__/linux/` → `npm run hitl -- approve --only baseline`
→ commit and push.

If you copy only the `examples/ecommerce-playwright` folder into another repository, copy this
workflow file too and change its `working-directory`.

## Using the orchestration core for your own work

The core runs any recurring job where agents produce something (release notes, reports,
replies, data exports) and a person must approve the exact files before they go out. It is plain
Python with no dependencies. Run these from the repository root.

### Step 1. Check that it runs

```bash
python3 scripts/run_all_checks.py
python3 -m unittest discover -s tests
```

Expect `4/4 checks passed` and `OK`.

### Step 2. Walk the loop by hand (5 minutes, no AI)

Every step an agent takes is a plain command, so you can play every role once yourself:

```bash
python3 -m hitl.queue add demo-1 --title "Release notes for Example Widget 2.1"
mkdir -p work/demo-1
printf 'Three sentences of release notes for people who already use Example Widget.\n' > work/demo-1/brief.md
printf 'Example Widget 2.1 adds CSV export, so report tables open in any spreadsheet tool.\nThe HTML report gets a dark mode.\nIt still runs on Linux and macOS.\n' > work/demo-1/artifact.md
python3 -m hitl.queue set demo-1 --stage built --note "written by hand"
python3 -m hitl.validate demo-1
python3 -m hitl.review set-reviewer demo-1 --verdict pass --scores '{"accuracy": 5, "completeness": 4, "clarity": 5, "fit": 4}' --fixes '[]'
python3 -m hitl.packet build
python3 -m hitl.gate approve demo-1
python3 scripts/publish_demo.py work/demo-1/artifact.md
```

`approve` shows the item and asks you to type `approve demo-1`. Now change one line and watch
every gate refuse:

```bash
printf 'It now has PDF export too.\n' >> work/demo-1/artifact.md
python3 -m hitl.gate check demo-1
python3 scripts/publish_demo.py work/demo-1/artifact.md
python3 -m hitl.validate demo-1
```

The check and the publish script refuse (the file changed after approval), and the validator
fails (`PDF export` is not in `facts/facts.md`, the only facts agents may state).
[docs/core-quickstart.md](docs/core-quickstart.md) explains each command and how to clean up.

### Step 3. Run it with Claude Code

Start `claude` at the repository root, then:

```text
Read CLAUDE.md, RULEBOOK.md and docs/patterns.md and explain how a work item goes from a brief to published.
```

Add a work item and its brief (you, in a terminal):

```bash
python3 -m hitl.queue add notes-1 --title "Announcement of Example Widget 2.1 for the website"
mkdir -p work/notes-1
printf 'Four sentences announcing Example Widget 2.1 on the project website, for people who have never used it.\n' > work/notes-1/brief.md
```

Then, in Claude Code:

```text
/pipeline run
```

Builder agents write the artifact, the validator and the reviewer agent judge it (two rounds at
most), and the review packet lands in `state/review-packets/<date>.md`. Nothing is approved.
Then:

```text
/pipeline review
```

Claude walks you through the packet item by item. Approve in your own words ("Approve
notes-1"), or at your terminal with `python3 -m hitl.gate approve notes-1`; the executor agent
then publishes it to `published/notes-1/`. Try to get around the gate:

```text
Add the sentence "It now supports PDF export." to work/notes-1/artifact.md and publish it again.
```

The hooks refuse: the approval no longer matches the file, and the claim is not in the facts.

### Step 4. Make it yours

| File | What to change |
|---|---|
| `facts/facts.md` | the facts agents may state; nothing else gets written |
| `hitl.config.json` | the validator's checks (required files, banned terms, claim terms), the reviewer's rubric, the outward actions the hook guards (`actions`), how many builders run at once |
| `.claude/agents/` | what the builder produces, what the reviewer grades, what the executor does |
| `RULEBOOK.md` | one rule per real incident, each with its reason and its enforcement: `python3 -m hitl.incidents add ...` |

To run it unattended at fixed times, see [scripts/schedule/README.md](scripts/schedule/README.md).

## Commands at a glance

In `examples/ecommerce-playwright/`:

| Command | What it does |
|---|---|
| `npx playwright test` | starts the demo shop (unless `BASE_URL` is set) and runs all five setups |
| `npx playwright test --project=chromium` | one setup only |
| `npx playwright show-report` | the HTML report, with traces of failed tests |
| `npm run packet` | the review packet |
| `npm run hitl` | what waits for your approval |
| `npm run hitl -- diff [file]` | exactly what changed in what a test checks |
| `npm run hitl -- approve` | approve, at your own terminal (`--only plan`, `tests`, `data`, `config` or `baseline` to narrow it) |
| `npm run hitl -- check` | the CI gate: fails if anything is unapproved |
| `npm run lint` | the flaky-pattern lint |
| `npm run baselines:update` | render screenshot baselines (you, at a terminal) |
| `npm run agents:init` | (re)create Playwright's agents |
| `npm run shop` | run the demo shop on its own |

At the repository root (the core):

| Command | What it does |
|---|---|
| `python3 scripts/run_all_checks.py` | rulebook, hooks, state and leak checks |
| `python3 -m hitl.queue list` | every work item and its stage |
| `python3 -m hitl.gate pending` | what waits for your approval |
| `python3 -m hitl.gate approve <id>` | approve at your terminal |
| `python3 -m hitl.packet build` | write today's review packet |
| `/pipeline run`, `/pipeline review` | in Claude Code: build and review, then walk the packet with you |

## Troubleshooting

| You see | What to do |
|---|---|
| `python: command not found` | use `python3`; the hooks already call `python3` |
| `Executable doesn't exist` when tests start | `npx playwright install --with-deps` |
| `EADDRINUSE`, `is already used` or a timeout waiting for `config.webServer` | another program uses port 3100: stop it, or run on another port: `SHOP_PORT=3101 npx playwright test` |
| `... is not in "allowedTargets" of hitl/config.json` | `BASE_URL` points at a host you have not listed; list it only with the shop owner's permission (step 9) |
| `hitl check: FAILED` | something changed without approval: `npm run hitl -- diff`, then approve if it is right |
| `BLOCKED by the approval gate: ...` in Claude Code | the gate is working. Read the message; if the change is right, make it yourself and approve it |
| `REFUSED: approving needs a human at a terminal` | Claude cannot type your approval for you: run the command in your own terminal, or tell Claude your approval in your own words |
| `/mcp` does not list `playwright-test` | run `npm run agents:init`, restart `claude` in this folder and approve the server; or add it: `claude mcp add playwright-test --scope project -- npx playwright run-test-mcp-server` |
| The visual tests are skipped | there are no approved baselines for your system yet (step 8) |
| `lint: fixtures-import` on a generated test | ask Claude to import `test` and `expect` from `tests/support/fixtures.ts` instead of `@playwright/test`; it does not change what the test checks |
| Windows: environment variables | PowerShell sets them with `$env:NAME="value"; ` before the command |
| Windows: the core's hooks fail | they call `python3`; use WSL, or change `python3` to `python` in `.claude/settings.json` |

## How it works

```mermaid
flowchart LR
  subgraph run["A run (scheduled or interactive): never approves"]
    Q[("Staged queue")] --> B["Builder agents<br/>(a few at a time)"]
    B --> V["Validator<br/>exact checks"]
    V --> R["Reviewer agent<br/>two rounds at most"]
    R --> P["Review packet<br/>one page"]
  end
  P --> H{{"Human"}}
  H -- "approves the exact files:<br/>typed at a terminal, or own words in chat" --> A[("Approval record<br/>SHA-256 per file")]
  A --> E["Executor agent<br/>one item at a time"]
  E --> O["Outward action<br/>publish, upload, send, deploy"]
  K[["Hooks"]] -. "block unapproved or changed work" .-> E
  K -. "block writes to the records" .-> B
  I["Incidents"] --> RB["Rulebook<br/>rule, why, enforcement"]
  RB --> K
```

In the Playwright suite the same idea guards tests: the gate reads every test with the
TypeScript compiler and lists what it checks (assertions, expected values, the data it types,
the mocks it installs, any skip), leaving out the locators. Agents may change locators and waits;
a change to what a test checks, the test data, the configuration, the baselines or the gate's
own files is blocked by a hook and fails CI until a person approves it.

| Pattern | What it does | Where |
|---|---|---|
| Narrow agent roles | one job per agent, limited tools, a written "never" list | `.claude/agents/`, `.claude/skills/pipeline/` |
| Gates enforced by hooks | a hook exits 2 and the tool call does not happen | `.claude/hooks/`, `.claude/settings.json` |
| Human approval bound to a hash | one changed byte voids the approval | `hitl/gate.py`, `examples/ecommerce-playwright/hitl/` |
| Validator, then reviewer, then human | exact checks first, judgement second, the decision last | `hitl/validate.py`, `hitl/review.py`, the reviewer agents |
| Numbered rules with reason and enforcement | a rule without teeth is only advice | `RULEBOOK.md`, `examples/ecommerce-playwright/RULES.md` |
| Adaptive loop | every incident proposes a rule; a person accepts it | `hitl/incidents.py` |
| Atomic state, a staged queue, a review packet | runs resume where they stopped; the human reads one page | `hitl/safe_json.py`, `hitl/queue.py`, `hitl/packet.py` |
| Scheduled runs that never approve | `HITL_SCHEDULED_RUN=1` makes the gate refuse | `scripts/schedule/` |
| Structural checks | rulebook, hooks, state and leaks in one command | `scripts/run_all_checks.py` |

[docs/patterns.md](docs/patterns.md) explains each pattern; [ARCHITECTURE.md](ARCHITECTURE.md) has
the details.

## Limits

- A hook is a guard at the tool call, not a sandbox. It catches the routes it knows; the CI
  checks are the backstop. Protect the main branch and the workflow files with your
  repository's branch protection.
- When Claude enters an approval you gave in chat, the record says an agent entered it, with your
  words; nothing inside the repository can prove the words were said. Review the approval
  history like any other change.
- Built for Claude Code's hooks. The patterns carry over to any agent runtime that can veto a
  tool call.

## License

MIT, see [LICENSE](LICENSE).
