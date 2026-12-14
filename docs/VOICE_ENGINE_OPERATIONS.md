# Voice engine operations

Voice Studio accesses `/api/voice` under the owner session. Audition streams speech/silence chunks via `/api/voice/speak/stream` and cancellation uses `/api/voice/cancel`. Typed turns are observable in the audition history. The browser asks for microphone access after a user gesture. The legacy recognizer reports its refusal without inventing transcripts. The separate opt-in live lab provides a bounded local worker and streaming transport. Leave `INDUS_LIVE_VOICE` unset during production recovery and until real acceptance.

Legacy audition accepts 1–2,000 characters, has eight pending jobs and caches at most 32 speech clips or 2 MB. The live lab has one active job and at most four pending jobs. Its endpoint enforces a 1,400 KB request parser limit and bounded text and PCM. The worker can be unloaded on interrupt and its process must retire before the next turn. These limits are application bounds. Use actual runtime measurements before setting host CPU and memory quotas.

| Agent | Registered voice | Order 004 real playback |
| --- | --- | --- |
| Commander | afzal-v2, Chatterbox Nano | Blocked |
| Monitor | bm_daniel | Unverified |
| SEO | af_nova | Unverified |
| Mailforge | bf_emma | Unverified |
| Inquiries | af_heart | Unverified |
| Leads | am_adam | Unverified |
| Reports | bm_george | Unverified |
| Marketing | af_bella | Unverified |
| Scheduler | bf_alice | Unverified |
| Security | am_fenrir | Unverified |
| Backup | am_michael | Unverified |
| DevOps | am_echo | Unverified |
| Content | af_aoede | Unverified |
| Translator | af_kore | Unverified |
| CRM | af_sarah | Unverified |
| Invoice | bm_lewis | Unverified |
| Support | af_nicole | Blocked pending installed Kokoro adapter |
| Competitor | am_onyx | Unverified |
| Analytics | bf_isabella | Unverified |

All specialist defaults are Kokoro English IDs. The named Nicole lab entry uses `nicole-v2` separately. Approval of a voice reference and successful schema or WAV fixture checks do not measure real synthesis. Before release, the owner verifies the actual Nicole and AFZAL V2 playback paths. The operator records cold and warm latency, first audio, RTF, underruns, errors and peak RSS for each available engine, plus language and model versions. Keep actual recordings and private model paths out of shared evidence. [Asset and environment inventory](VOICE.md) · [Live lab runbook](LIVE_VOICE.md)
