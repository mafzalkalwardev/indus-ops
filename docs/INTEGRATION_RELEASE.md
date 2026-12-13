# INDUS unified integration candidate

Branch `claude/indus-unified-release`. Coordination in #16. Muhammad Afzal keeps final authority over merge, tag and deployment. This document records what was integrated, what was fixed and what was actually run. Nothing here was deployed.

## Integration matrix

| Source | PR | Pinned SHA | Feature | Review | Tests on the combined tree | Status |
|---|---|---|---|---|---|---|
| codex/backend-operations | #21 | 5f3118a | Owner operations API, Commander dispatch safeguards (stacked on #15 → #11 → #6) | Reviewed, hub proxy defects fixed here | Unit, operations check, fleet probe, browser | Base of the branch |
| codex/order-002-release-safety | #19 | a1297fd | Recursive placement fix, manifest-verified rollback, fleet probes | Reviewed `place-nofollow.py` | Placement, 6 shell regressions, production-artifact rehearsal | Merged, no conflicts |
| codex/indus-console | #20 | 613fa68 | Unified dashboard, Commander and 18 specialist views | Reviewed in browser | 44 browser checks | Merged, no conflicts |
| codex/personality-intelligence | #18 | af080d2 | 19 personalities, encrypted workspace memory, coded survey engine | Reviewed survey/ZIP code | Engine tests plus new hub route tests | Merged, then hosted in the hub |
| codex/realtime-voice-intelligence | none | not pushed | Session 4 voice | Nothing to review | n/a | **Blocked: branch not on the remote** |
| #7 chatgpt/unified-ops-frontend, #10 AI bridge, #2, #3, #5 | open | various | Older UI, bridge dry run, superseded fixes | Not merged | n/a | Left separate on purpose |

Codex Phase 2 branches (`codex/phase-2-*`) were acknowledged after this candidate was cut and are not included.

## Defects found and fixed on this branch

| Severity | Defect | How it was found | Fix and proof |
|---|---|---|---|
| High | Unauthenticated `/public/support/../api/internal/*` reached bot internal APIs, and the hub forwarded the caller's own `Authorization` and `x-indus-sso` headers | curl against the staging fleet | Exact public route allowlist, credential headers stripped (`proxy-policy.ts`, 4 unit tests, live 404s) |
| High | Reflected XSS: `/bots/<script>` echoed the name into HTML for a signed-in owner | curl against staging | Bot IDs validated and escaped (live probe now returns "No such bot") |
| High | Hub process exits when any bot is down and the owner approves, rejects, instructs or pauses (Express 4 unhandled rejection on Node 22) | Killed one staging bot, clicked reject | `guardAsyncRoutes` + JSON error handler in bot-core for the hub and all bots. Live: 502 responses, hub stays up |
| Medium | Login limiter keyed on 127.0.0.1 behind nginx, so any 8 wrong guesses locked the owner out; successful sign-ins also counted | Code review, confirmed on staging (429) | `trust proxy: loopback`, counter cleared on success. Live: other clients can still sign in, 12 correct logins all succeed |
| Medium | Engine default store `<cwd>/indus-home/data` sits outside the paths an upgrade preserves, so an upgrade would delete owner intelligence | Release exclusion review | Store under `DATA_DIR/intelligence`, unit test |
| Medium | Analytics treated every visitor as 127.0.0.1 | Same proxy review | Bots trust loopback hops. Live: 3 hits counted as 2 visitors |
| Low | `/bots/crm` without trailing slash broke every relative API call on the page | Browser test | Redirect to `/bots/crm/` |
| Low | Inbox action path accepted arbitrary IDs and actions in the upstream URL | Review | Numeric ID and approve/reject/edit only |
| Low | No frame, nosniff or referrer headers on the hub | Review | Added |
| UX | Commander legend did not explain idle nodes; consent checkbox misaligned; survey panel allowed double submission | Screenshots, flaky test | Fixed |

## Completed functionality

The #18 engine opened no endpoint and left host authentication to integration. Owner-only routes under `/api/v1/workspaces/:workspace/` now expose personality versions, reviewed proposals, rollback, survey import (with an explicit consent header), sharing with Commander and deletion. A **Personality** tab in the hub drives them.

