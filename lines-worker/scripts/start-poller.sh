#!/bin/sh
# Starts the real-lines poller supervisor if it is not already running. Safe to run repeatedly.
# The --loop supervisor restarts poll.ts in 2 seconds if it exits (hang kill, crash, or SIGTERM).
# Never write the Unabated key to a file; this script must run from a shell that already has it.
cd /workspace/propedge || exit 1
if [ "$1" != "--loop" ]; then
  pgrep -f "lines-worker/scripts/start-poller.sh --loop" >/dev/null && { echo "poller supervisor already running"; exit 0; }
  [ -n "$UNABATED_API_KEY" ] || { echo "UNABATED_API_KEY not set"; exit 1; }
  mkdir -p logs
  nohup sh lines-worker/scripts/start-poller.sh --loop >> logs/lines-poller.log 2>&1 &
  echo "poller supervisor started pid $!"
  exit 0
fi
while true; do
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) poller starting"
  ./node_modules/.bin/tsx lines-worker/scripts/poll.ts
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) poller exited $?, restarting in 2s"
  sleep 2
done
