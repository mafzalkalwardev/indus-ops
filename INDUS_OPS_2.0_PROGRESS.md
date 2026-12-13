# INDUS Ops 2.0 progress

Branch: `cursor/ops-2-0-a37a`. This is not deployed and it is not merged.

## Phase 1 — reconciliation

| Source | Decision |
| --- | --- |
| `origin/main` `8676dd4` | Base. Includes Claude’s animated bot pages from pull request #4. |
| Pull request #5 `cursor/orchestration-a37a` | Kept. Commits `470494f` and `4ea9883` are in this branch. |
| Pull request #2 `cursor/fix-nginx-disk-a37a` | Kept the Nginx 1.24 listen line and the install-script change. Commit `b1612b1`. |
| Pull request #3 `cursor/bot-ui-a37a` | Not merged. It rewrites `indus-bot-core/src/ui.ts` and the scheduler page that Claude already replaced. The marketing media sentence and the support-widget admin note were copied across because they do not replace that UI. |

Working tree at the start of this branch was clean. All 21 workspace test suites passed before these commits and again after them. Two `tsc` errors in `indus-bot-core/src/service.ts` (lines 492 and 500, `detail` optional versus `null`) were already there and are unchanged. There is no lint script in the repo.

## Completed

- Durable event outbox and inbox, stable ids, deduplication, allowlisted sources, minimal payloads, dry-run isolation, pause holds, bounded dispatch retries, and restart reclaim of a `dispatching` row. Covered by `indus-ops/test/orchestration.test.ts` and `indus-bot-core/test/outbox.test.ts`.
- Workflow steps can wait on an earlier step. The disk-high drill waits for the security audit. `indus-ops/test/missions.test.ts`.
- Cancel marks unfinished steps `cancelled` and the scheduler can cancel a job that has not started. A running job is left to finish.
- Emergency stop refuses new live events and new missions. Audit rows record missions, assists, cancels, and the stop.
- Shared memory in the hub sqlite file: kinds, source, project isolation, owner-only sensitivity, and expiry for observations and conversations. `indus-ops/test/memory.test.ts`.
- Commander asks the hub for a mission instead of inventing tasks, and it recalls notes before planning. Inquiries recall notes before a draft. The model still cannot order publish, send, deploy, or apply-fix.
- Model router: light model stays `qwen2.5:3b`. A configured 7B plan model is not used unless `INDUS_ALLOW_LARGE_MODEL=1`. Paid or remote fallback names are rejected. `indus-bot-core/test/models.test.ts`. One shared inference lock remains. Calls already time out through `AbortSignal.timeout`.
- Inference manager: Ollama stays the backend unless `LLAMA_CPP_URL` is set. Hardware text is read for ARM64, NEON, RAM pressure, and disk. Thread count and concurrency are configurable, and tight memory forces one request. A residency budget refuses a model that cannot fit, and unloads older residents first. Context is clipped to a budget. KV-cache quantization is sent only to llama.cpp. A semantic cache is tenant-scoped, expires, and can be invalidated. LFM2.5-24B-A2B is described as a 24B MoE GGUF (about 2B active, 64 experts, top-4, LFM Open License v1.0, Q2_K_L about 9.5 GB) and stays off unless experimental, license, local-file, llama.cpp, RAM, and disk gates all pass. Nothing downloads it. NInfer and Basalt stay unused without a matching NVIDIA GPU. The benchmark scorer computes speed and JSON checks from a real observation and does not invent a model score. `indus-bot-core/test/inference.test.ts`.
- Assist requests go through the hub, only for read or draft tasks, with a depth cap of 2 and a 10-minute duplicate block.
- Missions tab on the hub reads workflows, dispatches, audit, recorded inference, CPU count, memory, and disk from the machine. Pause, resume, emergency stop, and cancel call the real endpoints. Numbers are omitted when the host cannot be read. They are not filled in.

## Commits

- `b1612b1` Keep the VPS install going when Nginx is 1.24 or the model download fails.
- `ef38b27` Wait for workflow dependencies and allow cancellation.
- `5acc6eb` Add shared memory, a local model router, and the missions board.
- Earlier on this branch: `470494f`, `4ea9883`.

## Operator benchmark, not re-run here

