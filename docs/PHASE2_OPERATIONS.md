# Phase 2 autonomous operations · draft #22

The hub stores assessments, attempts and events in the existing DATA_DIR hub SQLite database. Commander selects projections from registered catalog capabilities. Only the hub claims and commits tasks. The engine cannot run unrestricted bot jobs, send messages, accept payments, edit permissions, execute shell commands or deploy changes. The mission writes operational bookkeeping, never business records.

## Run in isolation

Use Node 22 and the root lockfile. From the repository root run the following in a clean checkout with a populated npm cache.

```bash
npm ci --offline --no-audit --no-fund
npm test
npm run typecheck --workspaces --if-present
node_modules/.bin/tsc -p indus-ops
node_modules/.bin/tsc -p indus-commander-bot
node scripts/demo-assessment.mjs
bash scripts/check-phase2.sh
```

The demo creates an isolated hub, Commander and six specialists on ephemeral loopback ports. Temporary SQLite rows and JSON files are synthetic. Service startup, role authentication, signed planning and read requests, session cookies, CSRF, duplicate submission and evidence aggregation are real. Jobs are held. Child processes get an explicit environment and no provider credentials. The rehearsal script requires Git object 4ed3fbff7aed152fbe082cbdf21176d500000c68 from PR #23. It combines the files in a temporary directory using git merge-tree, runs a generated regression there, checks the owner API across a restart, then verifies all 20 pruned services. It does not merge branches or modify a release.

## Owner API

Use the current hub owner cookie and send x-csrf-token on every mutation. Owner reports are cross-workspace. Never expose them as a tenant API. Agent callers cannot use a fleet credential here.

| Endpoint under /api/v2 | Contract |
|---|---|
| POST /assessments | Supply requestId, optional workspaces array, optional priority 1–5 (5 highest). The optional goal must equal the fixed objective from GET /assessments. Returns HTTP 202 with id. Reuse requestId for retries. |
| GET /assessments | Objective and 50 recent mission references |
| GET /assessments/:id | state (open, reported, cancelled), summary, executive, tasks, plan, missing, events. Match plan.evidence to tasks.id and events.correlationId to the mission. Reported means processing finished. Read summary.coverage and each task source before drawing conclusions. |
| GET /assessments/:id/summary?workspace=agency | Final counts only, scoped to the workspace. Verify the returned object with verifySummary(envelope, ownerKey, id, workspace) in assessment-summary.ts on the authenticated server within 60 seconds. Never distribute the key. A signature attests to origin, not business success. |
| POST /assessments/:id/cancel | Stop pending work, abort local reads and fence stale results |
| GET /dead-letters | Up to 100 exhausted tasks with mission correlation IDs |
| POST /assessments/:id/replay | Require task (numeric task ID) and approve=true. Only exhausted tasks in reported missions, up to two additional generations. |
| GET /workspaces/:workspace/tools | Catalog, constraints, configuration, registered capabilities and last result. A configured directory does not establish that a file exists. |
| GET /workforce | Per-agent attempt metrics, review proposals and subscriptions. Average and total worker time use milliseconds. Failure and success rates use attempts as denominator. Missing measurements and verified commercial outcomes remain null. |
| POST /proposals/:id/prepare | Require approve=true. Returns a local issue body, PR draft and runnable regression source. No GitHub publication, code execution or self-modification. Review in a disposable checkout. |
| POST /events | Owner injection with eventId, source, kind and workspace. Only fixed subscription pairs are accepted. The target is a read projection. Repetition deduplicates. |
| PUT /workspaces/:workspace/schedules/:template | Arm with enabled=true and approve=true in a dedicated lab only. Disarm with enabled=false. |

Example request body

```json
{"requestId":"morning-001","workspaces":["agency","carrier-directory","transports","personal"],"priority":4}
```

No workspace is inferred from free text. The fixed read objective covers each selected workspace. The hub binds agent identity and measurement to the catalog and checks the registered bot task. Without a configured Commander URL it plans locally from the same catalog. No local or paid model is required. The separate adaptive context interface in #26 remains owner-only. This code never forwards private context to a model, browser or agent.

## Execution and evidence

Eight open missions, three concurrent reads, one per agent, four seconds per attempt. A failed attempt waits two then four seconds. The third failure enters the dead-letter queue. A crash leaves a nine-second lease. A subsequent claim records interruption and retries within the same limit. Tickets prevent a late writer from changing a reassigned or cancelled task. The Phase 1 emergency stop gates claims and aborts local workers. The hub polls every five seconds. Use one hub per database.

Plans fan out across independent metrics. A positive site, security or backup finding can request one follow-up DevOps projection. Unique mission/workspace/tool rows prevent recursion. The report waits for all reads and dependent investigations to finish. A repeated error creates a review proposal. No automatic repair is authorized. The plan is a list of proposed actions only. Missing data never becomes a successful action.

### Reader bindings

Keep keys in the operator's secret store. Set only explicit per-process environment values. Never commit real records, key files or settings. All bindings default off.

