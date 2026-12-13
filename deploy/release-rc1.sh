#!/usr/bin/env bash
# Upgrade an existing INDUS install. Dry-run until --apply.
# Does not edit nginx, does not download a model, and does not delete data, .env, or shared/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DEST="${INDUS_DEST:-/opt/indus}"
SRC="${INDUS_SRC:-}"
BACKUP_ROOT="${INDUS_BACKUP_ROOT:-/var/backups/indus-ops}"
RELEASE_TAG="${INDUS_RELEASE_TAG:-v2.0.0-rc5}"
APPLY=0
RESTART=0
ROLLBACK=""
ROLLBACK_DATA=0
VERIFY_ONLY=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --restart) RESTART=1 ;;
    --rollback) ROLLBACK="${2:-}"; shift ;;
    --rollback-data) ROLLBACK_DATA=1 ;;
    --verify-only) VERIFY_ONLY="${2:-}"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

UNITS=(
  indus-ops indus-scheduler-bot indus-commander-bot indus-monitor-bot
  indus-seo-bot indus-mailforge-bot indus-inquiries-bot indus-leads-bot
  indus-reports-bot indus-marketing-bot indus-security-bot indus-backup-bot
  indus-devops-bot indus-content-bot indus-translator-bot indus-crm-bot
  indus-invoice-bot indus-support-bot indus-competitor-bot indus-analytics-bot
)

PORTS=(
  41731 41748 41749 41741
  41742 41743 41744 41745
  41746 41747 41751 41752
  41753 41754 41755 41756
  41757 41758 41759 41760
)

if [[ "${#UNITS[@]}" -ne 20 || "${#PORTS[@]}" -ne 20 ]]; then
  echo "The release must name exactly 20 INDUS services." >&2
  exit 1
fi

fixture() { [[ "${INDUS_FIXTURE:-}" == "1" ]]; }
direct() { [[ "${INDUS_DIRECT_START:-}" == "1" ]]; }

stop_units() {
  if fixture; then
    [[ ! -L "$DEST/.stopped-units" ]] || exit 1
    printf '%s\n' "${UNITS[@]}" > "${DEST}/.stopped-units"
    return
  fi
  if direct; then
    if [[ -f "${DEST}/.run/pids" ]]; then
      local pid
      while read -r pid; do
        kill "${pid}" 2>/dev/null || true
      done < "${DEST}/.run/pids"
      rm -f "${DEST}/.run/pids"
    fi
    return
  fi
  local args=() name
  for name in "${UNITS[@]}"; do args+=("${name}.service"); done
  systemctl stop "${args[@]}"
}

start_direct() {
  mkdir -p "${DEST}/.run"
  : > "${DEST}/.run/pids"
  local i name dir
  for i in "${!UNITS[@]}"; do
    name="${UNITS[$i]}"
    dir="${DEST}/${name}"
    (
      cd "${dir}"
      exec 9>&-
      set -a
      # shellcheck disable=SC1091
      source "${DEST}/.env"
      set +a
      export PORT="${PORTS[$i]}"
      exec node --import tsx src/index.ts
    ) >>"${DEST}/.run/${name}.log" 2>&1 &
    echo $! >> "${DEST}/.run/pids"
  done
}

start_units() {
  if fixture; then
    rm -f "${DEST}/.stopped-units"
    return
  fi
  if direct; then
    start_direct
    return
  fi
  local args=() name
  for name in "${UNITS[@]}"; do args+=("${name}.service"); done
  systemctl start "${args[@]}"
}