Reported from the Oracle ARM64 VPS (4 cores, 23 GiB usable RAM, 16 GiB available, 21 GB free disk, no GPU, no swap):

| Model | Speed | Total time | Tokens | Load | Peak RAM | Quality |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen2.5:3B | 13.36 tokens/sec | 13.15 s | 154 | not separated | not measured | no fabrication reported |
| Qwen2.5:7B | 6.18 tokens/sec | 50.28 s | 233 | 8.6 s cold | not measured | failed: claimed emails were sent and server logs were being reviewed |

These figures are stored in `indus-bot-core/src/reported-runs.ts`. This workspace did not repeat the run. Cold and warm were not both measured, and peak RAM was not measured, so the acceptance gate stays closed. Qwen2.5:3B remains the production default. Generated replies are capped at 160 tokens for specialist calls and 320 for plans, down from 700. That cap is not a measured speedup.

## Tests

`npm test` passed for all 21 workspaces. `tsc --noEmit` is clean on all 21 tsconfigs. No browser run against https://ops.induswebagency.com was done.

## RC5

RC4 still used unanchored rsync excludes. `--exclude shared` also matches `nodemailer/lib/shared`, so a rollback restored Nodemailer without the directory its mailer requires. RC5 anchors excludes to `/shared/`, `/data/`, `/.env`, and `/indus-*/data/`. Dependency trees, including nested `node_modules` and package-internal `shared` and `data` directories, are copied and restored whole. The release checks that Nodemailer's CJS entry loads after the copy and after rollback.

The operator then confirmed the same fix on the server. The pre-RC3 backup contained `node_modules/nodemailer/lib/shared/index.js`. Restoring that complete `node_modules` tree, with no `shared` or `data` excludes inside dependencies, let Nodemailer load as the `indus` user. All 20 production health endpoints returned HTTP 200, and the public dashboard returned HTTP 200. Databases, credentials, and shared memory were not replaced. v2.0.0-rc4 is not ready. v2.0.0-rc5 is the script with that behavior, and it was not deployed automatically.

## RC4

RC3 copied only the top-level `node_modules`. Nodemailer 10.6.6 is installed in `indus-bot-core/node_modules` because Mailparser keeps its own copy, so every service exited with `ERR_MODULE_NOT_FOUND` and the dashboard returned 502. Prune had not removed it. RC4 copies every `node_modules` tree, requires each runtime import to be declared and resolvable before production is stopped, and restores the snapshot if health checks fail. The scheduler now declares `better-sqlite3`. An isolated pruned copy started all 20 processes with `node --import tsx src/index.ts`. All 20 real `/healthz` endpoints passed, including the hub body `{"ok":true,"service":"indus-ops"}`. Rollback started them again and left the shared lock and approval sentinel in place. `npm audit --omit=dev` is still 0. The procedure is `docs/V2_0_0_RC4.md`. This is not deployed.

## Not done

- Per-bot tokens. Every bot still shares `INDUS_BOT_TOKEN`.
- A drawn dependency graph. The missions tab lists steps and their `depends_json`.
- Automatic assist from every specialist during a normal run. The endpoint exists; only an explicit request uses it.
- Recall from every bot. Commander and Inquiries call it. The others have `ctx.recall` and do not call it yet.
- A separate priority queue beyond the existing single inference lock.
- Cancelling a job that has already started.
- Quiet hours as a clock. Pause and emergency stop are the controls.
- Historical CPU, RAM, and disk charts.
- A live benchmark of Qwen2.5:7B or LFM2.5-24B-A2B. The scorer exists, and the only measured sample is a fixture. Do not set `INDUS_ALLOW_LARGE_MODEL` or `INDUS_ALLOW_EXPERIMENTAL` until a benchmark on this machine is reviewed. The GGUF is not downloaded.
- Production deploy.

## Rollback

Do not copy this branch to the server until it is reviewed. The new hub tables are `events`, `workflows`, `dispatches`, `audit`, `ops_flags`, `memories`, and `inference_log`. Bots gain `event_outbox`. Account and approval tables are not migrated. To roll back, check out the previous release and restart the hub, scheduler, commander, monitor, inquiries, and leads. Leave the sqlite files in place. Extra tables are ignored by the older code, and pending dispatches stop being retried.
