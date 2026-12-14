# Rollback and recovery

The release uses a locked Linux directory exchange. It snapshots the stopped current installation under `/var/backups/indus-ops/<recovery-id>` with a manifest and archive digest. Startup failure automatically tries the previous code and carries forward current persistent state. The isolated test exercises old and current dependency layouts, startup failure, upgrade, explicit rollback, newer state retention and SQLite integrity.

Before cutover, use the pinned candidate's backup utility for a fresh online SQLite copy with WAL capture. The data backup includes `.env`, shared and per-service databases, role tokens and encryption keys. Copy it to separately controlled storage and rerun verification there. The authorized operator keeps recovery IDs, state copy times, file ownership and model/source manifests in private records.

```bash
INSTALL_DIR=/opt/indus bash /root/indus-release/deploy/backup.sh
bash /root/indus-release/deploy/backup.sh --verify "$DATA_BACKUP"
bash /root/indus-release/deploy/release-rc1.sh --verify-only "/var/backups/indus-ops/$RECOVERY_ID"
```

For an authorized code-only rollback, validate that the snapshot contains the accepted Fleet and voice implementation and then run `bash /root/indus-release/deploy/release-rc1.sh --rollback "$RECOVERY_ID"`. Validate service identity and check that newer owner state and its keys remain available. Investigate if health recovery fails. Keep the retained trees and logs private. Use disposable directories and copied databases for data restoration. Live replacement with older data requires separate approval.

No fresh production backup, independent offsite verification or real data restore was available for Order 004. Use [the private collector procedure](FINALIZATION_HANDOFF.md#production-only-source-recovery) to preserve the installed source before reconciliation.