## Commands run on the final candidate (Linux x86-64, Node 22.23.5)

| Check | Result |
|---|---|
| `npm test` (all workspaces) | 118 passed in 22 workspaces |
| `npm run typecheck --workspaces --if-present`, `tsc -p indus-ops`, `tsc -p indus-commander-bot` | Pass |
| `node scripts/check-operations.mjs` | Owner auth, role checks, redaction and real hub restart passed |
| `npm prune --omit=dev` then `node deploy/check-runtime.mjs .` | Runtime imports resolved, `@indus/engine` loads in the pruned tree |
| `python3 deploy/test-fleet.py <pruned tree>` | 20 services healthy, 19 hub registrations |
| `python3 deploy/test-placement.py` and the six `deploy/test-*.sh` regressions (as a non-root user) | Pass. As root, three of them fail by design because root bypasses the permission faults they inject |
| `deploy/test-production-artifact.sh` (non-root, RC5 → f6ff52d) | Pass. Forced startup failure restored the previous release, then upgrade, explicit rollback and SQLite integrity checks passed with all 20 health checks |
| `deploy/staging-fleet.py` + `scripts/browser-acceptance.mjs` | 44/44 browser checks, three consecutive runs on one fleet |
| `npm audit --omit=dev` | 0 vulnerabilities. Dev-only: vitest/tinypool advisories, which need a breaking vitest 5 upgrade and are not in the runtime artifact |

All runs used synthetic owners, synthetic survey ballots, held jobs and mock inference. No mail, call, post or external business action was made.

Screenshots: `docs/screenshots/acceptance/`.

## Subsystem status

| Subsystem | Status | Evidence or blocker |
|---|---|---|
| Hub, auth, sessions, CSRF, 19 bot registrations | VERIFIED WORKING | Staging fleet and browser acceptance |
| Specialist pages, return-to-OPS navigation, SSO | VERIFIED WORKING | 19 pages, no console errors |
| Approvals (proposal, rejection), emergency stop, pause/resume, held instructions | VERIFIED WORKING | Browser acceptance. Approvals were rejected, never approved, in tests |
| Owner memory per workspace (isolation, correction, deletion) | VERIFIED WORKING | Browser acceptance |
| Personality versions and owner review | VERIFIED WORKING | Route tests and browser acceptance |
| Anonymous survey importer (CSV/ZIP, five-ballot rule, dedup, conflicts, deletion) | VERIFIED WORKING on synthetic data | No real survey data was imported |
| Upgrade, failed-start recovery and rollback | VERIFIED WORKING in an isolated rehearsal | Real systemd, root ownership transfer and the production host remain untested |
| Commander planning and delegation | PARTIALLY WORKING | Contract tests only. Live inference unavailable here |
| Local model inference (Ollama) | BLOCKED here | No model runtime or weights in this environment |
| Real-time voice (STT, TTS, barge-in, latency) | BLOCKED | Session 4 branch not pushed. No Kokoro/Piper/Whisper/Chatterbox weights or private references here. No benchmarks were run |
| Urdu, Sindhi and mixed-language voice | EXPERIMENTAL | Unchanged |
| Business integrations (Carrier Directory, Voxyrn, Mailforge, CRM, email) | IMPLEMENTED BUT UNVERIFIED | No credentials, so only dry-run paths were exercised |
| Portable engine on Windows and ARM64 | IMPLEMENTED BUT UNVERIFIED | Linux x86-64 only |

## Production deployment gates

| Gate | State |
|---|---|
| Reviewed integration candidate, regression tests, 20 staging services, frontend acceptance | Met on this branch |
| No unresolved exploitable critical security finding | Met for findings in this review |
| Fresh verified production backup, database consistency, rollback rehearsal on the real host | **Not met: no access** |
| Deployment credentials, correct target, disk and RAM on the host | **Not met: no access.** This environment has no SSH credentials, and its network policy does not allow ops.induswebagency.com |
| Owner approval of merge and release scope | **Pending** |

Production was not touched. To deploy, the owner or an operator with host access should merge after review, tag, then follow `docs/ORDER_002.md` and `deploy/release-rc1.sh` on the host with a fresh snapshot. Health checks must pass before the old tree is released.
