export const DEFAULT_BUDGET_CENTS = 0;
export const MAX_ATTEMPTS = 3;
export const LEASE_MS = 60_000;
export const OWNER = 'mafzalkalwardev';
export const DRY_RUN_ACTIONS = new Set(['record']);
export const GATED_ACTIONS = new Set(['merge', 'deploy']);

export function checkActions(actions, approvals, id) {
  if (!Array.isArray(actions) || actions.length === 0) return { ok: false, error: 'A task needs an actions list.' };
  const blocked = [];
  for (const action of actions) {
    if (typeof action !== 'string' || !/^[a-z][a-z0-9-]{0,32}$/.test(action)) {
      return { ok: false, error: 'Malformed action.' };
    }
    if (DRY_RUN_ACTIONS.has(action)) continue;
    if (GATED_ACTIONS.has(action)) {
      const record = (approvals || []).find((item) => item.taskId === id && item.action === action && item.owner === OWNER);
      if (!record) blocked.push(action);
      continue;
    }
    return { ok: false, error: `Action ${action} is not on the allowlist.` };
  }
  return blocked.length ? { ok: false, blocked } : { ok: true, blocked: [] };
}
