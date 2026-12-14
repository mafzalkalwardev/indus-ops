#!/usr/bin/env bash
# Read-only Git combination in a temporary directory. Requires the reviewed PR #23 object.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tree="$(git merge-tree --write-tree HEAD 4ed3fbff7aed152fbe082cbdf21176d500000c68)"
echo "Combined tree $tree"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
git archive "$tree" | tar -x -C "$work"
cd "$work"
grep -Fq 'serveAssessment(app, db, opts.id, env)' indus-bot-core/src/service.ts
grep -Fq 'guardAsyncRoutes(express.Router())' indus-bot-core/src/service.ts
npm ci --offline --no-audit --no-fund
# Generate one review artifact only in this disposable checkout.
node --import tsx --input-type=module <<'JS'
import { writeFileSync } from 'node:fs';
import { prepareReview, proposeImprovement } from './indus-ops/src/improvement.ts';
const { regression } = prepareReview(proposeImprovement('agency','clients',3));
writeFileSync(regression.path,regression.source,{flag:'wx'});
JS
node --import tsx --test indus-ops/test/review-clients.check.ts
npm test
npm run typecheck --workspaces --if-present
node_modules/.bin/tsc -p indus-ops
node_modules/.bin/tsc -p indus-commander-bot
node scripts/check-operations.mjs
node scripts/demo-assessment.mjs
npm prune --offline --omit=dev --no-audit --no-fund
node deploy/check-runtime.mjs .
python3 deploy/test-fleet.py .
