# INDUS development recovery, Order 001

Issue #16 • 2026-12-12 • codex/handoff-audit • base 8676dd48c2bc6fd6171bf53d5079f2115672018a

Muhammad Afzal retains final authority. Codex implements, ChatGPT coordinates architecture and review through GitHub. Cursor work is historical. This checkpoint changes documentation only.

## Recovery map

All 12 remote heads matched local tracking refs before the audit push. The initial checkout had one worktree, clean tracked files, no visible untracked changes, no stash and no unreachable objects reported by git fsck. Local work and the audit branch pointed to main. Ignored data and dependencies were left in place. No AGENTS.md appeared in reachable history. Handoff evidence includes #8, #9 (INDUS-HANDOFF-001), #13, #14, #16, the PR discussions, INDUS_OPS_2.0_PROGRESS.md and the release, voice, owner, engine, migration and VPS inventory docs on #15. Other machines’ unpublished work cannot be ruled out. Request sanitized commit IDs or patches if any such work surfaces. Keep private assets off GitHub.

| Remote branch | Tip | Evidence and disposition |
|---|---|---|
| main | 8676dd4 | Fleet hub, shared core, scheduler, commander and specialist services. No stacked Ops 2.0 changes here. |
| cursor/repo-seo-a37a | f304ba7 | #1 merged, service documentation and license |
| claude/frontend-fix | 1040e13 | #4 merged, shared pages and scheduler |
| cursor/fix-nginx-disk-a37a | d92a1bd | #2 open, patch equivalent in #6 per git cherry |
| cursor/bot-ui-a37a | 8e25b6d | #3 open, diverged before #4. Preserve separate admin panels and tests for UI review. |
| cursor/orchestration-a37a | 4ea9883 | #5 open, catalog, event deduplication and outbox already ancestors of #6 |
| cursor/ops-2-0-a37a | 5d91fcf | #6 open against main, 40 commits ahead. Missions, dispatch, memory, model routing, role tokens and release tooling. |
| chatgpt/unified-ops-frontend | ce29a8b | #7 draft against #6, split at RC3. 11 frontend commits vs 28 subsequent Ops commits. Return navigation and dashboard changes need authenticated browser review across agents. |
| ai-bridge/communication-test | 1d3c825 | #8 acknowledgment only beyond shared Ops history |
| cursor/ai-bridge-v1-a37a | 511cbd3 | #10 open against main for #9. Local queue, leases, retries, approval policy, audit and file outbox. Live unattended coordination unverified. |
| cursor/owner-voice-a37a | 821c343 | #11 open on #6. Adds five commits with voice controls and registry, scoped encrypted owner memory and approved consolidated findings. |
| cursor/portable-engine-a37a | 603189f | #15 open on #11. Adds two commits with configurable roots, hardware probes, manifest, bundle tools and AI OS contract. |

## Release and acceptance boundaries

Remote tags RC1 through RC5 resolve respectively to b3c203a, b53a69e, 25e5133, 6224a37 and 416be20. No stable tag was advertised. #6 includes changes after RC5. Historical #6 and RC5 notes report manual dependency recovery from a pre-RC3 backup. RC3/RC4 snapshots can omit nested lib/shared. Do not treat them as verified rollback sources. No live state was inspected.

- Order 002 should isolate the RC5 tag and #6 head, verify rollback with synthetic data and nested dependencies, and address the #6 review finding in deploy/place-nofollow.py. copy_entry replaces the upgrade/restore mode with permission bits before recursive exclusion checks.
- Order 003 needs CSV/ZIP ingestion, untrusted input handling, five independent respondents per finding, suppression of identifiers and quotes, provenance, deduplication and end-to-end correction, deletion and restore checks. The #11 endpoint accepts pre-consolidated findings. Reuse its encryption and scope controls.
- Orders 004–006 should preserve approved voices and assignments. #13 still needs authenticated persistent inference, interruption and progressive playback measurements. No private lab or model tests here. Base failure is operator-reported, Turbo pending. Urdu, Sindhi, mixed-language and specialist audio quality remain unverified.
- Order 007 needs bounded business integrations and an authorized end-to-end bridge exercise with trusted reviews, restart and duplicate handling. No active Cursor dependency should be assumed.
- Order 008 must resolve #15 review findings on omitted CLI paths resolving to cwd, live SQLite WAL consistency, Windows command failures and NVIDIA detection. Verify model hashes, platform dependencies, encrypted private asset restore, clean offline launch and actual AI OS compatibility before acceptance.

## Local verification

Used separate git archive snapshots on Linux x86_64. No runtime data was copied. The offline npm cache was incomplete. Installed locked dependencies with npm ci --ignore-scripts --no-audit --no-fund. Initial Node 24 attempts lacked SQLite bindings. The workspace's existing better-sqlite3 11.10.0 binary matches both locks and Node 22 ABI 127. Copied only its build directory into the temporary dependency trees and ran npm test with Node 22.22.0, npm 11.19.1 and isolated home directories. A fully offline clean install remains unverified.

| Snapshot | Check | Observed |
|---|---|---|
| main 8676dd4 | npm test | 30/30 across 21 workspaces |
| #10 511cbd3 | node --test AI_COLLABORATION/bridge/test/*.mjs on Node 24.22.3 | 20/20 dry-run tests |
| #15 603189f | npm run typecheck --workspaces --if-present | Both declared checks passed (core and engine) |
| #15 603189f | npm test alongside main | 81/82 across 22 workspaces. Eight-process commander token test exceeded 5 seconds. Isolated core retry passed 26/26 with unchanged timeout. |
| #15 603189f | Full npm test rerun alone | 82/82 across 22 workspaces with unchanged timeout. Cause of first timeout unconfirmed. |

The stacked run covers inherited code as it exists in #15. It does not independently certify each parent head, the UI branches, deployment scripts or a release. The bridge test is separate. No merge, deployment, production modification, paid API request, private import or model download was performed. Stop here for architecture review under #16.