- Bind one service database to one workspace with INDUS_ASSESSMENT_WORKSPACE and a unique INDUS_ASSESSMENT_KEY of at least 32 random characters. In the hub, bind INDUS_READ_AGENT_WORKSPACE, INDUS_READ_AGENT_URL and INDUS_READ_AGENT_KEY, replacing AGENT with the uppercase agent ID. The URL must match the registered numeric loopback origin exactly. Commander planning uses INDUS_READ_COMMANDER_URL and INDUS_READ_COMMANDER_KEY. Never reuse the fleet key. Approved service queries are aggregate-only. HMAC covers the request and reply. Nonces persist through the accepted clock window. Set INDUS_SYNTHETIC_DATA=1 on lab services.
- For exported evidence set INDUS_ASSESSMENT_DIR to an absolute trusted directory. Use WORKSPACE.TOOL.json, up to 4096 bytes, no links. Each file contains workspace, name, value (nonnegative safe integer), observed (Unix milliseconds, less than 24 hours old) and source (snapshot or synthetic). Use atomic replacement. The timestamp is operator-supplied. Data freshness and provider identity require independent verification. Do not store names, quotes or identifiers. No arbitrary path or SQL input is accepted.
- For explicitly authorized agency-only HTTP reads set INDUS_ALLOW_BUSINESS_READS=1 and configure INDUS_AGENCY_GITHUB_REPO (owner/repo, optional INDUS_AGENCY_GITHUB_READ_TOKEN) or INDUS_AGENCY_MAILFORGE_ORIGIN (numeric loopback HTTP origin) and INDUS_AGENCY_MAILFORGE_READ_TOKEN. GitHub open_issues_count includes PRs. MailForge counts the returned bulk-job history page using the existing service contract. Both issue GET only, reject redirects, cap bodies at 128 KiB and rate-limit a reader to one call per 1.5 seconds. Only mocked responses were tested. Never supply credentials to the demo.
- Carrier quality, ingest age, dispatch, finance, personal calendar, Voxyrn and Agent Line can consume scoped aggregates. Direct live access, raw carrier search, postings and browser automation remain unavailable. No endpoints or data are assumed.

### Scheduling

Phase 1 preview preferences remain authoritative for time, zone and priority. Use /api/v1/workspaces/:workspace/daily/:id and select preview before arming a lab assessment. The default zone is Asia/Karachi. Weekly review uses the Sunday evening slot. Daily assessments deduplicate by template, workspace and local date. A missed minute is not backfilled. No external notifications are sent. Lab operation requires INDUS_PHASE2_LAB=1, NODE_ENV other than production and INDUS_HOLD_JOBS other than 1. Leave this disabled on shared or live systems. Only a dedicated single-workspace lab may set INDUS_EVENT_WORKSPACE for Phase 1 accepted events. The cursor starts at the latest event and skips dry runs. Do not bind an unscoped shared fleet.

## Synthetic mission evidence

The standalone rehearsal used Node 22.22.0, npm 11.19.1 and the local Linux native SQLite binding. Of 56 eligible checks, seven returned synthetic observations. The other 49 were explicitly unavailable. The result was partial. No business outcome was verified. The examples below are fixture values, never owner data.

| Priority | Workspace | Proposed review | Evidence |
|---|---|---|---|
| 5 | agency | Investigate one failed site check | Signed Monitor SQLite count |
| 4 | carrier-directory | Check three rejected rows | Synthetic quality export |
| 3 | transports | Review one unpaid invoice | Signed Invoice SQLite count excluding the quote |

A missing provider is not retried as a failure. An invalid, stale or timed-out response is retried. See the task generation and attempt counts in the owner report. Repeated errors can prepare a review packet. Run the generated check only after review in a disposable checkout with Node 22 using node --import tsx --test followed by the generated .check.ts path. GitHub publication and changes to permissions always remain separate owner decisions.

## Boundaries

The assessment is a bounded read workflow, not a general instruction interpreter. There is no arbitrary URL, browser session, raw database query, arbitrary file path or production write interface. It does not run the older bot task merely because a capability is advertised. Some familiar business operations are represented only by snapshot counts. In particular no dispatch, lead follow-up, customer communication, payment, provider sync or recovery is applied. A reported workflow may contain no observations. Worker time measures elapsed time, not CPU, RAM or cost. Scope checks do not retrofit new credentials onto unrelated Phase 1 routes.

## Acceptance record

The standalone branch run passed 105 tests in 22 workspaces. The 15 focused tests passed again after the generated test changed. The earlier Vitest template passed as a test but the runtime scanner flagged its development import. The replacement uses the built-in Node runner. At backend 3fc5645bcc700ca2f9bdd85c34a5aad4d320f838 with #23 4ed3fbff7aed152fbe082cbdf21176d500000c68 the temporary tree 433497a571cff89806e22c1704ea0438b4118897 passed 133 workspace tests plus the generated regression, four TypeScript checks, owner authentication and restart, mission demo, pruned runtime imports, 20 service health checks and 19 hub registrations. No release, merge or deployment was performed. This rehearsal excludes other Phase 2 sessions and does not certify production.
