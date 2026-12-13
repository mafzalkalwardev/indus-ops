#!/usr/bin/env bash
# A node_modules symlink must be replaced, not used as the copy destination.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export SCRIPT_DIR="${ROOT}/deploy"
copy_node_modules() {
  local rel
  for rel in node_modules indus-bot-core/node_modules; do
    [[ -d "$1/$rel" ]] || continue
    python3 "$SCRIPT_DIR/place-nofollow.py" "$(dirname "$2/$rel")" node_modules "$1/$rel" || return 1
  done
}

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/outside" "${work}/stage/node_modules/pkg" "${work}/stage/indus-bot-core/node_modules/pkg" "${work}/dest/indus-bot-core"
printf 'keep\n' > "${work}/outside/keep"
printf 'root-pkg\n' > "${work}/stage/node_modules/pkg/file"
printf 'nested-pkg\n' > "${work}/stage/indus-bot-core/node_modules/pkg/file"
ln -s "${work}/outside" "${work}/dest/node_modules"
ln -s "${work}/outside" "${work}/dest/indus-bot-core/node_modules"

copy_node_modules "${work}/stage" "${work}/dest"
[[ "$(cat "${work}/outside/keep")" == "keep" ]]
[[ ! -e "${work}/outside/pkg/file" ]]
[[ "$(stat -c '%F' "${work}/dest/node_modules")" == "directory" ]]
[[ "$(stat -c '%F' "${work}/dest/indus-bot-core/node_modules")" == "directory" ]]
[[ "$(cat "${work}/dest/node_modules/pkg/file")" == "root-pkg" ]]
[[ "$(cat "${work}/dest/indus-bot-core/node_modules/pkg/file")" == "nested-pkg" ]]
echo "node_modules symlinks were replaced without writing outside the install."

mkdir -p "${work}/stage2/node_modules/pkg" "${work}/dest2/node_modules"
printf 'stay\n' > "${work}/dest2/node_modules/stay"
printf 'x\n' > "${work}/stage2/node_modules/pkg/file"
chmod 000 "${work}/stage2/node_modules/pkg"
if copy_node_modules "${work}/stage2" "${work}/dest2"; then
  chmod 755 "${work}/stage2/node_modules/pkg" || true
  echo "A failed scratch copy returned success." >&2
  exit 1
fi
chmod 755 "${work}/stage2/node_modules/pkg" || true
[[ "$(cat "${work}/dest2/node_modules/stay")" == "stay" ]]
echo "A failed scratch copy left the installed node_modules in place."

if [[ "${INDUS_PRIVILEGED_TESTS:-}" == 1 ]] && sudo -n true; then
  mnt="$(mktemp -d)"
  sudo mount -t tmpfs -o size=16m tmpfs "${mnt}"
  sudo chown "$(id -u):$(id -g)" "${mnt}"
  mkdir -p "${mnt}/pkg"
  printf 'cross\n' > "${work}/stage/node_modules/pkg/file"
  python3 "${SCRIPT_DIR}/place-nofollow.py" "${mnt}" node_modules "${work}/stage/node_modules"
  [[ "$(cat "${mnt}/node_modules/pkg/file")" == "cross" ]]
  [[ "$(stat -c '%F' "${mnt}/node_modules")" == "directory" ]]
  sudo umount "${mnt}"
  rmdir "${mnt}"
  echo "A cross-device place kept the new tree on the destination filesystem."
  mkdir -p "${work}/owned-dest"
  printf 'owned\n' > "${work}/owned-src"
  sudo chown nobody:nogroup "${work}/owned-src" 2>/dev/null || sudo chown nobody:nobody "${work}/owned-src"
  owner="$(stat -c '%u:%g' "${work}/owned-src")"
  sudo python3 "${SCRIPT_DIR}/place-nofollow.py" "${work}/owned-dest" file "${work}/owned-src"
  [[ "$(stat -c '%u:%g' "${work}/owned-dest/file")" == "${owner}" ]]
  [[ "$(cat "${work}/owned-dest/file")" == "owned" ]]
  echo "The placed file kept the source owner ${owner}."
fi
