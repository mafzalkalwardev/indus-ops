# INDUS Finalization Order 001 handoff

Integration branch `codex/final-integration-rc`, [draft PR #27](https://github.com/mafzalkalwardev/indus-ops/pull/27), targeting the verified Phase 1 branch. Executable checkpoint `8aba54131e952528e226e64e3a4aade44c7b7ab3`. The follow-up handoff commit changes documentation. Keep the PR in draft pending the production-source and native ARM64 checks.

## Upstream inventory

GitHub confirmed all five inputs were open drafts at the listed heads. All five exact commits are ancestors of the integrated tree. The integration uses semantic merge resolutions in addition to Git ancestry. There are no tracked GitHub Actions workflows in the integrated tree. The root [AGENTS.md](../AGENTS.md) defines Node 22, synthetic fixtures and held jobs.

| PR | Verified head | Merge base with Phase 1 | Integrated feature |
| --- | --- | --- | --- |
| #23 | `4ed3fbff7aed152fbe082cbdf21176d500000c68` | `8676dd48c2bc6fd6171bf53d5079f2115672018a` with main | Unified hub, release and rollback, owner memory and audition |
| #22 | `7e3e8a7748075e467ad3658bb0c897256358fe29` | `5f3118aace0058ebcc6973e1a580c5ad8a84b76a` | Signed planning, bounded assessments, durable events and reviewed drafts |
| #24 | `18749fbe0c96c478721e513a4779964ff8e86b7c` | `613fa683c82636c94d18f0590bbea47abed450b8` | Headquarters, Fleet, Board, alerts, workspace tools and browser checks |
| #25 | `ea7063044fcae88f7d7bad90d53173eb33404fe2` | `4ed3fbff7aed152fbe082cbdf21176d500000c68` | Opt-in interruptible live voice and local worker |
| #26 | `56aecaddb9790b3a9c664f4f9c7bb3a692b8b491` | `af080d2d604ed19216799b0de4d1f7f8fe594294` | Adaptive context, encrypted intelligence and verified survey release |

The integration's first-parent feature commits are `bc35a05` (#22), `1971dd5` (#26), `faf95b8` (shared intelligence store), `527be37` (#24) and `5304736` (#25). The current code follow-up touches `deploy/collect-source.py`, `deploy/test-collector.py`, `deploy/test-archive-verify.sh`, `indus-ops/src/live.ts` and `indus-ops/test/live-queue.test.ts`.

## Conflict matrix

| Surface | Integration and check |
| --- | --- |
| `indus-ops/src/index.ts` | #22, #25 and #26 extend Phase 1. One owner/session boundary registers assessments, operations, adaptive, intelligence, legacy voice and flagged live voice. |
| `indus-ops/src/page.ts` | #24 and #26 share the Phase 1 shell. Headquarters navigation and owner-only survey tools use distinct views. Production fullscreen and neural animations still need source capture. |
| `indus-ops/src/voice-routes.ts` | Phase 1 and #26 overlap at legacy voice and owner memory. Keep audition and memory routes mounted. The earlier unverified survey write returns 410 through `adaptive.ts`. |
| `indus-bot-core/src/index.ts` and `service.ts` | #22 adds signed assessment interfaces alongside Phase 1's shared service and async route guards. Preserve both exports and independent role credentials. |
| `indus-engine/src/index.ts` | #26 extends the Phase 1 engine. Both owner API families share the same encrypted workspace store. |
| `indus-ops/package.json` and `package-lock.json` | One root npm workspace lock resolves the shared core, portable engine and browser assets. Use the pinned lockfile with Node 22; verify native bindings on the target architecture. |
| Static JS and CSS | #24 provides headquarters assets; #25 provides the authenticated lab assets. The runtime scanner deliberately fails with a headquarters asset removed. |
| SQLite, encryption and data roots | Hub owns session, journal, owner and assessment state, while each bot owns its job/settings store. Assessment subscriptions persist their cursor in the hub. Workspace intelligence lives under the hub's `DATA_DIR/intelligence` and uses a distinct derived key. |
| Python runtimes and model directories | The opt-in lab uses `INDUS_LIVE_PYTHON` and local `INDUS_LIVE_MODELS`; it keeps a correlated worker single-flight even during cancellation. The live VPS Kokoro adapter and ACLs are pending capture. |
| HTTP route names | Owner UI and adaptive/legacy voice use `/api/owner`, verified imports use `/api/v1/workspaces`, and assessments use `/api/v2`. Live voice has its own prefix. Authentication, CSRF and scope are checked server-side. |

## Migration order and configuration

1. Record deployed source, runtime identity and ACL information privately. Reconcile the exact production patches against the candidate in a separate commit before using any real migration fixture.
2. Keep database, backups, `.env`, role tokens and their matching owner/shared keys together in verified private backups. Retain the same key material across upgrade and rollback.
3. In isolated fixtures the hub initializes session and registry tables, then loads the owner key, opens the shared intelligence APIs and owns idempotent journal and assessment schema initialization. Start Scheduler and specialists after the hub can answer health requests. Check that the same databases reopen and that the installed fleet registers using its roles.
4. Leave `INDUS_LIVE_VOICE`, `INDUS_PHASE2_LAB` and `INDUS_ALLOW_BUSINESS_READS` unset for release validation unless the fixture explicitly needs a feature. Lab scheduling is disabled in production. Use `INDUS_HOLD_JOBS=1` in rehearsals, with mock models, temporary state and bounded loopback fixtures. Keep external reads and actions subject to the existing owner and server-side policies.

See [canonical interfaces](FINALIZATION_CONTRACTS.md), [Phase 1 deployment handover](DEPLOYMENT_HANDOVER.md), [Operations](PHASE2_OPERATIONS.md), [Headquarters](DIGITAL_HEADQUARTERS.md), [Live voice](LIVE_VOICE.md) and [Adaptive intelligence](ADAPTIVE_INTELLIGENCE.md).

## Production-only source recovery

Blocked. The reported RC6 `04b954195ad77f579409fd0c412c6bfbdb77484c` is unavailable by exact Git fetch and returned HTTP 422 from the GitHub commit API. The Cloud machine has no installed production tree or authorized VPS connection. The #23 source and previous Kokoro benchmark supplied in the order do not establish what is currently deployed.

On an authorized VPS terminal, place the reviewed [collector](../deploy/collect-source.py) outside the installed tree. Run it as an authorized reader with a private output directory outside any checkout:

```bash
umask 077
private_dir=$(mktemp -d)
python3 -B /private/path/collect-source.py "$private_dir"
```

The collector only reads the named source files and records digests, optional Git HEAD, file mode, ownership and file ACL metadata. The archive stays private and contains the source bytes for comparison. Git HEAD describes the checkout, while the captured digests describe installed files. Compare recovered source privately against the pinned commits and review sanitized changes before creating a recovery commit. Capture model path access for the `indus` user separately through authorized read-only permission checks. Review real worker readiness, stream framing, cancellation, timeout, process cleanup and crash handling against the recovered adapter. Production remains untouched.

## Reproduction

In an isolated clean worktree on Linux as a non-root user, use Node 22.23.5, Python 3.12, Chromium and a populated npm cache for both the candidate lockfile and release fixture commit `416be2098a102524cbc825267dd057d129b7f241`. The cache can be populated by running `npm ci` for each pinned tree through approved package destinations. Keep fixtures and output outside Git. Use `CHROMIUM` if Chromium is installed elsewhere.

```bash
git worktree add --detach /path/to/indus-verify 8aba54131e952528e226e64e3a4aade44c7b7ab3
cd /path/to/indus-verify
bash scripts/check-final.sh
```

## Verification and open gates

Debian 13 x86-64, Node 22.23.5, npm 10.9.9, Python 3.12.14 and Chromium. The workspace suite passed 152 tests in 48 files across 22 workspaces. Core, engine, hub and Commander TypeScript checks passed. The 10 Python voice tests and the private collector fixture passed. The browser exercised 15 views at 1440, 820 and 390 pixels, synthetic microphone capture and 12 synthetic WAV interruptions. The assessment fixture reported seven synthetic observations, 49 unavailable checks and zero verified business outcomes. Auth and CSRF denials, hub restart, workspace isolation, encrypted stores, survey review and restore, backup verification and deliberate missing-asset rejection passed.

The final combined check exited zero. It built the pruned x86-64 install from a pinned source archive and the root lockfile using the populated dependency cache. The release transaction booted all 20 services with 19 registrations after recovery from an injected startup failure, a successful upgrade and explicit rollback. SQLite integrity checks and expected state markers passed. This verifies repeatable install and startup on x86-64. Native ARM64 artifacts and byte-identical binary builds remain unverified.

The first combined run stopped when an inherited ignored SIGPIPE made GNU tar return a write error instead of the expected signal status. The fixture now sets the signal disposition explicitly and checks both the complete archive and invalid snapshots. The voice worker fix holds the next turn until the cancelled child exits. The collector records revision metadata and removes incomplete archives.

Native ARM64, real systemd, the installed production tree and ACLs, live credentials/integrations, recovery of RC6 and real neural TTS/ASR were outside this rehearsal. No private source, audio, live databases, model weights or real survey data entered Git.

## Next sessions

- **Fleet/UI**. Start with the private source archive and a separate worktree based on the integration branch. Reconcile the fullscreen and animation changes against the headquarters assets, then rerun the navigation check at all three viewports.
- **Voice/AI**. Review the recovered adapter separately, then test adapter and lab independently with explicitly approved existing assets. Verify Nicole audition and Commander Chatterbox by their actual output paths. Measure cold/warm latency, RTF and RSS on the accepted ARM64 hardware. A synthetic microphone or WAV cannot establish neural quality.
- **Release/QA**. Use the recovered integration commit and synthetic backups to repeat the release and rollback transaction on native Ubuntu ARM64. Validate native SQLite/esbuild, ACL expectations, unchanged keys and databases, and all 20 health checks. Review the privileged release boundary in [Order 002](ORDER_002.md) before running any checks that load installed packages as root.


Order 003 continues the local speech work in [the Finalization 003 handoff](FINALIZATION_003.md). Its draft uses this tested checkpoint and keeps the production-source and native acceptance gates open.
