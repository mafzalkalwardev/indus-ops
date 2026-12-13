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
mkdir -p "${DEST}/node_modules/nodemailer/lib/shared" "${DEST}/node_modules/nodemailer/lib/mailer" "${DEST}/node_modules/legacy-dep/data"
cat > "${DEST}/node_modules/nodemailer/lib/shared/index.js" <<'EOF'
module.exports = { marker: 'legacy-shared' };
EOF
cat > "${DEST}/node_modules/nodemailer/lib/nodemailer.js" <<'EOF'
require('./shared');
module.exports = { ok: true };
EOF
cat > "${DEST}/node_modules/nodemailer/lib/mailer/index.js" <<'EOF'
require('../shared');
EOF
printf 'dep-data\n' > "${DEST}/node_modules/legacy-dep/data/row.js"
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

mkdir -p "${SRC}/noop/lib/shared" "${SRC}/noop/data"
cat > "${SRC}/noop/package.json" <<'EOF'
{ "name": "noop", "version": "1.0.0", "main": "index.js" }
EOF
cat > "${SRC}/noop/lib/shared/index.js" <<'EOF'
module.exports = { marker: 'pkg-shared' };
EOF
cat > "${SRC}/noop/data/payload.js" <<'EOF'
module.exports = { marker: 'pkg-data' };
EOF
cat > "${SRC}/noop/index.js" <<'EOF'
require('./lib/shared');
require('./data/payload');
module.exports = 'noop';
EOF
cp -r "$DEST/node_modules/nodemailer" "$SRC/mail"
echo '{"name":"nodemailer","version":"1.0.0"}' > "$SRC/mail/package.json"
tar -C "$SRC" -czf "$SRC/mail.tgz" mail
cat > "${SRC}/package.json" <<'EOF'
{ "name": "indus-release-fixture", "private": true, "dependencies": { "noop": "file:./noop", "nodemailer":"file:./mail.tgz" }, "scripts": { "test": "node -e \"process.exit(0)\"" } }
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
git -C "${SRC}" tag v2.0.0-rc5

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
if bash "${ROOT}/deploy/release-rc1.sh" --apply --restart; then echo apply-ok; else echo apply-fail; exit 1; fi

got="$(cat "${DEST}/shared/llm.sqlite")"
[[ "${got}" == "live-lock" ]] || { echo "shared lock became: ${got}" >&2; exit 1; }
got="$(cat "${DEST}/shared/llm.sqlite-wal")"
[[ "${got}" == "live-lock-wal" ]] || { echo "wal became: ${got}" >&2; exit 1; }
got="$(cat "${DEST}/data/approvals.sqlite")"
[[ "${got}" == "original-approval" ]] || { echo "approvals became: ${got}" >&2; exit 1; }
got="$(cat "${DEST}/version.txt")"
[[ "${got}" == "new-code" ]] || { echo "version became: ${got}" >&2; exit 1; }
[[ -d "${DEST}/node_modules" ]]
[[ "$(cd "${DEST}" && node -e "process.stdout.write(require('noop'))")" == "noop" ]]
[[ "$(node -e "process.stdout.write(require(process.argv[1]).marker)" "${DEST}/noop/lib/shared/index.js")" == "pkg-shared" ]]
[[ "$(node -e "process.stdout.write(require(process.argv[1]).marker)" "${DEST}/noop/data/payload.js")" == "pkg-data" ]]
[[ ! -f "${DEST}/.stopped-units" ]]

stamp="$(find "${BACKUP}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | tail -1)"
[[ -n "${stamp}" ]]
[[ "$(stat -c '%a' "${BACKUP}")" == "700" ]]
[[ "$(stat -c '%a' "${BACKUP}/${stamp}")" == "700" ]]
[[ "$(stat -c '%a' "${BACKUP}/${stamp}/install.tgz")" == "600" ]]
list="$(mktemp)"
tar -tzf "${BACKUP}/${stamp}/install.tgz" > "${list}"
grep -F -q 'shared/llm.sqlite' "${list}"
grep -F -q 'node_modules/old/index.js' "${list}"
rm -f "${list}"

# An incomplete RC3/4-style tree cannot be sealed, even if its outer tar is valid.
cp -a "$DEST" "$WORK/incomplete"
mv "$WORK/incomplete/node_modules/nodemailer/lib/shared" "$WORK/omitted"
mkdir "$WORK/rejected"
if python3 "$ROOT/deploy/release-tree.py" seal "$WORK/incomplete" "$WORK/rejected"; then exit 1; fi

# Refuse unknown IDs, old archives and corruption before the stop marker appears.
for invalid in ../escape 20260101T000000Z 20260102T000000Z; do
  if [[ "$invalid" != ../escape ]]; then
    cp -a "$BACKUP/$stamp" "$BACKUP/$invalid"
    if [[ "$invalid" == 20260101* ]]; then
      mv "$BACKUP/$invalid/manifest.json" "$WORK/removed-manifest"
    else
      echo damaged >> "$BACKUP/$invalid/install.tgz"
    fi
  fi
  if bash "$ROOT/deploy/release-rc1.sh" --rollback "$invalid"; then exit 1; fi
  [[ ! -e "$DEST/.stopped-units" && $(cat "$DEST/version.txt") == new-code ]]
done

printf 'newer-approval\n' > "${DEST}/data/approvals.sqlite"
bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
[[ "$(cat "${DEST}/data/approvals.sqlite")" == "newer-approval" ]]
[[ "$(cat "${DEST}/shared/llm.sqlite")" == "live-lock" ]]
[[ "$(cat "${DEST}/version.txt")" == "old-code" ]]
[[ "$(cat "${DEST}/node_modules/old/index.js")" == "old-dep" ]]
node -e "require(process.argv[1])" "${DEST}/node_modules/nodemailer/lib/nodemailer.js"
[[ "$(node -e "process.stdout.write(require(process.argv[1]).marker)" "${DEST}/node_modules/nodemailer/lib/shared/index.js")" == "legacy-shared" ]]
[[ "$(cat "${DEST}/node_modules/legacy-dep/data/row.js")" == "dep-data" ]]

set +e
INDUS_FAIL_RESTORE=1 bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
code=$?
set -e
[[ "${code}" -ne 0 ]]
[[ -f "${DEST}/.stopped-units" ]]
[[ "$(cat "${DEST}/version.txt")" == "old-code" ]]

rm -f "${WORK}/health/indus-ops"
set +e
bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
code=$?
set -e
[[ "${code}" -ne 0 ]]

echo "Fixture deploy and rollback passed."
