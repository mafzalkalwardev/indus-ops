#!/usr/bin/env bash
# Upgrade an existing /opt/indus install to the commit you already cloned.
# It does not deploy by itself. Pass --apply to copy code. Pass --restart only after that.
# It never deletes data or .env, never edits nginx, and never downloads a model.
set -euo pipefail

DEST="${INDUS_DEST:-/opt/indus}"
SRC="${INDUS_SRC:-}"
APPLY=0
RESTART=0
ROLLBACK=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --restart) RESTART=1 ;;
    --rollback) ROLLBACK="${2:-}"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo so the backup and the copy can land in ${DEST}." >&2
  exit 1
fi

UNITS=(
  indus-ops indus-scheduler-bot indus-commander-bot indus-monitor-bot
  indus-seo-bot indus-mailforge-bot indus-inquiries-bot indus-leads-bot
  indus-reports-bot indus-marketing-bot indus-security-bot indus-backup-bot
  indus-devops-bot indus-content-bot indus-translator-bot indus-crm-bot
  indus-invoice-bot indus-support-bot indus-competitor-bot indus-analytics-bot
)

if [[ -n "${ROLLBACK}" ]]; then
  ARCHIVE="/var/backups/indus-ops/${ROLLBACK}/code.tgz"
  [[ -f "${ARCHIVE}" ]] || { echo "Backup not found: ${ARCHIVE}" >&2; exit 1; }
  echo "Restoring code from ${ARCHIVE}. data and .env are not replaced."
  tar -C "${DEST}" -xzf "${ARCHIVE}"
  echo "Code restored. Restart only the INDUS units if you want the old code loaded:"
  printf '  sudo systemctl restart'
  printf ' %s.service' "${UNITS[@]}"
  printf '\n'
  exit 0
fi

echo "Preflight"
command -v node >/dev/null
node -e 'const major=Number(process.versions.node.split(".")[0]); if (major<22) { console.error("Node.js 22 is required, found "+process.version); process.exit(1); }'
[[ -d "${DEST}" ]] || { echo "Missing ${DEST}" >&2; exit 1; }
[[ -f "${DEST}/.env" ]] || { echo "Missing ${DEST}/.env. This script will not create credentials." >&2; exit 1; }
python3 - <<PY
import os
path="${DEST}/.env"
mode=os.stat(path).st_mode & 0o777
if mode & 0o077:
    raise SystemExit(f"{path} is readable by group or others ({oct(mode)}). Fix with chmod 600 before continuing.")
text=open(path).read()
for key, bad in (("INDUS_ALLOW_EXPERIMENTAL","1"), ("INDUS_ALLOW_LARGE_MODEL","1"), ("INDUS_ACCEPTANCE_PASSED","1"), ("INDUS_INFERENCE_BACKEND","llama.cpp")):
    if f"{key}={bad}" in text.replace(" ", ""):
        raise SystemExit(f"{key} is enabled in .env. Leave experimental backends and the 7B model off for this release.")
PY
avail_kb="$(df -Pk "${DEST}" | awk 'NR==2 {print $4}')"
if [[ "${avail_kb}" -lt 2097152 ]]; then
  echo "Less than 2 GB free on ${DEST}. Refusing to copy." >&2
  exit 1
fi
if ! command -v ollama >/dev/null || ! ollama list | grep -q 'qwen2.5:3b'; then
  echo "qwen2.5:3b is not installed in Ollama. This script will not download it." >&2
  exit 1
fi
for name in "${UNITS[@]}"; do
  systemctl cat "${name}.service" >/dev/null
done
echo "Preflight passed. data directories and .env will be left in place."

if [[ "${APPLY}" -ne 1 ]]; then
  echo "Dry run only. Re-run with --apply after you have reviewed this commit."
  exit 0
fi

if [[ -z "${SRC}" || ! -f "${SRC}/package.json" ]]; then
  echo "Set INDUS_SRC to the cloned release directory." >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="/var/backups/indus-ops/${STAMP}"
mkdir -p "${BACKUP}"
tar -C "${DEST}" -czf "${BACKUP}/code.tgz" \
  --exclude data --exclude node_modules --exclude .git --exclude .env .
cp -a "${DEST}/.env" "${BACKUP}/env.preserved"
chmod 600 "${BACKUP}/env.preserved"
sha256sum "${BACKUP}/code.tgz" > "${BACKUP}/code.tgz.sha256"
echo "Backup: ${BACKUP}"

rsync -a --delete \
  --exclude node_modules \
  --exclude data \
  --exclude .env \
  --exclude .git \
  "${SRC}/" "${DEST}/"
chown -R indus:indus "${DEST}"
sudo -u indus bash -lc "cd '${DEST}' && npm install"
echo "Code updated. Credentials, data, and nginx were not changed."

if [[ "${RESTART}" -ne 1 ]]; then
  echo "Not restarting. When you are ready:"
  printf '  sudo systemctl restart'
  printf ' %s.service' "${UNITS[@]}"
  printf '\n'
  echo "Then: curl -fsS http://127.0.0.1:41731/api/session"
  echo "Rollback: sudo bash ${SRC}/deploy/release-rc1.sh --rollback ${STAMP}"
  exit 0
fi

restart_args=()
for name in "${UNITS[@]}"; do restart_args+=("${name}.service"); done
systemctl restart "${restart_args[@]}"
sleep 2
curl -fsS http://127.0.0.1:41731/api/session >/dev/null
echo "Hub answered /api/session."
for name in "${UNITS[@]}"; do
  systemctl is-active --quiet "${name}.service" || echo "NOT ACTIVE: ${name}.service"
done
echo "Rollback: sudo bash ${SRC}/deploy/release-rc1.sh --rollback ${STAMP}"
