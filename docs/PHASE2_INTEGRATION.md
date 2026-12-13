# Phase 2 integration candidate

Branch: `claude/phase-2-integration-candidate`. It is built on the Phase 1 release (`claude/indus-unified-release`, [PR #23](https://github.com/mafzalkalwardev/indus-ops/pull/23)).

**A review candidate, not a release.** It must not be deployed together with Phase 1, and it is not proposed for `main` until the owner decisions below are made. No Codex branch was modified. Every merge and resolution here exists only on this branch.

## Branches merged

| Session | Branch | Head | Based on | PR | Conflicts with Phase 1 |
|---|---|---|---|---|---|
| 1 Backend | `codex/phase-2-autonomous-operations` | `32f716e` | #21 head `5f3118a` | [#22](https://github.com/mafzalkalwardev/indus-ops/pull/22) → `codex/backend-operations` | `indus-bot-core/src/service.ts` (async route guard line) |
| 3 Personality | `codex/phase-2-adaptive-intelligence` | `a4e435c` | #18 head `af080d2` | none | `indus-ops/package.json`, `package-lock.json`, `indus-ops/src/index.ts`, `indus-ops/src/page.ts` |
| 2 Frontend | `codex/phase-2-digital-headquarters` | `981e838` | #20 head `613fa68` | [#24](https://github.com/mafzalkalwardev/indus-ops/pull/24) → `codex/indus-console` | `indus-ops/src/page.ts` (navigation) |
| 4 Voice | `codex/phase-2-natural-voice` | `8415855` | #15 `603189f` | [#25](https://github.com/mafzalkalwardev/indus-ops/pull/25) → `cursor/portable-engine-a37a` | `indus-ops/src/index.ts` (route registration) |

All four were written before the Phase 1 fixes in PR #23. Every one conflicts with them, so none can be merged on its own base. The resolutions here keep every Phase 1 security and reliability fix:

- The async route guard on the hub, the bots and the internal router.
- The public proxy allowlist and credential header stripping.
- The bot ID validation.
- Loopback-only `trust proxy`.
- The security headers.
- The intelligence store under `DATA_DIR/intelligence`.

### Resolutions that need each session's attention

- **Session 1** (`service.ts`): `serveAssessment(...)` stays, and the internal router stays wrapped: `const internal = guardAsyncRoutes(express.Router())`.
- **Session 3** (`page.ts`): Phase 1 (#20) moved Owner memory to its own tab. Taking the Phase 2 side would call `loadMemory()` in the voice view, where it no longer exists: a ReferenceError. The candidate keeps the Phase 1 voice view, applies the Phase 2 survey text and drops the free-text import handler. Dependency spec: kept as `file:../indus-engine`, so the lockfile is unchanged from Phase 1.
- **Session 2** (navigation): both tab sets kept. The Personality tab sits after Memory.
- **Session 4** (`index.ts`): `registerIntelligence(...)` and the opt-in `registerLive(...)` are both registered before the JSON error handler.

## Integration fix on this branch

`5f42f1e`: **one intelligence store.**

`registerAdaptive` and `local-owner.ts` opened the engine at `DATA_DIR` with the raw owner key. Phase 1 stores intelligence at `DATA_DIR/intelligence` under `engineKey(ownerKey)`, an HMAC-derived key. Merged unchanged, the hub would have kept two encrypted stores for each workspace:

- Personality versions approved in the Personality tab would not exist for `/api/owner/adaptive`, and the reverse.
- The raw key would serve two purposes.

Both entry points now use `intelligenceRoot` and `engineKey` from `indus-ops/src/intelligence-routes.ts`. A live probe confirmed it: a proposal made through the Phase 1 route appears in the adaptive API's proposal list, and after owner approval the adaptive API returns version 2 with the approved setting.

## Findings

| Severity | Session | Finding | Recommendation |
|---|---|---|---|
| High (fixed here) | 3 | Two encrypted stores and key reuse, described above | Adopt `intelligenceRoot` and `engineKey` on the branch |
| Owner decision | 3 | Survey import policy conflict. Phase 2 retires HTTP imports: `POST /api/owner/survey` answers 410, and `local-owner.ts` imports locally only with `--attest-independent-approved`. Phase 1 ships an owner-authenticated HTTP import of the coded CSV/ZIP (`POST /api/v1/workspaces/:ws/survey` with a consent header) and its Personality tab controls. The candidate contains both. | The owner chooses one policy. If imports become local only, Session 3 removes the Phase 1 HTTP import route and its upload controls, and keeps status, share and delete. |
| Medium | 2 | Five navigation tabs (Boardroom, Workspaces, Workflows, Integrations, Models & hardware) open the Agent fleet overview. In the browser the heading reads "Command center" and the highlighted tab is Agent fleet. The navigation offers features that do not exist. | Hide them until they are built, or show a plain "Not built yet" page |
| Medium | 3 | Owner-approved free-text findings saved by Phase 1's `POST /api/owner/survey` stay in the `survey_findings` table but are no longer shown. `indus-ops/src/survey.ts` is now unused. | Decide whether to delete the legacy rows or show them labelled as unverified legacy notes, then remove the dead module |
| Low | 1 | `/api/internal/assessment` checks a 30-second freshness window and an HMAC, but keeps no record of used nonces. A captured request can be replayed inside that window. It is read-only, loopback-only and needs the assessment key. | Remember nonces for 30 seconds and refuse repeats |
| Low | 2 | `asset()` reads `headquarters.css` and `headquarters.js` from disk on every page request | Read once at module load |
| Low | 2 | On a 401, `api()` shows the sign-in form and the caller then calls `boot()` again | Leave one path in charge |
| Low (Phase 1) | 2 | `/favicon.ico` answers 404, and Chromium logs it as a console error | Serve an icon or add `<link rel="icon" href="data:,">` |
| Info | 4 | Live voice registers only with `INDUS_LIVE_VOICE=1` (404 otherwise, confirmed). It is owner-authenticated with CSRF, and the Python worker enforces offline model loading (`HF_HUB_OFFLINE`, `local_files_only`). | Keep it opt-in. See "Not verified". |
| Info | 1 | The assessment worker ticks every 5 s even with `INDUS_HOLD_JOBS=1`. It only runs owner-created, read-only assessments. Arming a schedule is refused outside the lab flag (403, confirmed). | None |

## Verification

Measured on candidate `eaaee5e`, which holds the four merges and the store fix on Phase 1 `0fd2d8d`:

| Check | Result |
|---|---|
| `npm test` | 141 passed in 22 workspaces (Phase 1: 118) |
| Typecheck: workspaces, `tsc -p indus-ops`, `tsc -p indus-commander-bot` | Pass |
| Generated hub page script | Parses. `headquarters.js` top-level names do not collide with Phase 1. |
| Staging fleet | 20 services healthy, 19 registrations |
| Phase 1 browser acceptance | 44/44 |
| Phase 2 probes (`/api/v2` auth and CSRF, assessment create and report, workforce, schedule arming refused, shared store, survey 410, live voice absent, Executive and Notifications views, Ctrl+K, 19-node fleet map) | All passed, apart from the pre-existing `favicon.ico` console 404 |

On `f090a7f` (Phase 1 head `4ed3fbf` merged in: backup, test-limit and staging-script changes, no service code): `npm test` and typecheck. Results are in the PR #23 coordination comment.

### Not verified

- Any voice inference, latency or barge-in. No Python voice stack and no model weights are here, and downloading them needs owner approval.
- Specialist readers against real bot databases (`INDUS_READ_*`).
- Real arm64 hardware.
- Production.

## Integration strategy

1. Phase 1 lands first: the owner reviews and merges PR #23, then deploys with `docs/DEPLOYMENT_HANDOVER.md`. Phase 2 stays out of that release.
2. Each session moves its branch onto the Phase 1 head (merge or rebase, whichever the session prefers), applies the resolution listed above for its files, and retargets its PR to `main`. Session 3 also adopts the shared-store fix.
3. Merge order, which keeps conflicts small:
   1. Session 1, autonomous operations: backend only.
   2. Session 3, adaptive intelligence: engine API, after the survey policy decision.
   3. Session 2, digital headquarters: frontend, after the placeholder tabs are fixed.
   4. Session 4, natural voice: opt-in. Last, once its Phase 1 provenance is confirmed.
4. Hotspots that need coordination before anyone edits them: `indus-ops/src/index.ts` (all four sessions and Phase 1), `indus-ops/src/page.ts` (Sessions 2 and 3 and Phase 1), `indus-bot-core/src/service.ts` (Session 1 and Phase 1), `indus-engine/src/intelligence.ts` (Session 3, which the Phase 1 routes depend on), and the root and `indus-ops` package manifests and lockfile.
5. A Phase 2 release needs:
   - The owner's decisions above.
   - The Session 2 and Session 3 fixes.
   - Session 4's branch, commit and test evidence.
   - A full `npm test`, staging fleet, browser acceptance and release rehearsal.
   - Its own PR and the owner's approval.
