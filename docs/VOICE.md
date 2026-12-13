# Voice service

The portable package that carries this voice map off the VPS is [the engine](ENGINE.md). The assignments below are unchanged.

This is the shared offline voice path for the INDUS Ops hub. It does not change Voxyrn, and it does not copy the owner's voice recordings into git.

The build machine used for this change did not have `/home/ubuntu/indus-voice-lab` or `/opt/voxyrn/models`. Every engine was probed and reported missing. No large model was downloaded. About 245 GB was free, so disk space was not the reason. Neural latency and Kokoro RAM were not measured, because the files were not here. That is not a production acceptance test.

A control-plane run on this machine, with a fake synthesizer and no model weights, recorded:

| Step | Result |
|---|---|
| Delivery plan, mixed English and Urdu, mean of 200 | 23 µs |
| 220 ms silence WAV, mean of 100 | 15 µs |
| Probe of the six default paths, all missing | 255 µs |
| First speak through the queue with a tiny stand-in WAV | 1266 µs, 1 synthesizer call |
| Same line again, served from the WAV cache | 263 µs, 0 new synthesizer calls |
| Process RSS change across those two speaks | about 284 KB |

The cache holds at most 32 speech clips or 2 MB, whichever comes first. Silence is not cached. These numbers are not Kokoro or AFZAL V2 latency.

## What is accepted

The owner accepted the AFZAL V2 English reference. Commander is assigned that reference and no other English voice. The service does not pass emotional-intensity parameters into Chatterbox. Those parameters are not part of this integration. Pauses are silence.

Specialists share one Kokoro engine. A second agent does not load a second copy.

## Files the service looks for

| Piece | Default path | Env override |
|---|---|---|
| Chatterbox Nano | `/home/ubuntu/indus-voice-lab/chatterbox-lab/models/nano` | `INDUS_CHATTERBOX_NANO` |
| AFZAL V2 reference | `/home/ubuntu/indus-voice-lab/private/generated/v2` | `INDUS_AFZAL_V2` |
| Kokoro ONNX | `/home/ubuntu/indus-voice-lab/kokoro-v1.0.onnx` | `INDUS_KOKORO_ONNX` |
| Kokoro voices | `/home/ubuntu/indus-voice-lab/voices-v1.0.bin` | `INDUS_KOKORO_VOICES` |
| Piper | `/opt/voxyrn/models/piper` | `INDUS_PIPER_DIR` |
| faster-whisper | `/opt/voxyrn/models/stt` | `INDUS_WHISPER_DIR` |

Keep the V2 reference outside the repository, mode `0700` on the directory. Do not commit it.

Kokoro voice ids were checked against the published Kokoro-82M v1.0 English list (`af_*`, `am_*`, `bf_*`, `bm_*` on the model card). The `voices-v1.0.bin` file does not store those names, so a present file is not treated as a second inventory. Kokoro's English pack does not speak Urdu or Sindhi. Hindi voices exist in the full Kokoro training set and are not the 28 English ids used here.

Piper and faster-whisper-base are English-oriented fallbacks. They are not used for Urdu or Sindhi.

## Delivery

The owner can set speed (0.8–1.3), sentence pause (80–800 ms), and a breath every N sentences. Breath is off at 0.

Supported moods are calm, professional, humorous, empathetic, and urgent. They change pause and speed only.

`[breath]`, `[pause]`, and similar markup are removed. If a token is not supported, the listener hears silence, never the word "breath".

Urdu in Arabic script, Sindhi letters such as ٻ, and a Roman Urdu sentence are withheld. They are not sent to Kokoro, Piper, or Chatterbox. Mixed text can speak the English span and withhold the rest. The response says so.

The microphone button calls `getUserMedia` only after a click. Hold-to-talk records while the button is down, then tells the recognizer route how many bytes were captured. The route returns 409, discards that audio, and stores nothing. Hands-free is a saved preference. It does not open the microphone and it does not loop, because no recognizer has been accepted.

Audition uses a streaming response. Each speech or silence chunk is written as soon as it exists. Stop aborts the job and pauses the player. While a clip is playing, the agent's card glow follows the audio amplitude. With no model files, an audition has no speech clips, so that glow is not demonstrated here.

