# Local voice runtime

Order 003 uses one local runtime for Voice Studio, the conversation page, and approved Fleet rounds. See the [handoff](FINALIZATION_003.md) for current measurement and release status.

## Isolated run

Use Node 22 and the pinned workspace lockfile. Set an isolated data directory and keep jobs held. On a private machine with a local browser, open the hub and sign in, then choose **Voice → Open local conversation** or open `/api/voice/live/lab.html` on the same origin. Use HTTPS or localhost for browser microphone permission.

```sh
npm ci --offline --no-audit --no-fund
INDUS_HOLD_JOBS=1 INDUS_LIVE_VOICE=1 COOKIE_SECURE=0 HOST=127.0.0.1 PORT=47187 \
  DATA_DIR="$(mktemp -d)" npm start -w @indus/ops
```

The test suite uses temporary state and synthetic speech. Run `scripts/check-final.sh` as documented in the integration handoff. To disable the runtime, remove `INDUS_LIVE_VOICE` and restart the isolated process. Retain the same data and encryption keys.

## Private runtime settings

- `INDUS_LIVE_MODELS` holds `manifest.json`. Each engine defaults to opening a relative subdirectory beneath that root. `INDUS_LIVE_ROOT_<ASSET>` can set a separate root per named entry, with hyphens converted to underscores and names uppercased. Every used asset needs an immutable revision, reviewed license and SHA-256 hashes. Dedicated directories use an exact file inventory. The in-place Kokoro entry pins its two opened files and can coexist with other owner files.
- `INDUS_LIVE_PYTHON` supplies conversation, ASR, GGUF and native voice dependencies. Use lane-specific `INDUS_LIVE_KOKORO_PYTHON` and `INDUS_LIVE_NANO_PYTHON` for the installed Kokoro and Chatterbox environments. Verify package versions and wheel provenance privately without pulling additional assets. Use Python 3.12 where possible.
- Set `INDUS_LIVE_OLLAMA_MODEL` for the approved installed Ollama model on IPv4 loopback port 11434. Leave it unset to use a pinned GGUF manifest entry. If neither backend is configured, the response is **Model unavailable**.
- `INDUS_LIVE_THREADS` defaults to 2. Per-process overrides use `INDUS_LIVE_CONVERSATION_THREADS`, `INDUS_LIVE_KOKORO_THREADS`, `INDUS_LIVE_NANO_THREADS` and `INDUS_LIVE_NATIVE_THREADS`. The host memory floor uses `INDUS_LIVE_MIN_AVAILABLE_MIB`. `INDUS_LIVE_DEVICE` defaults to CPU. For compatible runtimes `auto` probes torch for at least 6144 MiB free CUDA memory. `INDUS_LIVE_GPU_LAYERS` is opt-in for GGUF. Compare concurrent memory use on the target platform.
- `INDUS_LIVE_KEY_FILE` is a private raw 32-byte key. Use `python3 -B indus-ops/live/private.py reference INPUT.wav OUTPUT.enc` to prepare an approved clip. The command validates the WAV and refuses to overwrite. The same tool supports encrypted `backup` and `restore` for a manifest. Keep the separate key with the private backup plan. Linux uses anonymous memory for reference playback. Other platforms require `INDUS_LIVE_RAMDISK` set to a restricted volatile directory.

Example manifest fragment with intentionally invalid placeholder digests:

```json
{
  "kokoro": {
    "path": ".", "revision": "<Kokoro revision>", "license": "<reviewed>",
    "files": {"kokoro-v1.0.onnx": "<sha256>", "voices-v1.0.bin": "<sha256>"}
  },
  "afzal-v2-natural": {
    "path": "private/natural", "revision": "<owner-approved reference version>",
    "license": "private", "files": {"reference.enc": "<sha256>"}
  }
}
```