verify_dependencies() {
  local root="$1" dir found=0 failures=0
  while IFS= read -r dir; do
    [[ -n "${dir}" ]] || continue
    found=1
    if [[ -f "${dir}/lib/mailer/index.js" ]]; then
      if [[ ! -d "${dir}/lib/shared" ]]; then
        echo "Missing ${dir}/lib/shared." >&2
        failures=1
      elif ! node -e "require(process.argv[1]); require(process.argv[2])" "${dir}/lib/nodemailer.js" "${dir}/lib/mailer/index.js"; then
        echo "Could not load ${dir}/lib/nodemailer.js." >&2
        failures=1
      fi
    fi
    if [[ -f "${dir}/dist/cjs/nodemailer.js" ]]; then
      if [[ ! -d "${dir}/dist/cjs/shared" || ! -d "${dir}/dist/esm/shared" ]]; then
        echo "Missing ${dir}/dist/cjs/shared or ${dir}/dist/esm/shared." >&2
        failures=1
      elif ! node -e "require(process.argv[1])" "${dir}/dist/cjs/nodemailer.js"; then
        echo "Could not load ${dir}/dist/cjs/nodemailer.js." >&2
        failures=1
      fi
    fi
    if [[ ! -f "${dir}/lib/mailer/index.js" && ! -f "${dir}/dist/cjs/nodemailer.js" ]]; then
      echo "Unrecognized nodemailer layout at ${dir}." >&2
      failures=1
    fi
  done < <(find "${root}" -type d -path '*/node_modules/nodemailer' -prune -print)
  if [[ "${found}" -eq 0 ]]; then
    echo "Nodemailer was not in the copied dependency tree." >&2
    return 1
  fi
  [[ "${failures}" -eq 0 ]]
}

check_runtime() {
  local root="$1"
  node "${SCRIPT_DIR}/check-runtime.mjs" "${root}"
}

health_one() {
  local name="$1" port="$2" index="$3"
  if fixture; then
    [[ -n "${INDUS_HEALTH_DIR:-}" && -f "${INDUS_HEALTH_DIR}/${name}" ]] || return 1
    return 0
  fi
  if ! direct; then
    systemctl is-active --quiet "${name}.service" || return 1
  fi
  local attempt pid
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if curl --max-time 3 --retry 0 -fsS "http://127.0.0.1:${port}/healthz" >/dev/null 2>&1; then
      return 0
    fi
    if direct && [[ -f "${DEST}/.run/pids" ]]; then
      pid="$(sed -n "$((index + 1))p" "${DEST}/.run/pids")"
      if [[ -n "${pid}" ]] && ! kill -0 "${pid}" 2>/dev/null && [[ "${attempt}" -ge 2 ]]; then
        return 1
      fi
    fi
    sleep 1
  done
  return 1
}

health_all() {
  if fixture && [[ "${INDUS_PROBE_FLEET:-}" == 1 ]]; then
    python3 "$SCRIPT_DIR/test-fleet.py" "$DEST"
    return $?
  fi
  local failed=0 i
  for i in "${!UNITS[@]}"; do
    if ! health_one "${UNITS[$i]}" "${PORTS[$i]}" "${i}"; then
      echo "UNHEALTHY: ${UNITS[$i]} on port ${PORTS[$i]}" >&2
      failed=1
    fi
  done
  return "${failed}"
}

tree() { python3 "$SCRIPT_DIR/release-tree.py" "$@"; }

smoke() {
  verify_dependencies "$1" || return 1
  if ! fixture || [[ "${INDUS_PROBE_FLEET:-}" == 1 || -f "$1/indus-ops/src/index.ts" ]]; then
    local service
    for service in "${UNITS[@]}"; do
      [[ -f "$1/$service/src/index.ts" ]] || { echo "Missing $service entry point." >&2; return 1; }
    done
    check_runtime "$1" || return 1
  fi
}

if [[ -n "$VERIFY_ONLY" ]]; then
  verify_dir="$(mktemp -d)"
  trap 'rm -rf -- "$verify_dir"' EXIT
  tree unpack "$VERIFY_ONLY" "$verify_dir/root"
  echo "Archive verified."
  exit 0
fi

if (( EUID == 0 )) && { fixture || direct; }; then
  echo "Direct and fixture execution require a non-root user." >&2
  exit 1
