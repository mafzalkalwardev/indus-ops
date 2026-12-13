#!/usr/bin/env bash
# Online bootstrap. Uses the lockfile already in the repo. Does not download models
# and does not write /opt/indus.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" == "--check" ]]; then
  echo "Bootstrap check only. npm ci was not run. Models were not downloaded."
  exit 0
fi
cd "${ROOT}"
npm ci
npm test -w @indus/engine
echo "Online bootstrap finished. Model weights were not downloaded. Production was not modified."
