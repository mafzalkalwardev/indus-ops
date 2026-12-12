export const DEFAULT_BUDGET_CENTS = 0;
export const MAX_ATTEMPTS = 3;

export function gatedAction(instruction) {
  const text = String(instruction || '').toLowerCase();
  if (/\bdeploy\b/.test(text)) return 'deploy';
  if (/\bmerge\b/.test(text)) return 'merge';
  return null;
}

export function approvalGranted(task, action) {
  return task.approval?.[action] === true;
}
