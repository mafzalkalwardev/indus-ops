# Known limitations

- Remote source and workspace evidence cover the Order 001 integration. Supply the exact Order 002 Fleet conversations and Order 003 voice/LLM revisions and handoffs, and privately capture the deployed RC6 Fleet and Kokoro files before reconciliation.
- Durable Fleet dialogue, verified speaker attribution, proactive permissions and global audio interruption are missing from the confirmed tree. Signed assessment events, owner audition and Boardroom minutes have separate behavior.
- The Cloud rehearsal uses x86-64. Repeat with Node 22.12+, native Linux ARM64 SQLite and esbuild, real systemd, Python 3.12 model environments, correct ACLs and loopback ports. The reported roughly 13 GiB free on production remains an estimate until measured.
- The isolated test uses mocked inference and synthetic WAVs. Playback per agent, ASR language acceptance, first audio, RTF, underruns and cold/warm inference remain unmeasured on production hardware. Approved model assets and license evidence are required.
- Browser automation covers four viewports, while manual assistive technology, touch flows and production fullscreen require additional work. The isolated gate samples a held fleet for 30 seconds. Sustained native-resource load and inference benchmarks are pending.
- Production schemas, live data/key restore, offsite copy custody and recovery of the current fullscreen and Nicole implementation require a private authorized rehearsal. Code-only rollback was tested with synthetic state.
- The release will build architecture-specific dependencies from a pinned source archive. Byte-identical installed trees across hosts have not been established.

Production remains blocked pending these checks and separate owner authorization. [Release report](FINAL_RELEASE_REPORT.md)
