#!/usr/bin/env bash
# Verified copy of every INDUS SQLite database, the encrypted intelligence
# snapshots, the key and role token files, .env and the nginx config.
#
#   sudo bash deploy/backup.sh                 take a backup
#   sudo bash deploy/backup.sh --verify DIR    re-check an existing backup
#
# Backups go outside the install: a release swaps the whole install tree.
# Each one holds install/<same relative paths as /opt/indus>, so restoring a
# store is a copy back with the services stopped. It contains secrets.
set -euo pipefail
umask 077
DEST="${INSTALL_DIR:-/opt/indus}"
ROOT="${INDUS_DATA_BACKUP_ROOT:-/var/backups/indus-data}"
RUN_AS="${INDUS_USER:-indus}"
KEEP_DAYS="${INDUS_BACKUP_KEEP_DAYS:-14}"
NODE="$(command -v node)"
# better-sqlite3 comes from the install, or from this checkout for a copy kept off the server.
LIB="$DEST"
[[ -d "$LIB/node_modules/better-sqlite3" ]] || LIB="$(cd "$(dirname "$0")/.." && pwd)"

# Runs as the service user while it reads live databases, so SQLite never
# leaves root-owned -wal or -shm files beside them. Any failure exits non-zero.
read -r -d '' JS <<'NODE' || true
import { createRequire } from 'node:module';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
const [, mode, dest, out] = process.argv.slice(1);
process.umask(0o077);
const Database = createRequire(join(dest, 'package.json'))('better-sqlite3');
function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name);
    const info = lstatSync(file);
    if (info.isDirectory()) yield* walk(file);
    else if (info.isFile()) yield file;
  }
}
function check(file, readonly) {
  const db = new Database(file, { readonly, fileMustExist: true });
  try {
    // A rollback-journal copy opens read-only later without creating -wal/-shm.
    if (!readonly) db.pragma('journal_mode = DELETE');
    const result = db.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw Error(`${file}: integrity_check returned ${result}`);
  } finally {
    db.close();
  }
}
if (mode === 'verify') {
  let count = 0;
  for (const file of walk(out)) if (file.endsWith('.sqlite')) { check(file, true); count++; }
  if (!count) throw Error(`No SQLite database in ${out}.`);
  console.log(`SQLite integrity_check passed for ${count} databases.`);
} else {
  const roots = ['shared', 'data', ...readdirSync(dest).filter((n) => n.startsWith('indus-')).map((n) => join(n, 'data'))];
  let databases = 0;
  let snapshots = 0;
  let secrets = 0;
  for (const root of roots) {
    const dir = join(dest, root);
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) continue;
    for (const file of walk(dir)) {
      const target = join(out, relative(dest, file));
      if (file.endsWith('.sqlite')) {
        mkdirSync(dirname(target), { recursive: true });
        const db = new Database(file, { readonly: true, fileMustExist: true });
        try { await db.backup(target); } finally { db.close(); }
        check(target, false);
        databases++;
      } else if (file.endsWith('/encryption.key') || file.endsWith('.token')) {
        // Without these the encrypted owner memory, settings and snapshots cannot be read.
        const data = readFileSync(file);
        if (!data.length || data.length > 4096) throw Error(`${file} is not a key or token file.`);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
        secrets++;
      } else if (file.endsWith('.intelligence')) {
        // Written by temp file and rename, so one read is one whole version.
        const data = readFileSync(file, 'utf8');
        if (!data.startsWith('enc:v1:')) throw Error(`${file} is not an encrypted intelligence snapshot.`);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
        snapshots++;
      }
    }
  }
  if (!databases) throw Error(`No SQLite database under ${dest}. Nothing was backed up.`);
  console.log(`Copied ${databases} SQLite databases, ${snapshots} intelligence snapshots and ${secrets} key or token files.`);
}
NODE

verify() {
  local dir="$1"
  [[ -f "$dir/SHA256SUMS" && -d "$dir/install" ]] || { echo "$dir is not an INDUS data backup."; exit 1; }
  (cd "$dir" && sha256sum --quiet --strict -c SHA256SUMS)
  "$NODE" --input-type=module - verify "$LIB" "$dir/install" <<<"$JS"
}

if [[ "${1:-}" == --verify ]]; then
  verify "${2:?Usage: backup.sh --verify DIR}"
  echo "Backup ${2} verified."
  exit 0
fi

[[ $EUID == 0 || "$(id -un)" == "$RUN_AS" ]] || { echo "Run as root, or as $RUN_AS."; exit 1; }
[[ -f "$DEST/.env" && -d "$DEST/node_modules/better-sqlite3" ]] || { echo "No INDUS install at $DEST."; exit 1; }
case "$(realpath -m "$ROOT")/" in
  "$(realpath -m "$DEST")"/*) echo "Keep backups outside $DEST: a release replaces the install tree."; exit 1 ;;
esac
mkdir -p "$ROOT"
chmod 700 "$ROOT"
OUT="$ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
[[ ! -e "$OUT" ]] || { echo "$OUT already exists. Try again in a second."; exit 1; }

# The service user cannot enter the private backup root, so stage beside it in /var/tmp.
STAGE="$(mktemp -d "${INDUS_BACKUP_STAGE:-/var/tmp}/indus-backup-XXXXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT
if [[ "$(id -un)" == "$RUN_AS" ]]; then
  "$NODE" --input-type=module - backup "$DEST" "$STAGE/install" <<<"$JS"
else
  chown "$RUN_AS" "$STAGE"
  sudo -u "$RUN_AS" -- "$NODE" --input-type=module - backup "$DEST" "$STAGE/install" <<<"$JS"
fi
cp -p "$DEST/.env" "$STAGE/install/.env"
if [[ $EUID == 0 && -d /etc/nginx ]]; then tar -C /etc -czf "$STAGE/nginx.tgz" nginx; fi
(cd "$STAGE" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
# Files keep the owners a restore needs; only root can enter the backup.
[[ $EUID != 0 ]] || chown root:root "$STAGE"
chmod 700 "$STAGE"
mv -T -- "$STAGE" "$OUT"
verify "$OUT"
find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime +"$KEEP_DAYS" -exec rm -rf -- {} +
echo "Verified backup in $OUT. It contains secrets: keep it private and copy it off the server."
