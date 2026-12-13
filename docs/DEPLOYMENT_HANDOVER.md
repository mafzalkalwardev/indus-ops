# INDUS v2.0.0-rc6 production deployment handover

Release: the head of [PR #23](https://github.com/mafzalkalwardev/indus-ops/pull/23) on `claude/indus-unified-release`. The exact commit SHA is in the handover comment on PR #23. Deploy that SHA only.

Target: `https://ops.induswebagency.com`, installed at `/opt/indus`, Ubuntu 24.04 arm64.

**Not deployed.** This handover was prepared in a cloud session without VPS access. Production deployment needs the owner's authorization and an engineer with root on the VPS. Nothing here has been run on the production server.

## What this release changes on the server

- The code in `/opt/indus`, swapped atomically after a verified snapshot. `.env`, `shared/`, `data/`, `indus-*/data/`, `.git` and `backups/` are carried over unchanged.
- The 20 `indus-*` systemd units are stopped and started, and nothing else.
- The release does not edit nginx, TLS, DNS, `.env`, the Ollama model, other applications (`indus-law-chamber`, Voxyrn, Carrier Directory, PostgreSQL ingestion) or any schedule.

## Requirements

| Item | Requirement | How it was checked |
|---|---|---|
| Architecture | `aarch64` (arm64). `amd64` also works. | x86_64 native, plus arm64 under QEMU user-mode emulation with the official Node 22.23.5 arm64 build (see "Verification status"). Not on real arm64 hardware. |
| Node.js | 22.x. The same binary as `/usr/bin/node`, which the units run, and as `node` on root's `PATH`, which the release uses for `npm ci` and tests. Node 22 support ends on 30 April 2027. Moving to Node 24 is a separate change. | Release preflight refuses below 22. Tested on 22.23.5. |
| npm | The npm bundled with Node 22 (10.x) | |
| Native modules | `better-sqlite3` 11.10.0 downloads a prebuilt `linux-arm64` binary for Node ABI 127 during `npm ci`. If the download fails, it compiles with `build-essential` and `python3`, which `deploy/install-vps.sh` installs. `esbuild` installs `@esbuild/linux-arm64` from npm. | arm64 `npm ci` fetched both prebuilt binaries (aarch64 ELF) with no compiler. |
| System tools | `python3`, `git`, `tar`, `curl`, `flock` (util-linux), `systemd`, `sudo`, `sha256sum` | Used by the release and backup scripts |
| Ollama | `qwen2.5:3b` listed by `ollama list`. The release refuses to continue without it and never downloads a model. | Preflight |
| Network during the release | `registry.npmjs.org`, `github.com`, `objects.githubusercontent.com` and `release-assets.githubusercontent.com` (the `better-sqlite3` binary) | |
| Disk, `/opt` | The preflight needs 2 GB free on the `/opt/indus` filesystem. Plan for 3 × `du -sh /opt/indus` + 1 GB. The release builds a staged install, an unpacked copy of the snapshot and the candidate tree next to `/opt/indus`. | Measured: `node_modules` is 112 MB with development packages and 57 MB after pruning (arm64) |
| Disk, `/var/backups` | One compressed snapshot of the whole install (code and data) for each release in `/var/backups/indus-ops`, and data backups in `/var/backups/indus-data` | |
| Memory | The release runs `npm test` while production is still up. Check `free -m` before you start. | |

### Environment (`/opt/indus/.env`)

Names only. Never paste values into GitHub, logs or chat. Keep the file at `chmod 600`, owned by the service user.

- Already required, written by `deploy/install-vps.sh`: `HOST`, `INDUS_BOT_TOKEN`, `INDUS_SSO_SECRET`, `INDUS_ENCRYPTION_KEY`, `INDUS_SETUP_TOKEN`, `INDUS_SHARED_DIR`, `HUB_URL`, `SCHEDULER_URL`, `INDUS_LLM_PROVIDER`, `LLM_MODEL`, `OLLAMA_BASE_URL`, `LLM_TIMEOUT_MS`, `COOKIE_SECURE=1`, `WEBHOOK_SECRET`, `MAILFORGE_BASE_URL`. SMTP settings only if mail is configured.
- New and optional in this release. Leave them unset unless there is a reason:
  - `INDUS_OWNER_KEY`: without it, the hub creates `indus-ops/data/encryption.key` on first start.
  - `INDUS_COMMANDER_TOKEN` and `INDUS_SCHEDULER_TOKEN`: without them, the services create `shared/commander.token` and `shared/scheduler.token`.
  - Voice asset paths: `INDUS_KOKORO_ONNX`, `INDUS_KOKORO_VOICES`, `INDUS_PIPER_DIR`, `INDUS_WHISPER_DIR`, `INDUS_AFZAL_V2`, `INDUS_CHATTERBOX_NANO`, `INDUS_MODEL_ROOT` and `INDUS_ROOT`.
- Must not be enabled (the preflight refuses): `INDUS_ALLOW_EXPERIMENTAL=1`, `INDUS_ALLOW_LARGE_MODEL=1`, `INDUS_ACCEPTANCE_PASSED=1`, `INDUS_INFERENCE_BACKEND=llama.cpp`.
- Phase 2 switches that are not in this release. Leave them unset: `INDUS_LIVE_VOICE`, `INDUS_PHASE2_LAB`, `INDUS_ASSESSMENT_*`, `INDUS_READ_*`.
- `TRUST_PROXY=1` is not read by any code. The hub and the bots trust only a loopback proxy (nginx on the same host) for the client address. Sign-in rate limiting relies on that.

**The key files must be in every backup.** From this release on, `indus-ops/data/encryption.key` decrypts owner memory and the intelligence snapshots. Unless `.env` sets a key, `shared/encryption.key` decrypts bot settings. Lose a key and its data is gone. `deploy/backup.sh` now copies both.

## Procedure

Run everything as root in one shell (`sudo -i`). Keep the log of every step.

### 1. Preflight (read only)

```bash
uname -m
```

```bash
. /etc/os-release && echo "$PRETTY_NAME"
```

```bash
command -v node && readlink -f "$(command -v node)" && readlink -f /usr/bin/node && /usr/bin/node -v && node -v && npm -v
```

The two `readlink` lines must name the same file, and both versions must be 22.x.

```bash
python3 --version && git --version && free -m && df -h /opt /var/backups && du -sh /opt/indus
```

```bash
stat -c '%a %U %n' /opt/indus/.env && ollama list | grep 'qwen2.5:3b'
```

```bash
systemctl list-units 'indus-*' --all --no-pager
```

```bash
git -C /opt/indus rev-parse HEAD 2>/dev/null || echo "no .git in /opt/indus"
```

```bash
ls -la /var/backups/indus-ops /opt/indus/backups 2>&1 | head -40
```

Record what is live now. Do not treat an older RC3 or RC4 backup as a rollback source. The release takes and verifies its own snapshot before it changes anything.

### 2. Get the release source and pin it

```bash
git clone https://github.com/mafzalkalwardev/indus-ops.git /root/indus-release
```

```bash
cd /root/indus-release && git fetch origin claude/indus-unified-release && git checkout --detach <RELEASE_SHA>
```

```bash
git -C /root/indus-release rev-parse HEAD
```

The output must equal `<RELEASE_SHA>`. If the owner merges PR #23 first, fetch `main` and pin the same tree. Then tag it locally. Do not push the tag without the owner's approval.

```bash
git -C /root/indus-release tag v2.0.0-rc6 <RELEASE_SHA>
```

### 3. Fresh, verified data backup

Use the backup script from the release, not the copy in `/opt/indus/deploy`. That older copy can report success without copying any database.

```bash
INSTALL_DIR=/opt/indus bash /root/indus-release/deploy/backup.sh
```

It must end with `Verified backup in /var/backups/indus-data/<UTC time>`. Check it again by name:

```bash
bash /root/indus-release/deploy/backup.sh --verify /var/backups/indus-data/<UTC time>
```

The backup contains `.env` and the key files. Copy it off the server to storage only the owner controls before you continue.

### 4. Dry run (no changes)

```bash
INDUS_SRC=/root/indus-release INDUS_RELEASE_TAG=v2.0.0-rc6 bash /root/indus-release/deploy/release-rc1.sh
```

Expected: `Preflight passed.` and `Dry run only. Re-run with --apply ...`.

### 5. Apply

```bash
INDUS_SRC=/root/indus-release INDUS_RELEASE_TAG=v2.0.0-rc6 bash /root/indus-release/deploy/release-rc1.sh --apply 2>&1 | tee /root/indus-rc6-apply.log
```

Before production is stopped, the script:

1. Checks that the checkout is the tagged commit.
2. Builds it from `git archive`.
3. Runs `npm ci` and the full `npm test`, prunes development packages, and checks that every runtime import and the nodemailer layout resolve.

If any of that fails, it prints `Production was not stopped.` and exits.

Then it stops the 20 units, seals `/opt/indus` to `/var/backups/indus-ops/<Recovery ID>`, unpacks and checks the snapshot, prepares the candidate, swaps the trees atomically, starts the units and checks all 20.

| Last line | Meaning |
|---|---|
| `All 20 health checks passed. Recovery ID: <ID>` | Deployed. Record the ID. |
| `Restored previous release. All 20 health checks passed.` (exit 1) | The new release did not start. The previous tree runs again. Keep the log. |
| `Production was not stopped.` | Nothing changed. |
| `No verified backup. Original tree unchanged.` | Nothing changed. Inspect the snapshot it names. |
| `Recovery unhealthy. Fleet remains stopped.` | Go to Rollback with the ID from this run, or from the last successful run. |

### 6. Health and identity checks

The release itself checks `systemctl is-active` and an HTTP 200 from `/healthz`. This also checks that the right service answers on each port:

```bash
python3 - <<'PY'
import json, urllib.request
ports = {"indus-ops": 41731, "scheduler": 41748, "commander": 41749, "monitor": 41741, "seo": 41742,
         "mailforge": 41743, "inquiries": 41744, "leads": 41745, "reports": 41746, "marketing": 41747,
         "security": 41751, "backup": 41752, "devops": 41753, "content": 41754, "translator": 41755,
         "crm": 41756, "invoice": 41757, "support": 41758, "competitor": 41759, "analytics": 41760}
bad = 0
for name, port in ports.items():
    try:
        body = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=5))
        ok = body.get("ok") is True and body.get("service") == name
    except Exception as error:
        body, ok = str(error), False
    bad += not ok
    print("OK  " if ok else "BAD ", name, port, "" if ok else body)
print("All 20 services answered as themselves." if not bad else f"{bad} services failed.")
PY
```

```bash
systemctl --no-pager --failed 'indus-*'; journalctl -u indus-ops -p warning --since '-15 min' --no-pager | tail -40
```

Read the journal. Do not paste it anywhere public without checking it for secrets.

Public checks (read only):

```bash
curl -sI https://ops.induswebagency.com/ | grep -iE '^HTTP|x-frame-options|x-content-type-options|referrer-policy'
```

The expected response is `200` with `DENY`, `nosniff` and `same-origin`.

```bash
for p in /public/support/widget.js /public/analytics/pixel.gif /public/support/../../api/overview /public/support/api/internal/bots /bots/%3Cscript%3E/; do printf '%s %s\n' "$(curl --path-as-is -s -o /dev/null -w '%{http_code}' "https://ops.induswebagency.com$p")" "$p"; done
```

Expected: `200` for the widget and the pixel, `404` for both traversal paths, and `404` for the `<script>` bot name. Do not run a scanner or a load test against production.

### 7. Production acceptance (owner signed in, real browser)

Run these from a desktop browser and once on a phone. Use only reversible actions. Do not approve real outbound work, import real survey data or start missions as part of acceptance.

- [ ] The sign-in page loads over HTTPS. One wrong password shows "Those credentials do not match." The owner signs in.
- [ ] The dashboard shows 19 agents with statuses. Agent search filters the list.
- [ ] Each of the 19 agent pages opens from the dashboard through `/bots/<id>/` without a second sign-in, and its return link goes back to the hub.
- [ ] Missions, Approvals, Instructions, Voice, Memory and Personality each load without an error banner.
- [ ] Approvals: pending items are listed. Approve or reject only what the owner intends.
- [ ] Emergency stop (only if the owner agrees): Stop shows the fleet stopped. Resume immediately and check that the agents return to idle.
- [ ] Memory: save a test note in the personal workspace, confirm it does not appear in another workspace, then delete it.
- [ ] Personality: the four workspaces load. Propose a change, then Discard it. The version must not change. Do not approve real changes during acceptance.
- [ ] Survey import: confirm that it refuses to import without the consent box. Real survey data needs separate owner authorization and its own privacy check.
- [ ] Voice: the page says which voice assets are present. Where assets are missing, it must not claim that speech works.
- [ ] Phone: dashboard, an agent page and Approvals fit the screen without sideways scrolling.
- [ ] The browser console shows no errors apart from the known `favicon.ico` 404.
- [ ] Sign out returns to the sign-in page, and reloading does not restore the session.
- [ ] `indus-law-chamber` and the other applications on the server answer as they did before the release. Check only. Do not restart them.

### 8. After success

- Take a new data backup with step 3's commands and copy it off the server.
- Once that copy is safe, move the legacy `/opt/indus/backups` folder off the server.
- Report the Recovery ID, the release SHA, the health output and the checklist result on PR #23.
- A daily backup timer is a separate decision for the owner. This release does not install one.

## Rollback

Use a Recovery ID printed by `release-rc1.sh` on this server: a verified snapshot under `/var/backups/indus-ops/`.

Check that a snapshot is intact (no changes):

```bash
bash /root/indus-release/deploy/release-rc1.sh --verify-only /var/backups/indus-ops/<ID>
```

Roll the code back and keep today's data. This is the default: databases, `.env`, `shared/` and `backups/` stay as they are now.

```bash
bash /root/indus-release/deploy/release-rc1.sh --rollback <ID>
```

Roll code and data back to the snapshot. Everything written since the snapshot is lost, so this needs the owner's explicit approval:

```bash
bash /root/indus-release/deploy/release-rc1.sh --rollback <ID> --rollback-data
```

Both rollbacks stop the 20 units, swap the trees atomically, start the units and run all 20 health checks. A rollback never deletes the current install before the replacement passes its checks.

Restoring one database from `/var/backups/indus-data` is a manual operation for the owner to approve:

1. Stop the 20 units.
2. Copy the file from `install/<path>` back to `/opt/indus/<path>` with `cp -p`. This keeps the service user as the owner.
3. Remove that database's stale `-wal` and `-shm` files.
4. Start the units and run step 6.

## Verification status of this release

| Check | Result |
|---|---|
| `npm test`, 22 workspaces | Passed on x86_64 (all tests). Under arm64 emulation, 117 of 118 passed on the first run. The remaining test starts 8 Node processes at once and ran past its 5-second limit under emulation. It passes with the 60-second limit this release gives it. |
| Typecheck | Passed on x86_64 and under arm64 emulation |
| `npm ci` on arm64 | Passed with prebuilt `better-sqlite3` and `esbuild` arm64 binaries, no compiler needed |
| 20-service staging fleet | All 20 answer `/healthz` as themselves and the hub registers 19 bots. Passed on x86_64, and under arm64 emulation from the pruned (`--omit=dev`) install. |
| Browser acceptance (Chromium, 44 checks, synthetic owner) | 44/44 against the x86_64 fleet and 44/44 against the arm64-emulated fleet |
| Release rehearsal (`deploy/test-production-artifact.sh`) | Passed on the release tree: forced-failure recovery, upgrade, rollback, SQLite integrity, and `backups/` preserved through upgrade and rollback |
| Deploy regressions (8 shell scripts and the placement tests) | All passed as an unprivileged user |
| Real arm64 hardware, the production Node install, Ollama, TLS and nginx | **Not verified.** They exist only on the VPS. Steps 1 and 6 check them. |
| GitHub Actions | None configured on this repository |
