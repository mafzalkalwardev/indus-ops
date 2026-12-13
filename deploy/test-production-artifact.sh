#!/usr/bin/env bash
# Non-root, isolated real startup through the release transaction. No systemctl.
set -euo pipefail
[[ $EUID != 0 ]] || exit 1
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
export INDUS_FIXTURE=1 INDUS_PROBE_FLEET=1 INDUS_DIRECT_START=0
export INDUS_BACKUP_ROOT="$WORK/backups" INDUS_DEST="$WORK/install" INDUS_SRC="$ROOT"
export INDUS_RELEASE_TAG="$(git -C "$ROOT" rev-parse HEAD)"
export npm_config_offline=true npm_config_audit=false npm_config_fund=false
unset INDUS_FAIL_RESTORE INDUS_FAIL_AFTER_SNAPSHOT INDUS_BREAK_STARTUP
dest="$INDUS_DEST"
mkdir -p "$dest"
git -C "$ROOT" archive 416be2098a102524cbc825267dd057d129b7f241 | tar -x -C "$dest"
(cd "$dest" && npm ci && npm prune --omit=dev)
mkdir -p "$dest"/{shared,data,indus-ops/data,node_modules/nodemailer/lib/{mailer,shared},node_modules/legacy-dep/data}
echo 'fixture=1' > "$dest/.env"
chmod 600 "$dest/.env"
echo "require('./mailer')" > "$dest/node_modules/nodemailer/lib/nodemailer.js"
echo "require('../shared')" > "$dest/node_modules/nodemailer/lib/mailer/index.js"
echo "module.exports = {}" > "$dest/node_modules/nodemailer/lib/shared/index.js"
echo 'nested' > "$dest/node_modules/legacy-dep/data/row.js"
echo 'previous' > "$dest/revision"
# Legacy deploy/backup.sh output inside the install must survive the swap.
mkdir -p "$dest/backups/legacy"
echo 'kept' > "$dest/backups/legacy/SHA256SUMS"
python3 - "$dest" <<'PY'
import sqlite3, sys
for db in ['shared/llm.sqlite','data/approvals.sqlite','indus-ops/data/synthetic.sqlite']:
    with sqlite3.connect(sys.argv[1]+'/'+db) as conn:
        conn.execute('CREATE TABLE marker(value)')
        conn.execute('INSERT INTO marker VALUES (42)')
PY
release() { bash "$ROOT/deploy/release-rc1.sh" "$@"; }
# Missing relative dependency must reproduce the old startup failure.
mv "$dest/node_modules/nodemailer/lib/shared" "$WORK/held"
if node -e 'require(process.argv[1])' "$dest/node_modules/nodemailer/lib/mailer" 2>"$WORK/error"; then exit 1; fi
grep -F "Cannot find module '../shared'" "$WORK/error"
mv "$WORK/held" "$dest/node_modules/nodemailer/lib/shared"
if INDUS_BREAK_STARTUP=1 release --apply >"$WORK/failure" 2>&1; then exit 1; fi
grep -F 'Restored previous release. All 20 health checks passed.' "$WORK/failure" || { tail -35 "$WORK/failure"; exit 1; }
[[ -f "$dest/revision" ]]
release --apply | tee "$WORK/success"
id="$(sed -n 's/.*Recovery ID: //p' "$WORK/success")"
[[ -n "$id" && ! -e "$dest/revision" && ! -e "$dest/node_modules/legacy-dep" ]]
grep -qx kept "$dest/backups/legacy/SHA256SUMS"
echo 'newer=1' >> "$dest/.env"
mkdir "$dest/backups/after-upgrade"
python3 - "$dest" <<'PY'
import sqlite3,sys
with sqlite3.connect(sys.argv[1]+'/indus-ops/data/synthetic.sqlite') as conn:
    conn.execute('UPDATE marker SET value=43')
PY
release --rollback "$id"
grep -q newer "$dest/.env"
# Rollback keeps the live backups, including ones taken after the snapshot.
grep -qx kept "$dest/backups/legacy/SHA256SUMS"
[[ -d "$dest/backups/after-upgrade" ]]
[[ -f "$dest/revision" && -f "$dest/node_modules/legacy-dep/data/row.js" ]]
node -e 'require(process.argv[1])' "$dest/node_modules/nodemailer/lib/mailer"
python3 - "$dest" <<'PY'
import sqlite3, sys
for db in ['shared/llm.sqlite','data/approvals.sqlite','indus-ops/data/synthetic.sqlite']:
    with sqlite3.connect(sys.argv[1]+'/'+db) as conn:
        assert conn.execute('PRAGMA integrity_check').fetchone() == ('ok',)
        assert conn.execute('SELECT value FROM marker').fetchone() == (43 if db.startswith('indus-') else 42,)
PY
echo 'Real fleet recovery, upgrade, rollback and SQLite integrity passed.'
