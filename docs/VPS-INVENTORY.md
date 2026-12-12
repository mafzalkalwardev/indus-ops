# VPS inventory kept on this branch

These paths stay in the repository. The portable engine does not replace them.

| Path | Role |
|---|---|
| `deploy/release-rc1.sh` | Upgrade and rollback. Copies without following install symlinks. |
| `deploy/place-nofollow.py` | Directory placement used by that upgrade. |
| `deploy/install-vps.sh` | First VPS install. Not run by the engine package. |
| `deploy/backup.sh` | Host backup helper. |
| `deploy/test-*.sh` | Release, symlink, and rollback checks. |
| `indus-bot-core/src/voice/` | AFZAL V2 assignment, Kokoro ids, delivery, cache, and probes. |
| `indus-engine/` | Portable roots, manifest, bundle, and acceptance tests. |
| `docs/VOICE.md` | Voice behavior and the control-plane benchmark from the build machine. |
| `docs/OWNER_INTELLIGENCE.md` | Encrypted notes and anonymized survey import. |

VPS-only files that are not in git, and must stay that way:

| Path | Why it stays off GitHub |
|---|---|
| `/home/ubuntu/indus-voice-lab/private/generated/v2` | AFZAL V2 reference and recordings. |
| `/home/ubuntu/indus-voice-lab/kokoro-v1.0.onnx` and `voices-v1.0.bin` | Model weights. |
| `/opt/voxyrn/models` | Piper and whisper weights, when present. |
| `/opt/indus/.env` and `data/` | Credentials, SQLite, and owner memory. |

This checkout did not find those voice-lab directories. No script was deleted to make the engine fit.
