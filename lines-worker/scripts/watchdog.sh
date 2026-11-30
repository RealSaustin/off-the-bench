#!/bin/sh
# Restarts the real-lines poller if it stops, or if the log goes quiet for 90 seconds.
# Checks every 15 seconds. A living poller heartbeats at least every 15s, so this will not
# restart a healthy process. A frozen poll.ts is killed; start-poller.sh --loop brings it
# back in 2 seconds. Safe to run repeatedly. This box has no cron (crontab is not installed,
# no root to add it), so the watchdog and supervisor die on a box restart. Start both from
# an agent shell that has UNABATED_API_KEY, and from the morning otb-daily-data-refresh routine:
#   sh lines-worker/scripts/start-poller.sh
#   sh lines-worker/scripts/watchdog.sh
# Re-apply after a box reset: python3 audits/pollerhang-2026-11-28/apply.py
#   then python3 audits/pollerstall-2026-11-28/apply.py (per-sport cycle check, pause-aware)
# then pkill -f lines-worker/scripts/poll.ts
#      pkill -f "lines-worker/scripts/start-poller.sh --loop"
#      sh lines-worker/scripts/start-poller.sh
#      pkill -f "lines-worker/scripts/watchdog.sh --loop"
#      sh lines-worker/scripts/watchdog.sh
# Never write the Unabated key to a file.
cd /workspace/propedge || exit 1
if [ "$1" != "--loop" ]; then
  pgrep -f "lines-worker/scripts/watchdog.sh --loop" >/dev/null && { echo "watchdog already running"; exit 0; }
  nohup sh lines-worker/scripts/watchdog.sh --loop >> logs/lines-watchdog.log 2>&1 &
  echo "watchdog started pid $!"; exit 0
fi
echo "$(date -Is) watchdog loop start"
# Box pauses stop every process (this loop too). After a pause the wall clock jumps, so the first
# check would see a stale log and kill a poller that is about to resume on its own. Skip one round.
last=$(date +%s)
while true; do
  now=$(date +%s)
  gap=$(( now - last )); last=$now
  if [ "$gap" -gt 60 ]; then
    echo "$(date -Is) box was paused (${gap}s gap), skipping one check"
  elif pgrep -f "lines-worker/scripts/poll.ts" >/dev/null; then
    age=$(( now - $(stat -c %Y logs/lines-poller.log 2>/dev/null || echo 0) ))
    # Per-sport progress: poll.ts writes "<sport> <start epoch>" at cycle start and "idle <epoch>" at the end.
    set -- $(cat logs/lines-poller.cycle 2>/dev/null) x 0
    cyc=$(( now - ${2:-0} ))
    if [ "$age" -gt 90 ]; then
      echo "$(date -Is) poller frozen (no log for ${age}s), killing poller (supervisor will restart)"
      pkill -f "lines-worker/scripts/poll.ts"
    elif [ "$1" != "idle" ] && [ "$1" != "x" ] && [ "$cyc" -gt 120 ] && [ "$cyc" -lt 100000 ]; then
      echo "$(date -Is) $1 cycle running ${cyc}s (heartbeats alive), killing poller (supervisor will restart)"
      pkill -f "lines-worker/scripts/poll.ts"
    fi
  elif ! pgrep -f "lines-worker/scripts/start-poller.sh --loop" >/dev/null; then
    echo "$(date -Is) poller and supervisor down, starting"
    sh lines-worker/scripts/start-poller.sh
  fi
  sleep 15
done
