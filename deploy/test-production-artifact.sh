#!/usr/bin/env bash
# Builds the pruned production tree and starts all 20 processes for real.
# Uses temporary directories, ports, and credentials. Does not touch /opt/indus.
set -euo pipefail

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run this as an unprivileged user." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
cleanup() {
  if [[ -n "${DEST:-}" && -f "${DEST}/.run/pids" ]]; then
    while read -r pid; do kill "${pid}" 2>/dev/null || true; done < "${DEST}/.run/pids"
  fi
  rm -rf "${WORK}"
}
trap cleanup EXIT

SRC="${WORK}/src"
DEST="${WORK}/install"
BACKUP="${WORK}/backups"
mkdir -p "${SRC}" "${DEST}/shared" "${DEST}/indus-ops/data"
rsync -a --exclude node_modules --exclude data --exclude .git --exclude shared "${ROOT}/" "${SRC}/"
printf 'keep-approvals\n' > "${DEST}/indus-ops/data/approvals.sqlite"
printf 'keep-lock\n' > "${DEST}/shared/llm.sqlite"
cat > "${DEST}/.env" <<EOF
HOST=127.0.0.1
INDUS_LLM_PROVIDER=mock
LLM_MODEL=qwen2.5:3b
INDUS_BOT_TOKEN=rc4-fixture-token
INDUS_SSO_SECRET=rc4-fixture-sso-secret-value
INDUS_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
INDUS_SHARED_DIR=${DEST}/shared
HUB_URL=http://127.0.0.1:41731
SCHEDULER_URL=http://127.0.0.1:41748
COOKIE_SECURE=0
INDUS_HOLD_JOBS=1
EOF
chmod 600 "${DEST}/.env"

git -C "${SRC}" init -q
git -C "${SRC}" config user.email "release@example.com"
git -C "${SRC}" config user.name "Release fixture"
git -C "${SRC}" add .
git -C "${SRC}" commit -q -m "rc4 artifact"
git -C "${SRC}" tag v2.0.0-rc4

echo "Seeding the previous install so the snapshot is a tree that can start."
rsync -a --exclude node_modules --exclude data --exclude shared --exclude .env --exclude .git "${SRC}/" "${DEST}/"
(cd "${DEST}" && npm ci && npm prune --omit=dev)

for port in 41731 41741 41742 41743 41744 41745 41746 41747 41748 41749 41751 41752 41753 41754 41755 41756 41757 41758 41759 41760; do
  if (echo >/dev/tcp/127.0.0.1/"${port}") >/dev/null 2>&1; then
    echo "Port ${port} is already in use." >&2
    exit 1
  fi
done

export INDUS_DIRECT_START=1 INDUS_DEST="${DEST}" INDUS_SRC="${SRC}" INDUS_BACKUP_ROOT="${BACKUP}"
bash "${ROOT}/deploy/release-rc1.sh" --apply
[[ "$(cat "${DEST}/shared/llm.sqlite")" == "keep-lock" ]]
[[ "$(cat "${DEST}/indus-ops/data/approvals.sqlite")" == "keep-approvals" ]]
(cd "${DEST}/indus-bot-core" && node --input-type=module -e "await import('nodemailer')")
resolved="$(cd "${DEST}/indus-bot-core" && node --input-type=module -e "console.log(import.meta.resolve('nodemailer'))")"
echo "nodemailer resolved at ${resolved}"
hub="$(curl -fsS http://127.0.0.1:41731/healthz)"
echo "hub /healthz ${hub}"
[[ "${hub}" == *'"ok":true'* ]]

stamp="$(find "${BACKUP}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | tail -1)"
bash "${ROOT}/deploy/release-rc1.sh" --rollback "${stamp}"
[[ "$(cat "${DEST}/shared/llm.sqlite")" == "keep-lock" ]]
[[ "$(cat "${DEST}/indus-ops/data/approvals.sqlite")" == "keep-approvals" ]]
echo "Production artifact startup and rollback passed as uid $(id -u)."
