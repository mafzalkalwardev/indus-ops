import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LEASE_MS, checkActions } from './policy.mjs';
import { resultBody, writeResult } from './transport.mjs';

function publish(outbox, task) {
  if (outbox && task) writeResult(outbox, task);
}

export function recoverLeases(queue, now = new Date(), outbox) {
  const recovered = [];
  const nowIso = now.toISOString();
  for (const task of queue.read().tasks) {
    if (task.status !== 'running') continue;
    if (task.leaseUntil && task.leaseUntil > nowIso) continue;
    const status = task.attempts >= task.maxAttempts ? 'failed' : 'retry';
    const updated = queue.recover(task.id, task.attempts, task.leaseUntil, nowIso, {
      status,
      result: { summary: 'Lease expired before the adapter finished.' },
    });
    if (!updated) continue;
    publish(outbox, updated);
    recovered.push(updated);
  }
  return recovered;
}

export function reconcileOutbox(queue, outbox) {
  if (!outbox) return [];
  return queue.locked((state) => {
    const rewritten = [];
    for (const task of state.tasks) {
      if (!['done', 'failed', 'needs_approval'].includes(task.status)) continue;
      const file = path.join(outbox, task.project, task.id, 'RESULT.md');
      const body = resultBody(task);
      if (existsSync(file) && readFileSync(file, 'utf8') === body) continue;
      writeResult(outbox, task);
      rewritten.push(task.id);
    }
    return rewritten;
  });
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
    if (!claimed) {
      const after = queue.read();
      if (after.killed || after.paused) {
        audit.append({ type: after.killed ? 'killed' : 'paused', project: queue.project, between: task.id });
        return { ran, held: after.killed ? 'killed' : 'paused' };
      }
      continue;
    }
    const attempt = claimed.attempts;
    const live = (claimed.actions || []).some((action) => action === 'merge' || action === 'deploy');
    let result;
    if (live) {
      result = { ok: true, dryRun: true, summary: 'The owner name is not an authenticated approval. Merge and deploy stayed off.' };
    } else {
      try {
        result = adapter.run(claimed);
      } catch (error) {
        result = { ok: false, detail: error instanceof Error ? error.message : 'adapter failed' };
      }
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
