#!/usr/bin/env bash
# --rollback-data must not write or delete through a destination symlink.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export SCRIPT_DIR="${ROOT}/deploy"
# shellcheck disable=SC1091
source <(sed -n '/^refuse_symlink_parent()/,/^}/p; /^replace_file()/,/^}/p; /^replace_tree()/,/^}/p' "${ROOT}/deploy/release-rc1.sh")

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/outside" "${work}/src/shared" "${work}/src/indus-ops/data" "${work}/dest"
printf 'SECRET\n' > "${work}/outside/secret"
printf 'KEEP\n' > "${work}/outside/keep"
printf 'NEW\n' > "${work}/src/.env"
printf 'lock\n' > "${work}/src/shared/llm.sqlite"
printf 'approval\n' > "${work}/src/indus-ops/data/approvals.sqlite"
ln -s "${work}/outside/secret" "${work}/dest/.env"
ln -s "${work}/outside" "${work}/dest/shared"
ln -s "${work}/outside" "${work}/dest/indus-ops"

replace_file "${work}/src/.env" "${work}/dest/.env"
[[ "$(cat "${work}/outside/secret")" == "SECRET" ]]
[[ "$(stat -c '%F' "${work}/dest/.env")" == "regular file" ]]
[[ "$(cat "${work}/dest/.env")" == "NEW" ]]

replace_tree "${work}/src/shared" "${work}/dest/shared"
[[ "$(cat "${work}/outside/keep")" == "KEEP" ]]
[[ "$(stat -c '%F' "${work}/dest/shared")" == "directory" ]]
[[ "$(cat "${work}/dest/shared/llm.sqlite")" == "lock" ]]

if replace_tree "${work}/src/indus-ops/data" "${work}/dest/indus-ops/data"; then
  echo "restore followed a symlinked bot directory" >&2
  exit 1
fi
[[ "$(cat "${work}/outside/keep")" == "KEEP" ]]
echo "rollback-data placement left the outside files unchanged."
