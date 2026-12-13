#!/usr/bin/env bash
# Install a previously exported bundle onto a home directory. Verifies checksums.
# Does not download models and refuses /opt/indus and /etc.
set -euo pipefail
if [[ $# -ne 2 ]]; then
  echo "Usage: install-offline.sh BUNDLE DEST_HOME" >&2
  exit 2
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
node --import tsx "${ROOT}/indus-engine/scripts/import-bundle.mjs" "$1" "$2"
