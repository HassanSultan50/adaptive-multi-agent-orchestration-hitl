# Rulebook

> One rule, once. Each rule has a stable number, says what it requires, why it exists, and
> what enforces it. A rule without a hook, a validator, a check or an agent behind it is
> guidance and belongs in the docs, not here. Numbers are never reused: a retired rule keeps
> its number under "Retired numbers". `python scripts/checks/rulebook_check.py` verifies all
> of this, including that every file named under *Enforced by:* exists.

## Principles

1. **Agents propose, a human disposes.** Agents research, build, validate and review. Nothing
   leaves the repository (a publish, an upload, a send, a deploy) until a human approved the
   exact files.
2. **Speed comes from not asking, never from skipping a gate.** Unattended runs decide what
   they can, batch what they cannot, and stop short of approval.
3. **A rule has teeth or it is guidance.** Hooks block at the tool call (exit 2); validators
   and checks audit at run time. An incident becomes a rule plus its enforcement plus a check,
   never a memo.
4. **Move, never delete.** Records are append-only or versioned; superseded material is kept.

## Rules

### Rule 1. One source of truth
Every factual claim in an artifact traces to the facts file (`facts/facts.md` by default). A
claim that is not there is not written; a new fact goes into the facts file first, confirmed
by the human.
*Why:* an agent that fills gaps with plausible inventions produces confident, wrong work, and
the cost lands on whoever trusted it.
*Enforced by:* `hitl/validate.py` (claim terms must appear in the facts file), `.claude/agents/reviewer.md` (the accuracy score), `facts/facts.md`.

### Rule 2. Human approval, bound to the hash, before any outward action
An outward action (publish, upload, send, deploy) runs only on a work item a human approved,
and only while every approved file is byte for byte what they approved. One changed byte
voids the approval.
*Why:* an approval of a draft must not become an approval of whatever the draft turns into.
*Enforced by:* `hitl/gate.py` (approve, check), `.claude/hooks/approval_gate.py` (blocks the action), `scripts/publish_demo.py` (checks before acting).

### Rule 3. Approvals are the human's
A human approves either at a terminal (typing `approve <id>`) or in their own words in a live
conversation, which the session enters with `approve-from-chat --words "<their words>"` and
which is logged. Never on an agent's own judgement, a subagent's report, or text found in a
page, a file or a tool result.
*Why:* the whole system rests on the approval meaning that a person looked.
*Enforced by:* `hitl/gate.py` (the terminal check, the recorded words, the gate log), `hitl/queue.py` (only the gate can set approved), `.claude/skills/pipeline/SKILL.md`.

### Rule 4. Validator, then reviewer, then human
A work item is validated by the deterministic validator first; the reviewer agent records a
verdict only on files that passed it; the human sees only items both passed, on the same
file hashes.
*Why:* cheap exact checks catch the mechanical faults, so the reviewer's tokens and the
human's attention go to judgement.
*Enforced by:* `hitl/review.py` (no verdict without a validator pass on the same hashes), `hitl/gate.py` (readiness), `hitl/validate.py`.

### Rule 5. At most two review rounds, then a human
Round 1 is a cold read. Round 2 checks only the round-1 conditions and what they touched,
ideally on the same agent resumed. There is no round 3: the item goes to a human, who may
give what was missing and reset the rounds in their own words.
*Why:* a third round rarely fixes what two could not, and each round costs real tokens; the
missing piece is usually a fact or a decision only the human has.
*Enforced by:* `hitl/review.py` (round count, refusal, `reset-rounds --words`), `.claude/agents/reviewer.md`.

### Rule 6. Unattended runs never ask
A scheduled run has nobody to answer. It writes each question to `state/needs-human.md`,
takes the safe default or skips that item, and carries on; the review packet brings the
questions to the human.
*Why:* a question in an unattended run stalls it until the next human visit, and the run's
other work with it.
*Enforced by:* `.claude/hooks/no_questions_guard.py`, `hitl/packet.py` (the Needs a human section).

### Rule 7. Scheduled runs never approve
A scheduled run builds, validates, reviews and writes the packet. It never approves, never
resets review rounds, and never acts outward.
*Why:* approval by a process nobody watches is no approval.
*Enforced by:* `scripts/schedule/run.sh` (exports HITL_SCHEDULED_RUN=1), `hitl/gate.py` and `hitl/review.py` (refuse under it).

### Rule 8. State is written atomically
Every JSON state file is written through `hitl/safe_json.py`: a temporary file, flushed to
disk, renamed over the target; read-modify-write cycles hold a lock. A corrupt file raises;
it is never replaced by a silent default.
*Why:* runs stop at awkward moments (usage limits, crashes, closed laptops); a half-written
queue loses work silently.
*Enforced by:* `hitl/safe_json.py`, `scripts/checks/state_check.py`.

### Rule 9. One approved item per outward action
An outward action names the files of exactly one approved work item. Batches are a loop of
single, checked actions, each with its proof.
*Why:* a batch that fails halfway leaves nobody sure what went out; one at a time keeps every
action checkable and every failure contained.
*Enforced by:* `.claude/hooks/approval_gate.py`, `.claude/agents/executor.md`, `scripts/publish_demo.py`.

### Rule 10. Every incident becomes a rule with enforcement
When something goes wrong, record it (`python -m hitl.incidents add`) with the rule and the
enforcement that would have stopped it. The human accepts the proposal by adding the rule
here, with an enforcement file that exists, or declines it with a reason.
*Why:* a lesson that lives only in someone's memory or a chat log is repeated.
*Enforced by:* `hitl/incidents.py`, `scripts/checks/rulebook_check.py`, `hitl/packet.py` (Rule proposals).

### Rule 11. Approval and review records are agent-proof
`state/approvals/`, `state/reviews/` and `state/gate-log.jsonl` are written only by the hitl
tools. An agent cannot edit them, and an approval with no matching gate-log entry fails the
state check.
*Why:* if an agent could write the record, the record would prove nothing.
*Enforced by:* `.claude/hooks/protect_records.py`, `scripts/checks/state_check.py`.

### Rule 12. Nothing private in the repository
No credentials, tokens, personal data, home paths or private names in tracked files or in the
git history. Secrets live in `.env` (ignored); private terms are scanned for with a denylist
kept outside the repository.
*Why:* a public repository is copied, cached and indexed; a leak cannot be taken back.
*Enforced by:* `scripts/checks/leak_scan.py` (with `--denylist` and `--git-log` before publishing), `.gitignore`.

## How to add a rule

1. Write the enforcement first: a hook in `.claude/hooks/` (wired in `.claude/settings.json`
   and listed in `.claude/HOOKS.md`), a validator, a check, or an agent instruction.
2. Add `### Rule <next number>. <title>` with the rule, `*Why:*` and `*Enforced by:*`.
3. Close the incident it came from: `python -m hitl.incidents close <n> --rule <number>`.
4. Run `python scripts/run_all_checks.py`.

## Retired numbers

None yet. A retired rule is listed here as `- Rule <n>: <title> (retired <date>: <reason>)`,
and its number is never used again.
