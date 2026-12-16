# INDUS local voice portability contract v1

## Copy-ready prompt for another project

```text
Integrate the INDUS Ops local voice stack into this project. Use the existing project's
application framework and build a reusable speech adapter. Preserve this voice registry.

Kokoro v1.0 ONNX preset voices:
monitor bm_daniel, seo af_nova, mailforge bf_emma, inquiries af_heart,
leads am_adam, reports bm_george, marketing af_bella, scheduler bf_alice,
security am_fenrir, backup am_michael, devops am_echo, content af_aoede,
translator af_kore, crm af_sarah, invoice bm_lewis, support af_nicole,
competitor am_onyx, analytics bf_isabella.

Commander uses Chatterbox Turbo Nano with the existing approved AFZAL V2 reference.
Keep the Natural, Authority, Calm, and Cinematic references distinct where available.
Run long Commander briefings asynchronously. The Support/Nicole Kokoro voice
af_nicole is distinct from the reference-conditioned Nicole voices. Expose an
approved Nicole expressive reference only when I provide its authorized private
asset. Preserve any experimental reference as a separate opt-in identity.

Use the provisioned Kokoro model `kokoro-v1.0.onnx` and `voices-v1.0.bin` voice bank,
the compatible local Nano model, and the corresponding approved reference files.
A prompt specifies routing and
delivery, while the model artifacts and references supply the actual voice.
Load artifacts from configurable local directories. Verify manifest hashes, model
revisions, licenses and reference access. Store private references encrypted and
outside version control. Use offline inference with persistent model workers.
Route English Kokoro voices by their registered IDs and use en-gb for b-prefixed
presets and en-us for a-prefixed presets. For an unavailable identity, return text
and a clear unavailable status. Any Urdu or Sindhi voice needs a separately
provisioned native model.

Expose voice selection, speed, pause, stop and an audition view. Start Kokoro
auditions at 1.10× and a 120 ms sentence pause as adjustable settings. Use sentence
chunks, a bounded request queue, request IDs, one active playback stream and
cancellation on stop, disconnect or sign-out. Require explicit microphone
permission with a visible recording indicator. Keep speech text and references
private. Measure first audible response and real-time factor on the actual
hardware before changing production defaults.
```

## Integrator interface

- The TypeScript registry supplies the stable agent and voice IDs. The hub owns authorization and request scope. The local worker owns model loading, identity selection and WAV generation. [Voice registry](../indus-bot-core/src/voice/registry.ts)
- Start with `INDUS_LIVE_MODELS`, the signed-off asset manifest containing revisions, license and SHA-256 entries, and the model-specific root overrides where needed. `INDUS_LIVE_KEY_FILE` supplies the authorized private reference key. Keep model roots separate from application state and track encrypted vault and workspace keys through backup and restore. [Runtime](../indus-ops/live/runtime.py) · [Private asset handling](../indus-ops/live/private.py)
- The worker protocol uses JSON lines with a request ID, engine lane, bounded text, voice, language, speed and reference variant. Responses include readiness, correlated audio or unavailable/error events, and completion. Accept only the expected identity for an English request. Keep the worker behind an authenticated application adapter and terminate cancelled work. [Worker](../indus-ops/live/worker.py) · [Hub adapter](../indus-ops/src/live.ts)
- Keep voice selection independent of personality. The same model and reference preserve voice identity, while scripts, punctuation and supported speed settings affect delivery. Preserve the original assets and use a private model manifest to identify the versions being reused. [Voice acceptance](VOICE_QUALITY_ACCEPTANCE.md) · [Hardware profiles](PERFORMANCE_PROFILES.md)
