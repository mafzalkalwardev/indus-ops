#!/usr/bin/env bash
# A node_modules symlink must be replaced, not used as the copy destination.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
grep -F -q '\( -type d -o -type l \) -name node_modules' "${ROOT}/deploy/release-rc1.sh"
grep -F -q 'Refusing to copy through a node_modules symlink' "${ROOT}/deploy/release-rc1.sh"

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/outside" "${work}/stage/node_modules/pkg" "${work}/stage/indus-bot-core/node_modules/pkg" "${work}/dest/indus-bot-core"
printf 'keep\n' > "${work}/outside/keep"
printf 'root-pkg\n' > "${work}/stage/node_modules/pkg/file"
printf 'nested-pkg\n' > "${work}/stage/indus-bot-core/node_modules/pkg/file"
ln -s "${work}/outside" "${work}/dest/node_modules"
ln -s "${work}/outside" "${work}/dest/indus-bot-core/node_modules"

# Same removal the release uses. No trailing slash, so rm drops the link.
while IFS= read -r rel; do
  [[ -n "${rel}" ]] || continue
  rm -rf "${work}/dest/${rel}"
done < <(cd "${work}/dest" && find . \( -type d -o -type l \) -name node_modules -prune -printf '%P\n')
[[ "$(cat "${work}/outside/keep")" == "keep" ]]
[[ ! -e "${work}/dest/node_modules" && ! -L "${work}/dest/node_modules" ]]
[[ ! -e "${work}/dest/indus-bot-core/node_modules" && ! -L "${work}/dest/indus-bot-core/node_modules" ]]

while IFS= read -r rel; do
  [[ -n "${rel}" ]] || continue
  [[ ! -L "${work}/dest/${rel}" ]]
  mkdir -p "${work}/dest/${rel}"
  [[ ! -L "${work}/dest/${rel}" ]]
  rsync -a "${work}/stage/${rel}/" "${work}/dest/${rel}/"
done < <(cd "${work}/stage" && find . -type d -name node_modules -prune -printf '%P\n')

[[ "$(cat "${work}/outside/keep")" == "keep" ]]
[[ ! -e "${work}/outside/pkg/file" ]]
[[ "$(stat -c '%F' "${work}/dest/node_modules")" == "directory" ]]
[[ "$(cat "${work}/dest/node_modules/pkg/file")" == "root-pkg" ]]
[[ "$(cat "${work}/dest/indus-bot-core/node_modules/pkg/file")" == "nested-pkg" ]]
echo "node_modules symlinks were replaced without writing outside the install."
