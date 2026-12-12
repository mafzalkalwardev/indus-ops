#!/usr/bin/env bash
# The upgrade and rollback copies must not write or delete through a directory symlink.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${ROOT}/deploy/place-nofollow.py"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

mkdir -p "${work}/outside/nested" "${work}/src/indus-ops/src" "${work}/src/shared" "${work}/dest/indus-ops/src" "${work}/dest/indus-ops/data"
printf 'CANARY\n' > "${work}/outside/canary"
printf 'OLD\n' > "${work}/outside/nested/old.txt"
printf 'live-data\n' > "${work}/dest/indus-ops/data/approvals.sqlite"
printf 'new-code\n' > "${work}/src/indus-ops/src/app.js"
printf 'new-lock\n' > "${work}/src/shared/llm.sqlite"
printf 'old-code\n' > "${work}/dest/indus-ops/src/app.js"
ln -s "${work}/outside" "${work}/dest/indus-ops/src/escape"
ln -s "${work}/outside/canary" "${work}/dest/leak"
ln -s "${work}/outside" "${work}/dest/shared"

python3 "${PY}" --merge upgrade "${work}/src" "${work}/dest"

[[ "$(cat "${work}/outside/canary")" == "CANARY" ]]
[[ "$(cat "${work}/outside/nested/old.txt")" == "OLD" ]]
[[ ! -e "${work}/outside/app.js" ]]
[[ ! -e "${work}/dest/indus-ops/src/escape" ]]
[[ ! -e "${work}/dest/leak" ]]
[[ ! -e "${work}/outside/llm.sqlite" ]]
[[ ! -e "${work}/outside/app.js" ]]
[[ -L "${work}/dest/shared" ]]
[[ "$(cat "${work}/dest/indus-ops/src/app.js")" == "new-code" ]]
[[ "$(cat "${work}/dest/indus-ops/data/approvals.sqlite")" == "live-data" ]]
[[ ! -f "${work}/dest/shared/llm.sqlite" || -L "${work}/dest/shared" ]]

# A workspace directory that is itself a symlink is replaced, not entered.
rm -rf "${work}/dest/pkg" "${work}/src/pkg"
mkdir -p "${work}/src/pkg"
printf 'placed\n' > "${work}/src/pkg/hello.txt"
ln -s "${work}/outside" "${work}/dest/pkg"
python3 "${PY}" --merge upgrade "${work}/src" "${work}/dest"
[[ "$(stat -c '%F' "${work}/dest/pkg")" == "directory" ]]
[[ "$(cat "${work}/dest/pkg/hello.txt")" == "placed" ]]
[[ "$(cat "${work}/outside/canary")" == "CANARY" ]]
[[ "$(cat "${work}/outside/nested/old.txt")" == "OLD" ]]

# Restore uses the same placement and still keeps excluded data.
printf 'restored\n' > "${work}/src/indus-ops/src/app.js"
ln -s "${work}/outside" "${work}/dest/indus-ops/src"
python3 "${PY}" --merge restore "${work}/src" "${work}/dest"
[[ "$(stat -c '%F' "${work}/dest/indus-ops/src")" == "directory" ]]
[[ "$(cat "${work}/dest/indus-ops/src/app.js")" == "restored" ]]
[[ "$(cat "${work}/outside/canary")" == "CANARY" ]]
[[ "$(cat "${work}/dest/indus-ops/data/approvals.sqlite")" == "live-data" ]]

# A bot directory missing from the snapshot must not take live data with it.
rm -rf "${work}/src/indus-ops" "${work}/dest/indus-ops"
mkdir -p "${work}/dest/indus-ops/data" "${work}/dest/indus-ops/src" "${work}/src/other"
printf 'live-data\n' > "${work}/dest/indus-ops/data/approvals.sqlite"
printf 'stale\n' > "${work}/dest/indus-ops/src/old.js"
printf 'kept\n' > "${work}/src/other/file.txt"
python3 "${PY}" --merge restore "${work}/src" "${work}/dest"
[[ "$(cat "${work}/dest/indus-ops/data/approvals.sqlite")" == "live-data" ]]
[[ ! -e "${work}/dest/indus-ops/src/old.js" ]]

# Snapshot databases under indus-*/data must not replace or appear as live data.
rm -rf "${work}/src/indus-ops" "${work}/dest/gone"
mkdir -p "${work}/src/indus-ops/data" "${work}/src/indus-ops/src" "${work}/dest/indus-ops/data"
printf 'SNAPSHOT\n' > "${work}/src/indus-ops/data/approvals.sqlite"
printf 'code\n' > "${work}/src/indus-ops/src/app.js"
printf 'live-data\n' > "${work}/dest/indus-ops/data/approvals.sqlite"
python3 "${PY}" --merge restore "${work}/src" "${work}/dest"
[[ "$(cat "${work}/dest/indus-ops/data/approvals.sqlite")" == "live-data" ]]
[[ "$(cat "${work}/dest/indus-ops/src/app.js")" == "code" ]]
mkdir -p "${work}/src-only/indus-ops/data"
printf 'SNAPSHOT\n' > "${work}/src-only/indus-ops/data/approvals.sqlite"
mkdir -p "${work}/dest-empty"
python3 "${PY}" --merge restore "${work}/src-only" "${work}/dest-empty"
[[ ! -e "${work}/dest-empty/indus-ops/data/approvals.sqlite" ]]

echo "upgrade and restore left the symlink targets unchanged."
