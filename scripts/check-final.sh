#!/usr/bin/env bash
# Run from a clean non-root checkout with the reviewed dependency cache.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ $EUID != 0 && $(node -p 'process.versions.node.split(".")[0]') == 22 ]]
export npm_config_offline=true npm_config_audit=false npm_config_fund=false
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export DATA_DIR="$work/state" INDUS_HOLD_JOBS=1 PYTHONDONTWRITEBYTECODE=1
mkdir "$DATA_DIR" "$work/build"
git archive HEAD | tar -x -C "$work/build"
(
  cd "$work/build"
  npm ci
  npm test
  npm run typecheck --workspaces --if-present
  node_modules/.bin/tsc -p indus-ops
  node_modules/.bin/tsc -p indus-commander-bot
  python3 -B deploy/test-collector.py
  python3 -B indus-ops/live/test_live.py
  node scripts/check-operations.mjs
  node scripts/demo-assessment.mjs
  node scripts/evaluate-adaptive.mjs
  node indus-ops/live/check.mjs
  bash scripts/check-hq-isolated.sh
  python3 deploy/test-fleet.py . --browser
  bash deploy/test-backup.sh
  node --import tsx scripts/check-fleet-headquarters.mjs
  npm prune --omit=dev
  node deploy/check-runtime.mjs .
  mv indus-ops/src/headquarters.js "$work/held.js"
  if node deploy/check-runtime.mjs . 2>"$work/error"; then exit 1; fi
  grep -F 'Missing runtime asset: src/headquarters.js' "$work/error"
  mv "$work/held.js" indus-ops/src/headquarters.js
  python3 deploy/test-fleet.py . --soak-seconds 30
)
python3 deploy/test-placement.py
for t in upgrade-symlink rollback-data-symlink node-modules-symlink release-fixture archive-verify; do
  bash "deploy/test-$t.sh"
done
if [[ ${1:-} != --without-transaction ]]; then bash deploy/test-production-artifact.sh; fi
