import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { acceptEvent, flushDispatches, recordDispatchResult, setOpsFlag } from '../src/orchestration';
import { cancelWorkflow, createMission, requestAssist } from '../src/missions';

const now = new Date('2026-12-11T15:00:00.000Z');

it('holds the backup drill until the security audit finishes', async () => {
  const db = new Database(':memory:');
  let calls = 0;
  const post = async () => {
    calls += 1;
    return { ok: true as const, jobId: calls };
  };
  const accepted = await acceptEvent(db, { name: 'disk.high', botId: 'monitor', payload: { disk: 91 } }, post, { now });
  expect(accepted.status).toBe(202);
  expect(calls).toBe(1);
  const steps = db.prepare(`SELECT task, status FROM dispatches ORDER BY step_index`).all() as { task: string; status: string }[];
  expect(steps).toEqual([{ task: 'audit', status: 'queued' }, { task: 'drill', status: 'waiting' }]);
  const key = (db.prepare(`SELECT idempotency_key FROM dispatches WHERE task = 'audit'`).get() as { idempotency_key: string }).idempotency_key;
  expect(recordDispatchResult(db, { idempotencyKey: key, jobId: 1, status: 'done', evidence: 'Audit read the host. No changes were applied.' }).ok).toBe(true);
  await flushDispatches(db, post, new Date());
  expect(calls).toBe(2);
  expect((db.prepare(`SELECT status FROM dispatches WHERE task = 'drill'`).get() as { status: string }).status).toBe('queued');
});

it('rejects public work, deep delegation, and a repeated assist', () => {
  const db = new Database(':memory:');
  const mission = createMission(db, {
    title: 'Morning',
    actor: 'commander',
    actions: [
      { botId: 'monitor', task: 'check', reason: 'Look first.' },
      { botId: 'security', task: 'audit', reason: 'Then read the box.', dependsOn: [0] },
    ],
  }, now);
  expect(mission.ok).toBe(true);
  expect(createMission(db, { actor: 'commander', actions: [{ botId: 'marketing', task: 'publish', reason: 'no' }] }, now).ok).toBe(false);
  const denied = requestAssist(db, { from: 'monitor', to: 'marketing', task: 'publish', reason: 'no', depth: 0 }, now);
  expect(denied.ok).toBe(false);
  if (!denied.ok) expect(denied.status).toBe(403);
  const assist = requestAssist(db, { from: 'monitor', to: 'security', task: 'audit', reason: 'Disk is high.', depth: 0 }, now);
  expect(assist.ok).toBe(true);
  const repeat = requestAssist(db, { from: 'monitor', to: 'security', task: 'audit', reason: 'Again.', depth: 0 }, now);
  const deep = requestAssist(db, { from: 'security', to: 'backup', task: 'drill', reason: 'Too deep.', depth: 2 }, now);
  expect(repeat.ok).toBe(false);
  expect(deep.ok).toBe(false);
  if (!repeat.ok) expect(repeat.status).toBe(409);
  if (!deep.ok) expect(deep.status).toBe(400);
});

it('cancels work that has not finished and refuses live events while stopped', async () => {
  const db = new Database(':memory:');
  const mission = createMission(db, { title: 'Checks', actor: 'commander', actions: [{ botId: 'monitor', task: 'check', reason: 'Look.' }] }, now);
  expect(mission.ok).toBe(true);
  if (!mission.ok) return;
  const cancelled = cancelWorkflow(db, mission.workflowId, 'owner', now);
  expect(cancelled.ok).toBe(true);
  expect((db.prepare(`SELECT status FROM workflows WHERE id = ?`).get(mission.workflowId) as { status: string }).status).toBe('cancelled');
  setOpsFlag(db, 'emergency', '1');
  let calls = 0;
  const blocked = await acceptEvent(db, { name: 'lead.found', botId: 'leads', payload: { count: 1 } }, async () => {
    calls += 1;
    return { ok: true as const, jobId: 1 };
  }, { now });
  expect(blocked.status).toBe(409);
  expect(calls).toBe(0);
});

it('keeps a cancelled mission cancelled when the in-flight job reports back', async () => {
  const db = new Database(':memory:');
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const mission = createMission(db, { title: 'Checks', actor: 'commander', actions: [{ botId: 'monitor', task: 'check', reason: 'Look.' }] }, now);
  expect(mission.ok).toBe(true);
  if (!mission.ok) return;
  const flushing = flushDispatches(db, async () => {
    await gate;
    return { ok: true as const, jobId: 9 };
  }, now, mission.workflowId);
  expect((db.prepare(`SELECT status FROM dispatches WHERE workflow_id = ?`).get(mission.workflowId) as { status: string }).status).toBe('dispatching');
  expect(cancelWorkflow(db, mission.workflowId, 'owner', now).ok).toBe(true);
  release();
  const flushed = await flushing;
  expect(flushed.cancelJobIds).toEqual([9]);
  const row = db.prepare(`SELECT status, idempotency_key, scheduler_job_id FROM dispatches WHERE workflow_id = ?`).get(mission.workflowId) as { status: string; idempotency_key: string; scheduler_job_id: number };
  expect(row.status).toBe('cancelled');
  expect(row.scheduler_job_id).toBe(9);
  expect((db.prepare(`SELECT status FROM workflows WHERE id = ?`).get(mission.workflowId) as { status: string }).status).toBe('cancelled');
  recordDispatchResult(db, { idempotencyKey: row.idempotency_key, jobId: 9, status: 'done', evidence: 'The check finished after cancel.' });
  expect((db.prepare(`SELECT status FROM dispatches WHERE workflow_id = ?`).get(mission.workflowId) as { status: string }).status).toBe('cancelled');
  expect((db.prepare(`SELECT status FROM workflows WHERE id = ?`).get(mission.workflowId) as { status: string }).status).toBe('cancelled');
});
