# INDUS hub integration contract v1

Session 1 · #21 on #15 · #16. The hub is the source for registry, workflow, dispatch and audit records. The scheduler owns job execution and timing. The core catalog defines allowed tasks. Session 2 owns rendering. Session 3 owns personality and private context. Session 4 owns voice sessions. No new production schedules, client credentials or external adapters are required for this contract.

## Owner requests

Use the existing same-origin hub session cookie. Send the CSRF value from GET /api/session in x-csrf-token on mutations. A fleet token does not authorize these routes. Handle 401 by signing in and 403 by stopping the action. The session is owner-wide. The operations feed is fleet-wide and must never be presented as a tenant-filtered feed.

| Request | Response and interpretation |
|---|---|
| GET /api/v1/operations?after=0 | Transactional snapshot with version, asOf, source, emergency, workspaces, agents, queue, missions, activity, next and more. Poll with after=next. Up to 100 audit rows per page, ascending by id. Drain more before waiting. A refresh also returns the latest 20 workflows. |
| GET /api/v1/missions/:id | One persisted mission report and ordered steps. 400 for malformed IDs, 404 for missing workflows. |
| GET /api/v1/workspaces/:workspace/daily | Fourteen daily workflow previews. Every row has active=false. matchesMinute only compares local wall-clock time. It cannot trigger a task. |
| PUT /api/v1/workspaces/:workspace/daily/:id | Replace one preview preference. Strict JSON fields below. Returns ok=true, active=false. Rejects live permission and additional fields. |
| GET /api/overview and /api/inbox | Existing fleet state, pause indication and pending approvals. Treat missing agent state as unavailable. Keep existing approval routes and confirmation UI. |
| GET /api/missions | Existing audit detail, event trace, model configuration and host information. Configuration is insufficient proof of healthy inference. |
| POST /api/control and /api/missions/:id/cancel | Existing owner controls and cancellation. Refresh status after the request. |
| GET /api/voice and /api/owner/memory | Existing voice readiness and private notes. Use the workspace selector for notes. Never copy private responses into the activity feed. |
| POST /api/voice/speak/stream and /api/voice/cancel | Existing speech and cancellation transport. Check readiness first. Chunk delivery does not certify native model streaming. |

Example body for PUT /api/v1/workspaces/agency/daily/briefing

```json
{"time":"07:00","timeZone":"Asia/Karachi","priority":3,"notifyAfterFailures":2,"permission":"preview"}
```

Valid workspaces are agency, carrier-directory, transports and personal, sourced from WORKSPACES. Priority is an integer from 1 to 5, highest first. The saved threshold is 1 to 100 failures. The preference is disabled or preview. The server validates the time zone with Intl. The default is Asia/Karachi. Existing scheduler cron entries remain unchanged. Notification delivery, business metrics and production activation are unavailable through these routes.

## Evidence and authorization

The operations snapshot includes registered task names and risk, last registration time and dispatch counts by status. Registration does not prove current liveness. The audit feed contains only id, at, actor and action. It omits event payloads, evidence text, owner notes, mission titles and task reasons. Report fields include id, raw status, created_at, updated_at, state, total, verified, failures and steps. Each step includes position, agent, task, status, attempts, jobId, updatedAt and verified.

- Planned means recorded. Dispatching means contacting the scheduler. Queued means a scheduler acknowledgment exists. None proves the worker is running.
- Completed requires all steps marked done with stored evidence. Evidence is screened by the hub and is not independent verification of a third-party side effect. Failed, cancelled and unverified are separate states. Partial results remain visible per step.
- GET /api/internal/commander/reports uses Commander role authentication and returns the latest 20 Commander-created reports only. The summary uses counts from these rows. Missing acknowledgments stay unverified. External digest, public actions and recursive planning/tick tasks are excluded from automatic delegation.
- Existing private personality interfaces are documented in PR #18 under docs/PERSONALITY.md. Use its trusted local workspace handle. No raw context, configuration mutation or private session handle is exposed by v1. The voice lab, bridge and AI OS require independent acceptance.

## Rehearsal

From this branch under Node 22, run npm ci, npm test, npm run typecheck --workspaces --if-present, node_modules/.bin/tsc -p indus-ops, node_modules/.bin/tsc -p indus-commander-bot and node scripts/check-operations.mjs. The last command starts a real local hub twice with temporary SQLite state and synthetic credentials.

Run bash scripts/check-candidate.sh with the referenced commits available locally. It builds a temporary archive from HEAD and applies only the branch-specific patches for release #19 a1297fd, console #20 613fa68 and personality #18 af080d2. It runs unit tests, type checks, HTTP and restart checks, prunes development packages, checks imports and boots all services with jobs held. It never updates Git refs. The candidate excludes unpushed work and the external bridge. This compatibility check does not rerun every release failure scenario against the combined tree.

### Tested revisions

The combined rehearsal exited successfully on Linux x86-64 with Node 22.22.0 at backend edd3ef6103ef9d09776538d49b2aebe082e510f3. The script pins the other three full SHAs. All 107 tests across 22 workspaces passed. Core and engine type checks and explicit hub and Commander TypeScript checks passed. The real temporary hub denied anonymous, fleet and invalid-CSRF access, retained owner settings and a planned mission across restart, and returned the same mission through the authorized Commander role. All 20 pruned services answered identity checks and all 19 agents registered. No production verification was performed.

Remaining integration work includes per-specialist credentials beyond the existing shared fleet credential, tenant-scoped mission execution, worker-level progress and corrections, opt-in schedule execution, real connector acceptance, private context and voice session wiring, model benchmarks and offline cross-platform recovery. Keep the existing APIs and scheduler unchanged until those checks are complete.
