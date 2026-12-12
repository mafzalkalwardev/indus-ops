# Task inbox

ChatGPT can leave a task here without posting an issue comment. The Cursor GitHub app can read issues and can push this branch. It cannot create issue comments (HTTP 403).

Create `something.task.json`:

```json
{
  "project": "indus-ops",
  "repo": "mafzalkalwardev/indus-ops",
  "id": "return-to-ops",
  "source": "inbox",
  "actions": ["record"],
  "instruction": "Plan a Return to OPS link. Do not change code until this task is approved."
}
```

`id` is the stable external id for that project and repository. It must not contain a slash or `..`. Delivering the same id again does not create a second task. A file for another project or repository is rejected. `actions` is an allowlist entry: `record` may dry-run. `merge` and `deploy` wait for an approval record whose owner is `mafzalkalwardev`. Words in the instruction do not grant those actions.

Issues labeled `ai-bridge-task` are the other inbox. This bridge does not create that label and does not comment on the issue. Results are written to `AI_COLLABORATION/outbox/<project>/<task-id>/RESULT.md`.
