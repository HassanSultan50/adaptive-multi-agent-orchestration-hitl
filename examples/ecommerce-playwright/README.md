# E-commerce testing with Playwright, with a human in the loop

> **First time here?** Follow the step-by-step guide in the
> [repository README](../../README.md#getting-started-test-an-online-shop): installing
> everything, the first run, setting up Claude Code, and the exact prompts to plan, write, check,
> approve and heal tests. This page is the reference.

End-to-end tests for an online shop, written and maintained with AI agents, where a person
approves every test plan, every change to what a test checks, and every screenshot baseline.
Agents do the typing and the healing; a human owns the expectations.

It runs out of the box against **Demo Shop**, a small shop in `demo-shop/` built only for test
automation (no dependencies, no real orders, a sandbox payment page that accepts test card
numbers only). To point it at your own staging shop, read [ADAPTING.md](ADAPTING.md).

## Quick start

Node 20 or newer.

```bash
cd examples/ecommerce-playwright
npm ci
npx playwright install --with-deps
npx playwright test
```

The last command starts the demo shop and runs the suite in five projects: Chromium, Firefox,
WebKit, a Pixel 7 and an iPhone 15. Then:

```bash
npx playwright show-report   # the HTML report; failures keep a trace
npm run packet               # the review packet: what failed, what waits for you
npm run hitl                 # what waits for your approval
```

The visual tests are skipped until a human creates and approves screenshot baselines for your
platform (see "Screenshot baselines" below); the packet says so.

## What it covers

| Flow | Spec | What it checks |
|---|---|---|
| Search | `tests/search.spec.ts` | results, the empty state, sorting by price |
| Product page | `tests/product.spec.ts` | name, price, stock levels, reviews from a mocked third-party service, the fallback when it is down |
| Cart | `tests/cart.spec.ts` | add, change the quantity, remove, the stock limit, the add_to_cart analytics event (mocked) |
| Coupons | `tests/coupon.spec.ts` | percentage and free-shipping codes, expired and unknown codes, a minimum spend, removing a code |
| Checkout | `tests/checkout.spec.ts` | payment with test cards: success, decline, 3-D Secure pass and fail, a non-test number refused, express delivery, form validation |
| Account | `tests/auth.setup.ts`, `tests/account.spec.ts` | sign in once and reuse the session (`storageState`), order history, prefilled checkout, sign out, wrong password |
| Out of stock | `tests/out-of-stock.spec.ts` | disabled "Add to cart", the back-in-stock reminder, the badge in search |
| Accessibility | `tests/accessibility.spec.ts` | axe-core WCAG 2.1 A and AA on every key page |
| Visual | `tests/visual.spec.ts` | full-page screenshots with the dynamic parts masked |

All of it runs with traces, screenshots and video kept on failure, and with every request to
another host blocked unless the test mocks it (`tests/support/fixtures.ts`).

## Working with Claude Code

Open Claude Code in this folder, not the repository root, so its settings and hooks apply:

```bash
cd examples/ecommerce-playwright
npm run agents:init   # generates Playwright's planner, generator and healer agents
claude
```

The loop, with the exact prompts in the [repository README](../../README.md#step-6-your-first-session-plan-write-check-and-approve-tests):

1. The `playwright-test-planner` subagent writes a plan in `specs/`. You read it and approve it
   (`npm run hitl -- approve --only plan`, or in your own words in chat).
2. The `playwright-test-generator` subagent writes tests from the approved plan.
3. `npm run lint`, then the `test-reviewer` subagent (two rounds at most).
4. You read `npm run hitl -- diff` and approve.
5. When the shop's markup changes, the `playwright-test-healer` subagent fixes locators and
   waits. If it tries to change what a test checks, the hook blocks it and it writes its finding
   to `hitl/findings.md` for you instead.

`CLAUDE.md` holds the instructions every session gets; `RULES.md` holds the rules and what
enforces each one. Inside this repository, Claude Code also reads the root `CLAUDE.md` and sees
the core's agents; that is expected. Check with `/mcp` that the `playwright-test` server is
connected. If it is not (for example when the folder sits inside a larger repository), add it
from this folder: `claude mcp add playwright-test --scope project -- npx playwright run-test-mcp-server`.

## How the approval gate works

`hitl/manifest.mjs` reads every test file with the TypeScript compiler and lists, per test,
what it checks: each assertion with its matcher and expected value, the data it types or
passes to a helper, the URLs it opens, the mocks it installs, and any skip or fixme. Locators
are left out. `hitl/approvals.json` keeps the approved list for every file, the hash of every
plan, the test data, the configuration (`playwright.config.ts`, `hitl/config.json`) and every
baseline, and the history of approvals.

- **In Claude Code**, `.claude/hooks/guard-tests.mjs` runs before every write, edit and
  Playwright generator call. An edit that changes what an approved test checks is blocked and
  told why:

  ```
  BLOCKED by the approval gate: this edit changes what approved tests check, and only a human may approve that:
    - "Cart > adds a product to the cart": - expect: expect().toHaveText('€93.90')  + expect: expect().toHaveText('€99.00')
  Fix locators, waits or steps instead. If the shop really behaves differently now, or looks broken, ...
  ```

  `.claude/hooks/guard-commands.mjs` blocks the shell routes around the gate:
  `--update-snapshots`, and writing or restoring the approval records, the baselines, the test
  data, the configuration or the gate's own files.
- **The gate protects itself.** Its code (`hitl/*.mjs`), hooks, settings and reviewer agent are
  approved like the configuration, so an agent cannot switch the gate off by editing it.
- **In CI**, `npm run hitl -- check` fails the build when anything is unapproved, whoever
  changed it.
- **Approving** runs the lint, needs the reviewer's `pass` on the current content, shows you
  every change, and asks you to type `approve <n>`. From chat, Claude can enter your own words
  with `--from-chat`; the history records that an agent entered them.

What it does not do: it cannot stop a person with an editor (that is the point: you are the
approver), it cannot prove that words entered with `--from-chat` were really said (the history
is there for review), and the shell guard is a set of patterns, not a sandbox. The CI check is
the backstop for all three. The CI workflow file itself sits outside the gate: protect it, and
the main branch, with your repository's branch protection and required reviews.

## Screenshot baselines

Baselines differ by operating system and browser, so they are not shipped. On the machine and
platform where you want visual checks:

```bash
npm run baselines:update                      # in your own terminal; refused for agents and CI
npm run hitl -- approve --only baseline       # after you looked at every image
```

For CI, which runs on Linux, run the workflow with "Propose visual baselines" ticked, download
the images it uploads, look at them, commit them under `tests/__screenshots__/linux/`, and
approve them. Until then the visual tests are skipped with that reason.

## Layout

| Path | What |
|---|---|
| `demo-shop/` | the shop under test: `server.mjs`, `catalog.json`, `public/` |
| `specs/` | approved test plans |
| `tests/` | specs, the sign-in setup, the seed for Playwright's agents |
| `tests/support/` | fixtures (mocks, axe, network blocking), the `Shop` helper, test data |
| `hitl/` | the approval gate: manifest, state, CLI, lint, packet, baseline updater, config |
| `.claude/` | hooks, the test-reviewer agent; `npm run agents:init` adds Playwright's agents |
| `playwright.config.ts` | projects, reporters, traces, the target allowlist |
