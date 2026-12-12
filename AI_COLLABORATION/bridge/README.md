# INDUS AI Bridge v1

Local dry-run orchestrator for collaboration between ChatGPT and Cursor. It queues tasks, refuses merges, deploys, and paid calls unless a recorded gate allows the category, and still does not perform those actions. v1 does not launch a live Cursor agent or call OpenAI.

Issue #8 (frontend navigation) is a separate task. This branch does not change the hub or the bots. The RC5 release branch is also untouched.

## Run

From the repository root:

```bash
node --test AI_COLLABORATION/bridge/test/bridge.test.mjs
node AI_COLLABORATION/bridge/bin/bridge.mjs discover --project indus-ops
node AI_COLLABORATION/bridge/bin/bridge.mjs run --project indus-ops
node AI_COLLABORATION/bridge/bin/bridge.mjs pause --project indus-ops
node AI_COLLABORATION/bridge/bin/bridge.mjs kill --project indus-ops
```

State is `AI_COLLABORATION/bridge/state/<project>/queue.json`. That directory is local and is not part of the task inbox. Stopping the process and starting it again reloads the same queue.

`discover --github` reads open issues labeled `ai-bridge-task` with `gh issue list`. It does not post a comment. The same issue number is one task.

## What is blocked

Actions are an explicit list. `record` is the only dry-run action. `merge` and `deploy` are gated. Any other name is rejected. The instruction text is not scanned for those words.

A gated action runs only after `queue.grant(taskId, action, 'mafzalkalwardev')`. Another owner cannot grant it. The grant is stored on the task as an approval record. The dry run then still uses the mock adapter. It does not merge and it does not deploy.

Paid adapters refuse at 0 cents. A higher budget still returns `not-enabled` and sends no request. A mock `done` result is not a live Cursor or OpenAI execution.

`pause` and `kill` are read again before every task. A kill during one task leaves the later tasks queued. Each project has its own queue file. Discovery drops tasks whose project or repository does not match, and ids that contain a slash or `..`.

Queue updates take an exclusive directory lock and replace `queue.json` by rename. A task left `running` after a crash is retried when its lease time has passed, up to 3 attempts. A terminal task with a missing outbox file is written again on the next run.

Retries stop after 3 failed attempts.

## How a future instruction arrives

Muhammad does not have to paste the prompt into this chat.

1. Commit a `*.task.json` file under `AI_COLLABORATION/inbox/` on this branch, or open a GitHub issue with the label `ai-bridge-task`.
2. A Cursor run executes `node AI_COLLABORATION/bridge/bin/bridge.mjs discover --github` and then `run`.
3. The result file is `AI_COLLABORATION/outbox/<project>/<task-id>/RESULT.md` on this branch.

This repository's Cursor GitHub token can push that file. Creating an issue comment returned HTTP 403 (`Resource not accessible by integration`), so the outbox file is the supported reply path.

## Cursor trigger the owner can turn on

Not enabled by this change. In Cursor Automations, an owner-run automation can use:

- Source: GitHub issue opened or labeled `ai-bridge-task` in `mafzalkalwardev/indus-ops`, or an hourly schedule.
- Prompt: read new `ai-bridge-task` issues and `AI_COLLABORATION/inbox/*.task.json` on `cursor/ai-bridge-v1-a37a`, run the bridge discover and run commands, push only the outbox and state you intend to keep, and do not merge, deploy, or call a paid API.

That automation uses Cursor cloud agent time. This bridge does not start it, and it does not start an hourly timer.

## OpenAI

The adapter name is `openai`. A live call would use the OpenAI API with a key in the environment, never in git. v1 does not read a key and does not call the API. Cost is whatever OpenAI bills for the chosen model on the day of a future call. The default budget is 0 cents, which blocks the adapter before any call.

## Permissions already observed

- Read issue #9 and its comment: allowed.
- Push a branch with the existing Cursor credentials: allowed (used for `ai-bridge/communication-test`).
- Create an issue comment: HTTP 403.
- No token is written into this tree.
