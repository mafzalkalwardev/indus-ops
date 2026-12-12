#!/usr/bin/env bash
# Proves a long archive listing no longer fails verification with SIGPIPE.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT
TREE="${WORK}/tree"
mkdir -p "${TREE}/shared" "${TREE}/node_modules" "${TREE}/data"
printf 'secret\n' > "${TREE}/.env"
printf 'lock\n' > "${TREE}/shared/llm.sqlite"
printf 'row\n' > "${TREE}/data/approvals.sqlite"
for i in $(seq 1 20000); do printf x > "${TREE}/node_modules/f${i}"; done

GOOD="${WORK}/good"
mkdir -p "${GOOD}"
chmod 700 "${GOOD}"
tar -C "${TREE}" -czf "${GOOD}/install.tgz" .
sha256sum "${GOOD}/install.tgz" > "${GOOD}/install.tgz.sha256"
chmod 600 "${GOOD}/install.tgz" "${GOOD}/install.tgz.sha256"

set +e
set -o pipefail
tar -tzf "${GOOD}/install.tgz" | grep -q '^\./$'
pipe=$?
set +o pipefail
set -e
[[ "${pipe}" -eq 141 ]]

bash "${ROOT}/deploy/release-rc1.sh" --verify-only "${GOOD}"

BAD="${WORK}/bad"
mkdir -p "${BAD}"
cp "${GOOD}/install.tgz" "${BAD}/install.tgz"
# Keep a matching checksum for a truncated listing so the failure is the archive, not the hash.
dd if="${BAD}/install.tgz" of="${BAD}/truncated.tgz" bs=1024 count=1 status=none
mv "${BAD}/truncated.tgz" "${BAD}/install.tgz"
sha256sum "${BAD}/install.tgz" > "${BAD}/install.tgz.sha256"
set +e
bash "${ROOT}/deploy/release-rc1.sh" --verify-only "${BAD}"
bad=$?
set -e
[[ "${bad}" -ne 0 ]]

echo "Large-archive verification passed."
