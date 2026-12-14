# Security and privacy review

The suite uses synthetic identities, state and model outputs. Existing defensive tests exercise authorization boundaries without weakening owner login or approvals. Native service ACLs, nginx/TLS, installed secrets and real owner data were outside the available environment.

| Area | Verified boundary or open work |
| --- | --- |
| Login, cookies, CSRF, expiry and sign-out (1–4) | Owner session, CSRF-gated mutations and browser sign-out are exercised. Sessions expire after seven days. Cookies use HttpOnly and SameSite=Lax; confirm `COOKIE_SECURE=1` through the target HTTPS proxy and test expiry at the browser. |
| Credentials and owner/agent roles (5–6) | Random synthetic tokens, separate role credentials, authenticated owner operations and signature checks run locally. Verify production identity, secrets and file modes privately. |
| Workspace isolation, memory encryption and key restoration (7–9) | Scope and intelligence tests use two workspaces. The backup fixture verifies copies of keys, ciphertext and SQLite. Restore with matching keys before accepting an upgrade from the actual production schemas. |
| Prompt injection, tool authority and outbound writes (10–12) | Assessment tools use registered capabilities, scoped readers and signed evidence. Mocked model output carries no permission to execute. Field and workflow fixtures do not establish equivalent behavior for live websites or all integrations. Keep jobs and outbound adapters held. |
| Microphone, audio bounds, speech authorization and recordings (13–16) | Fake-device consent and voice cancellation tests use synthetic data. Voice routes use owner auth, CSRF and request/queue bounds. Raw recordings need a separate retention/access review when real voice is enabled. The requested proactive permission flow is missing. |
| GitHub secrets and SQL/XSS/traversal/SSRF controls (17–21) | The archive is produced from tracked source. Existing fixtures cover canonical route boundaries, redirect denial, scoped queries, import validation and no-follow placement. A historical repository secret scan and comprehensive input coverage remain open. |
| Loopback binding, execution limits and congestion (22–24) | Local health checks use loopback. Assessment and voice queues enforce application limits. Native sustained load, worker RSS and disk growth remain open. |
| Replay, audit and destructive confirmation (25–27) | Assessment request IDs, expired leases and restricted replay have regressions. Review audit attribution and destructive confirmations across the actual production configuration before cutover. |
| Dependency vulnerabilities, public exposure and retention (28–30) | The dependency audit covers runtime and dev lockfile scopes. Public support and analytics are allowlisted. Review public assets with the target reverse proxy. Owner memory supports correction/deletion. Backup retention and offsite deletion need an owner-approved schedule. |

## Findings and disposition

| Finding | Disposition |
| --- | --- |
| Release health accepted a successful HTTP response without requiring an INDUS identity. | Release health now requires HTTP 200, `ok: true` and the expected service identity at a loopback address. The fleet fixture verifies correct responses and rejects a response from a different healthy INDUS service. |
| Registry advisories affected Vitest, `@vitest/mocker` and `tinypool` in the original development lockfile. | Moved workspace test tooling to Vitest 5.1.2 and regenerated the root lockfile. Both full and runtime dependency audits gate acceptance. Vitest requires Node 22.12+ on the Node 22 line. |
| Privileged release validation imports code from copied installed dependencies. | Open. Treat the installed tree and recovery snapshot as trusted input. Validate ownership and service-writable boundaries on the target rehearsal before running root-owned release operations. |
| Production source/identity and target-host evidence are unavailable. | Open. Recover installed sources privately and verify loopback, ACLs, secrets, proxy behavior and data retention on authorized isolated copies. |

Keep install, voice assets and backup keys private. A checksum verifies integrity within trusted custody. Establish separate owner custody for the offsite copy. [Recovery runbook](ROLLBACK_AND_RECOVERY.md)
