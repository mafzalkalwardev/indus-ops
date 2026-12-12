#!/usr/bin/env bash
# A node_modules symlink must be replaced, not used as the copy destination.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
grep -F -q 'mv -T' "${ROOT}/deploy/release-rc1.sh"
# shellcheck disable=SC1091
source <(sed -n '/^copy_node_modules()/,/^}/p' "${ROOT}/deploy/release-rc1.sh")

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/outside" "${work}/stage/node_modules/pkg" "${work}/stage/indus-bot-core/node_modules/pkg" "${work}/dest/indus-bot-core"
printf 'keep\n' > "${work}/outside/keep"
printf 'root-pkg\n' > "${work}/stage/node_modules/pkg/file"
printf 'nested-pkg\n' > "${work}/stage/indus-bot-core/node_modules/pkg/file"
ln -s "${work}/outside" "${work}/dest/node_modules"
ln -s "${work}/outside" "${work}/dest/indus-bot-core/node_modules"

# mv -T must fail while the symlink is still there, and must not write through it.
mkdir -p "${work}/fresh"
printf 'fresh\n' > "${work}/fresh/marker"
if mv -T "${work}/fresh" "${work}/dest/node_modules" 2>/dev/null; then
  echo "mv -T overwrote a symlink unexpectedly." >&2
  exit 1
fi
[[ "$(cat "${work}/outside/keep")" == "keep" ]]
[[ ! -e "${work}/outside/marker" ]]

copy_node_modules "${work}/stage" "${work}/dest"
[[ "$(cat "${work}/outside/keep")" == "keep" ]]
[[ ! -e "${work}/outside/pkg/file" ]]
[[ "$(stat -c '%F' "${work}/dest/node_modules")" == "directory" ]]
[[ "$(stat -c '%F' "${work}/dest/indus-bot-core/node_modules")" == "directory" ]]
[[ "$(cat "${work}/dest/node_modules/pkg/file")" == "root-pkg" ]]
[[ "$(cat "${work}/dest/indus-bot-core/node_modules/pkg/file")" == "nested-pkg" ]]
echo "node_modules symlinks were replaced without writing outside the install."
