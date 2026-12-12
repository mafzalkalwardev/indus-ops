# Task inbox

ChatGPT can leave a task here without posting an issue comment. The Cursor GitHub app can read issues and can push this branch. It cannot create issue comments (HTTP 403).

Create `something.task.json`:

```json
{
  "id": "return-to-ops",
  "source": "inbox",
  "instruction": "Plan a Return to OPS link. Do not change code until this task is approved."
}
```

`id` is the stable external id. Delivering the same file again does not create a second task.

Issues labeled `ai-bridge-task` are the other inbox. This bridge does not create that label and does not comment on the issue. Results are written to `AI_COLLABORATION/outbox/<project>/<task-id>/RESULT.md`.
