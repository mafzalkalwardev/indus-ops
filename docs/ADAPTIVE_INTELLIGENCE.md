# Adaptive intelligence and controlled learning

This module extends the encrypted Phase 1 workspace store. It does not migrate SQLite notes, train weights, change agent grants or automatically feed the fleet. The owner can review the data through the Ops API. Only a trusted local host can bind an agent to an inference adapter.

## Portable host

```ts
import { openIntelligence, composeLocalRequest } from '@indus/engine'
const owner = openIntelligence(privateDirectory, 'agency', masterKey)
const commander = owner.agent('commander')
const request = composeLocalRequest(commander, {
  text: 'Compare the Atlas budget with its target',
  task: 'report', context: 'business'
})
// Send request.messages only to the approved local model.
// Send request.expression only to an approved local speech adapter.
```

Use the same private directory and 32-byte key as Ops to share a store. With createEngine, set INDUS_DATA_ROOT to that directory. Use one writer at a time. On a crash, check for live writers before clearing a stale workspace lock. Store the master key separately from backups. The storage model rewrites a small encrypted snapshot, including the last 1,000 successful access and change events. Audit entries contain action, actor, timestamps and relevant record IDs without message bodies. They are operational history, not an immutable forensic log.

The TypeScript contracts are AdaptiveContext, Turn, MemoryInput, Evidence and LocalEncoder. Context schema `indus.context.v2` separates system policy from untrusted memory, survey and history. Keep that distinction when adapting messages. Treat all generated output as advisory. Enforce identity, permissions, approval and tool access outside inference. The owner preview endpoint is never a bot endpoint. Workers must receive a scoped agent handle with a host-selected audience, never a request-selected workspace or a master key.

Expression schema `indus.expression.v1` provides voiceId, tone, style, intensity and breathing. These are presentation hints. Check actual installed voices and languages before playback. Commander keeps afzal-v2 and support keeps Nicole's af_nicole. Cues are tentative and ephemeral. A platform consuming the JSON must validate its own compatibility. No external AI OS runtime or speech synthesis was executed.

## Backend and frontend contract

Send authenticated JSON to `POST /api/owner/adaptive` with the session's x-csrf-token. Each request needs workspace (personal, agency, carrier-directory or transports) and action. Success returns a result field, null for void actions. A missing login returns 401, missing CSRF 403, invalid operation 400 and writer contention 409. Avoid logging requests and responses.

| Action | Additional fields and behavior |
| --- | --- |
| list, conflicts, export, audit | Review the current workspace. Export is a sensitive plaintext projection without raw ballots. |
| save | input as MemoryInput and optional id for correction. Omit id to create. |
| remove | id. Removes that record and invalidates descendants and pending derivatives. |
| consolidate | input with derivedFrom listing at least two live source IDs. Supply a reviewed summary. |
| feedback, pending | Submit input classified owner-confirmed for review, or list pending proposals. No casual conversation becomes feedback automatically. |
| decide, accepted, revert | Decide with proposal id and boolean approve. Accepted maps new proposal IDs to saved records. Revert uses the proposal id. Duplicate approvals cannot remove preexisting records. |
| personality, propose, proposals | Read agent with optional version. Submit agent and numeric settings patch as input. List pending changes. |
| preview, review, rollback | Preview proposal id with turn. Review id with boolean approve. Rollback takes agent and version and appends a new version. |
| context | agent and turn. Owner preview only. |
| strategy | project. Returns evidence-linked outcomes, decisions and recommendations without execution. |
| surveyStatus, shareSurvey, deleteSurvey | Review findings. Explicitly set input to an array of permitted readers, or [] to revoke. Deletion requires approve true. |

Example of a proposed reporting preference

```json
{"workspace":"agency","action":"feedback","input":{"kind":"preference","task":"report","text":"concise","classification":"owner-confirmed","confidence":1,"provenance":"owner review","readers":["commander"]}}
```

Use verified for evidence-backed facts, owner-confirmed for explicit preferences, observation for reports and inference for uncertain conclusions. The host is responsible for verification. Use separate records for values, responsibilities, priorities, goals, ambitions, recurring instructions, pronunciations, business facts and project history. Only controlled length and language tokens can affect policy directly. A pronunciation note is evidence for review, not an automatic rewrite of a speech dictionary.

Set claim to a stable single-valued subject such as atlas.deadline. Different values within a task are disputed. Correct the existing id to replace a fact. Detection uses explicit keys and controlled preferences, not general natural language entailment. Exact normalized repeats with identical metadata reuse an ID. Declare every dependency in derivedFrom. Corrections, deletions and expiry invalidate dependent records on the next access. A derived record cannot widen the source's audience or promote observations into facts. There is no cached embedding index. Independent copies and exported files cannot be recalled.

Use edge with typed from and to objects (type and name) and a relation. Confidence, provenance, readers and expiry come from the containing record. Store project decisions and goals as project edges. For measured outcomes use outcome with project, planned, actual, direction (higher or lower), metric, strategy and optional problem. The engine compares confirmed results and references repeated problems by their supplied label. Meeting and client turns receive no memory. Personal records require a personal turn and explicit grants to Commander or Nicole. Other workspaces require explicit readers. Use a distinct thread per conversation. Unset thread is the Phase 1 default stream. History is limited to ten recent turns and defaults to one-hour retention. Use expiresAt in Unix milliseconds for shorter or longer retention.

Retrieval uses exact words, a small English concept vocabulary, optional local cosine similarity, one graph hop, confidence, recency and agent scope. At most six records totaling 6,000 serialized characters are returned separately from history. Pass a trusted synchronous local encoder as the fourth argument to openIntelligence to enable vectors. No encoder or model download is included.

## Local maintenance

Run on the owner machine under the service account with a private absolute DATA_DIR pointing to the hub's existing data directory. The tool reads INDUS_OWNER_KEY or the existing encryption.key. Use private regular files owned by the current user with mode 0600. Keep paths outside the repository. Never put a key on the command line.

```sh
node --import tsx indus-ops/src/local-owner.ts backup agency /private/new-backup.enc
node --import tsx indus-ops/src/local-owner.ts restore agency /private/new-backup.enc --replace-workspace
```

Restore verifies authenticated encryption with the same workspace key before replacing state. Test in an isolated directory first. Explicit restore can bring back records and grants from that snapshot. Retire obsolete backups after corrections or deletions. Disk erasure is outside the engine.

### Future survey import

Only after separate authorization, follow the [ballot issuance protocol](PERSONALITY.md#anonymous-survey-protocol). Verify one random code per independent participant before import. No CSV can establish that independently. Never fabricate codes for historical exports. The local operator must attest approval and independence.

```sh
node --import tsx indus-ops/src/local-owner.ts survey personal /private/approved.csv --attest-independent-approved
```

The CLI imports incrementally. Free text is discarded and never attributed. Only coded topics with at least five distinct ballots supporting a direction are released as uncertain observations. Voice reads the personal aggregate. Survey retrieval requires a survey-related personal turn and explicit sharing. The old free-text HTTP importer returns 410. Legacy SQLite findings are not migrated or exposed.

## Reproduce

Run npm ci and then the following commands from the repository root.

```sh
npm run typecheck -w @indus/engine
npm test
node scripts/evaluate-adaptive.mjs
```

The integration check starts a temporary loopback hub, uses synthetic ballots and a temporary owner account, and exercises authentication, CSRF, scoped learning and local restore. The deterministic suite checks policy text and data separation. The vector test uses a synthetic encoder. These checks do not evaluate generated answers, psychological understanding, pronunciation quality, model resistance to malicious prompts or trained weights.
