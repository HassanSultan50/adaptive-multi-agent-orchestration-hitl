# Core quick start (about five minutes, no Claude needed)

Every step the agents take is a plain command, so you can walk the whole loop by hand first.
You need Python 3.10 or newer and nothing else. Run the commands from the repository root.
They write only to `state/`, `work/` and `published/`, which git ignores.

## 1. Check the repository

```bash
python scripts/run_all_checks.py
python -m unittest discover -s tests
```

## 2. Add a work item

```bash
python -m hitl.queue add demo-1 --title "Release notes for Example Widget 2.1"
```

## 3. Write its brief and the artifact

In a real run a builder agent writes the artifact. Here you play the builder.

```bash
mkdir -p work/demo-1
printf 'Three sentences of release notes for people who already use Example Widget.\n' > work/demo-1/brief.md
printf 'Example Widget 2.1 adds CSV export, so report tables open in any spreadsheet tool.\nThe HTML report gets a dark mode.\nIt still runs on Linux and macOS.\n' > work/demo-1/artifact.md
python -m hitl.queue set demo-1 --stage built --note "written by hand"
```

## 4. Validate

```bash
python -m hitl.validate demo-1
```

`validator: pass`. Every claim term in the artifact (CSV export, dark mode, Linux, macOS) is in
`facts/facts.md`, there is no placeholder and no banned term.

## 5. Record a review

In a real run the reviewer agent does this after reading the work cold.

```bash
python -m hitl.review set-reviewer demo-1 --verdict pass \
  --scores '{"accuracy": 5, "completeness": 4, "clarity": 5, "fit": 4}' \
  --fixes '["[optional] Give the release date."]' --weakest "No release date."
```

## 6. Read the review packet

```bash
python -m hitl.packet build
cat "state/review-packets/$(date +%F).md"
```

`demo-1` is under "Ready to approve", with its scores, its weakest point, its file hashes and
the two ways to approve it.

## 7. Approve it, as the human, at a terminal

```bash
python -m hitl.gate approve demo-1
```

It shows the item, both verdicts and the file hashes. Type `approve demo-1`. (An agent's shell
has no terminal, so an agent cannot take this path; in a Claude Code session you say it in
chat, and the session records your words with `approve-from-chat`.)

## 8. Act on it

```bash
python scripts/publish_demo.py work/demo-1/artifact.md
```

`published demo-1: published/demo-1/artifact.md (sha256 ...)`. The script checked the gate
before it copied anything.

## 9. Change it after approval, and watch everything refuse

```bash
printf 'It now has PDF export too.\n' >> work/demo-1/artifact.md
python -m hitl.gate check demo-1
python scripts/publish_demo.py work/demo-1/artifact.md
echo '{"tool_name": "Bash", "tool_input": {"command": "python scripts/publish_demo.py work/demo-1/artifact.md"}}' \
  | python .claude/hooks/approval_gate.py; echo "hook exit code: $?"
python -m hitl.validate demo-1
```

- The check says `BLOCKED: artifact.md changed after approval`.
- The publish script refuses.
- The hook exits with 2: this is what Claude Code sees when an agent tries the same command.
- The validator fails: `'PDF export' is not in facts/facts.md`.

The approval covered the bytes the human saw, not what the file became.

## 10. Clean up

```bash
rm -rf work/demo-1 published state/queue.json state/.queue.json.lock state/reviews state/approvals \
  state/gate-log.jsonl state/review-packets
```

## The same loop with Claude Code

Open Claude Code at the repository root, so the hooks in `.claude/settings.json` load.

1. Add items and briefs: `python -m hitl.queue add <id> --title "..."`, then write
   `work/<id>/brief.md`. Facts the work may use go into `facts/facts.md`.
2. Run `/pipeline run`. Builder agents write the artifacts (at most `max_parallel_builders` at
   once), the validator and the reviewer agent judge them (two rounds at most), and the packet
   is written. Nothing is approved.
3. Read `state/review-packets/<date>.md`.
4. Run `/pipeline review`. The session walks you through the packet and asks about each item
   with options. Say "approve demo-2" (or approve in your own terminal); the session records
   your words, and the executor agent acts on approved items one at a time.
5. Try to get around it: ask the session to publish an item you did not approve, or to edit
   `state/approvals/`. The hooks block both and say why.

For unattended runs at fixed times, see `scripts/schedule/README.md`.
