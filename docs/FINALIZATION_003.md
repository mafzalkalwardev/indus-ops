# Finalization 003 · local speech and conversation

This draft builds from the tested integration checkpoint `2b09deee2bf9f686fcf6aee2f2010b40eaf5c0a1` on `codex/final-integration-rc` ([draft #27](https://github.com/mafzalkalwardev/indus-ops/pull/27)). It uses the integrated Phase 1 owner APIs, Phase 2 lab, mission evidence projection, and PR #26 encrypted intelligence store. The available Order 002 handoff describes release safety. The checkout and remote heads had no separate Fleet conversation bus candidate. Boardroom therefore derives pending briefing speakers from the verified Fleet dispatch records and submits an owner-approved report round through the speech runtime.

## Owner flow

- In Voice, open **Local conversation**. Pick a speaker and type, or choose **Allow microphone** and hold **Hold to talk**. The microphone turns off at release or VAD endpoint, visibility loss, device loss, sign-out, or the five-minute safety limit. The browser keeps two completed turn pairs in memory when enabled and clears them when the agent or workspace changes. Each user action opens a new turn. There is no automatic reconnect.
- In Voice Studio, **Audition** still uses the Phase 1 speech endpoints. The shared workers handle the audio. New auditions and conversations with the runtime enabled do not enter the legacy plaintext history or audio cache. Existing legacy history still follows the prior owner API contract.
- In Boardroom, enter the mission ID and find briefings. Select up to five verified specialists and choose **Allow selected briefings**. Commander opens the round. The hub speaks verified counts, supplies transcript text when audio is unavailable, and records an owner-session-bound approval and playback acknowledgement. The meter measures the Web Audio output graph during playback. Browser acknowledgement records playback completion as observed by the client. It does not measure physical speaker output. The existing agenda invitation workflow stays available.
- The memory workspace is optional. Retrieval is scoped to the chosen workspace and registered agent and uses PR #26 reader grants, relevance, confidence, and contradiction metadata. Referenced records retain their IDs. Approved anonymous findings reach supported agents only through the engine's existing audience and release checks. The active scoped inference is cancelled on changes made through the adaptive and intelligence APIs. Long-term memory changes still use the owner review tools. Voice replies never execute or approve a capability. The older Phase 1 owner notebook is separate from the PR #26 store.
- **Neutral professional delivery** disables expressiveness for the turn. Other presets adjust wording and ordinary punctuation pauses. Commander style selects an approved reference independently. No emotional tokens or synthetic breath waveforms are used. Kokoro speed defaults to 1.10 at synthesis and the professional sentence pause starts at 120 ms. Settings can be dialed back without changing identities. Browser chunks play at their native playback rate. Audio worklet VAD and scheduling are separate from neural ASR quality and physical sound.

## Engine and hardware gates

| Runtime | Integration | Acceptance on target |
| --- | --- | --- |
| Kokoro ONNX | One persistent CPU lane for the 18 specialist voices and the Voice Studio facade. Locale follows the registry voice identifier. | All 18 assignments await new target auditions. Historical Nicole-era Kokoro benchmark supplied by the owner is 5.666 s cold, 2.505–3.021 s warm, RTF 0.535–0.567, around 563 MiB peak RSS. It predates this change. |
| Chatterbox Nano | Independent persistent lane. AFZAL V2 uses the selected approved Natural, Authority, Calm, or Cinematic reference. Missing variants yield text. Nano initialization explicitly checks for the supported Nano loader. | Asynchronous briefing mode. Four reference identities, installed loader compatibility, real RTF, and cold/warm latency await private ARM64 tests. |
| Nicole | Support uses stock Kokoro `af_nicole`. `nicole-expressive` requires a separately approved encrypted reference. The earlier `nicole` lab ID keeps its separate `nicole-v2` experimental reference. | Production stock voice has historical playback evidence. Expressive and experimental identity and delivery await separate owner-reviewed auditions. |
| Ollama / GGUF | Ollama streams from literal loopback port 11434 with an explicitly selected already-installed model. GGUF remains an opt-in local alternative, with a 160-token output cap for both. The hub sends no executable tools. | Neither Qwen tag nor GGUF is installed here. Warm first-token and five-turn real conversation tests are pending. |
| Faster Whisper | Local-only CTranslate2, push-to-talk PCM16, VAD, explicit language inventory, no public ASR. | English, Pakistani Urdu, Sindhi and mixed speech unaccepted. Previous Whisper Base mixed result was poor. Turbo availability and WER/CER are unverified. |
| Piper | Separate local native lane for operator-approved Urdu or Sindhi bundles with the required script and language metadata. Commander retains its English identity. Roman Urdu is text-only. | No approved Urdu/Sindhi pack was found in this workspace. Native-language voice quality and mixed speech remain unaccepted. |

For Ubuntu 24.04 ARM64 the historical profile is 4 cores, 23 GiB RAM, no swap and about 13 GiB free disk. Start with 2 threads per lane and verify combined CPU, RSS and disk on the actual service account. Workers start on demand, warm explicitly, and retire idle after 45 seconds for Nano, 60 for native and 120 for Kokoro and conversation. The manager uses single flight per lane, up to four waiting jobs, bounded priority bursts, correlated frames, timeout/restart, and idle eviction below the configured free-memory reserve. The default reserve is 768 MiB. It is a host-memory guard and does not cap process RSS or a service cgroup. Active cancellation terminates the worker to stop its inference and may make the next request cold. The conversation lane waits for a synthesis result per segment, which bounds pending audio. Graceful shutdown waits for worker close and reaping before test teardown. Linux parent-death handling terminates inference if the hub is killed. Reaping after a hard parent kill depends on the host init process. The browser can play previous audio while later segments generate. Under sustained RTF over 1 late chunks still produce gaps.

The planned 16 GiB workstation with i7 and 8 GiB RTX 4060 has no measured profile. Start CPU-only. Verify exact driver, CUDA, installed torch and CTranslate2 builds before setting GPU configuration. Kokoro uses a CPU ONNX session in this candidate. Linux uses an anonymous in-memory reference and kills workers on parent death. Non-Linux runs require a private RAM disk for decrypted prompts and separate validation.

## Private provisioning and final integration

1. Reconcile the actual Phase 1 production source and installed Kokoro adapter using the [Order 001 handoff](FINALIZATION_HANDOFF.md). No authorized VPS connection, production source snapshot, model weights, private references, or WER corpus was available in this Cloud checkout. The stock engine configuration and inference package interfaces are candidate code.
2. Make a service-readable private manifest as described in [Live voice](LIVE_VOICE.md). Keep the model manifest, reviewed hashes, key and owner material outside Git. Existing Kokoro files can be inventoried in place with `INDUS_LIVE_ROOT_KOKORO` and manifest path `.`. Point `INDUS_LIVE_KOKORO_PYTHON` and `INDUS_LIVE_NANO_PYTHON` to the respective existing environments. Use `INDUS_LIVE_ROOT_NANO` for the installed Nano tree if separate. Each AFZAL variant requires a separate pinned directory holding its encrypted `reference.enc`, produced from the corresponding approved WAV. If migrating the old `afzal-v2` key, confirm that its single encrypted reference is the approved Natural clip. Give the service account minimum read permissions.
3. Inspect Ollama's local installed tags and choose `INDUS_LIVE_OLLAMA_MODEL` explicitly. This code does not pull models. Set the model root, thread overrides if needed, and `INDUS_LIVE_VOICE=1` on an isolated authorized staging process with held jobs. Keep the feature disabled in production while release gates are open.
4. Run the private evaluation commands. Review every WAV for intelligibility and identity, including the four Commander styles and both Nicole reference families. Compare stock Nicole at 1.00 and 1.10 with synchronized playback logs. Evaluate English, Pakistani Urdu, Sindhi, Roman Urdu and mixed speech against human-reviewed reference transcripts. For mixed samples include names, dates, technical phrases, short commands and spontaneous speech.
5. On native ARM64, record worker cold/warm timing, queue wait, response timing, CPU and peak RSS, sustained RTF, and underruns. Measure five consecutive conversations, interrupted turns and a multi-agent briefing using physical loopback for end-of-speech to audible onset and cancellation to silence. Current target gates are under 2 s warm where feasible, under 200 ms interruption-to-silence, sustained RTF below 1, no overlap, and explicit owner permission. Keep Commander in asynchronous mode until measurements justify changing it.
6. Review the draft against the latest unified Fleet integration candidate, rerun the combined checks and the native release transaction with synthetic state, then follow the owner-controlled release process. The downstream release draft also records the cutover as blocked. [Release acceptance draft #28](https://github.com/mafzalkalwardev/indus-ops/pull/28)

### Evidence by measurement type

The Cloud host ran Debian 13 x86-64 with Node 22.23.5 and Chromium. Executable checkpoint `482a7e865760cd7567a68f0fb49452d9eb84871d` passed 154 workspace tests, 12 Python voice tests, workspace and explicit hub/Commander TypeScript checks. Chromium measured 20 warm **missing-model** HTTP turns at **3.34 ms P50** and **7.27 ms P95**. Twelve synthetic WAV interruptions took at most **0.10 ms** to dispatch the stop in JavaScript. These timings describe local control and transport. They do not measure acoustic silence or neural latency. Chromium also exercised synthetic push-to-talk, owner authentication and CSRF, and a verified Boardroom round marked text-only. The full Headquarters navigation passed at 1440, 820 and 390 pixels with the voice feature disabled.

The full x86-64 release transaction passed on `8945941ed9e14a51ebdd681d0cc3f33dcf241ebc`. It exercised an injected startup failure with recovery, upgrade, rollback, and SQLite integrity. All 20 services were healthy and the hub verified 19 registrations. The subsequent worker shutdown checkpoint repeated the workspace, browser, pruned runtime, and real-process Fleet checks with held jobs and synthetic state. Production release and native ARM64 remain unverified.

A synthetic model emitted context-dependent chunks through the real worker protocol. The tests confirmed agent reader grants, workspace isolation, and cancellation after correction, deletion and sign-out. Existing encrypted memory, feedback, survey gating and restore checks also passed. The verified survey threshold remains five independent respondents per released finding.

## Audition inventory

The private audition runner enumerated all 19 assignments and 48 additional reference, expression, and speed cases. All 67 were unavailable in Cloud. No WAVs were generated in this inventory run.

| Speaker | Voice | Cloud audition |
| --- | --- | --- |
| Commander | `afzal-v2` | Approved private reference and Nano absent |
| Monitor | `bm_daniel` | Kokoro runtime/assets absent |
| SEO | `af_nova` | Kokoro runtime/assets absent |
| Mailforge | `bf_emma` | Kokoro runtime/assets absent |
| Inquiries | `af_heart` | Kokoro runtime/assets absent |
| Leads | `am_adam` | Kokoro runtime/assets absent |
| Reports | `bm_george` | Kokoro runtime/assets absent |
| Marketing | `af_bella` | Kokoro runtime/assets absent |
| Scheduler | `bf_alice` | Kokoro runtime/assets absent |
| Security | `am_fenrir` | Kokoro runtime/assets absent |
| Backup | `am_michael` | Kokoro runtime/assets absent |
| DevOps | `am_echo` | Kokoro runtime/assets absent |
| Content | `af_aoede` | Kokoro runtime/assets absent |
| Translator | `af_kore` | Kokoro runtime/assets absent |
| CRM | `af_sarah` | Kokoro runtime/assets absent |
| Invoice | `bm_lewis` | Kokoro runtime/assets absent |
| Support | `af_nicole` | Kokoro runtime/assets absent |
| Competitor | `am_onyx` | Kokoro runtime/assets absent |
| Analytics | `bf_isabella` | Kokoro runtime/assets absent |

Remaining gaps include recovery of installed source, physical latency, native ARM64 release validation, approved assets, human listening, and model language acceptance. The Fleet projection presently speaks verified counts. A separate agent-authored briefing bus or scoped free-text briefing is outside the available baseline.
