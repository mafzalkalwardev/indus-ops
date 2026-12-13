#!/usr/bin/env bash
set -euo pipefail
helper="$(cd "$(dirname "$0")" && pwd)/release-tree.py"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p outside live src/{shared,data,indus-ops/data,node_modules/nodemailer/lib/{mailer,shared}}
touch src/shared/llm.sqlite src/node_modules/nodemailer/lib/{nodemailer.js,mailer/index.js,shared/index.js}
echo sentinel > outside/secret
echo restored > src/.env
chmod 600 src/.env
echo approval > src/indus-ops/data/db
ln -s ../outside/secret live/.env
ln -s ../outside live/shared
ln -s ../outside live/indus-ops
if python3 "$helper" prepare src live bad restore; then exit 1; fi
python3 "$helper" prepare src live next restore-data
python3 "$helper" exchange live next
[[ $(cat outside/secret) == sentinel && ! -e outside/data && ! -e outside/llm.sqlite ]]
[[ $(cat live/.env) == restored && $(cat live/indus-ops/data/db) == approval ]]
echo "Rollback did not follow live symlinks."
