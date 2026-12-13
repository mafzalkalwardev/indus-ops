import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { delegableTasks, sanitizePlan, type PlanAction } from '@indus/bot-core';
import { flushDispatches, opsFlag, writeAudit, type JobPoster } from './orchestration';

type Sqlite = InstanceType<typeof Database>;

export const MISSION_LIMITS = { maxSteps: 8, maxDepth: 2 };

function eventId(title: string, actions: PlanAction[], now: Date): string {
  const bucket = Math.floor(now.getTime() / (10 * 60_000));
  return createHash('sha256').update(`${title}|${JSON.stringify(actions.map((action) => [action.botId, action.task, action.dependsOn || []]))}|${bucket}`).digest('hex').slice(0, 32);
}

export function createMission(
  db: Sqlite,
  input: { title?: string; actor?: string; actions?: PlanAction[]; depth?: number },
  now = new Date(),
): { ok: true; workflowId: number; eventId: string; queuedReady: number } | { ok: false; status: number; error: string } {
  if (opsFlag(db, 'emergency') === '1') return { ok: false, status: 409, error: 'Emergency stop is on.' };
  const actor = String(input.actor || '');
  if (!/^[a-z0-9-]{1,40}$/.test(actor)) return { ok: false, status: 400, error: 'Mission needs a known actor.' };
  const depth = Number(input.depth || 0);
  if (!Number.isInteger(depth) || depth < 0 || depth > MISSION_LIMITS.maxDepth) return { ok: false, status: 400, error: 'That delegation is too deep.' };
  const actions = Array.isArray(input.actions) ? input.actions : [];
  if (!actions.length || actions.length > MISSION_LIMITS.maxSteps) return { ok: false, status: 400, error: `A mission can contain 1 to ${MISSION_LIMITS.maxSteps} tasks.` };
  const seen = new Set<string>();
  for (const [index, action] of actions.entries()) {
    if (!action || typeof action.botId !== 'string' || typeof action.task !== 'string' ||
        (action.dependsOn !== undefined && (!Array.isArray(action.dependsOn) ||
        action.dependsOn.some(step => !Number.isInteger(step) || step < 0 || step >= index)))) {
      return { ok: false, status: 400, error: 'Invalid task or dependency.' };
    }
    const key = `${action.botId}:${action.task}`;
    if (seen.has(key)) return { ok: false, status: 400, error: `Duplicate task ${key}.` };
    seen.add(key);
    const spec = delegableTasks(String(action.botId || '')).find((item) => item.task === action.task);
    if (!spec) return { ok: false, status: 400, error: `${action.botId} cannot be told to ${action.task}.` };
  }
  const allowed = Object.fromEntries(actions.map((action) => [action.botId, delegableTasks(action.botId).map((item) => item.task)]));
  const filtered = sanitizePlan(actions, allowed);
  if (filtered.rejected.length || filtered.accepted.length !== actions.length) {
    return { ok: false, status: 400, error: filtered.rejected[0]?.reason || 'The mission was not accepted.' };
  }
  for (let index = 0; index < filtered.accepted.length; index += 1) {
    const depends = filtered.accepted[index].dependsOn || [];
    if (depends.some((step) => step >= index)) return { ok: false, status: 400, error: 'A task can only wait for an earlier task.' };
  }
  const title = String(input.title || 'Mission').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Mission';
  const id = eventId(title, filtered.accepted, now);
  const prior = db.prepare(`SELECT event_id FROM events WHERE event_id = ?`).get(id) as { event_id: string } | undefined;
  if (prior) {
    const existing = db.prepare(`SELECT id FROM workflows WHERE event_id = ?`).get(id) as { id: number } | undefined;
    return existing ? { ok: true, workflowId: existing.id, eventId: id, queuedReady: 0 } : { ok: false, status: 409, error: 'That mission was already recorded.' };
  }
  const created = now.toISOString();
  const workflowId = db.transaction(() => {
    db.prepare(`INSERT INTO events (event_id, name, bot_id, payload_json, status, detail, created_at) VALUES (?, 'mission.created', ?, ?, 'accepted', '', ?)`)
      .run(id, actor, JSON.stringify({ title, depth }), created);
    const mission = Number(db.prepare(`INSERT INTO workflows (event_id, name, event_name, status, created_at, updated_at) VALUES (?, ?, 'mission.created', 'pending', ?, ?)`)
      .run(id, title, created, created).lastInsertRowid);
    const insert = db.prepare(`INSERT INTO dispatches (event_id, workflow_id, step_index, bot_id, task, reason, idempotency_key, depends_json, status, attempts, next_attempt_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`);
    filtered.accepted.forEach((action, index) => {
      const depends = (action.dependsOn || []).filter((step) => step < index);
      insert.run(id, mission, index, action.botId, action.task, action.reason, `mission-${id}-${index}`, JSON.stringify(depends), depends.length ? 'waiting' : 'pending', created, created, created);
    });
    writeAudit(db, actor, 'mission', String(mission), title, now);
    return mission;
  })();
  return { ok: true, workflowId, eventId: id, queuedReady: filtered.accepted.filter((action, index) => !(action.dependsOn || []).some((step) => step < index)).length };
}

