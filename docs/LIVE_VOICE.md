# Owner voice lab · Phase 2

Draft #25 is stacked on release #23 at 4ed3fbf. The separately announced Phase 1 voice ref was absent from the local branches, reflog and remote heads. This lab supplies an additive path from that release. Keep the old voice settings, service, assets and recordings. Do not deploy or merge as part of this exercise.

## Run in isolation

Use Node 22, Python 3.12, Chromium and a disposable loopback hub. From the repo root, with the dependencies in the npm cache and the matching SQLite native build available:

```sh
npm ci --offline --no-audit --no-fund
npm test
npm run typecheck --workspaces --if-present
node_modules/.bin/tsc -p indus-ops
python3 -B indus-ops/live/test_live.py
python3 -B indus-ops/live/evaluate.py probe
node indus-ops/live/check.mjs
```

The browser check owns loopback port 47186, creates a temporary account and SQLite fixture, uses fake capture and deletes the fixture. Set CHROMIUM to the local Chromium binary when needed. For a manual lab on a fresh installation, use a private machine with no other users, a new data directory and the existing owner setup flow. Keep the port private.

```sh
export INDUS_LIVE_MODELS="$HOME/.indus-live"
export INDUS_LIVE_PYTHON="$(command -v python3)"
DATA_DIR="$(mktemp -d)" COOKIE_SECURE=0 HOST=127.0.0.1 PORT=47187 INDUS_LIVE_VOICE=1 npm start -w @indus/ops
```

Sign in on the hub, then open /api/voice/live/lab.html on the same origin. Use localhost or secure HTTPS for browser media. Start with a typed turn. Without weights the English fallback uses two scripted prompts and reports missing voices. No synthetic substitute is played. Enable the mic explicitly. Stop & clear disconnects the mic and clears local session history. Disable the flag and restart the isolated hub to roll back. No schema migration is needed.

## Local dependencies and inventory

Keep the wheelhouse, reviewed hash lock, manifest, models, private references and evaluation corpus outside Git. On the target OS use a matching Python environment and approved platform lock, e.g. `python -m pip install --no-index --find-links "$WHEELHOUSE" --require-hashes -r "$PLATFORM_LOCK"`. The repo does not supply a verified inference wheelhouse or lock. The scripted path uses Python's standard library. The tests need cryptography and psutil. Inference additionally needs NumPy and the selected runtimes below. Verify binary compatibility separately for ARM64 Linux, x86 Linux and Windows. Use CPU wheels or matching CUDA, cuDNN and driver builds. Do not use a public inference endpoint.

The model root contains manifest.json. Each entry names a separate relative directory, immutable revision, reviewed license and SHA-256 of **every** file, including tokenizer and configuration files. The probe verifies exact inventory and prints local byte totals. Restart after changing files. Only install operator-approved assets. The following example is a template, with deliberately invalid placeholder hashes.

```json
{
  "llm":{"path":"chat","revision":"<commit>","license":"<reviewed>","files":{"model.gguf":"<sha256>"}},
  "nicole-v2":{"path":"nicole","revision":"<approved-id>","license":"private","files":{"reference.enc":"<sha256>"}}
}
```

| Key | Required data and runtime | Size and licensing status |
|---|---|---|
| asr | Multilingual faster-whisper CTranslate2 directory with model.bin, config.json, tokenizer.json, vocabulary and preprocessing config. Declare languages ["en","ur","sd"]. Use a locally converted multilingual Whisper large-v3-turbo candidate for comparison. | Whisper weights MIT upstream. Recheck derived bundle. Roughly 0.8 GB int8 weights before packaging. No bundle validated. |
| llm | Chat-template GGUF named model.gguf with llama-cpp-python. Use a small multilingual instruction model with 2048-token context or better. | A 3B four-bit model needs about 1.5 GB raw weights plus overhead. Verify the exact model license, including Qwen-specific terms if selected. |
| nano | Complete local models/nano directory from the approved Chatterbox Turbo build, torch and chatterbox.tts_turbo supporting from_local(..., nano=True). | No verified Nano inventory or distribution grant. Confirm that fork and its weights locally before use. |
| nicole-v2, afzal-v2 | Each requires its own reference.enc plus nano. Select one approved reference for each without altering the six Nicole V2 clips or V3 auditions. | Private owner material. Encrypted WAV size equals source bytes plus 28. No redistribution. |
| kokoro | kokoro-v1.0.onnx and voices-v1.0.bin with kokoro-onnx, compatible ONNX Runtime and phonemizer. | Kokoro-82M listed as Apache-2.0 in the engine manifest. About 328 MB raw FP32 parameters plus voices. Check pack terms. |
| ur, sd | Each needs language equal to its key, script equal to Arab, voice.onnx and voice.onnx.json for an approved native PiperVoice.synthesize_wav build. | No compatible approved pack identified. Size and license unknown. No English fallback. |

Estimates are planning numbers only. No model files were available to size. Never use language confidence as a transcript score. The repository records a failed mixed-language Base sample. Its recording and transcript are absent. Devanagari-only Sindhi and noncommercial MMS are unsuitable defaults here.

Set INDUS_LIVE_KEY_FILE to an owner-readable raw 32-byte key stored separately. Use private.py reference INPUT.wav OUTPUT.enc to import a WAV. Use private.py backup manifest.json SNAPSHOT and private.py restore SNAPSHOT NEW.json for AES-GCM configuration snapshots. These commands use Python and never overwrite files. Back up encrypted references separately. Linux uses anonymous memory for the decrypted prompt. On other platforms set INDUS_LIVE_RAMDISK to a restricted volatile directory and clear it after forced termination. No client API reads keys or imports references.

