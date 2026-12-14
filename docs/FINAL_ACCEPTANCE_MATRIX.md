# Final acceptance matrix

The isolated acceptance run and its raw logs are linked from the draft PR. The classifications below refer to coverage of the pinned source with the expected checks passing. Review the machine report for failed checks. Production verification requires the native rehearsal and authorized owner access.

| Feature | Classification | Evidence or remaining gate |
| --- | --- | --- |
| Authentication and session handling | Integration tested with synthetic fixtures | Login, owner gating, CSRF and sign-out. Production HTTPS cookie and expiry exercise pending. |
| Executive Overview | Integration tested with synthetic fixtures | Render and partial-source error in Chromium. |
| Agent Fleet | Integration tested with synthetic fixtures | 19 registered services, graph rendering, search, selection and zoom. |
| Animated fullscreen network | Blocked | Candidate has event-driven graph pulses. Installed fullscreen implementation unavailable for reconciliation. |
| All 19 agent dashboards | Integration tested with synthetic fixtures | See the full-fleet browser evidence for route and per-service checks. |
| Commander operational reports | Integration tested with synthetic fixtures | Signed bounded assessment, priorities, evidence and missing coverage. |
| Agent-to-agent internal messages | Not implemented | Assessment dispatch and signed events are present. A durable peer conversation flow is missing from the verified tree. |
| Fleet speech permissions | Not implemented | Owner audition is authenticated. Proactive permission state for Allow, Later and Dismiss is missing. |
| Speaker visualization | Implemented but not hardware verified | Voice Studio reflects audition activity. Verified speaker attribution in Fleet conversations is pending. |
| Conversation transcript | Integration tested with synthetic fixtures | Boardroom owner minutes and typed audition turns are separate. No durable Fleet conversation transcript is available. |
| Voice Studio | Integration tested with synthetic fixtures | UI, simulated microphone input and separate lab WAV fixtures. |
| Nicole playback | Blocked | Support maps to `af_nicole`; the lab separately identifies `nicole-v2`. Installed adapter and approved assets required. |
| Commander AFZAL V2 playback | Blocked | Registry path verified. Real playback requires approved reference and Chatterbox runtime. |
| Specialist voice selection | Integration tested with synthetic fixtures | Registry and settings validation. Real voices require approved models. |
| Microphone capture | Integration tested with synthetic fixtures | Explicit click and hold with fake device. Real device permission rejection pending. |
| Local ASR and TTS | Implemented but not hardware verified | Flagged lab contract and synthetic interruption. Legacy ASR route refuses recognition. |
| Local LLM inference | Implemented but not hardware verified | Mock inference and configured Ollama provider. |
| Missions and workflow status | Integration tested with synthetic fixtures | Authenticated assessment progress and saved workflow previews. |
| Bounded delegation | Integration tested with synthetic fixtures | Registered assessment capabilities, retries and incomplete evidence. |
| Approval queues | Integration tested with synthetic fixtures | Owner action routes, rejection and explicit approval gating. |
| Emergency stop | Integration tested with synthetic fixtures | Fleet pause and per-turn voice cancellation exercised separately. Global Fleet audio Stop is missing. |
| Memory Center | Integration tested with synthetic fixtures | Workspace isolation, correction and deletion. |
| Personality review and rollback | Integration tested with synthetic fixtures | Proposal, approval, persistence and rollback. |
| Four business workspaces | Integration tested with synthetic fixtures | Agency, Carrier Directory, Transports and Personal. |
| Digital Boardroom | Integration tested with synthetic fixtures | Text-only agenda, invitations, interruption and private minutes. |
| Integration Center | Integration tested with synthetic fixtures | Local authenticated probes. Live external integrations remain unverified. |
| Model & Hardware Center | Integration tested with synthetic fixtures | Status and configured-asset display. Native metrics and model benchmarks pending. |
| Owner export and correction | Integration tested with synthetic fixtures | Owner-only intelligence paths, correction and isolated restore. |
| Backup, recovery and audit | Integration tested with synthetic fixtures | SQLite WAL copy, integrity checks, startup rollback and code-only rollback on disposable data. |
| Outbound automation and background schedules | Disabled pending approval | Jobs held in the rehearsal. Owner and provider approval required separately. |

## Service compatibility

`deploy/test-fleet.py` boots the 20 real processes on disposable loopback ports, verifies each response identity, and checks the hub registry. The production transaction fixture repeats the fleet checks after failed startup recovery, upgrade and explicit rollback. Refer to the exact-commit log for results.

| Services under test | Production ARM64/systemd |
| --- | --- |
| indus-ops, indus-scheduler-bot, indus-commander-bot, indus-monitor-bot, indus-seo-bot | Blocked pending native rehearsal |
| indus-mailforge-bot, indus-inquiries-bot, indus-leads-bot, indus-reports-bot, indus-marketing-bot | Blocked pending native rehearsal |
| indus-security-bot, indus-backup-bot, indus-devops-bot, indus-content-bot, indus-translator-bot | Blocked pending native rehearsal |
| indus-crm-bot, indus-invoice-bot, indus-support-bot, indus-competitor-bot, indus-analytics-bot | Blocked pending native rehearsal |

## Browser coverage

The Chromium headquarters suite covers 15 views at 1440×960, 1280×800, 820×1080 and 390×844 with reduced motion. It exercises keyboard navigation, graph zoom and selection, input labels, synthetic audio, sign-out and a synthetic integration failure. Retained screenshots support visual inspection. The laptop viewport was added in Order 004. Touch-only navigation, screen-reader output, browser autoplay blocking, real permission denial, full offline recovery, session expiry, long-name and large-history stress, and the production fullscreen flow still require dedicated checks.
