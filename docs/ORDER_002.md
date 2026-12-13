# Order 002 · isolated release safety

Draft #19 targets PR #6. Keep production, main, #17, frontend, bridge, personality and voice branches unchanged. This is an isolated Linux rehearsal. There is no deployment approval.

## Evidence

Debian 13 x86-64, Node 22.22.0 (ABI 127), npm 11.19.1, Python 3.12.14. Clean git archives with cache-backed npm ci --offline, including the cached matching native SQLite prebuild. No installed node_modules tree copied from the checkout. An empty-cache offline bootstrap is unverified.

| Revision | Unit tests | Pruned runtime | Real local processes |
|---|---:|---|---|
| RC5 416be2098a102524cbc825267dd057d129b7f241 | 61 passed | Imports resolved | 20 healthy, 19 registered |
| #6 5d91fcfa66ea0d90e5511b05f4b97431a9db2c8f | 68 passed | Imports resolved | 20 healthy, 19 registered |

Each row passed an identity-specific HTTP /healthz check on each of the following services. The hub also had to persist the exact 19 service IDs and their current ephemeral URLs. Each run created new temporary service databases. Startup, registration and HTTP were real. Inference was mocked, jobs held and systemd actions simulated. No external adapters, paid calls, live DB migrations, production credentials or model downloads were exercised.

| Service | RC5 | #6 |
|---|---|---|
| indus-ops | pass | pass |
| indus-scheduler-bot | pass | pass |
| indus-analytics-bot | pass | pass |
| indus-backup-bot | pass | pass |
| indus-commander-bot | pass | pass |
| indus-competitor-bot | pass | pass |
| indus-content-bot | pass | pass |
| indus-crm-bot | pass | pass |
| indus-devops-bot | pass | pass |
| indus-inquiries-bot | pass | pass |
| indus-invoice-bot | pass | pass |
| indus-leads-bot | pass | pass |
| indus-mailforge-bot | pass | pass |
| indus-marketing-bot | pass | pass |
| indus-monitor-bot | pass | pass |
| indus-reports-bot | pass | pass |
| indus-security-bot | pass | pass |
| indus-seo-bot | pass | pass |
| indus-support-bot | pass | pass |
| indus-translator-bot | pass | pass |

## Reproduce from a clean checkout as an unprivileged user

Use a populated npm cache and a Node 22 executable first on PATH. The two revisions must be available locally. Supply Python 3.12 or later and a Linux filesystem supporting renameat2(RENAME_EXCHANGE). Run from the repository root.

```bash
set -euo pipefail
scratch="$(mktemp -d)"
for rev in 416be2098a102524cbc825267dd057d129b7f241 5d91fcfa66ea0d90e5511b05f4b97431a9db2c8f; do
  mkdir "$scratch/$rev"
  git archive "$rev" | tar -x -C "$scratch/$rev"
  (cd "$scratch/$rev"
   npm ci --offline --no-fund --no-audit
   npm test
   npm prune --offline --omit=dev --no-audit --no-fund
   node deploy/check-runtime.mjs .)
  python3 deploy/test-fleet.py "$scratch/$rev"
done
npm ci --offline --no-fund --no-audit
npm run typecheck --workspaces --if-present
python3 deploy/test-placement.py
for t in upgrade-symlink rollback-data-symlink node-modules-symlink release-fixture archive-verify production-artifact; do
  bash "deploy/test-$t.sh"
done
```

## Recovery invariants

- Snapshot the stopped installation under a private operator-owned backup root. Validate the exact install.tgz digest, manifest version and every extracted path, link and file hash. The manifest detects corruption within the trusted backup boundary. It is not a signature. No automatic fallback to older snapshots. RC3/RC4 and all other manifestless snapshots are ineligible.
- Require legacy lib/mailer and lib/shared or modern CJS and ESM shared directories. Load the actual mailer and check the workspace runtime imports. The historical omission is reproduced by removing a synthetic legacy shared directory, then asserting Node reports a missing relative dependency.
- Restore the tested dependency tree including nested packages. Keep .env, shared, data and service data unless an explicitly authorized data rollback is requested. These directories must be quiescent. Database files and sidecars are copied together. No live SQLite export is implied.
- Activate a fully prepared sibling via a single Linux directory exchange. The parent and backup root must be trusted, free of external writers and on suitable storage. Nested mount points, independent writers and unsupported filesystems require separate review. Atomic name exchange does not prove power-loss durability.
- Failed startup stops the candidate, rebuilds the previous code with current persistent files and checks health again. A failed rollback leaves diagnostics and the private recovery trees available. Keep services stopped after failed activation until an operator checks the retained tree and backup. Do not treat an error exit as successful deployment.
- The placement test failed twice before the fix, covering recursive operation mode and permission loss under a restrictive umask. The swap test replaces a directory immediately before open. Non-root ownership preservation was exercised. Privileged ownership transfer, real systemd restart, ARM64, Windows and production remain untested.

## Checkpoint 367e148a6be591532cc51cad6ca9e8cc4090649d

Both placement tests, five shell regressions and the core workspace typecheck passed. The production-artifact rehearsal passed all three real fleet probes after forced candidate failure, intact upgrade and explicit rollback. The recovered install loaded both legacy and current Nodemailer, and all three synthetic SQLite markers and integrity checks passed, including the newer service value and updated .env. Real probes use their own synthetic DATA_DIR. They verify executable startup independently of the file-preservation checks.

An earlier run was interrupted when the shell script was edited during execution. The successful rerun used a frozen git archive of the release scripts at the SHA above, with the same checkout as the pinned code source. Keep scripts immutable for the duration of a rehearsal. The large archive check rejected a truncated archive even after recomputing its digest. Fixture checks also rejected path traversal, missing manifests, checksum mismatches and missing legacy dependencies.

Review the privileged execution boundary before production. In particular the existing release process loads installed Node packages during validation, so an operator must not treat service-writable code as trusted root input. Deployment is outside this checkpoint.
