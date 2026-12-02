# The ten patterns

Each pattern below names the problem it solves, the mechanism, where it lives in this
repository, and how to adapt it. They work together: no single one makes agent work safe to
ship, and dropping one usually shows up as an incident within weeks.

## 1. Narrow agent roles

**Problem.** One agent that researches, writes, judges and acts grades its own work and takes
shortcuts to finish.
**Mechanism.** One job per agent, its tools limited to that job, and a written list of what it
never does. The builder cannot approve; the reviewer cannot edit; the executor acts only on
approved items. The orchestrator is a skill that coordinates and does no work itself.
**Where.** `.claude/agents/builder.md`, `reviewer.md`, `executor.md`;
`.claude/skills/pipeline/SKILL.md`.
**Adapt.** Add roles your domain needs (a researcher that writes briefs, a second reviewer with
another rubric), and give each one its own "never" list.

## 2. Gates enforced by hooks

**Problem.** An instruction in a prompt is advice. An agent deep in a long task, or stuck on a
failing step, skips it.
**Mechanism.** Claude Code runs PreToolUse hooks before every tool call. Exit code 2 blocks the
call, and the hook's message goes back to the agent, so the rule holds at the moment of action
whichever agent or prompt is running. A guard that cannot load fails closed.
**Where.** `.claude/hooks/`, wired in `.claude/settings.json`, listed in `.claude/HOOKS.md`.
**Adapt.** Write a hook for every rule whose breach is expensive. Give each hook smoke payloads
it must block and allow (`scripts/checks/hooks_check.py`).

## 3. Human approval bound to a content hash

**Problem.** "Approved" drifts. A draft is approved, then edited, and the edit rides on the
approval.
**Mechanism.** The approval records the SHA-256 of every file of the item. Every outward action
checks the hashes first, and one changed byte voids the approval. There are two ways to
approve: a typed phrase at a terminal (an agent's shell has none), or the human's own words in
a live conversation, which the session enters with `entered_by: agent` and which are logged.
**Where.** `hitl/gate.py`, `.claude/hooks/approval_gate.py`, `scripts/publish_demo.py`.
**Adapt.** List your outward actions (deploy, upload, send) in `hitl.config.json` → `actions`,
and route the MCP tools that upload, send or publish to the hook in `.claude/settings.json`.

## 4. Validator, then reviewer agent, then human

**Problem.** Reviewers, human or agent, spend attention on placeholders and typos, and a pass
given to one version of a file quietly covers the next.
**Mechanism.** A deterministic validator runs first: cheap and exact. The reviewer agent may
record a verdict only on files the validator passed, with the same hashes. The human sees only
what passed both. Review rounds are bounded (two), then a human decides.
**Where.** `hitl/validate.py`, `hitl/review.py`, `.claude/agents/reviewer.md`.
**Adapt.** Move every check that can be exact into the validator (placeholders, banned terms,
claim terms against the facts file, lengths, formats). Keep the reviewer's rubric short, scored
and strict.

## 5. Numbered rules, each with its reason and its enforcement

**Problem.** Rules scattered across prompts contradict each other, and nobody remembers why one
exists or whether anything enforces it.
**Mechanism.** One rulebook. Every rule has a stable number, a *Why:* and an *Enforced by:*
naming files that exist; retired numbers are never reused, and a check fails when a rule loses
its enforcement. This is also the adaptive loop: an incident is recorded with the rule that
would have stopped it, the packet proposes it, and the human accepts it by adding the rule with
its enforcement, or declines it.
**Where.** `RULEBOOK.md`, `scripts/checks/rulebook_check.py`, `hitl/incidents.py`.
**Adapt.** Start with few rules and add one per real incident, never one per worry.

## 6. Atomic state writes

**Problem.** Runs stop at awkward moments: usage limits, crashes, a closed laptop. A half-written
JSON file loses the queue silently.
**Mechanism.** Write to a temporary file in the same folder, flush it to disk, rename it over the
target. Hold a lock for each read-modify-write. A corrupt file raises an error and is never
replaced by a default.
**Where.** `hitl/safe_json.py`, `scripts/checks/state_check.py`.
**Adapt.** Route every state write through it; never `json.dump` straight into a state file.

## 7. A staged queue

**Problem.** Without explicit stages, a restarted run redoes finished work or skips a step.
**Mechanism.** Each work item has a stage and a history. Transitions are whitelisted, and
`approved` is reachable only through the gate. A run that stops leaves every item where it was,
and the next run continues from there.
**Where.** `hitl/queue.py`.
**Adapt.** Rename or add stages for your domain; keep `approved` reachable only through the gate.

## 8. A review packet

**Problem.** The human's attention is the scarcest resource in the system, and scattered
notifications get ignored.
**Mechanism.** One generated page per day: ready to approve (with the exact commands), revise,
needs a human, approved and done today, rule proposals, and a day report. `check` tells when the
page no longer matches the state.
**Where.** `hitl/packet.py`.
**Adapt.** Put in it what the human needs to decide in a minute per item: what it is, the
weakest point, what changes if they say no.

## 9. Scheduled runs that never approve

**Problem.** An unattended run that can approve is an unsupervised process.
**Mechanism.** The run script exports `HITL_SCHEDULED_RUN=1`. The gate refuses approvals and
round resets, the no-questions hook blocks questions (they go to `state/needs-human.md`), and
the packet is built afterwards as a safety net. A lock prevents overlapping runs, and
`state/paused` stops them all.
**Where.** `scripts/schedule/`, `.claude/hooks/no_questions_guard.py`.
**Adapt.** Pick run times that leave the human time to read the packet in between. No
limit-watchers: a run stopped by a usage limit ends, and the next one continues from the queue.

## 10. Structural checks

**Problem.** Guards rot. A hook gets unwired, a rule's enforcement file is renamed, a state file
is edited by hand, a secret slips into a commit.
**Mechanism.** One command verifies the rulebook, the hooks (wired, present, and still blocking
their smoke payloads), the state (including an approval with no gate-log entry), and leaks.
**Where.** `scripts/run_all_checks.py`, `scripts/checks/`.
**Adapt.** Run it before and after every change to rules, hooks, agents or `hitl/`, and in CI.
Before publishing a repository, run the leak scan with a private denylist kept outside it, and
with `--git-log`.

## Lessons from running a system like this

- **Bound the review rounds.** A first, cold review is the expensive one. Resuming the same
  reviewer for round 2, with its first reading still in context, costs a fraction of a fresh
  review. A third round rarely fixes what two could not; what is missing is usually a fact or
  a decision only the human has.
- **Optional fixes after a pass are not free.** They change the files, which voids the review.
  Let the human decide whether they are worth a second round.
- **Keep the number of parallel agents small.** A handful of heavy agents at once can empty a
  usage window long before the work is done.
- **Unattended runs drift toward asking.** Make "never ask" a hook, not a sentence in a prompt.
- **Every incident deserves a rule and an enforcement.** Lessons kept only in chat logs or in
  memory come back.