| Manifest key | Inventory |
| --- | --- |
| `kokoro` | Kokoro ONNX and voice pack above, with a compatible kokoro-onnx, phonemizer and ONNX Runtime. |
| `nano` | Complete Nano directory from the approved local Chatterbox build. The Turbo loader must expose `from_local(..., nano=True)`. |
| `afzal-v2-natural`, `afzal-v2-authority`, `afzal-v2-calm`, `afzal-v2-cinematic` | Each contains only encrypted `reference.enc`, prepared from the corresponding approved A Natural, B Authority, C Calm or D Cinematic WAV. |
| `nicole-expressive`, `nicole-v2` | Separate optional approved expressive and experimental private reference entries. Stock Kokoro Nicole needs neither. |
| `asr` | Complete local faster-whisper CTranslate2 bundle. Declare the supported `languages` checked on the actual installed runtime. Model language support and production acceptance are distinct. |
| `llm` | Reviewed `model.gguf` with a compatible llama-cpp-python build and chat template. |
| `ur`, `sd` | Approved native Piper `voice.onnx` and `voice.onnx.json`, with exact `language` equal to the key and `script` equal to `Arab`. Only provision after listening review. |

## Route and playback contract

The legacy `/api/voice/speak` and `/api/voice/speak/stream` preserve their response contracts. The legacy `hear` byte-count request carries no audio. Use the live turn endpoint for actual local recognition.

Owner-authenticated `POST /api/voice/live` requires CSRF and bounded JSON, optionally sent as UTF-8 JSON in an octet stream for PCM. Choose exactly one of `text` (1–1,000 characters), `pcm` (base64, little-endian PCM16 mono at 16 kHz, up to 30 s), `warm: true`, or a `mission` and up to five `participants`. The hub derives report text from verified dispatch records. For conversation use `agent`, `language` (`auto`, `en`, `ur`, `sd`), `style`, `variant`, `professional`, bounded history, and optional encrypted memory `workspace`. `speed` controls Kokoro synthesis, while `pauseMs` controls presentation timing. The optional wake prefix is evaluated after ASR.

The server emits NDJSON including `owner`, `asr`, `mode`, `firstToken`, `sentence`, `audio`, `unavailable`, `loaded`, `minutes`, `error`, and `done`. Audio includes the agent and voice identity, base64 PCM WAV, synthesis time, worker time, queue time, duration, gap and RTF. Timing at the server and browser scheduling are different metrics. The compatibility client filters stale audio after interruption and cancels the active fetch. Process readiness means protocol readiness. A model must separately load or generate audio.

For Fleet, `GET /api/voice/live/fleet/:mission` lists verified specialist briefings. An approved report round emits `approval`; the client later acknowledges `played`, `text-only`, `failed`, or `interrupted` via the protected playback endpoint. Metadata is bounded and persisted without storing speech. Restart or sign-out interrupts outstanding approvals. Only one Fleet approval is active at a time.

## Private measurements

From the repository root with prepared dependencies and a private manifest, run each benchmark in a fresh process. Keep logs and auditions private.

```sh
python3 -B indus-ops/live/evaluate.py probe
python3 -B indus-ops/live/evaluate.py asr /private/corpus.json
python3 -B indus-ops/live/evaluate.py conversation /private/corpus.json
python3 -B indus-ops/live/evaluate.py audition /private/new-auditions
```

The corpus lists approved entries with a relative WAV, the reviewed transcript, language, and category. Provide 16 kHz mono PCM16 WAVs. Roman Urdu code switching can use automatic recognition with separate categories and a consistent human rubric for expected script. The evaluation reports normalized WER and CER per language/category, cold and warm stage timings, RTF, CPU time and peak RSS where supported. Audition emits one fixed script for every registered speaker, plus separate Nicole style/speed comparisons and Commander reference tests. The files use private permissions. Accept intelligibility, correct names and numbers, identity, pacing, and absence of audible artefacts only after listening. Measure browser-to-speaker timing separately with a physical loopback.

For automatic language identification and key-term scoring, use the optional corpus annotations documented in [Voice quality acceptance](VOICE_QUALITY_ACCEPTANCE.md). Keep these annotations in the approved private corpus alongside the audio and transcripts.
