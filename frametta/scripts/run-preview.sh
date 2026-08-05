#!/bin/bash
# Frametta preview launcher.
#
# The Emergent preview URL is hard-wired to port 3000, which the built-in
# `expo` supervisor entry occupies for Mockup Studio. When Frametta is
# the active project, this script:
#   1. Stops the expo supervisor entry (so it stops autorestarting).
#   2. Waits for the port to be freed.
#   3. Execs `vite preview` on :3000, replacing this bash process so
#      supervisor's start/stop/log lifecycle tracks vite directly.
#
# To flip back to Mockup Studio:
#   sudo supervisorctl stop frametta && sudo supervisorctl start expo
set -euo pipefail

# Ask supervisor to stop expo idempotently. If it isn't running that's fine.
supervisorctl stop expo >/dev/null 2>&1 || true

# Wait up to ~10s for port 3000 to be freed.
for i in {1..20}; do
  if ! ss -ltn '( sport = :3000 )' | grep -q ':3000'; then
    break
  fi
  sleep 0.5
done

cd /app/frametta

# Make sure the web bundle exists (vite preview refuses to start without it).
if [ ! -f dist/index.html ]; then
  echo "[frametta-launcher] dist/ missing — running npm run build first"
  npm run build
fi

exec npx vite preview --port 3000 --host 0.0.0.0 --strictPort
