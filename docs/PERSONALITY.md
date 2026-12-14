# Personality and private intelligence

See [Phase 2](ADAPTIVE_INTELLIGENCE.md) for the current context, review, privacy and integration contracts.

Use the TypeScript exports of @indus/engine on Node 22 or later. Ops and AI OS hosts can use the same local module. The frontend and voice worker should consume authorized projections through their own authenticated host. This package opens no HTTP endpoint and grants no action permissions.

```ts
import { createEngine } from '@indus/engine'
const engine = createEngine()
const owner = engine.intelligence('personal', masterKey)
const commander = owner.agent('commander')
const {system, policy, untrusted} = commander.context({
  text: userMessage, context: 'personal', task: 'technical', language: 'mixed'
})
```

## Trust boundary

Only the authenticated local owner service holds the random 32-byte master key, root path and owner handle. Bind the workspace, agent and audience in trusted host code. Never let a model, client or request body select them. Never serialize the handle or expose private contexts to external tools. The scoped handle is for trusted local code, not a sandbox for hostile JavaScript. Send only system as system instructions. Pass the user message separately and treat untrusted as optional local data. Keep action authorization outside the model. Prompt separation alone cannot guarantee model behaviour.

Use a private INDUS_DATA_ROOT outside source control with OS access restrictions. Data is separate from the existing Ops owner_memory table. There is no automatic migration. Allowed workspaces are personal, agency, carrier-directory and transports. Each uses a derived key and a bot-core AES-256-GCM snapshot. Writes use a lock and atomic rename. After an interrupted writer, verify no writer is running before removing a stale .lock. Use small local datasets because each update rewrites the snapshot.

## Interface

- engine.personalities and registry() expose baseline profiles. owner.personality(agent, version?) returns workspace settings. Support is presented as Nicole based on af_nicole. No Nicole lab recordings or private model references are bundled. Commander retains AFZAL V2. Voice preferences express intent only. Check runtime support before speaking, particularly for Urdu, Sindhi and mixed input.
- agent.context(turn) returns system, policy and untrusted history, memory and survey. Set context to personal, business, meeting, incident or client. Meeting and client contexts omit all memory. Only personal contexts include shared survey findings. Explicit feedback and language override saved preferences except that urgent replies stay concise. Playful address requires personal chat and playful set to true. Cue matching uses English heuristics.
- agent.propose(settingsPatch) queues numeric settings only. The owner inspects proposals(), calls review(id, true) to accept or review(id, false) to discard. Stale approvals fail. rollback(agent, version) appends the selected settings as a new version. Role, voice, core objectives and access remain outside patches.
- owner.save(input, optionalCorrectionId) returns the memory ID. Use the exported MemoryInput type for kinds and provenance. Confidence ranges from zero to one. Separate verified facts, owner-confirmed preferences, observations and inferences. Do not promote opinions to verified data. Set readers to [] for owner only or explicitly enumerate permitted agents, particularly for relationships. Store confirmed concise or detailed as preference or feedback text, and English, Urdu, Sindhi or mixed as language text. Conversation entries default to one hour and only the latest ten are included. Expiration hides records on read and purges on subsequent write. list() and remove(id) are owner operations.
- owner.backup() returns authenticated ciphertext. Keep backups private, with the key separately protected. restore(ciphertext) replaces that workspace including sharing grants. Use the same key and workspace on the destination. Old backups may reintroduce deleted data. Retire obsolete copies. No secure disk erasure guarantee.

## Anonymous survey protocol

Do not import live responses before privacy review and owner approval. Confirm independent participation at collection time. Issue a random 128-bit anonymous single-use ballot code per participant without retaining an identity mapping. Use stable codes across incremental exports. A CSV cannot prove human independence. Never derive codes from names, timestamps, emails, row numbers or response text. Uncoded historical Forms exports require a separate review. Do not fabricate missing codes.

Pass a local Buffer to owner.importSurvey with {independentAndApproved: true, mode: 'incremental'}. Accept UTF-8 CSV or one CSV in a ZIP, each at most 1 MiB, with 16 KiB record limit. Columns are case sensitive.

- Required ballot is 32 hex digits. Include at least one topic from direct communication, detailed explanations, collaborative decisions, structured routines, informal humour, calm leadership.
- Use agree, disagree, unsure or blank. At least one response per row is required. Timestamp, Name, Email Address and Comments are discarded. Unknown columns or uncoded answers reject the batch. No open text is interpreted.
- The encrypted store keeps keyed ballot digests and coded votes only. Replays are idempotent. Conflicts abort the batch. To correct or remove a ballot, use mode replace with the complete corrected export. deleteSurvey() clears votes and grants.
- surveyStatus() provides aggregate status. shareSurvey(['commander']) opts in selected agents. Pass [] to revoke. Each direction requires five distinct ballots. Mixed requires five on each side. Minority counts, quotations and individual answers are never returned to agents. All findings remain uncertain observations.

Run npm run typecheck -w @indus/engine, npm test -w @indus/engine and npm test -w @indus/bot-core -- test/voice.test.ts. Tests use synthetic inputs and deterministic policies. They do not exercise neural inference, private voices or real survey exports.
