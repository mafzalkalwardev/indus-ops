# Portable engine

`@indus/engine` is the piece INDUS Ops and INDUS AI OS can share. It does not start the hub, bind a port, or write `/opt/indus`.

INDUS AI OS remains the separate repository `mafzalkalwardev/indus-ai-os` at commit `d3228c66c4bd4905d9c406ec9ce3f07f157e5749`. That Python package was not executed here. The contract in `indus-engine/contract/indus-ai-os.json` records the fields both sides name: operating system, architecture, available RAM, dedicated VRAM, shared GPU, free storage, and acceleration. A missing NVIDIA report falls back to CPU. Supported platform ids are `linux-x64`, `linux-arm64`, and `windows-x64`.

## What this checkout actually runs

Voice assignments come from the existing registry. Commander stays on AFZAL V2. The other 18 agents stay on the published Kokoro-82M v1.0 English ids. Model revisions and licenses are in `indus-engine/models/manifest.json`. Hashes stay empty until the weight file is on the operator machine. None of those files were present here, and none were downloaded.

Urdu and Sindhi recognition stays experimental. The owner reported that a Base model failed a valid mixed-language sample. The Turbo benchmark is still pending. This checkout did not rerun that sample.

Roots are `INDUS_HOME`, `INDUS_DATA_ROOT`, and `INDUS_MODEL_ROOT`. They default under the current directory. The older VPS paths remain available to the Ops voice service through its own environment variables. They are not required to import this package.

## Checks

```bash
npm test -w @indus/engine
npm run typecheck -w @indus/engine
bash indus-engine/scripts/bootstrap.sh --check
```

`bootstrap.sh` without `--check` runs `npm ci` and the engine tests. It does not download weights and it does not change production.
