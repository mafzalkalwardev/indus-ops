export function discover({ queue, inboxTasks = [], issues = [] }) {
  const incoming = [
    ...inboxTasks.map((task) => ({
      source: task.source || 'inbox',
      externalId: String(task.externalId || task.id),
      instruction: task.instruction,
      budgetCents: task.budgetCents,
    })),
    ...issues.map((issue) => ({
      source: 'github-issue',
      externalId: String(issue.number),
      instruction: `${issue.title}\n\n${issue.body || ''}`,
      budgetCents: 0,
    })),
  ];
  return incoming.map((task) => queue.enqueue(task));
}
