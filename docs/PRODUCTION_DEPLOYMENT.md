# Production deployment

**Cutover gate: BLOCKED.** Complete the source reconciliation, native ARM64 rehearsal, model and service acceptance, database-copy migration, offsite restore and security review before requesting specific cutover approval. The existing release implementation is documented in the [deployment handover](DEPLOYMENT_HANDOVER.md).

1. Recover the exact installed Fleet and local Kokoro source and its file metadata privately using `deploy/collect-source.py`. Confirm the deployed code can be restored and review the RC6 differences against the pinned source.
2. On an authorized Ubuntu 24.04 ARM64 host, verify Node 22.12+ and that root and the 20 systemd units resolve the intended Node binary. Run the acceptance command with isolated state, separate loopback ports and bounded processes. For Python voice workers verify Python 3.12, environment and asset permissions as the actual service identity. Record model versions, sizes, checksums and licenses with the owner. Keep keys and private references outside the report.
3. Check `df -Pk /opt/indus /var/backups`, `du -sk /opt/indus` and `free -m`. The release script refuses less than 2 GiB free on the install filesystem. Estimate staged install, temporary unpacked trees and snapshot headroom using three times the current install size plus 1 GiB as the existing planning allowance. Measure available RAM and peak rehearsal RSS with production workloads still running before setting a safe operator budget. Abort on a shortfall.
4. Verify the artifact using `sha256sum -c SHA256SUMS` from its evidence directory. Check that the root-owned source checkout is clean at the approved full SHA. Verify the source archive again after transfer. Run builds and tests in an unprivileged isolated checkout before invoking privileged release handling. Resolve the trust boundary for installed package imports that execute during privileged recovery.
5. Use the candidate `deploy/backup.sh` to take a fresh backup of `/opt/indus` under `/var/backups/indus-data`, verify it, and verify an independently controlled offsite copy. Check SQLite schema compatibility on a restored copy with matching keys. Confirm paused or held job policy for every unit and obtain the owner's specific cutover approval.
6. Use the same pinned checkout and tag for dry run and apply. The transaction builds and prunes dependencies, checks imports, acquires its release lock, stops the exact 20 units, saves a verified snapshot, exchanges trees atomically and checks HTTP identity on each unit before reporting the recovery ID.

## Approved operator invocation

Set `RELEASE_SHA` from the approved PR and machine report. In a root shell on the target host, use the following sequence only once all gates pass and the owner authorizes the cutover.

```bash
set -euo pipefail
checkout=/root/indus-release
tag=indus-finalization-004
git -C "$checkout" checkout --detach "$RELEASE_SHA"
test "$(git -C "$checkout" rev-parse HEAD)" = "$RELEASE_SHA"
test -z "$(git -C "$checkout" status --porcelain)"
git -C "$checkout" tag "$tag" "$RELEASE_SHA"
INDUS_SRC="$checkout" INDUS_RELEASE_TAG="$tag" bash "$checkout/deploy/release-rc1.sh"
INDUS_SRC="$checkout" INDUS_RELEASE_TAG="$tag" bash "$checkout/deploy/release-rc1.sh" --apply 2>&1 | tee /root/indus-finalization-004-apply.log
```

Verify all 20 unit identities, owner login, workspace isolation, Fleet fullscreen, consent-controlled voice and memory reads before recording acceptance. A health failure attempts code recovery while preserving current data. Keep the recovery ID and the private logs. The transaction does not provision or edit nginx or other applications. Activating schedules or outbound automation requires separate authorization. [Rollback runbook](ROLLBACK_AND_RECOVERY.md)
