import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { boundDispatchKey, cancelOnceJob, insertOnceJob, taskPayload } from '../src/once';

function db() {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE sched_bots (bot_id TEXT PRIMARY KEY, base_url TEXT NOT NULL, seen_at TEXT NOT NULL);
    CREATE TABLE sched_jobs (
      id INTEGER PRIMARY KEY, bot_id TEXT NOT NULL, key TEXT NOT NULL, task TEXT NOT NULL,
      cron TEXT, every_ms INTEGER, group_name TEXT NOT NULL, next_run TEXT, status TEXT NOT NULL,
      retries INTEGER NOT NULL DEFAULT 0, max_retries INTEGER NOT NULL DEFAULT 3, kind TEXT NOT NULL,
      cron_override INTEGER NOT NULL DEFAULT 0, payload_json TEXT NOT NULL DEFAULT '{}', last_error TEXT,
      UNIQUE (bot_id, key)
    );
  `);
  database.prepare(`INSERT INTO sched_bots (bot_id, base_url, seen_at) VALUES ('crm', 'http://127.0.0.1:41756', 'now')`).run();
  return database;
}

it('returns the same job id for the same idempotency key', () => {
  const database = db();
  const first = insertOnceJob(database, { botId: 'crm', task: 'sync', idempotencyKey: 'orch-abc12345-0', payload: { orchestration: { idempotencyKey: 'orch-abc12345-0' }, note: 'keep' } });
  const second = insertOnceJob(database, { botId: 'crm', task: 'sync', idempotencyKey: 'orch-abc12345-0' });
  expect(first.status).toBe(201);
  expect(second.status).toBe(200);
  expect(second.body.id).toBe(first.body.id);
  expect(second.body.duplicate).toBe(true);
  expect((database.prepare(`SELECT COUNT(*) AS n FROM sched_jobs`).get() as { n: number }).n).toBe(1);
  expect(taskPayload({ orchestration: { idempotencyKey: 'orch-abc12345-0' }, note: 'keep' })).toEqual({ note: 'keep' });
});

it('cancels a scheduled job and leaves a finished one alone', () => {
  const database = db();
  const created = insertOnceJob(database, { botId: 'crm', task: 'sync', idempotencyKey: 'orch-abc12345-1' });
  expect(cancelOnceJob(database, created.body.id || 0)).toEqual({ ok: true, status: 'cancelled' });
  database.prepare(`UPDATE sched_jobs SET status = 'done' WHERE id = ?`).run(created.body.id);
  expect(cancelOnceJob(database, created.body.id || 0).ok).toBe(false);
});

it('does not report a dispatch key that was not the job key', () => {
  expect(boundDispatchKey({ key: 'once-1', payload: { orchestration: { idempotencyKey: 'orch-victim-0' } } })).toBe('');
  expect(boundDispatchKey({ key: 'orch-abc12345-0', payload: { orchestration: { idempotencyKey: 'orch-abc12345-0' } } })).toBe('orch-abc12345-0');
});

it('does not queue a job for a bot that has not registered', () => {
  const result = insertOnceJob(db(), { botId: 'missing', task: 'sync', idempotencyKey: 'orch-abc12345-0' });
  expect(result.status).toBe(404);
});
