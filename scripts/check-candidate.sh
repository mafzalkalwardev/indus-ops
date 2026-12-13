#!/usr/bin/env bash
# Local integration rehearsal. Does not check out, push, merge or update any ref.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=603189fe559a3e3605c25b2ef10a0679dfbec652
release=a1297fd17066c06932b82b02886c86692ff213b4
console=613fa683c82636c94d18f0590bbea47abed450b8
personality=af080d2d604ed19216799b0de4d1f7f8fe594294
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
git merge-base --is-ancestor "$base" HEAD
git archive HEAD | tar -x -C "$work"
for tip in "$release" "$console" "$personality"; do
  echo "Checking $tip"
  git diff --binary "$base...$tip" | (cd "$work" && git apply --check -)
  git diff --binary "$base...$tip" | (cd "$work" && git apply -)
done
cd "$work"
npm ci --no-audit --no-fund --prefer-offline
npm test
npm run typecheck --workspaces --if-present
node_modules/.bin/tsc -p indus-ops
node_modules/.bin/tsc -p indus-commander-bot
node scripts/check-operations.mjs
npm prune --omit=dev --no-audit --no-fund --offline
node deploy/check-runtime.mjs .
python3 deploy/test-fleet.py .
