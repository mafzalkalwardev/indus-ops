# Voice quality acceptance

## Registry and attempted synthesis

The real local audition command attempted each entry using the registered identity. The local manifest was empty and it wrote zero WAVs. The 18 Kokoro requests failed because the Kokoro manifest entry was missing. The Commander request failed because the AFZAL V2 reference was missing.

| Agent | Registered identity | Result |
| --- | --- | --- |
| Commander | afzal-v2 | Blocked by missing approved reference |
| Monitor | bm_daniel | Blocked by missing Kokoro artifacts |
| SEO | af_nova | Blocked by missing Kokoro artifacts |
| Mailforge | bf_emma | Blocked by missing Kokoro artifacts |
| Inquiries | af_heart | Blocked by missing Kokoro artifacts |
| Leads | am_adam | Blocked by missing Kokoro artifacts |
| Reports | bm_george | Blocked by missing Kokoro artifacts |
| Marketing | af_bella | Blocked by missing Kokoro artifacts |
| Scheduler | bf_alice | Blocked by missing Kokoro artifacts |
| Security | am_fenrir | Blocked by missing Kokoro artifacts |
| Backup | am_michael | Blocked by missing Kokoro artifacts |
| DevOps | am_echo | Blocked by missing Kokoro artifacts |
| Content | af_aoede | Blocked by missing Kokoro artifacts |
| Translator | af_kore | Blocked by missing Kokoro artifacts |
| CRM | af_sarah | Blocked by missing Kokoro artifacts |
| Invoice | bm_lewis | Blocked by missing Kokoro artifacts |
| Support | af_nicole | Blocked by missing Kokoro artifacts |
| Competitor | am_onyx | Blocked by missing Kokoro artifacts |
| Analytics | bf_isabella | Blocked by missing Kokoro artifacts |

## Nicole audition and Commander

With the same approved assets provisioned in an isolated machine, run these using fresh, private directories outside Git:

```bash
python3 -B indus-ops/live/evaluate.py probe
python3 -B indus-ops/live/evaluate.py audition /private/owner/full-auditions
python3 -B indus-ops/live/audition_matrix.py /private/owner/nicole-comparison
```

The comparison page includes the six requested speeds and five inserted pauses for the professional script, plus eight further delivery scripts. It keeps each speed's synthesized sentences identical across pause choices. It records the exact digital gap and clipping count. Audible pacing and naturalness still require owner listening. The style names describe the scripts. Kokoro has a speed control, and the comparison inserts real PCM silence. The prompt and reference do not establish breathing, crying or emotional intensity support. The comparison changes no stored settings.

Use the existing approved AFZAL V2 references separately for short, medium and long text. Run the first trial in a new worker to measure cold load and repeat with the same worker for warm synthesis. Record reference variant, time from request to first audible speech, RTF, CPU, peak RSS and recovery after cancellation. Keep asynchronous briefing mode for Commander pending evidence that streaming meets the agreed targets.

## Physical and multilingual gates

English, Pakistani Urdu, Sindhi and code-switched recognition and speech quality are unmeasured. Run the approved private 16 kHz corpus through `evaluate.py asr` before enabling microphone workflows. Use generic category labels such as `code-switch`. On clips with `language: "auto"`, provide `expectedLanguages` with one or more accepted primary labels from `en`, `ur` and `sd`. Multiple accepted labels handle a clip where more than one language could reasonably be dominant. Forced-language clips still contribute WER/CER and latency. To score critical words, add `keyTerms` with optional `names`, `numbers` and `technical` arrays containing phrases from the reference transcript. The evaluator reports language accuracy and normalized phrase recall with their sample counts. Output excludes the actual phrases, transcripts and filenames. Human review still covers switching within an utterance and spoken-number variations. Keep unsupported synthesis text-only.

The warm missing-model HTTP latency, Web Audio decode and cancellation dispatch in the Cloud fixture are application measurements. First audible latency and cancellation to physical silence remain unmeasured. Record microphone start, VAD and turn endpoint, ASR, retrieval, first token, sentence assembly, first synthesized chunk, transport, decoding, scheduling and actual playback using a loopback recording or physical observation. Report cold and warm P50/P95 separately with real audio. Use the same capture to measure inter-chunk gaps, underruns and overlap. [Cloud measurements](LIVE_HARDWARE_BENCHMARKS.md)
