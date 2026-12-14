# INDUS digital headquarters

Phase 2 extends the owner console from #20. Keep headquarters.js and headquarters.css alongside page.ts when packaging the source. The hub inlines both assets. No browser dependencies or network services are needed for rendering. Use Ctrl or Command + K to search pages, agents and visible records on the current page. The map supports pointer drag, touch scrolling, keyboard selection, zoom and centering. Colored icons identify agents. A short pulse represents a newly sampled hub event from an agent, never a message acknowledgment. The last 20 trace entries can miss events between samples.

## Integration boundaries

- Existing owner session, CSRF checks and approval routes remain authoritative. The executive page and alerts are fleet-wide. The workspace pages load private owner notes, schedule previews and scoped tool registrations separately. Never populate workspace panels from fleet-wide history.
- #21 supplies operational snapshots and mission reports. Progress counts evidence-bearing steps. Replay walks stored update times without dispatching. Existing pause and resume operate on the scheduler. Cancellation uses the mission endpoint. Free-form objectives can be saved privately or submitted to Commander as instructions with a proposed lead and priority. The scheduler acknowledgment only confirms queuing.
- #22 supports direct creation of a fixed-goal read-only assessment for one workspace or all four. The server assigns registered tools. The report distinguishes synthetic readings, unavailable coverage and observations. Failed task retries require explicit approval. No assessment schedule is armed by this UI. Existing lab schedules may consume changed daily preview times. Workflow graphs are draft designs, stored as private text summaries. Only one catalog item at a time is saved as a daily preference.
- #18 through the #23 host supplies personality proposals, owner review, version rollback and aggregate survey findings. No individual survey response or import UI is used. The original owner-memory routes provide note search, correction and deletion. Owner-entered records are not independent verification of facts.
- Boardroom minutes contain the agenda, invitation acknowledgments and owner-entered transcript, decisions, summaries and action items. The first invitation goes to Commander. Invitations are separate instructions. No correlated agent reply stream exists. Interrupt pauses invitations and stops local playback. It does not cancel a queued job. Voice activity is fleet-wide. Agenda playback requires Commander assets.
- Voice Studio uses the existing voice transport. The waveform reads audio samples. The microphone is local-only during a hold. No audio is uploaded for recognition. First audio measures client wait, not pure model inference. The hub rejects live ASR. Hands-free remains a stored preference.
- Local connection tests use authenticated reads. External credential grants, access-mode changes, revocation, model switching, and detailed worker or GPU telemetry require additional backend contracts. No credentials, model downloads or external adapters are introduced.

## Browser rehearsal

Run only against a disposable local test hub. The script creates or signs in to a synthetic owner, changes private test settings and starts a scoped read-only assessment. Never point it at a real owner store.

The tested host used a temporary archive of #23 at e8ee238 with this branch's three frontend files and the hub assessment routes, readers and core assessment exports from #22 at 32f716e. The separate specialist service patch was excluded because of a merge conflict. No specialist workers were started. Neither integration branch was changed. The isolated Phase 1 base alone lacks the optional services needed for the full rehearsal.

Use a fresh DATA_DIR, PORT=43573 and INDUS_SETUP_TOKEN=synthetic-hq on loopback. Install playwright-core separately and set HQ_PLAYWRIGHT to its index.mjs absolute path. CHROMIUM defaults to /usr/bin/chromium. Run the following from the checkout.

```sh
npm test -w @indus/ops
node_modules/.bin/tsc -p indus-ops
HQ_PORT=43573 node scripts/check-headquarters.mjs
```

The browser suite uses fake microphone input, reduced motion, and a deliberately injected 503 after the normal console checks. It captures local PNGs at 1440×960, 820×1080 and 390×844 plus a report. These are isolated test screens. No production, real speech inference, external account mutation, or successful business outcome is certified.

## Browser captures from the disposable hub

[Desktop fleet](headquarters/1440-overview.png) · [Tablet workflow builder](headquarters/820-workflows.png) · [Mobile boardroom](headquarters/390-board.png)
