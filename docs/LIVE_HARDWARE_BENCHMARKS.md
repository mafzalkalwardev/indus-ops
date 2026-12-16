# Order 007 hardware and reliability evidence

## Executed environment

Debian 13 x86-64 Cloud machine, Intel Xeon Platinum 8573C, five visible logical CPUs with a four-CPU quota, 32 GiB memory limit, about 32 GiB available at inventory, no swap and 60 GiB available on the workspace overlay. The CPU exposed SSE4.2, FMA, AVX2 and AVX-512F. Node 22.23.5, npm 10.9.9, Python 3.12.14 and Chromium were used for the candidate. The local voice runtime selected two CPU threads. There was no visible NVIDIA GPU, audio device, production tree or configured outbound identity for either target. A 64 MiB workspace scratch probe measured 620.2 MiB/s sequential write with fsync and 2842.5 MiB/s cached read. Both figures describe the Cloud overlay. No target hardware was accessed.

## Synthetic workloads

| Check | Observed result |
| --- | --- |
| Full fleet | 20 real local service processes, 19 registered bots, identity checks on every service |
| 12-second owner load | Four bounded concurrent clients. Overview 148 responses at 46.07 ms P50 and 147.38 ms P95. Inbox 100 responses at 112.08 ms P50 and 256.93 ms P95 |
| Held-fleet soak | 120.45 s, 2,200 health requests, 1,941,788 KiB peak sampled aggregate RSS, 23 summed process CPU seconds, 1,870,480 bytes state growth |
| Database integrity | All 20 synthetic SQLite databases passed quick_check |
| Adaptive store | 256 fixture records and 40 stored conversation turns. Context contained at most the most recent 10 turns and measured 4,371 bytes. Another workspace's data was absent. Contradiction handling and deletion after reopening passed |
| Adaptive latency | Context retrieval 6.766/11.377 ms P50/P95, graph strategy 4.451/8.777 ms, decrypt-only 0.324/0.521 ms, write 3.292/7.601 ms. Encrypted snapshot grew from 1,903 to 234,487 bytes. Node process peak RSS 112,268 KiB |
| Missing-model voice path | 20 warm local HTTP turns at 5.19/8.34 ms P50/P95. Synthetic WAV decoding peaked at 2.8 ms in the interruption test. Cancellation dispatch peaked at 0.4 ms. In a separate controlled eight-chunk test, the pending browser visual callbacks fell from eight to one, and interruption cleared the remaining callback |
| Headquarters | Chromium navigated 15 views at four widths from 390 px to 1440 px, with zero captured browser errors. The logged-in Fleet view became ready in 21.4 ms, fullscreen controls appeared in 62.1 ms, and 30 headless animation intervals averaged 58.1 FPS. Reported JavaScript heap was 3.45 MiB. Scoped conversations, durable replies, workflow approval and synthetic playback passed |

The soak used held jobs and mock inference. RSS sums process RSS and can count shared pages more than once. The recorded CPU samples have whole-second resolution. The two-minute run provides a bounded startup and stability check. Native inference load, long-run model growth, physical playback, production traffic and overnight stability remain unmeasured. The owner load ran before the held soak. The CPU and RSS figures above describe the soak.

The first clean-checkout rehearsal found an intermittent sign-out race. A stale authenticated request could trigger a second sign-in form render during credential entry. The candidate guards the sign-out transition and the browser rerun passed sign-out and sign-in. A second Fleet rendering sample taken while other fixtures were running reported 31.9 ms navigation, 136.9 ms fullscreen and 46.2 FPS.

The follow-up release transaction rehearsal ran from the exact checkpoint `a5e2537bcb8c97030522c66e283d1067c6a7b77d` on x86-64 with Node 22.23.5. All 154 workspace tests passed during staging. Recovery from an injected startup failure, upgrade and explicit rollback each passed all 20 service health checks. The fixture verified SQLite integrity and preserved expected state values and backups. Run `bash deploy/test-production-artifact.sh` with the pinned legacy and candidate dependencies cached to reproduce. The transaction used temporary fixture state and did not touch production.

## Repeat from a clean Node 22 checkout

```bash
npm ci
python3 -B deploy/test-fleet.py . --load-seconds 12 --soak-seconds 120
node --import tsx scripts/benchmark-intelligence.mjs
node --import tsx scripts/check-fleet-headquarters.mjs
node indus-ops/live/check.mjs
python3 -B indus-ops/live/evaluate.py probe
```

The fixture creates a disposable workspace with ephemeral loopback listeners, synthetic credentials, bounded concurrency and a configurable soak RSS limit. It stops its children and removes its state on exit. For physical acceptance record the device, model revision, workload, resource sampling interval and clock boundary, then attach sanitized results through the approved channel. [Hardware profiles](PERFORMANCE_PROFILES.md) · [Voice quality](VOICE_QUALITY_ACCEPTANCE.md)
