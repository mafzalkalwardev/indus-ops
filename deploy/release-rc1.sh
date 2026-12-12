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

# Anchored to the transfer root. An unanchored "shared" or "data" also matches
# nodemailer/lib/shared and other files inside installed packages.
PERSIST_EXCLUDES=(
  --exclude '/shared/'
  --exclude '/data/'
  --exclude '/.env'
  --exclude '/indus-*/data/'
)
# Source sync skips dependency trees, then copy_node_modules copies each one
# with no excludes. Rollback does not use SOURCE_EXCLUDES.
SOURCE_EXCLUDES=(
  "${PERSIST_EXCLUDES[@]}"
  --exclude '/.git/'
  --exclude '/node_modules/'
  --exclude '/*/node_modules/'
)

unit_args() {
  local args=() name
  for name in "${UNITS[@]}"; do args+=("${name}.service"); done
  printf '%s\n' "${args[@]}"
}

stop_units() {
  if fixture; then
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

copy_node_modules() {
  # npm does not hoist every production package. Nodemailer 10.6.6 lives in
  # indus-bot-core/node_modules because Mailparser still has its own copy.
  # The new trees are built in a root-only directory, then moved into place.
  # rsync never writes at the destination path, so a service-user symlink
  # cannot receive the copy. mv -T will not follow that symlink.
  local from="$1" to="$2" rel scratch parent dest attempt ok part
  scratch="$(mktemp -d)" || return 1
  chmod 700 "${scratch}" || { rm -rf "${scratch}"; return 1; }
  # This function is called as `if ! copy_node_modules`, which disables set -e.
  # Every scratch copy is checked before any destination tree is removed.
  while IFS= read -r rel; do
    [[ -n "${rel}" ]] || continue
    mkdir -p "${scratch}/${rel}" || { rm -rf "${scratch}"; return 1; }
    rsync -a "${from}/${rel}/" "${scratch}/${rel}/" || { rm -rf "${scratch}"; return 1; }
  done < <(cd "${from}" && find . -type d -name node_modules -prune -printf '%P\n')
  while IFS= read -r rel; do
    [[ -n "${rel}" ]] || continue
    parent="${to}"
    local IFS=/
    read -ra parts <<< "${rel}"
    unset IFS
    local i
    for ((i = 0; i < ${#parts[@]} - 1; i++)); do
      part="${parts[$i]}"
      if [[ -L "${parent}/${part}" ]]; then
        echo "Refusing to copy through a symlink at ${parent}/${part}." >&2
        rm -rf "${scratch}"
        return 1
      fi
      if [[ ! -d "${parent}/${part}" ]]; then
        mkdir "${parent}/${part}" || { rm -rf "${scratch}"; return 1; }
      fi
      parent="${parent}/${part}"
    done
    # Open the parent directory itself. A symlink swapped in for that parent
    # fails the open instead of receiving the root rm or mv.
    if ! python3 "${SCRIPT_DIR}/place-nofollow.py" "${parent}" "${parts[-1]}" "${scratch}/${rel}"; then
      echo "Could not place ${rel} without following a symlink." >&2
      rm -rf "${scratch}"
      return 1
    fi
  done < <(cd "${scratch}" && find . -type d -name node_modules -prune -printf '%P\n')
  rm -rf "${scratch}"
  return 0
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
      elif ! node -e "require(process.argv[1])" "${dir}/lib/nodemailer.js"; then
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
  node "${SRC}/deploy/check-runtime.mjs" "${root}"
}

lock_backup() {
  local dir="$1"
  chmod 700 "${dir}"
  chmod 700 "${BACKUP_ROOT}"
  find "${dir}" -type d -exec chmod 700 {} +
  find "${dir}" -type f -exec chmod 600 {} +
  if [[ "$(id -u)" -eq 0 ]]; then
    chown -R root:root "${BACKUP_ROOT}" "${dir}"
  fi
}

verify_archive() {
  local dir="$1" list status
  list="$(mktemp)"
  chmod 600 "${list}"
  if ! sha256sum -c "${dir}/install.tgz.sha256"; then
    rm -f "${list}"
    echo "Backup checksum did not match." >&2
    return 1
  fi
  # Write the full listing first. Piping tar into grep -q closes the pipe early
  # and tar exits 141 under pipefail even when the archive is valid.
  tar -tzf "${dir}/install.tgz" > "${list}"
  status=$?
  if [[ "${status}" -ne 0 ]]; then
    rm -f "${list}"
    echo "Backup archive could not be listed (exit ${status})." >&2
    return 1
  fi
  local missing=0
  grep -E -q '(^|/)\.env$' "${list}" || missing=1
  grep -E -q '(^|/)shared/' "${list}" || missing=1
  grep -E -q 'shared/llm\.sqlite' "${list}" || missing=1
  grep -E -q 'node_modules/' "${list}" || missing=1
  grep -E -q '(^|/)data/' "${list}" || missing=1
  rm -f "${list}"
  if [[ "${missing}" -ne 0 ]]; then
    echo "Backup is missing .env, shared/llm.sqlite, node_modules, or data." >&2
    return 1
  fi
  return 0
}

snapshot_install() {
  local dir="$1"
  if ! mkdir -p "${dir}"; then
    echo "Could not create ${dir}." >&2
    return 1
  fi
  lock_backup "${dir}"
  if ! tar -C "${DEST}" -czf "${dir}/install.tgz" .; then
    echo "Could not write the backup archive." >&2
    return 1
  fi
  if ! sha256sum "${dir}/install.tgz" > "${dir}/install.tgz.sha256"; then
    echo "Could not write the backup checksum." >&2
    return 1
  fi
  lock_backup "${dir}"
  if ! verify_archive "${dir}"; then
    return 1
  fi
  return 0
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
  local failed=0 i
  for i in "${!UNITS[@]}"; do
    if ! health_one "${UNITS[$i]}" "${PORTS[$i]}" "${i}"; then
      echo "UNHEALTHY: ${UNITS[$i]} on port ${PORTS[$i]}" >&2
      failed=1
    fi
  done
  return "${failed}"
}

refuse_symlink_parent() {
  local cursor
  cursor="$(dirname "$1")"
  while [[ "${cursor}" != "/" && "${cursor}" != "." ]]; do
    if [[ -L "${cursor}" ]]; then
      echo "Refusing to restore through a symlink at ${cursor}." >&2
      return 1
    fi
    cursor="$(dirname "${cursor}")"
  done
}

replace_file() {
  local src="$1" dest="$2" attempt stage
  refuse_symlink_parent "${dest}" || return 1
  if [[ -L "${src}" || ! -f "${src}" ]]; then
    echo "Refusing to restore ${src} because it is not a regular file." >&2
    return 1
  fi
  stage="$(mktemp)" || return 1
  if ! cp -a "${src}" "${stage}"; then
    rm -f "${stage}"
    return 1
  fi
  if [[ -s "${src}" && ! -s "${stage}" ]]; then
    rm -f "${stage}"
    echo "Refusing to replace ${dest} with an empty copy." >&2
    return 1
  fi
  if ! python3 "${SCRIPT_DIR}/place-nofollow.py" "$(dirname "${dest}")" "$(basename "${dest}")" "${stage}"; then
    rm -f "${stage}"
    echo "Could not place ${dest} without following a symlink." >&2
    return 1
  fi
  if [[ -L "${dest}" || ! -f "${dest}" ]]; then
    echo "Refusing a symlink at ${dest}." >&2
    return 1
  fi
}

replace_tree() {
  local src="$1" dest="$2" attempt stage
  refuse_symlink_parent "${dest}" || return 1
  if [[ -L "${src}" || ! -d "${src}" ]]; then
    echo "Refusing to restore ${src} because it is not a real directory." >&2
    return 1
  fi
  stage="$(mktemp -d)" || return 1
  if ! cp -a "${src}" "${stage}/tree"; then
    rm -rf "${stage}"
    return 1
  fi
  if [[ ! -d "${stage}/tree" ]]; then
    rm -rf "${stage}"
    echo "Refusing to replace ${dest} before the copy exists." >&2
    return 1
  fi
  if ! python3 "${SCRIPT_DIR}/place-nofollow.py" "$(dirname "${dest}")" "$(basename "${dest}")" "${stage}/tree"; then
    rm -rf "${stage}"
    echo "Could not place ${dest} without following a symlink." >&2
    return 1
  fi
  rm -rf "${stage}"
  if [[ -L "${dest}" || ! -d "${dest}" ]]; then
    echo "Refusing a symlink at ${dest}." >&2
    return 1
  fi
}

restore_code() {
  local archive="$1" tmp
  tmp="$(mktemp -d)"
  tar -C "${tmp}" -xzf "${archive}"
  # Code and the dependency set that was tested with it. Leave the install's
  # own data, shared, and .env unless the operator asks to restore those too.
  # Excludes are anchored so nodemailer/lib/shared and package data directories
  # are restored with the rest of node_modules.
  if [[ -L "${DEST}" ]]; then
    echo "Refusing to restore through a symlink at ${DEST}." >&2
    rm -rf "${tmp}"
    return 1
  fi
  # Place each entry without following a directory symlink. rsync would write
  # and delete through one that the service user swapped in before this copy.
  if ! python3 "${SCRIPT_DIR}/place-nofollow.py" --merge restore "${tmp}" "${DEST}"; then
    rm -rf "${tmp}"
    return 1
  fi
  if [[ "${INDUS_FAIL_RESTORE:-}" == "1" ]]; then
    rm -rf "${tmp}"
    echo "Simulated restore failure after the files were copied." >&2
    return 1
  fi
  if ! fixture && ! verify_dependencies "${DEST}"; then
    rm -rf "${tmp}"
    echo "Restored dependencies are missing internal files." >&2
    return 1
  fi
  if [[ "${ROLLBACK_DATA}" -eq 1 ]]; then
    echo "Restoring data, shared, and .env from the snapshot."
    if [[ -L "${DEST}" ]]; then
      echo "Refusing to restore data through a symlink at ${DEST}." >&2
      rm -rf "${tmp}"
      return 1
    fi
    if [[ -e "${tmp}/.env" ]] && ! replace_file "${tmp}/.env" "${DEST}/.env"; then
      rm -rf "${tmp}"
      return 1
    fi
    if [[ -e "${tmp}/shared" ]] && ! replace_tree "${tmp}/shared" "${DEST}/shared"; then
      rm -rf "${tmp}"
      return 1
    fi
    if [[ -e "${tmp}/data" ]] && ! replace_tree "${tmp}/data" "${DEST}/data"; then
      rm -rf "${tmp}"
      return 1
    fi
    local bot name botdest
    for bot in "${tmp}"/indus-*; do
      [[ -d "${bot}/data" && ! -L "${bot}" && ! -L "${bot}/data" ]] || continue
      name="$(basename "${bot}")"
      botdest="${DEST}/${name}"
      if [[ -L "${botdest}" ]]; then
        echo "Refusing to restore data through a symlink at ${botdest}." >&2
        rm -rf "${tmp}"
        return 1
      fi
      if [[ ! -d "${botdest}" ]] && ! mkdir "${botdest}"; then
        rm -rf "${tmp}"
        return 1
      fi
      if ! replace_tree "${bot}/data" "${botdest}/data"; then
        rm -rf "${tmp}"
        return 1
      fi
    done
  fi
  rm -rf "${tmp}"
}

# The fleet was already stopped. A failed restore must still start it again.
# The exit status stays nonzero so the operator knows the restore did not verify.
abort_with_services() {
  echo "$1" >&2
  echo "Starting the 20 services again so they are not left stopped." >&2
  start_units || true
  exit 1
}

if [[ -n "${VERIFY_ONLY}" ]]; then
  if ! verify_archive "${VERIFY_ONLY}"; then
    exit 1
  fi
  echo "Archive verified."
  exit 0
fi

if [[ -n "${ROLLBACK}" ]]; then
  ARCHIVE="${BACKUP_ROOT}/${ROLLBACK}/install.tgz"
  [[ -f "${ARCHIVE}" ]] || { echo "Backup not found: ${ARCHIVE}" >&2; exit 1; }
  verify_archive "${BACKUP_ROOT}/${ROLLBACK}"
  stop_units
  if ! restore_code "${ARCHIVE}"; then
    abort_with_services "Rollback could not restore a complete dependency tree."
  fi
  start_units
  if ! health_all; then
    echo "Health failed after rollback. Starting the 20 services once more." >&2
    stop_units || true
    start_units
    if ! health_all; then
      if direct && [[ -d "${DEST}/.run" ]]; then
        tail -n 40 "${DEST}/.run/"*.log >&2 || true
      fi
      echo "Rollback restored code, but a service health check failed." >&2
      exit 1
    fi
  fi
  if [[ "${ROLLBACK_DATA}" -eq 1 ]]; then
    echo "Rolled back code, dependencies, data, shared, and .env from ${ROLLBACK}."
  else
    echo "Rolled back code and dependencies from ${ROLLBACK}. Current data, shared, and .env were kept."
  fi
  exit 0
fi

if [[ "$(id -u)" -ne 0 ]] && ! fixture && ! direct; then
  echo "Run with sudo so the backup can be root-only." >&2
  exit 1
fi

echo "Preflight"
if ! fixture && ! direct; then
  command -v node >/dev/null
  node -e 'const major=Number(process.versions.node.split(".")[0]); if (major<22) { console.error("Node.js 22 is required, found "+process.version); process.exit(1); }'
  [[ -f "${DEST}/.env" ]] || { echo "Missing ${DEST}/.env. This script will not create credentials." >&2; exit 1; }
  python3 - <<PY
import os
path="${DEST}/.env"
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

if [[ "${APPLY}" -ne 1 ]]; then
  echo "Dry run only. Re-run with --apply after this commit is tagged ${RELEASE_TAG}."
  exit 0
fi

if [[ -z "${SRC}" || ! -f "${SRC}/package.json" ]]; then
  echo "Set INDUS_SRC to the cloned ${RELEASE_TAG} directory." >&2
  exit 1
fi
if ! fixture && [[ ! -d "${SRC}/.git" ]]; then
  echo "INDUS_SRC must be a git checkout so the release tag can be verified." >&2
  exit 1
fi
if [[ -d "${SRC}/.git" ]]; then
  actual="$(git -C "${SRC}" rev-parse HEAD)"
  tagged="$(git -C "${SRC}" rev-parse "${RELEASE_TAG}^{commit}")"
  if [[ "${actual}" != "${tagged}" ]]; then
    echo "HEAD ${actual} is not ${RELEASE_TAG} (${tagged}). Refusing to deploy." >&2
    exit 1
  fi
  echo "Pinned ${RELEASE_TAG} at ${actual}."
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "${STAGE}" || true' EXIT
rsync -a "${SOURCE_EXCLUDES[@]}" "${SRC}/" "${STAGE}/"
echo "Installing and testing the release before production is stopped."
if ! (cd "${STAGE}" && npm ci && npm test); then
  echo "The staged release failed install or tests. Production was not stopped." >&2
  exit 1
fi
if ! (cd "${STAGE}" && npm prune --omit=dev); then
  echo "Could not drop development packages from the staged install. Production was not stopped." >&2
  exit 1
fi
if ! fixture && ! check_runtime "${STAGE}"; then
  echo "Pruned install cannot resolve runtime imports. Production was not stopped." >&2
  exit 1
fi

LOCK_FILE="${BACKUP_ROOT}/deploy.lock"
mkdir -p "${BACKUP_ROOT}"
chmod 700 "${BACKUP_ROOT}"
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  echo "Another INDUS upgrade holds ${LOCK_FILE}." >&2
  exit 1
fi

echo "Stopping the 20 INDUS services."
stop_units

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="${BACKUP_ROOT}/${STAMP}"
mkdir -p "${BACKUP_ROOT}"
chmod 700 "${BACKUP_ROOT}"
if [[ "$(id -u)" -eq 0 ]]; then
  chown root:root "${BACKUP_ROOT}"
fi
if ! snapshot_install "${BACKUP}"; then
  echo "Backup failed. Starting services again." >&2
  start_units
  exit 1
fi
echo "Backup verified: ${BACKUP}"
echo "Rollback without replacing newer data: sudo INDUS_SRC=${SRC} bash ${SRC}/deploy/release-rc1.sh --rollback ${STAMP}"

recover_copy() {
  echo "Copy failed. Restoring the code and dependencies from ${STAMP}, then starting services." >&2
  if ! restore_code "${BACKUP}/install.tgz"; then
    abort_with_services "Could not restore a complete dependency tree."
  fi
  start_units || true
  exit 1
}

if [[ "${INDUS_FAIL_AFTER_SNAPSHOT:-}" == "1" ]]; then
  echo "Simulated copy failure after the verified snapshot." >&2
  recover_copy
fi

if [[ -L "${DEST}" ]]; then
  echo "Refusing to copy through a symlink at ${DEST}." >&2
  recover_copy
fi
# Place each entry without following a directory symlink. rsync would write
# and delete through one that the service user swapped in before this copy.
if ! python3 "${SCRIPT_DIR}/place-nofollow.py" --merge upgrade "${STAGE}" "${DEST}"; then
  recover_copy
fi
if ! copy_node_modules "${STAGE}" "${DEST}"; then
  recover_copy
fi
if ! fixture && ! check_runtime "${DEST}"; then
  echo "Copied install cannot resolve runtime imports." >&2
  recover_copy
fi
if ! fixture && ! verify_dependencies "${DEST}"; then
  echo "Copied dependencies are missing internal files." >&2
  recover_copy
fi
if [[ "$(id -u)" -eq 0 ]]; then
  owner="$(stat -c '%u:%g' "${DEST}/.env")"
  find "${DEST}" \
    \( -path "${DEST}/shared" -o -path "${DEST}/shared/*" \
       -o -path "${DEST}/data" -o -path "${DEST}/data/*" \
       -o -path "${DEST}/.env" \
       -o -path "${DEST}/indus-*/data" -o -path "${DEST}/indus-*/data/*" \) -prune \
    -o -exec chown --no-dereference "${owner}" {} +
fi
echo "Code and tested dependencies copied. The install's shared/, data, and .env were not replaced."

# Test seam. A command here runs after the copy and before startup so a
# rehearsal can prove that a failed start restores the previous tree.
if [[ -n "${INDUS_BREAK_AFTER_COPY:-}" ]]; then
  echo "Breaking the copied tree before startup." >&2
  bash -c "${INDUS_BREAK_AFTER_COPY}"
fi

start_units
if ! health_all; then
  if direct && [[ -d "${DEST}/.run" ]]; then
    tail -n 30 "${DEST}/.run/"*.log >&2 || true
  fi
  echo "A service failed its health check. Restoring code and dependencies, then starting again." >&2
  stop_units || true
  if ! restore_code "${BACKUP}/install.tgz"; then
    abort_with_services "Could not restore a complete dependency tree."
  fi
  start_units || true
  if ! health_all; then
    echo "Services are still unhealthy after restoring the snapshot." >&2
    exit 1
  fi
  echo "Restored the previous code and dependencies. The current data was kept." >&2
  exit 1
fi
echo "All 20 services answered /healthz."
echo "Rollback without touching newer data: sudo INDUS_SRC=${SRC} bash ${SRC}/deploy/release-rc1.sh --rollback ${STAMP}"
