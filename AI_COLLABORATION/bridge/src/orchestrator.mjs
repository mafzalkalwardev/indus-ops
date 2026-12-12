import { existsSync } from 'node:fs';
import path from 'node:path';
import { LEASE_MS, checkActions } from './policy.mjs';
import { writeResult } from './transport.mjs';

function publish(outbox, task) {
  if (outbox && task) writeResult(outbox, task);
}

export function recoverLeases(queue, now = new Date(), outbox) {
  const recovered = [];
  for (const task of queue.read().tasks) {
    if (task.status !== 'running') continue;
    if (task.leaseUntil && task.leaseUntil > now.toISOString()) continue;
    const status = task.attempts >= task.maxAttempts ? 'failed' : 'retry';
    const updated = queue.update(task.id, {
      status,
      leaseUntil: null,
      result: { summary: 'Lease expired before the adapter finished.' },
    });
    publish(outbox, updated);
    recovered.push(updated);
  }
  return recovered;
}

export function reconcileOutbox(queue, outbox) {
  if (!outbox) return [];
  const rewritten = [];
  for (const task of queue.read().tasks) {
    if (!['done', 'failed', 'needs_approval'].includes(task.status)) continue;
    const file = path.join(outbox, task.project, task.id, 'RESULT.md');
    if (!existsSync(file)) {
      writeResult(outbox, task);
      rewritten.push(task.id);
    }
  }
  return rewritten;
}

export function runOnce({ queue, audit, adapter, outbox, now = new Date() }) {
  const recovered = recoverLeases(queue, now, outbox);
  reconcileOutbox(queue, outbox);
  const state = queue.read();
  if (state.killed) {
    audit.append({ type: 'killed', project: queue.project });
    return { ran: [], held: 'killed' };
  }
  if (state.paused) {
    audit.append({ type: 'paused', project: queue.project });
    return { ran: [], held: 'paused' };
  }
  const ran = recovered.filter((task) => task.status === 'failed');
  for (const task of queue.read().tasks) {
    const fresh = queue.read();
    if (fresh.killed || fresh.paused) {
      audit.append({ type: fresh.killed ? 'killed' : 'paused', project: queue.project, between: task.id });
      return { ran, held: fresh.killed ? 'killed' : 'paused' };
    }
    if (task.status !== 'queued' && task.status !== 'retry') continue;
    const gate = checkActions(task.actions, task.approvals, task.id);
    if (!gate.ok) {
      const status = gate.error ? 'failed' : 'needs_approval';
      const updated = queue.update(task.id, {
        status,
        result: { summary: gate.error || `Blocked until the owner approves: ${gate.blocked.join(', ')}.` },
      });
      audit.append({
        type: status,
        project: queue.project,
        taskId: task.id,
        ...(status === 'needs_approval' ? { blocked: gate.blocked } : {}),
      });
      publish(outbox, updated);
      ran.push(updated);
      continue;
    }
    if (task.attempts >= task.maxAttempts) {
      const updated = queue.update(task.id, { status: 'failed', leaseUntil: null, result: { summary: 'Retry limit reached.' } });
      audit.append({ type: 'failed', project: queue.project, taskId: task.id });
      publish(outbox, updated);
      ran.push(updated);
      continue;
    }
    const claimed = queue.claim(task.id, task.status, task.attempts, new Date(Date.now() + LEASE_MS).toISOString());
    if (!claimed) continue;
    const attempt = claimed.attempts;
    let result;
    try {
      result = adapter.run(claimed);
    } catch (error) {
      result = { ok: false, detail: error instanceof Error ? error.message : 'adapter failed' };
    }
    const status = result.ok ? 'done' : (attempt >= task.maxAttempts ? 'failed' : 'retry');
    const updated = queue.finish(task.id, attempt, { status, result });
    if (!updated) continue;
    audit.append({ type: status, project: queue.project, taskId: task.id, attempt, blocked: result.blocked || null });
    publish(outbox, updated);
    ran.push(updated);
  }
  return { ran, held: null };
}
