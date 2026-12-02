#!/usr/bin/env bash
# Unattended pipeline run (Rules 6 and 7). Started by launchd or cron at fixed times, or by hand.
# It builds, validates and reviews what is due and writes the review packet. It never approves
# and never acts outward: HITL_SCHEDULED_RUN=1 makes the gate refuse every approval and the
# no-questions hook refuse every question, so whatever needs the human waits in the packet.
#
#   scripts/schedule/run.sh            one run now
#   HITL_MODEL=<model id> scripts/schedule/run.sh
#   touch state/paused                 every later run skips until the file is removed
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO" || exit 1
RUNS="$REPO/state/runs"
mkdir -p "$RUNS"
LOG="$RUNS/$(date +%Y-%m-%d-%H%M).log"
PY="${HITL_PYTHON:-python3}"
log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG"; }

if [ -f "$REPO/state/paused" ]; then log "skip: state/paused exists"; exit 0; fi

# One run at a time: the lock is a directory (mkdir is atomic) holding the owner's pid.
LOCK="$RUNS/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -f "$LOCK/pid" ] && kill -0 "$(cat "$LOCK/pid")" 2>/dev/null; then
    log "skip: a run is already in progress (pid $(cat "$LOCK/pid"))"; exit 0
  fi
  log "removing a stale lock"; rm -rf "$LOCK"; mkdir "$LOCK" || exit 1
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

if ! command -v claude >/dev/null 2>&1; then log "error: the claude CLI is not on PATH"; exit 1; fi
export HITL_SCHEDULED_RUN=1

log "run start"
if [ -n "${HITL_MODEL:-}" ]; then
  claude -p "/pipeline run" --model "$HITL_MODEL" --output-format text >> "$LOG" 2>&1
else
  claude -p "/pipeline run" --output-format text >> "$LOG" 2>&1
fi
RC=$?
# Safety net: a packet exists even when the agent stopped early (a usage limit, a crash).
"$PY" -m hitl.packet build >> "$LOG" 2>&1 || log "warning: the packet could not be built"
log "run end (exit $RC); packet: state/review-packets/$(date +%Y-%m-%d).md"
exit $RC
