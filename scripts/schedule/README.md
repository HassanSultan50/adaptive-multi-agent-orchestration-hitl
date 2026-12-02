# Scheduled runs (Rules 6 and 7)

`run.sh` runs `claude -p "/pipeline run"` in this repository: it builds, validates and reviews
what is due and writes the review packet (`state/review-packets/<date>.md`). It never
approves and never acts outward. It exports `HITL_SCHEDULED_RUN=1`, so the gate refuses every
approval and the no-questions hook refuses every question; whatever needs the human waits in
the packet.

| File | Purpose |
|---|---|
| `run.sh` | skips while `state/paused` exists; holds a lock so runs never overlap (a stale lock from a dead run is removed); logs to `state/runs/<stamp>.log`; runs Claude headless (`HITL_MODEL` picks the model); builds the packet afterwards as a safety net |
| `com.example.hitl-run.plist.template` | macOS launchd job, weekdays at 07:30 and 13:30 local time |
| `crontab.example` | the same schedule for cron on Linux |

Nothing here is installed for you. Run `scripts/schedule/run.sh` by hand first and read its log.

## macOS (launchd)

From the repository root:

```bash
REPO="$(pwd)"; LOGDIR="$HOME/Library/Logs/hitl-run"; mkdir -p "$LOGDIR"
sed -e "s|__REPO__|$REPO|g" -e "s|__LOGDIR__|$LOGDIR|g" -e "s|__PATH__|$PATH|g" \
  scripts/schedule/com.example.hitl-run.plist.template > ~/Library/LaunchAgents/com.example.hitl-run.plist
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/com.example.hitl-run.plist
launchctl kickstart -k "gui/$(id -u)/com.example.hitl-run"   # one run now, to test it
```

Remove it with `launchctl bootout "gui/$(id -u)/com.example.hitl-run"` and delete the plist.

## Linux (cron)

See `crontab.example`.

## Things that bite

- **Protected folders on macOS.** A launchd job that runs `/bin/bash` has been seen to be
  denied every read under `~/Documents`, `~/Desktop` and `~/Downloads`, with no permission
  prompt; the run dies with "Operation not permitted". Keep the repository somewhere else (for
  example `~/code/`), or start the job through a small compiled program of your own: macOS asks
  once whether that program may read the folder, and the processes it starts inherit the
  answer. launchd opens `StandardOutPath` before the job starts, so keep that log outside those
  folders too (the install lines above use `~/Library/Logs`).
- **Headless permissions.** `claude -p` cannot answer permission prompts. It works within the
  project's permission rules (`.claude/settings.json`, plus a `settings.local.json` if you add
  one) and every hook still runs. When a run's log shows a denied tool, you decide whether to
  allow it; a run never widens its own permissions.
- **Usage limits.** A run that hits a usage limit stops. The next scheduled run continues from
  `state/queue.json`. Do not build a daemon that waits for the limit to reset.
- **Background agents.** A headless run may stop background agents shortly after the main
  agent's last turn; the pipeline skill waits for its agents before it writes the packet.
- **Pausing.** `touch state/paused` stops all scheduled runs; `rm state/paused` resumes them.
