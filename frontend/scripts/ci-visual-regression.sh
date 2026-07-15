#!/usr/bin/env bash
#
# CI Visual Regression Runner — Mockup Studio
# ────────────────────────────────────────────────────────────────
# Drop-in script for CI pipelines. Boots the FastAPI backend + the
# Metro dev server (if not already up), waits for both to be
# ready, then runs the pixel-differential visual regression sweep
# against the locked baselines under `test_reports/baselines/`.
#
# Exit code = number of failed templates (0 = clean, 1+ = drift).
# The build engine can gate the merge on `exit == 0`.
#
# Env:
#   E2E_PORT   — frontend port to wait on (default 3000)
#   API_PORT   — backend port to wait on (default 8001)
#   WAIT_SECS  — max seconds to wait for services (default 60)
#
# Usage:
#   ./scripts/ci-visual-regression.sh
set -euo pipefail

FRONTEND_PORT="${E2E_PORT:-3000}"
BACKEND_PORT="${API_PORT:-8001}"
WAIT_SECS="${WAIT_SECS:-60}"

wait_for() {
  local url="$1"
  local name="$2"
  local waited=0
  while [ $waited -lt "$WAIT_SECS" ]; do
    if curl -s -o /dev/null -w "%{http_code}" "$url" 2>/dev/null | grep -q -E "^(2|3)[0-9]{2}$"; then
      echo "  [ci-visual] ✓ $name reachable at $url"
      return 0
    fi
    sleep 1
    waited=$((waited + 1))
  done
  echo "  [ci-visual] ✗ Timed out waiting for $name at $url after ${WAIT_SECS}s"
  return 1
}

echo "── CI VISUAL REGRESSION ──────────────────────────────────"
echo "Frontend: http://localhost:$FRONTEND_PORT"
echo "Backend:  http://localhost:$BACKEND_PORT"

# Wait for services (assumes the CI orchestrator or supervisor
# has already booted them).
wait_for "http://localhost:$FRONTEND_PORT/" "frontend"
wait_for "http://localhost:$BACKEND_PORT/openapi.json" "backend"

# Guard: baselines must exist. If they don't, fail fast with a
# clear message. Baselines are captured with `yarn test:visual:baseline`
# and checked into the repo.
BASELINE_DIR="../test_reports/baselines/visual_sweep"
# Resolve from this script's location so path handling stays sane
# regardless of the working directory the CI runner invokes from.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASELINE_ABS="$SCRIPT_DIR/$BASELINE_DIR"
if [ ! -d "$BASELINE_ABS" ]; then
  echo "  [ci-visual] ✗ Baseline directory missing: $BASELINE_ABS"
  echo "     Run \`yarn test:visual:baseline\` locally + commit the PNGs before enabling CI gating."
  exit 250
fi
BASELINE_COUNT="$(ls "$BASELINE_ABS" | wc -l)"
echo "  [ci-visual] Baseline images: $BASELINE_COUNT"

# Run the sweep. The Python script emits the reports and returns
# the FAIL count as its exit status.
echo "  [ci-visual] Running snapshot sweep…"
python3 "$SCRIPT_DIR/visual_regression_sweep.py" --snapshot
STATUS=$?

if [ $STATUS -eq 0 ]; then
  echo "  [ci-visual] ✅ Visual regression clean (0 drift)"
else
  echo "  [ci-visual] ❌ $STATUS template(s) drifted beyond threshold"
  echo "     Inspect /app/test_reports/visual_sweep.md + /app/test_reports/diffs/visual_sweep/"
fi

exit $STATUS
