import { safeExternalId, safeProject, safeRepo } from './ids.mjs';

function reject(reason, extra) {
  return { created: false, rejected: reason, ...extra };
}

export function discover({ queue, repo, inboxTasks = [], issues = [] }) {
  if (!safeRepo(repo)) return { accepted: [], rejected: [reject('Malformed repository.')] };
  const accepted = [];
  const rejected = [];
  for (const task of inboxTasks) {
    if (task.project !== queue.project) {
      rejected.push(reject('Task project does not match this queue.', { externalId: task.id }));
      continue;
    }
    if (!safeProject(task.project) || !safeRepo(task.repo) || task.repo !== repo) {
      rejected.push(reject('Task repo does not match this project repository.', { externalId: task.id }));
      continue;
    }
    if (!safeExternalId(String(task.externalId || task.id || ''))) {
      rejected.push(reject('Malformed task id.', { externalId: task.id }));
      continue;
    }
    const result = queue.enqueue({
      repo,
      source: task.source || 'inbox',
      externalId: String(task.externalId || task.id),
      instruction: task.instruction,
      actions: task.actions,
      budgetCents: task.budgetCents,
    });
    if (result.rejected) rejected.push(result);
    else accepted.push(result);
  }
  for (const issue of issues) {
    if (issue.repository !== repo || !Number.isInteger(issue.number)) {
      rejected.push(reject('Issue is missing this repository identity.', { number: issue.number, repository: issue.repository }));
      continue;
    }
    const result = queue.enqueue({
      repo,
      source: 'github-issue',
      externalId: String(issue.number),
      instruction: `${issue.title || ''}\n\n${issue.body || ''}`,
      actions: ['record'],
      budgetCents: 0,
    });
    if (result.rejected) rejected.push(result);
    else accepted.push(result);
  }
  return { accepted, rejected };
}
