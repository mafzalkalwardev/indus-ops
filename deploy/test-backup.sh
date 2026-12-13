#!/usr/bin/env bash
# Non-root: deploy/backup.sh copies every store, verifies it and fails loudly.
set -euo pipefail
[[ $EUID != 0 ]] || exit 1
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
dest="$WORK/install" out="$WORK/backups"
export INSTALL_DIR="$dest" INDUS_DATA_BACKUP_ROOT="$out" INDUS_BACKUP_STAGE="$WORK/tmp" INDUS_USER="$(id -un)"
mkdir -p "$dest"/{shared,data,indus-ops/data/intelligence,indus-crm-bot/data} "$WORK/tmp" "$out/20200101T000000Z" "$out/keep-me"
touch -d '30 days ago' "$out/20200101T000000Z"
ln -s "$ROOT/node_modules" "$dest/node_modules"
echo 'INDUS_BOT_TOKEN=fixture' > "$dest/.env"
chmod 600 "$dest/.env"
echo 'enc:v1:000000000000000000000000:00000000000000000000000000000000:00' > "$dest/indus-ops/data/intelligence/personal.intelligence"
: > "$dest/indus-ops/data/intelligence/personal.intelligence.lock"
head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$dest/indus-ops/data/encryption.key"
cp "$dest/indus-ops/data/encryption.key" "$dest/shared/encryption.key"
echo fixture-role-token > "$dest/shared/commander.token"
chmod 600 "$dest"/indus-ops/data/encryption.key "$dest"/shared/*.key "$dest"/shared/*.token
# Leave the last row only in the WAL, as a running service would.
python3 - "$dest" <<'PY'
import os, sqlite3, sys
for db in ['shared/llm.sqlite', 'data/approvals.sqlite', 'indus-ops/data/hub.sqlite', 'indus-crm-bot/data/indus-crm-bot.sqlite']:
    conn = sqlite3.connect(sys.argv[1] + '/' + db)
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA wal_autocheckpoint=0')
    conn.execute('CREATE TABLE marker(value)')
    conn.execute('INSERT INTO marker VALUES (42)')
    conn.commit()
held = sqlite3.connect(sys.argv[1] + '/shared/llm.sqlite')
held.execute('INSERT INTO marker VALUES (43)')
held.commit()
os._exit(0)
PY
[[ -s "$dest/shared/llm.sqlite-wal" ]]

bash "$ROOT/deploy/backup.sh" | tee "$WORK/log"
copy="$(sed -n 's/^Verified backup in \(.*\)\. It contains.*/\1/p' "$WORK/log")"
[[ -d "$copy" && "$(stat -c %a "$copy")" == 700 && "$(stat -c %a "$out")" == 700 ]]
[[ ! -e "$out/20200101T000000Z" && -d "$out/keep-me" ]]
[[ "$(stat -c %a "$copy/install/.env")" == 600 ]] && grep -q fixture "$copy/install/.env"
grep -q '^enc:v1:' "$copy/install/indus-ops/data/intelligence/personal.intelligence"
[[ ! -e "$copy/install/indus-ops/data/intelligence/personal.intelligence.lock" ]]
for f in indus-ops/data/encryption.key shared/encryption.key shared/commander.token; do
  cmp -s "$dest/$f" "$copy/install/$f" && [[ "$(stat -c %a "$copy/install/$f")" == 600 ]]
done
[[ -z "$(find "$copy" -name '*-wal' -o -name '*-shm')" ]]
[[ -z "$(find "$WORK/tmp" -mindepth 1)" ]]
python3 - "$copy/install" <<'PY'
import sqlite3, sys
expected = {'shared/llm.sqlite': [42, 43], 'data/approvals.sqlite': [42],
            'indus-ops/data/hub.sqlite': [42], 'indus-crm-bot/data/indus-crm-bot.sqlite': [42]}
for db, values in expected.items():
    with sqlite3.connect(f'file:{sys.argv[1]}/{db}?mode=ro', uri=True) as conn:
        assert conn.execute('PRAGMA journal_mode').fetchone() == ('delete',), db
        assert [v for (v,) in conn.execute('SELECT value FROM marker ORDER BY value')] == values, db
PY
[[ -z "$(find "$copy" -type f -perm /077)" ]]
bash "$ROOT/deploy/backup.sh" --verify "$copy" | grep -F 'verified'
# A copy kept off the server verifies without an install.
INSTALL_DIR="$WORK/none" bash "$ROOT/deploy/backup.sh" --verify "$copy" | grep -F 'verified'

# Tampering is caught.
echo tampered >> "$copy/install/.env"
if bash "$ROOT/deploy/backup.sh" --verify "$copy" 2>/dev/null; then exit 1; fi

# A backup root inside the install is refused.
if INDUS_DATA_BACKUP_ROOT="$dest/backups" bash "$ROOT/deploy/backup.sh" >"$WORK/inside" 2>&1; then exit 1; fi
grep -qF 'Keep backups outside' "$WORK/inside" && [[ ! -e "$dest/backups" ]]

# An unreadable database fails the run and leaves no partial backup.
before="$(ls "$out" | wc -l)"
sleep 1
echo 'not a database' > "$dest/data/broken.sqlite"
if bash "$ROOT/deploy/backup.sh" >"$WORK/broken" 2>&1; then exit 1; fi
[[ "$(ls "$out" | wc -l)" == "$before" && -z "$(find "$WORK/tmp" -mindepth 1)" ]]
echo 'Backup copy, WAL capture, verification, tamper detection and failure handling passed.'