A specialist can be pointed at another id from the 28 English Kokoro voices. An unknown id is ignored. Commander stays on AFZAL V2. Pronunciation pairs are saved with the other delivery settings in `voice_pref`. Typed turns are kept in `voice_turns`, text only, last 200. They are not sent to a paid API and they are not model context. There is no speech model here that could use them.

## Queue

One worker by default, eight jobs waiting. Owner speech is queued ahead of Commander, and Commander ahead of other agents. Cancel aborts the active job or the next waiting one. The hub shows a speaking outline only while that agent is the active job.

## Urdu and Sindhi, not downloaded

These are candidates for a later owner-approved download. None of them was fetched or benchmarked here.

| Model | Role | Script note | License to check before use | Size seen in public cards |
|---|---|---|---|---|
| [Shruti Sindhi](https://huggingface.co/udgamlabs/shruti-sindhi) | Recognition | Devanagari only, not Perso-Arabic Sindhi. The card's own note says no Sindhi reader had reviewed it. | Apache-2.0 | about 30 MB |
| [AI4Bharat IndicConformer](https://github.com/AI4Bharat/IndicConformerASR) | Recognition | Separate Urdu and Sindhi models | Confirm on the model card before commercial use | Sindhi int8 cited around 138 MB |
| Meta MMS `facebook/mms-tts-urd-script_arabic` | Urdu speech | Arabic script, one speaker | MMS weights are CC-BY-NC 4.0, which does not fit unpaid commercial use | not downloaded |
| [Indic Parler TTS pack](https://huggingface.co/XformAI-india/Indic-Parler-TTS-xrt) | Speech | The card says Sindhi was trained in Devanagari and Arabic-script Sindhi is not spoken correctly | Apache-2.0 claimed for the pack | about 462 MB at 4-bit |
| [Thiva-indic](https://huggingface.co/Cortiqa/Thiva-indic) | Speech | Card lists Urdu and Sindhi, including Sindhi in Arabic script | Apache-2.0 claimed. Not verified by us | not downloaded |

Disk on the build machine had about 245 GB free, so space was not the reason to stop. The models stay uninstalled until the owner approves a specific download.

faster-whisper-base is not an Urdu or Sindhi system. Do not point it at those languages and call the transcript good.

## External use of the cloned voice

Any email, call, or public post that uses the AFZAL V2 clone must say it is a synthetic voice. The outreach helper does not send mail or place calls. Consent and the suppression list are required before a draft can even be marked prepared.

## Install

From the repository root, with the existing Node toolchain:

```bash
npm test -w @indus/bot-core -- test/voice.test.ts
npm test -w @indus/ops -- test/owner.test.ts test/page.test.ts
```

Set `INDUS_OWNER_KEY` to 64 hex characters if the owner-memory key should not be generated under `data/encryption.key`. That directory is gitignored. The key file is written mode `0600`.

`INDUS_ROOT` should be this repository when the hub is not started from `indus-ops/`.

There is no ONNX runtime in this process. Finding the Kokoro files makes the health check ready. It does not, by itself, synthesize audio until a runtime is wired and an acceptance test passes.

## Rollback

Remove this branch's deploy. The hub's older page has no Voice tab. Owner notes live in `owner_memory` inside `data/hub.sqlite`. Deleting that table removes them. Do not delete `data/` itself. Voxyrn paths are only read, and only when the env vars point there.

## What passed here

Unit tests covered the 19 assignments, markup stripping, Urdu and Sindhi withholding, one shared Kokoro object, priority, cancellation, the speech cache, specialist voice changes inside the Kokoro list, Commander staying on AFZAL V2, missing-file behavior, encrypted owner memory, workspace isolation, anonymized survey import, and the Back to INDUS Ops link. They did not play AFZAL V2.

## Not done

Kokoro and Chatterbox are not wired to an ONNX or Python runtime in this process. Urdu and Sindhi are not spoken and not transcribed. Custom voice cloning for those languages was not run. Hands-free conversation does not listen. No survey responses were imported. No production service was restarted.
