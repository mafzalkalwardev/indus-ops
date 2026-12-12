import { approvalGranted, gatedAction } from './policy.mjs';
import { writeResult } from './transport.mjs';

export function runOnce({ queue, audit, adapter, outbox }) {
  const state = queue.read();
  if (state.killed) {
    audit.append({ type: 'killed', project: queue.project });
    return { ran: [], held: 'killed' };
  }
  if (state.paused) {
    audit.append({ type: 'paused', project: queue.project });
    return { ran: [], held: 'paused' };
  }
  const ran = [];
  for (const task of state.tasks) {
    if (task.status !== 'queued' && task.status !== 'retry') continue;
    const gate = gatedAction(task.instruction);
    if (gate && !approvalGranted(task, gate)) {
      const updated = queue.update(task.id, {
        status: 'needs_approval',
        result: { summary: `${gate} stays blocked until an approval record sets ${gate} to true.` },
      });
      audit.append({ type: 'needs_approval', project: queue.project, taskId: task.id, action: gate });
      if (outbox) writeResult(outbox, updated);
      ran.push(updated);
      continue;
    }
    if (task.attempts >= task.maxAttempts) {
      const updated = queue.update(task.id, { status: 'failed', result: { summary: 'Retry limit reached.' } });
      audit.append({ type: 'failed', project: queue.project, taskId: task.id });
      if (outbox) writeResult(outbox, updated);
      ran.push(updated);
      continue;
    }
    const attempt = task.attempts + 1;
    queue.update(task.id, { status: 'running', attempts: attempt });
    const result = adapter.run({ ...task, attempts: attempt });
    const status = result.ok ? 'done' : (attempt >= task.maxAttempts ? 'failed' : 'retry');
    const updated = queue.update(task.id, { status, result });
    audit.append({ type: status, project: queue.project, taskId: task.id, attempt, blocked: result.blocked || null });
    if (outbox) writeResult(outbox, updated);
    ran.push(updated);
  }
  return { ran, held: null };
}
