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
chmod 600 "$TREE/.env"
mkdir -p "$TREE/node_modules/nodemailer/lib/"{mailer,shared}
touch "$TREE/node_modules/nodemailer/lib/"{nodemailer.js,mailer/index.js,shared/index.js}
for i in $(seq 1 20000); do printf x > "${TREE}/node_modules/f${i}"; done

GOOD="${WORK}/good"
mkdir -p "${GOOD}"
chmod 700 "${GOOD}"
python3 "$ROOT/deploy/release-tree.py" seal "$TREE" "$GOOD"

set +e
set -o pipefail
# Executors may inherit SIGPIPE as ignored. Recreate the original signal exit
# explicitly so this regression exercises the same failure on either runner.
env --default-signal=PIPE tar -tzf "${GOOD}/install.tgz" | grep -q '^\./$'
pipe=$?
set +o pipefail
set -e
[[ "${pipe}" -eq 141 ]]

bash "${ROOT}/deploy/release-rc1.sh" --verify-only "${GOOD}"

BAD="${WORK}/bad"
mkdir -p "${BAD}"
chmod 700 "$BAD"
cp "$GOOD/"* "$BAD/"
# Even a matching archive checksum cannot excuse a missing manifest.
mv "$BAD/manifest.json" "$BAD/hidden"
if bash "$ROOT/deploy/release-rc1.sh" --verify-only "$BAD"; then exit 1; fi
mv "$BAD/hidden" "$BAD/manifest.json"
# Keep a matching checksum for a truncated listing so the failure is the archive, not the hash.
dd if="${BAD}/install.tgz" of="${BAD}/truncated.tgz" bs=1024 count=1 status=none
mv "${BAD}/truncated.tgz" "${BAD}/install.tgz"
(cd "$BAD" && sha256sum install.tgz > install.tgz.sha256)
python3 - "$BAD" <<'PY'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
manifest = root/'manifest.json'
data = json.loads(manifest.read_text())
data['sha256'] = (root/'install.tgz.sha256').read_text().split()[0]
manifest.write_text(json.dumps(data))
PY
set +e
bash "${ROOT}/deploy/release-rc1.sh" --verify-only "${BAD}"
bad=$?
set -e
[[ "${bad}" -ne 0 ]]

echo "Large-archive verification passed."
