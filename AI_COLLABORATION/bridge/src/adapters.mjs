export function createMockAdapter() {
  const calls = [];
  return {
    name: 'mock',
    calls,
    run(task) {
      calls.push(task.id);
      return { ok: true, dryRun: true, summary: `Dry run recorded for ${task.id}. No agent was launched.` };
    },
  };
}

export function createPaidAdapter({ name, budgetCents }) {
  return {
    name,
    run() {
      if ((Number(budgetCents) || 0) <= 0) {
        return { ok: false, blocked: 'budget', detail: 'Paid calls are refused while the budget is 0.' };
      }
      return { ok: false, blocked: 'not-enabled', detail: 'Live paid adapters stay off in v1. No request was sent.' };
    },
  };
}

export function createCursorAdapter() {
  return {
    name: 'cursor',
    run(task) {
      return {
        ok: true,
        dryRun: true,
        summary: `Cursor adapter would open a cloud agent for ${task.id} only after the owner enables that trigger. This run did not.`,
      };
    },
  };
}
