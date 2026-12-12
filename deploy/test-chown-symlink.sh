#!/usr/bin/env bash
# A root chown of a symlink must not change the file it points at.
set -euo pipefail

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run this as an unprivileged user with sudo." >&2
  exit 1
fi
if ! sudo -n true; then
  echo "sudo is required to prove chown does not follow the link." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
grep -F -q 'chown --no-dereference' "${ROOT}/deploy/release-rc1.sh"

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/dest/nested" "${work}/outside"
printf 'secret\n' > "${work}/outside/target"
printf 'env\n' > "${work}/dest/.env"
printf 'inside\n' > "${work}/dest/nested/file"
ln -s "${work}/outside/target" "${work}/dest/nested/escape"
sudo chown root:root "${work}/outside/target"
owner="$(stat -c '%u:%g' "${work}/dest/.env")"
sudo find "${work}/dest" -exec chown --no-dereference "${owner}" {} +
[[ "$(stat -c '%u:%g' "${work}/outside/target")" == "0:0" ]]
[[ "$(stat -c '%u:%g' "${work}/dest/nested/file")" == "${owner}" ]]
echo "chown --no-dereference left the symlink target owned by root."