export function requestAssist(
  db: Sqlite,
  input: { from?: string; to?: string; task?: string; reason?: string; depth?: number },
  now = new Date(),
): ReturnType<typeof createMission> {
  const from = String(input.from || '');
  const to = String(input.to || '');
  const task = String(input.task || '');
  if (opsFlag(db, 'emergency') === '1') return { ok: false, status: 409, error: 'Emergency stop is on.' };
  if (from === to) return { ok: false, status: 400, error: 'A bot cannot assist itself.' };
  const spec = delegableTasks(to).find((item) => item.task === task);
  if (!spec || (spec.risk !== 'read' && spec.risk !== 'draft')) return { ok: false, status: 403, error: `${to} cannot be asked to ${task}.` };
  const depth = Number(input.depth || 0);
  if (!Number.isInteger(depth) || depth < 0 || depth >= MISSION_LIMITS.maxDepth) return { ok: false, status: 400, error: 'That delegation is too deep.' };
  const ref = `${from}:${to}:${task}`;
  const recent = db.prepare(`SELECT id FROM audit WHERE action = 'assist' AND ref = ? AND at > ?`).get(ref, new Date(now.getTime() - 10 * 60_000).toISOString());
  if (recent) return { ok: false, status: 409, error: 'That assistance was already requested.' };
  const mission = createMission(db, {
    title: `${from} asked ${to} for ${task}`,
    actor: from,
    depth: depth + 1,
    actions: [{ botId: to, task, reason: String(input.reason || 'Assistance requested through the hub.').slice(0, 240) }],
  }, now);
  if (mission.ok) writeAudit(db, from, 'assist', ref, mission.eventId, now);
  return mission;
}

export function cancelWorkflow(db: Sqlite, workflowId: number, actor: string, now = new Date()): { ok: boolean; jobIds: number[]; error?: string } {
  const workflow = db.prepare(`SELECT id, status FROM workflows WHERE id = ?`).get(workflowId) as { id: number; status: string } | undefined;
  if (!workflow) return { ok: false, jobIds: [], error: 'Unknown workflow.' };
  if (workflow.status === 'done' || workflow.status === 'cancelled') return { ok: false, jobIds: [], error: 'That workflow is already finished.' };
  const jobs = db.prepare(`SELECT scheduler_job_id FROM dispatches WHERE workflow_id = ? AND status = 'queued' AND scheduler_job_id IS NOT NULL`).all(workflowId) as { scheduler_job_id: number }[];
  db.prepare(`UPDATE dispatches SET status = 'cancelled', updated_at = ? WHERE workflow_id = ? AND status IN ('pending', 'waiting', 'held', 'failed', 'queued', 'dispatching')`).run(now.toISOString(), workflowId);
  db.prepare(`UPDATE workflows SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(now.toISOString(), workflowId);
  writeAudit(db, actor, 'cancel', String(workflowId), 'Remaining steps were cancelled.', now);
  return { ok: true, jobIds: jobs.map((job) => job.scheduler_job_id) };
}

export async function dispatchReady(db: Sqlite, workflowId: number, postJob: JobPoster, now = new Date()): Promise<{ queued: number; cancelJobIds: number[] }> {
  const result = await flushDispatches(db, postJob, now, workflowId);
  return { queued: result.queued, cancelJobIds: result.cancelJobIds };
}
