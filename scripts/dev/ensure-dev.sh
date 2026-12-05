#!/usr/bin/env bash
# Makes sure the ONE shared dev server is up on :3210. Safe to call from several terminals/agents:
# it does nothing when the server already answers, and uses a lock so only one process starts it.
set -euo pipefail
cd "$(dirname "$0")/../.."
URL="${APP_URL:-http://localhost:3210}"
if curl -s -o /dev/null -m 5 "$URL/login"; then echo "dev server already up at $URL"; exit 0; fi
exec 9>/tmp/portracker-dev.lock
if ! flock -n 9; then echo "another process is starting the dev server; waiting…"; fi
flock 9
if curl -s -o /dev/null -m 5 "$URL/login"; then echo "dev server up at $URL"; exit 0; fi
mkdir -p .shots
TMPDIR="${TMPDIR:-$PWD/.shots/tmp}" nohup npx next dev -p 3210 > .shots/dev-server.log 2>&1 9>&- &
for _ in $(seq 1 60); do
  if curl -s -o /dev/null -m 2 "$URL/login"; then echo "dev server started at $URL (log: .shots/dev-server.log)"; exit 0; fi
  sleep 1
done
echo "dev server did not come up — see .shots/dev-server.log" >&2; exit 1
