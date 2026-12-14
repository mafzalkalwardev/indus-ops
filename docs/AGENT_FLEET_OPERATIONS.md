# Agent Fleet operations

The hub `indus-ops` owns registration, status, owner controls and releases. The 19 bots include Scheduler and Commander. Scheduler owns job timing. Commander owns synthesis of the bounded assessment report. A valid owner session and CSRF token authorize writes. Model text conveys no execution authority.

The Fleet graph shows registered agents and sampled event activity. Zoom, center and select an agent to open its dashboard. The desktop graph samples only recent events. While working an outage, use the authored event, timestamp and service health together before interpreting a pulse as a completed action. Local rehearsal runs `python3 deploy/test-fleet.py .` after `npm prune --omit=dev`.

The assessment has up to eight open missions, three concurrent readers, three attempts per task, a 4-second reader timeout and a 4,096-byte evidence cap. Report state and leased work are stored in the hub. The demo uses signed local observations, marks fixture data synthetic and returns unavailable checks explicitly. Review proposed actions through the owner controls. Keep external adapters and schedules held throughout rehearsal.

The verified tree lacks the durable Monitor → DevOps → Commander conversation and proactive speech approval state requested for Finalization Order 002. The Boardroom remains text-only with separate invitations and private owner minutes. Use fleet pause for scheduling and the Voice Studio Stop control for its individual playback. [HQ behavior](DIGITAL_HEADQUARTERS.md) · [Assessment operations](PHASE2_OPERATIONS.md)