fi
[[ "$DEST" = /* && "$DEST" != / && "$(realpath -e "$DEST")" == "$DEST" ]]
[[ "$BACKUP_ROOT" = /* && "$BACKUP_ROOT" != / && "$(realpath -m "$BACKUP_ROOT")" == "$BACKUP_ROOT" ]]
[[ "$BACKUP_ROOT/" != "$DEST/"* && "$DEST/" != "$BACKUP_ROOT/"* ]]
[[ -f "$DEST/.env" && ! -L "$DEST/.env" ]]
if [[ -n "$ROLLBACK" ]]; then
  (( APPLY == 0 )) || exit 2
  [[ "$ROLLBACK" =~ ^[0-9]{8}T[0-9]{6}Z(-[a-zA-Z0-9]+)?$ ]] || exit 2
elif (( ROLLBACK_DATA )); then
  echo "--rollback-data requires --rollback" >&2
  exit 2
fi

if [[ "$(id -u)" -ne 0 ]] && ! fixture && ! direct; then
  echo "Run with sudo so the backup can be root-only." >&2
  exit 1
fi

echo "Preflight"
if ! fixture && ! direct && [[ -z "$ROLLBACK" ]]; then
  command -v node >/dev/null
  node -e 'const major=Number(process.versions.node.split(".")[0]); if (major<22) { console.error("Node.js 22 is required, found "+process.version); process.exit(1); }'
  [[ -f "${DEST}/.env" ]] || { echo "Missing ${DEST}/.env. This script will not create credentials." >&2; exit 1; }
  python3 - "$DEST/.env" <<'PY'
import os, sys
path=sys.argv[1]
mode=os.stat(path).st_mode & 0o777
if mode & 0o077:
    raise SystemExit(f"{path} is readable by group or others ({oct(mode)}). Fix with chmod 600 before continuing.")
text=open(path).read().replace(" ", "")
for key, bad in (("INDUS_ALLOW_EXPERIMENTAL","1"), ("INDUS_ALLOW_LARGE_MODEL","1"), ("INDUS_ACCEPTANCE_PASSED","1"), ("INDUS_INFERENCE_BACKEND","llama.cpp")):
    if f"{key}={bad}" in text:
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
fi
[[ -d "${DEST}" ]] || { echo "Missing ${DEST}" >&2; exit 1; }
[[ -d "${DEST}/shared" ]] || { echo "Missing ${DEST}/shared. Refusing to continue." >&2; exit 1; }
echo "Preflight passed."

if [[ "$APPLY" -ne 1 && -z "$ROLLBACK" ]]; then
  echo "Dry run only. Re-run with --apply after this commit is tagged ${RELEASE_TAG}."
  exit 0
fi

umask 077
mkdir -p "$BACKUP_ROOT"
[[ -O "$BACKUP_ROOT" && ! -L "$BACKUP_ROOT" ]]
chmod 700 "$BACKUP_ROOT"
exec 9<"$BACKUP_ROOT"
flock -n 9 || { echo "Release already in progress." >&2; exit 1; }
WORK="$(mktemp -d "$(dirname "$DEST")/.indus-release.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
STAGE="$WORK/stage"
if [[ -n "$ROLLBACK" ]]; then
  tree unpack "$BACKUP_ROOT/$ROLLBACK" "$STAGE"
  smoke "$STAGE"
else
  if [[ -z "${SRC}" || ! -f "${SRC}/package.json" ]]; then
    echo "Set INDUS_SRC to the cloned ${RELEASE_TAG} directory." >&2
    exit 1
  fi
  if ! fixture && [[ ! -e "${SRC}/.git" ]]; then
    echo "INDUS_SRC must be a git checkout so the release tag can be verified." >&2
    exit 1
  fi
  if [[ -e "${SRC}/.git" ]]; then
    actual="$(git -C "${SRC}" rev-parse HEAD)"
    tagged="$(git -C "${SRC}" rev-parse "${RELEASE_TAG}^{commit}")"
    if [[ "${actual}" != "${tagged}" ]]; then
      echo "HEAD ${actual} is not ${RELEASE_TAG} (${tagged}). Refusing to deploy." >&2
      exit 1
    fi
    echo "Pinned ${RELEASE_TAG} at ${actual}."
  fi

  mkdir "$STAGE"
  if [[ -e "$SRC/.git" ]]; then
    git -C "$SRC" archive "$actual" | tar -x -C "$STAGE"
  else
    python3 "$SCRIPT_DIR/place-nofollow.py" --merge upgrade "$SRC" "$STAGE"
  fi
  echo "Installing and testing the release before production is stopped."
  if ! (cd "${STAGE}" && npm ci && npm test); then
    echo "The staged release failed install or tests. Production was not stopped." >&2
    exit 1
  fi
  if ! (cd "${STAGE}" && npm prune --omit=dev); then
    echo "Could not drop development packages from the staged install. Production was not stopped." >&2
    exit 1
  fi
  if ! smoke "$STAGE"; then
    echo "Pruned install cannot resolve runtime imports. Production was not stopped." >&2
    exit 1
  fi
fi

# Work only in an operator-private sibling. The fleet stays on the old tree
# until the complete candidate and a usable recovery source have both passed.
backup="$(mktemp -d "$BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")"
policy=upgrade
if [[ -n "$ROLLBACK" ]]; then
  policy=restore
  if (( ROLLBACK_DATA )); then policy=restore-data; fi
fi
stop_units
if [[ -z "$ROLLBACK" ]]; then
  if ! tree seal "$DEST" "$backup" || ! tree unpack "$backup" "$WORK/verified" ||
     ! smoke "$WORK/verified"; then
    echo "No verified backup. Original tree unchanged. Inspect $backup." >&2
    start_units && health_all || echo "Original fleet unhealthy." >&2
    exit 1
  fi
  echo "Backup verified: $backup"
else
  # Manual rescue must also work when the current installation cannot boot.
  rmdir "$backup"
  backup="$BACKUP_ROOT/$ROLLBACK"
fi
if [[ "${INDUS_FAIL_AFTER_SNAPSHOT:-}" == 1 ]] ||
   ! tree prepare "$STAGE" "$DEST" "$WORK/new" "$policy" ||
   ! smoke "$WORK/new"; then
  echo "Preparation failed before exchange. Original tree retained." >&2
  start_units && health_all || echo "Original fleet unhealthy." >&2
  exit 1
fi

# Keep both trees if any step after this point fails unexpectedly.
trap 'echo "Inspect recovery trees in $WORK and snapshot $backup" >&2' EXIT
tree exchange "$DEST" "$WORK/new"
if fixture && [[ "${INDUS_FAIL_RESTORE:-}" == 1 ]]; then
  echo "Injected restore failure. Fleet remains stopped." >&2
  exit 1
fi
if fixture && [[ "${INDUS_BREAK_STARTUP:-}" == 1 ]]; then
  mv "$DEST/indus-ops/src/index.ts" "$DEST/indus-ops/src/index.disabled"
fi
if ! start_units || ! health_all; then
  echo "Startup failed. Stopping the candidate." >&2
  stop_units
  if [[ -n "$ROLLBACK" ]]; then
    echo "Rollback unhealthy. Fleet remains stopped." >&2
    exit 1
  fi
  # Preserve state created during startup. Never restore an older DB implicitly.
  tree prepare "$WORK/verified" "$DEST" "$WORK/recovery" restore
  smoke "$WORK/recovery"
  tree exchange "$DEST" "$WORK/recovery"
  if ! start_units || ! health_all; then
    stop_units
    echo "Recovery unhealthy. Fleet remains stopped." >&2
    exit 1
  fi
  echo "Restored previous release. All 20 health checks passed." >&2
  exit 1
fi
trap 'rm -rf -- "$WORK"' EXIT
echo "All 20 health checks passed. Recovery ID: ${backup##*/}"
