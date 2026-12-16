# Runtime profiles

The target profiles below are starting configurations for isolated testing. Only the Cloud x86-64 fixture has been measured in this order. Use already approved assets pinned in a local manifest and a disposable application instance.

| Setting | Ubuntu ARM64 CPU | RTX 4060 workstation |
| --- | --- | --- |
| Target reported in the order | Four cores, 23 GiB RAM, previous 15 GiB available, no swap and 13 GiB free disk | Intel 11th-generation Core i7, 16 GB RAM and RTX 4060 with 8 GB VRAM |
| Hardware discovery | Record lscpu, ARM feature flags, actual available RAM, disk and I/O load, existing model/service processes and Python/Node versions | Record CPU topology, GPU and driver versions, available VRAM, CUDA capability and Python/CUDA backend compatibility |
| Software starting point | Node 22 with native SQLite and esbuild, local Python environment, `INDUS_LIVE_DEVICE=cpu`, `INDUS_LIVE_THREADS=2` | Same local Node/Python contract. Verify installed CUDA support before using `INDUS_LIVE_DEVICE=auto`. Keep a native CPU comparison |
| Load profile | Run Kokoro first and record warmed RSS and RTF. Run Nano separately and use queued async briefing until throughput is measured | Start one model workload at a time. Compare resident VRAM, real cold/warm latency and CPU fallback using identical assets and text |
| Release gate | Confirm all 20 isolated processes, native dependencies, private file readability, approved samples, cancellation and recovery | Confirm driver/runtime combination, identity fidelity, capacity during model switching and actual microphone/speaker operation |

Use the hardware-native instance to run the local asset probe as the intended service user. Record local model licenses, revisions and hashes. Track I/O and load with bounded disposable storage. Keep the production process and its current voice files outside the benchmark instance. The 2 s warm first-audible, RTF below one and 200 ms cancellation-to-silence targets require genuine endpoint measurements. A missing-model path can validate behavior but cannot satisfy those targets. [Evidence](LIVE_HARDWARE_BENCHMARKS.md) · [Voice portability](PORTABILITY_CONTRACT.md)
