#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
port=$(node --input-type=module -e "import {fixturePort} from './scripts/fixture-port.mjs'; console.log(await fixturePort())")
env -i PATH="$PATH" HOME="$work" DATA_DIR="$work" HOST=127.0.0.1 PORT="$port" \
  INDUS_SETUP_TOKEN=synthetic-hq INDUS_LLM_PROVIDER=mock INDUS_HOLD_JOBS=1 \
  node --import tsx indus-ops/src/index.ts &
hub=$!
trap 'kill "$hub" 2>/dev/null || true; wait "$hub" || true; rm -rf -- "$work"' EXIT
for i in {1..100}; do
  kill -0 "$hub"
  if curl --noproxy '*' -fs "http://127.0.0.1:$port/healthz" >/dev/null; then
    HQ_PORT="$port" HQ_SCREENSHOTS="${HQ_SCREENSHOTS:-$work/shots}" node scripts/check-headquarters.mjs
    exit
  fi
  sleep .1
done
exit 1