Defaults are CPU, two threads and one shared process. INDUS_LIVE_THREADS budgets BLAS and ASR. INDUS_LIVE_DEVICE=auto selects CUDA when torch sees at least 6144 MiB free. Test CUDA compatibility first. INDUS_LIVE_GPU_LAYERS defaults to zero for GGUF. Start conservatively on 16 GB machines or an 8 GB GPU. Available memory at load time cannot guarantee all models fit concurrently. Warm-up loads configured engines, idle unload is 120 seconds, and interruption terminates active inference so the next turn may be cold.

## Client and integration contract

Use the authenticated same-origin client.mjs export LiveSession(csrf, notify, optionsCallback). Methods are listen, turn, interrupt, mute, stop and dispose. Keep microphone state visible. One active session per page. The microphone stops on tab hide, page exit, device loss or the five-minute limit. Capture requests echo cancellation and noise suppression. The optional wake prefix is checked on the local hub after transcription. Audio leaves the browser for the hub even when the prefix fails. The lab provides no recording persistence. Temporary history holds up to two turn pairs with remember enabled. Speech never authorizes actions.

POST /api/voice/live requires the owner session and X-CSRF-Token. Send JSON or UTF-8 JSON in application/octet-stream for larger PCM turns. Choose one input:

- text up to 1000 characters or pcm as base64 little-endian 16 kHz mono PCM16 up to 30 seconds. Optional agent, language (auto/en/ur/sd), wake, style, professional, breathEvery and bounded user/assistant history.
- warm true for a load probe.
- mission (positive integer), participants (one to five specialist IDs) and optional notes with decisions and actions. One read-only round uses #21's completed dispatch and nonempty evidence predicate. Commander summarizes verified counts, then each available specialist speaks once. No evidence payload is sent. Notes are owner-entered and never dispatched. This is a supervised briefing, with no autonomous debate.

For #26 pass only the expression field from indus.context.v2. The indus.expression.v1 voiceId must match the registry. The adapter maps known tone, intensity and breathing hints to pacing and style. Free-form prompts, history from other workspaces and survey data should stay outside this boundary. Registry support uses af_nicole. The dedicated nicole lab ID instead requires the private nicole-v2 reference. Commander remains afzal-v2. Native fallback identities differ. Roman Urdu is withheld. Script detection is heuristic and ambiguous words need explicit language review.

NDJSON events include asr, owner, mode, firstToken, sentence, audio, unavailable, loaded, minutes, error and done. Audio contains base64 wav, voice, agent, language, gapMs, durationMs, synthMs and rtf. The browser schedules decoded chunks on one timeline and reports estimated scheduling and gaps. Speed uses Web Audio playbackRate (0.8–1.25), which can alter pitch. Pauses simulate breath timing. No crying, breath token support, emotional training or native streaming is asserted. Abort the fetch to cancel. A failed stream mutes and requires explicit reconnection. No stale turn replay. One active worker and four waiting slots prioritize owner turns over meetings and warm-up. HTTP 429 means the queue is full.

## Evidence and acceptance

The #13 historical run took 47.82 seconds for 17.12 seconds of speech (RTF 2.79, peak RSS 4218 MiB). Hardware and models differ from this checkout. The earlier hub benchmark here used a stand-in WAV and reported 1679 µs on cache miss and 487 µs on hit. Neither is a live baseline.

Linux x86-64, Node 22.22.0 and Python 3.12.14 on the isolated lab measured 5.94 ms P50 and 11.53 ms P95 for 20 warm scripted HTTP turns. Chromium passed 12 synthetic WAV cancellation cycles with up to 0.20 ms synchronous stop dispatch in that run. The generated fake microphone WAV reached the endpoint detector. No physical microphone, speaker, ASR, LLM or neural TTS was measured. The default detector uses 20 ms frames, 60 ms activation, 200 ms pre-roll and 640 ms silence, with 200 ms extra for short hesitations. That leaves about 1.16–1.36 seconds for downstream work against the two-second target. Profile before shortening the silence threshold.

Run each evaluation in a fresh process from indus-ops/live on private hardware:

```sh
python3 -B evaluate.py asr /private/corpus.json
python3 -B evaluate.py conversation /private/corpus.json
python3 -B evaluate.py audition /private/new-auditions
```

The JSON corpus is an ordered array. Each item requires approved true, relative wav, language, category and transcript. Use reviewed 16 kHz mono PCM16 clips. Group by Pakistani Urdu, Sindhi dialect, code switching, names, numbers, dates, technical terms, short commands and long consecutive turns. Score normalized word and character edits against reference counts. Punctuation and whitespace are normalized. Conversation mode carries history and reports cold and warm stage times, P50/P95, chunk and aggregate synthesis RTF, process CPU time, sampled RSS and torch peak allocation when available. First audio here means worker output. Measure actual end-of-speech to audible onset and interruption to silence separately with synchronized loopback on each device, including underruns. Require under 2 s, under 200 ms and sustained RTF below 1 before acceptance.

Auditions use fixed non-sensitive scripts and seed 16. Review each output against approved references for intelligibility, identity, emotional fit, artifacts and speed. Scripts exercise wording and model delivery without unsupported markup. Store all results privately. Actual auditions, WER, CER, sustained live speech, platform comparisons and production resource impact are pending approved hardware and assets.
