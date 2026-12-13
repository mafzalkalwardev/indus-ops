import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { missionReport, operations } from '../src/operations';
import { createMission } from '../src/missions';
import { flushDispatches, recordDispatchResult, setOpsFlag, writeAudit } from '../src/orchestration';

function setup(chain = false) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE registry(id TEXT PRIMARY KEY, seen_at TEXT)');
  const mission = createMission(db, {
    actor: 'commander', title: 'sensitive objective',
    actions: [
      { botId: 'monitor', task: 'check', reason: 'sensitive reason' },
      { botId: 'security', task: 'audit', reason: 'second', dependsOn: chain ? [0] : [] },
      { botId: 'backup', task: 'drill', reason: 'third', dependsOn: [1] },
    ],
  });
  if (!mission.ok) throw Error(mission.error);
  return { db, id: mission.workflowId, key: 'mission-' + mission.eventId + '-0' };
}

it('keeps terminal evidence when duplicate or delayed scheduler messages arrive', async () => {
  const { db, id, key } = setup();
  expect(missionReport(db, id)?.state).toBe('planned');
  await flushDispatches(db, async () => ({ ok: true, jobId: 77 }));
  const input = { idempotencyKey: key, jobId: 77, status: 'done' as const, evidence: 'Read the system uptime for this check.' };
  recordDispatchResult(db, input);
  recordDispatchResult(db, input);
  recordDispatchResult(db, { ...input, status: 'retry' });
  const report = operations(db, 0);
  expect(report.missions[0]).toMatchObject({ state: 'queued', verified: 1, total: 3 });
  expect(report.activity.filter(row => row.action === 'verified')).toHaveLength(1);
  expect(JSON.stringify(report)).not.toMatch(/sensitive|uptime/);
});

it('propagates a failed dependency through all descendants in one transaction', async () => {
  const { db, id, key } = setup(true);
  await flushDispatches(db, async () => ({ ok: true, jobId: 19 }));
  recordDispatchResult(db, { idempotencyKey: key, jobId: 19, status: 'error' });
  expect(missionReport(db, id)).toMatchObject({ state: 'failed', failures: 3 });
});

it('honors an emergency stop during dispatch and pages the redacted audit stream', async () => {
  const { db } = setup();
  let count = 0;
  await flushDispatches(db, async () => {
    setOpsFlag(db, 'emergency', '1');
    return { ok: true, jobId: ++count };
  });
  expect(count).toBe(1);
  for (let i = 0; i < 100; i++) writeAudit(db, 'owner', 'test', 'sensitive', 'sensitive');
  const first = operations(db, 0);
  expect(first.emergency).toBe(true);
  expect(first.more).toBe(true);
  expect(first.activity).toHaveLength(100);
  expect(operations(db, first.next).activity[0].id).toBe(first.next + 1);
});

it('holds dependent work when reported completion lacks execution evidence', async () => {
  const { db, id, key } = setup(true);
  await flushDispatches(db, async () => ({ ok: true, jobId: 18 }));
  recordDispatchResult(db, { idempotencyKey: key, jobId: 18, status: 'done' });
  expect(missionReport(db, id)).toMatchObject({ state: 'unverified', verified: 0 });
  expect(missionReport(db, id)?.steps[1].status).toBe('waiting');
});

it('denies external actions, recursive delegation and invalid dependencies at the hub', () => {
  const { db } = setup();
  for (const action of [
    { botId: 'reports', task: 'digest' },
    { botId: 'commander', task: 'plan' },
    { botId: 'scheduler', task: 'tick' },
    { botId: 'monitor', task: 'check', dependsOn: [-1] },
  ]) {
    expect(createMission(db, { actor: 'commander', actions: [{ ...action, reason: 'test' }] }).ok).toBe(false);
  }
});
