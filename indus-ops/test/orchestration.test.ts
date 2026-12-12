import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { catalogFor, reactionsFor } from '@indus/bot-core';
import { acceptEvent, flushDispatches, reclaimDispatches, recordDispatchResult, recoverOrchestration, releaseHeld, saveTasks, type JobPoster } from '../src/orchestration';

const blocked = ['publish', 'publish-blog', 'approve', 'send', 'deploy', 'restore', 'apply-fix', 'post'];
const now = new Date('2026-12-11T15:00:00.000Z');

function poster(ids: number[], fail = false): JobPoster & { calls: number } {
  const fn = Object.assign(async () => {
    fn.calls += 1;
    if (fail) return { ok: false as const, error: 'connect ECONNREFUSED' };
    return { ok: true as const, jobId: ids.shift() || 1 };
  }, { calls: 0 });
  return fn;
}

it('keeps public work and the digest email off automatic follow-ups', () => {
  for (const name of ['disk.high', 'sites.down', 'inquiry.received', 'lead.found']) {
    const plan = reactionsFor(name);
    expect(plan?.steps.length).toBeGreaterThan(0);
    for (const step of plan?.steps || []) {
      expect(blocked).not.toContain(step.task);
      const spec = catalogFor(step.botId).find((item) => item.task === step.task);
      expect(spec?.risk === 'read' || spec?.risk === 'draft').toBe(true);
    }
  }
});

it('does not dispatch a dry run, and a later live event still can', async () => {
  const db = new Database(':memory:');
  const post = poster([7]);
  const dry = await acceptEvent(db, { name: 'inquiry.received', botId: 'inquiries', payload: { count: 1, note: 'drop me' }, dryRun: true }, post, { now });
  expect(dry.dryRun).toBe(true);
  expect(dry.queued).toBe(0);
  expect(post.calls).toBe(0);
  expect((db.prepare(`SELECT COUNT(*) AS n FROM dispatches`).get() as { n: number }).n).toBe(0);
  const live = await acceptEvent(db, { name: 'inquiry.received', botId: 'inquiries', payload: { count: 1, note: 'drop me' } }, post, { now });
  expect(live.status).toBe(201);
  expect(live.queued).toBe(1);
  expect(post.calls).toBe(1);
  const stored = db.prepare(`SELECT payload_json FROM events WHERE status = 'accepted'`).get() as { payload_json: string };
  expect(JSON.parse(stored.payload_json)).toEqual({ count: 1 });
});

it('dedupes a repeated event and ignores a forged event id', async () => {
  const db = new Database(':memory:');
  const post = poster([4, 5]);
  const first = await acceptEvent(db, { name: 'lead.found', botId: 'leads', payload: { count: 1 }, eventId: 'forged-id-that-must-not-win' }, post, { now });
  const second = await acceptEvent(db, { name: 'lead.found', botId: 'leads', payload: { count: 1 }, eventId: 'another-forged-id' }, post, { now });
  expect(second.duplicate).toBe(true);
  expect(second.eventId).toBe(first.eventId);
  expect(post.calls).toBe(1);
  expect((db.prepare(`SELECT COUNT(*) AS n FROM workflows`).get() as { n: number }).n).toBe(1);
});

it('records a scheduler outage and retries only after the cooldown', async () => {
  const db = new Database(':memory:');
  const down = poster([], true);
  const accepted = await acceptEvent(db, { name: 'inquiry.received', botId: 'inquiries', payload: { count: 2 } }, down, { now });
  expect(accepted.status).toBe(202);
  expect(accepted.failed[0].error).toBe('connect ECONNREFUSED');
  expect(down.calls).toBe(1);
  const tooSoon = poster([9]);
  await flushDispatches(db, tooSoon, now);
  expect(tooSoon.calls).toBe(0);
  const later = poster([9]);
  const recovered = await flushDispatches(db, later, new Date(now.getTime() + 30_000));
  expect(later.calls).toBe(1);
  expect(recovered.queued).toBe(1);
  const row = db.prepare(`SELECT scheduler_job_id, idempotency_key FROM dispatches`).get() as { scheduler_job_id: number; idempotency_key: string };
  expect(row.scheduler_job_id).toBe(9);
  expect(row.idempotency_key.startsWith('orch-')).toBe(true);
});

it('leaves follow-ups held while the fleet is paused, then releases them', async () => {
  const db = new Database(':memory:');
  const early = poster([1]);
  const held = await acceptEvent(db, { name: 'sites.down', botId: 'monitor', payload: { down: 1, total: 2 } }, early, { paused: true, now });
  expect(held.paused).toBe(true);
  expect(early.calls).toBe(0);
  expect((db.prepare(`SELECT status FROM dispatches`).get() as { status: string }).status).toBe('held');
  const still = await recoverOrchestration(db, early, { paused: true, schedulerAvailable: true, now });
  expect(still.paused).toBe(true);
  expect(early.calls).toBe(0);
  const resumed = poster([11]);
  releaseHeld(db, now);
  const flushed = await flushDispatches(db, resumed, now);
  expect(resumed.calls).toBe(1);
  expect(flushed.queued).toBe(1);
});

it('reclaims a dispatch that was claimed when the hub stopped', async () => {
  const db = new Database(':memory:');
  const accepted = await acceptEvent(db, { name: 'inquiry.received', botId: 'inquiries', payload: { count: 1 } }, poster([], true), { schedulerAvailable: false, now });
  expect(accepted.failed[0].error).toBe('Scheduler is not registered.');
  db.prepare(`UPDATE dispatches SET status = 'dispatching'`).run();
  expect(reclaimDispatches(db)).toBe(1);
  const post = poster([15]);
  const recovered = await recoverOrchestration(db, post, { paused: false, schedulerAvailable: true, now });
  expect(post.calls).toBe(1);
  expect(recovered.queued).toBe(1);
  expect(recordDispatchResult(db, { idempotencyKey: (db.prepare(`SELECT idempotency_key FROM dispatches`).get() as { idempotency_key: string }).idempotency_key, jobId: 15, status: 'done', evidence: 'CRM sync drafted a note. Nothing was sent.' }).ok).toBe(true);
  expect((db.prepare(`SELECT status FROM workflows`).get() as { status: string }).status).toBe('done');
});

it('refuses an event from the wrong bot', async () => {
  const db = new Database(':memory:');
  const post = poster([1]);
  const result = await acceptEvent(db, { name: 'disk.high', botId: 'leads', payload: { disk: 90 } }, post, { now });
  expect(result.status).toBe(403);
  expect(post.calls).toBe(0);
});

it('stores only the catalog tasks a bot is allowed to declare', () => {
  const db = new Database(':memory:');
  saveTasks(db, 'security', [
    { task: 'audit', risk: 'read', summary: 'Read the box.' },
    { task: 'apply-fix', risk: 'read', summary: 'Invented.' },
    { task: 'audit', risk: 'public', summary: 'Wrong risk.' },
  ]);
  const rows = db.prepare(`SELECT task, risk FROM bot_tasks`).all() as { task: string; risk: string }[];
  expect(rows).toEqual([{ task: 'audit', risk: 'read' }]);
});
