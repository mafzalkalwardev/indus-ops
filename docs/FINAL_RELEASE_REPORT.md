# Finalization Order 004 release report

**Production disposition: BLOCKED.** The review branch is `codex/final-release-acceptance`. The acceptance report generated for the draft PR tip records the exact commit, environment, source archive SHA-256, command exits and outstanding production gates. [Acceptance matrix](FINAL_ACCEPTANCE_MATRIX.md)

## Source verification

| Input | Exact revision | Status |
| --- | --- | --- |
| Finalization Order 001, draft #27 | `2b09deee2bf9f686fcf6aee2f2010b40eaf5c0a1` | GitHub head verified and included |
| Phase 1, draft #23 | `4ed3fbff7aed152fbe082cbdf21176d500000c68` | GitHub head verified and included |
| Autonomous operations, draft #22 | `7e3e8a7748075e467ad3658bb0c897256358fe29` | GitHub head verified and included |
| Digital headquarters, draft #24 | `18749fbe0c96c478721e513a4779964ff8e86b7c` | GitHub head verified and included |
| Natural voice, draft #25 | `ea7063044fcae88f7d7bad90d53173eb33404fe2` | GitHub head verified and included |
| Adaptive intelligence, draft #26 | `56aecaddb9790b3a9c664f4f9c7bb3a692b8b491` | GitHub head verified and included |
| Finalization Order 002 Fleet conversations | Unavailable | No corresponding branch, PR or handoff located in the supplied workspace and repository refs |
| Finalization Order 003 real voice and LLM | Unavailable | No corresponding branch, PR or handoff located in the supplied workspace and repository refs |
| Reported RC6 recovery hotfix | `04b954195ad77f579409fd0c412c6bfbdb77484c` | GitHub commit lookup returned HTTP 422 |
| Installed Fleet and Kokoro changes | Private production source | Awaiting an authorized source and ACL capture |

`docs/ORDER_002.md` is the earlier release safety rehearsal from #19. Its subject and commit identify a different deliverable from Finalization Order 002 described here. The integration checkpoint documents the division of authority among the authenticated owner APIs, assessment orchestration, Scheduler and the two voice transports. [Order 001 handoff](FINALIZATION_HANDOFF.md) · [Interface contracts](FINALIZATION_CONTRACTS.md)

## Reproduce the evidence

Run from a clean, unprivileged checkout with Node 22 (at least 22.12), Python 3.12, Chromium, GNU tar, a populated npm cache for the candidate and the pinned RC5 fixture, and npm registry access for dependency audits.

```bash
git switch --detach "$RELEASE_SHA"
python3 scripts/accept-release.py "$RELEASE_SHA" /private/path/indus-evidence
```

The output directory must be new. It contains `report.json`, logs, browser screenshots, a reproducible Git source archive and `SHA256SUMS`. The installed artifact is built and pruned for its execution architecture. Archive checksums cover the pinned source, while native dependencies and hardware acceptance require separate verification. Test and dependency audit failures produce a nonzero exit. The report retains unresolved production gates even after a successful isolated run.

The rehearsal uses synthetic owners and data, loopback listeners, held jobs and mock inference. Production remains at its existing release. [Gate and operator procedure](PRODUCTION_DEPLOYMENT.md)
