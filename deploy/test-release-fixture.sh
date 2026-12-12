#!/usr/bin/env bash
# Isolated rehearsal of deploy/release-rc1.sh. It does not read or write /opt/indus.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT

DEST="${WORK}/install"
SRC="${WORK}/src"
BACKUP="${WORK}/backups"
mkdir -p "${DEST}/shared" "${DEST}/data" "${DEST}/node_modules/old" "${WORK}/health" "${SRC}"

printf 'live-lock\n' > "${DEST}/shared/llm.sqlite"
printf 'live-lock-wal\n' > "${DEST}/shared/llm.sqlite-wal"
printf 'original-approval\n' > "${DEST}/data/approvals.sqlite"
printf 'old-dep\n' > "${DEST}/node_modules/old/index.js"
printf 'old-code\n' > "${DEST}/version.txt"
printf 'INDUS_BOT_TOKEN=test\nLLM_MODEL=qwen2.5:3b\n' > "${DEST}/.env"
chmod 600 "${DEST}/.env"

for name in \
  indus-ops indus-scheduler-bot indus-commander-bot indus-monitor-bot \
  indus-seo-bot indus-mailforge-bot indus-inquiries-bot indus-leads-bot \
  indus-reports-bot indus-marketing-bot indus-security-bot indus-backup-bot \
  indus-devops-bot indus-content-bot indus-translator-bot indus-crm-bot \
  indus-invoice-bot indus-support-bot indus-competitor-bot indus-analytics-bot
do
  touch "${WORK}/health/${name}"
done

cat > "${SRC}/package.json" <<'EOF'
{ "name": "indus-release-fixture", "private": true, "scripts": { "test": "node -e \"process.exit(0)\"" } }
EOF
(cd "${SRC}" && npm install --package-lock-only --ignore-scripts)
printf 'new-code\n' > "${SRC}/version.txt"
mkdir -p "${SRC}/deploy"
cp "${ROOT}/deploy/release-rc1.sh" "${SRC}/deploy/release-rc1.sh"
git -C "${SRC}" init -q
git -C "${SRC}" config user.email "release@example.com"
git -C "${SRC}" config user.name "Release fixture"
git -C "${SRC}" add .
git -C "${SRC}" commit -q -m "fixture"
git -C "${SRC}" tag v2.0.0-rc3

export INDUS_FIXTURE=1 INDUS_DEST="${DEST}" INDUS_SRC="${SRC}" INDUS_BACKUP_ROOT="${BACKUP}" INDUS_HEALTH_DIR="${WORK}/health"
set +e
INDUS_FAIL_AFTER_SNAPSHOT=1 bash "${ROOT}/deploy/release-rc1.sh" --apply
fail=$?
set -e
[[ "${fail}" -ne 0 ]]
[[ "$(cat "${DEST}/version.txt")" == "old-code" ]]
[[ "$(cat "${DEST}/shared/llm.sqlite")" == "live-lock" ]]
[[ ! -f "${DEST}/.stopped-units" ]]
bash "${ROOT}/deploy/release-rc1.sh"
bash "${ROOT}/deploy/release-rc1.sh" --apply --restart

[[ "$(cat "${DEST}/shared/llm.sqlite")" == "live-lock" ]]
[[ "$(cat "${DEST}/shared/llm.sqlite-wal")" == "live-lock-wal" ]]
[[ "$(cat "${DEST}/data/approvals.sqlite")" == "original-approval" ]]
[[ "$(cat "${DEST}/version.txt")" == "new-code" ]]
[[ -d "${DEST}/node_modules" ]]
[[ ! -f "${DEST}/.stopped-units" ]]

stamp="$(find "${BACKUP}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | tail -1)"
[[ -n "${stamp}" ]]
[[ "$(stat -c '%a' "${BACKUP}")" == "700" ]]
[[ "$(stat -c '%a' "${BACKUP}/${stamp}")" == "700" ]]
[[ "$(stat -c '%a' "${BACKUP}/${stamp}/install.tgz")" == "600" ]]
tar -tzf "${BACKUP}/${stamp}/install.tgz" | grep -q 'shared/llm.sqlite'
tar -tzf "${BACKUP}/${stamp}/install.tgz" | grep -q 'node_modules/old/index.js'

printf 'newer-approval\n' > "${DEST}/data/approvals.sqlite"
bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
[[ "$(cat "${DEST}/data/approvals.sqlite")" == "newer-approval" ]]
[[ "$(cat "${DEST}/shared/llm.sqlite")" == "live-lock" ]]
[[ "$(cat "${DEST}/version.txt")" == "old-code" ]]
[[ "$(cat "${DEST}/node_modules/old/index.js")" == "old-dep" ]]

rm -f "${WORK}/health/indus-ops"
set +e
bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
code=$?
set -e
[[ "${code}" -ne 0 ]]

echo "Fixture deploy and rollback passed."
