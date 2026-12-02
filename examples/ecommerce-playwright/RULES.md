# Rules for this suite

Each rule says what it requires, why, and what enforces it. A rule with no enforcement would
only be advice, so every rule here names the file that makes it hold.

**Rule 1. A plan comes first.** Every spec starts with `// spec: specs/<plan>.md`, naming a plan
a human approved. Tests are generated from approved plans only.
*Why:* the plan is the part a person can read and agree with; a test without one checks
whatever an agent guessed. *Enforced by:* `.claude/hooks/guard-tests.mjs` (blocks the write),
`hitl/lint.mjs` (spec-header), `hitl/cli.mjs check` in CI.

**Rule 2. What a test checks belongs to a human.** Assertions, matchers, `.not`, expected values,
the data a test types or selects, the URLs it opens, the mocks it installs, and any skip, fixme
or fail change only with a human's approval.
*Why:* Playwright's healer agent is told to fix "assertions and expected values" and to mark a
test `fixme` when it believes the app is broken. Either can turn a real shop bug into a pass.
*Enforced by:* `hitl/manifest.mjs` (reads what each test checks), `.claude/hooks/guard-tests.mjs`
(blocks the edit), `hitl/cli.mjs check` (fails CI on any unapproved change).

**Rule 3. Agents may heal locators, waits and steps.** When the markup changes, an agent may fix
how a test finds an element or waits for it, without asking.
*Why:* markup changes are routine, and blocking them would make people approve noise.
*Enforced by:* `hitl/manifest.mjs` (locators are not part of the meaning); the review packet
lists every such change under "Healed without changing what they check".

**Rule 4. Screenshot baselines belong to a human.** Only a human creates or updates a baseline,
looks at it, and approves it. Removing one also needs approval, since that switches a check off.
*Why:* regenerating a baseline is the quickest way to make a visual bug pass.
*Enforced by:* `.claude/hooks/guard-commands.mjs` (blocks `--update-snapshots` and file
operations on baselines), `.claude/hooks/guard-tests.mjs`, `hitl/update-baselines.mjs` (needs a
terminal, refused in CI), `hitl/cli.mjs check`.

**Rule 5. Test data and the suite's configuration are approved as whole files.**
`tests/support/test-data.ts`, `playwright.config.ts` and `hitl/config.json` change only with
approval.
*Why:* a changed price or code can make a wrong total look right, and one line of configuration
(`testIgnore`, `grepInvert`, a looser gate setting) can switch checks off without touching a test.
*Enforced by:* `.claude/hooks/guard-tests.mjs`, `.claude/hooks/guard-commands.mjs`,
`hitl/cli.mjs check`.

**Rule 6. Lint, then the reviewer agent, then a human.** A new or changed test file is approved
only after the lint passes and the test-reviewer agent recorded `pass` on its current content.
*Why:* the cheap deterministic check catches the mechanical problems, the reviewer catches the
judgement ones, and the human's time goes to the decision.
*Enforced by:* `hitl/lint.mjs`, `.claude/agents/test-reviewer.md`, `hitl/cli.mjs approve` (refuses
a missing, stale or revise verdict unless the human gives `--skip-review "<reason>"`).

**Rule 7. Two review rounds at most.** After two rounds on a file, the human decides.
*Why:* review loops cost time and tokens and rarely converge after round two.
*Enforced by:* `hitl/cli.mjs review` (refuses a third round).

**Rule 8. Approvals come from a human.** Typed at a terminal, or given in the human's own words
in chat and entered with `--from-chat "<their words>"`, which the record marks as entered by an
agent. Never in CI, never in a scheduled run, never on an agent's own judgement.
*Why:* an approval is only worth something if a person made it.
*Enforced by:* `hitl/cli.mjs approve` (terminal, CI and `HITL_SCHEDULED_RUN` checks), the hooks
(the records cannot be written directly), `hitl/approvals.json` history (every approval, how it
was given and the words, reviewable in git).

**Rule 9. No hard waits, no brittle selectors, web-first assertions.**
*Why:* these are the usual causes of flaky end-to-end tests.
*Enforced by:* `hitl/lint.mjs` (hard-wait, css-or-xpath, networkidle, not-web-first,
missing-await, force-action), the test-reviewer agent.

**Rule 10. No test reaches the internet.** Every request and WebSocket to a host other than the
shop under test is stopped unless the test mocks it, and service workers are blocked so their
requests pass the same routes.
*Why:* a third-party outage should never fail the suite, and tests should never send data to
real services. *Enforced by:* `tests/support/fixtures.ts` (the context fixture),
`playwright.config.ts` (`serviceWorkers: 'block'`), `hitl/lint.mjs` (external-url).

**Rule 11. Only shops you may test, only test money.** The suite runs only against hosts listed
in `allowedTargets` of `hitl/config.json`: a shop you own or have written permission to test,
never one where an order or a payment is real. Only the payment provider's test card numbers.
*Why:* load and junk orders on someone else's shop, or a real charge, are real harm.
*Enforced by:* `playwright.config.ts` (refuses an unlisted host), `hitl/lint.mjs`
(real-card-number), the demo shop's sandbox payment page (accepts test numbers only).

**Rule 12. A red test is a shop bug until someone shows otherwise.** An agent never skips,
deletes or weakens a failing test. It writes what it found to `hitl/findings.md`, and the
review packet shows it to the human.
*Why:* the suite exists to find the bugs that cost money.
*Enforced by:* `.claude/hooks/guard-tests.mjs` (skips and changed assertions are blocked),
`hitl/cli.mjs check`, `hitl/packet.mjs`.

**Rule 13. The gate protects itself.** The gate's own code (`hitl/*.mjs`), its hooks and settings
(`.claude/`), the test-reviewer agent and `package.json` are approved as whole files, like the
configuration (Rule 5).
*Why:* an agent with a file-edit tool could otherwise switch the gate off by editing the hook
that guards it. *Enforced by:* `.claude/hooks/guard-tests.mjs`, `.claude/hooks/guard-commands.mjs`
(both refuse edits to the listed files once approved), `hitl/cli.mjs check` in CI.
