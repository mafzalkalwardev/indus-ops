import path from 'node:path';
import Database from 'better-sqlite3';
import { ensureRoleToken } from '@indus/bot-core';

type Sql = Database.Database;

const KEY = /^[a-zA-Z0-9:_-]{8,120}$/;
const NAME = /^[a-z0-9-]{1,40}$/;

export function cancelOnceJob(db: Sql, id: number): { ok: boolean; status: string } {
  const row = db.prepare(`SELECT id, status FROM sched_jobs WHERE id = ?`).get(id) as { id: number; status: string } | undefined;
  if (!row) return { ok: false, status: 'missing' };
  if (row.status === 'done' || row.status === 'running' || row.status === 'cancelled') return { ok: false, status: row.status };
  db.prepare(`UPDATE sched_jobs SET status = 'cancelled' WHERE id = ? AND status NOT IN ('done', 'running')`).run(id);
  return { ok: true, status: 'cancelled' };
}

export function taskPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...payload };
  delete copy.orchestration;
  return copy;
}

export function insertOnceJob(db: Sql, input: {
  botId: string;
  task: string;
  group?: string;
  runAt?: string;
  payload?: unknown;
  idempotencyKey?: unknown;
  now?: Date;
}): { status: number; body: { ok?: boolean; id?: number; duplicate?: boolean; error?: string } } {
  const botId = String(input.botId || '');
  const task = String(input.task || '');
  if (!NAME.test(botId) || !NAME.test(task)) return { status: 400, body: { error: 'Job needs a bot id and a task.' } };
  const known = db.prepare(`SELECT base_url FROM sched_bots WHERE bot_id = ?`).get(botId);
  if (!known) return { status: 404, body: { error: `${botId} has not registered.` } };
  let key = '';
  if (input.idempotencyKey !== undefined && String(input.idempotencyKey) !== '') {
    key = String(input.idempotencyKey);
    if (!KEY.test(key)) return { status: 400, body: { error: 'Idempotency key is not valid.' } };
    const existing = db.prepare(`SELECT id FROM sched_jobs WHERE bot_id = ? AND key = ?`).get(botId, key) as { id: number } | undefined;
    if (existing) return { status: 200, body: { ok: true, id: existing.id, duplicate: true } };
  } else {
    const now = input.now || new Date();
    key = `once-${now.getTime()}-${Math.floor(Math.random() * 1000)}`;
  }
  const payload = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload) ? input.payload as Record<string, unknown> : {};
  const encoded = JSON.stringify(payload);
  if (encoded.length > 4000) return { status: 400, body: { error: 'Job payload is too large.' } };
  try {
    const id = Number(db.prepare(`INSERT INTO sched_jobs (bot_id, key, task, group_name, next_run, status, kind, max_retries, payload_json)
      VALUES (?, ?, ?, ?, ?, 'scheduled', 'once', 3, ?)`).run(
      botId,
      key,
      task,
      String(input.group || 'default'),
      String(input.runAt || (input.now || new Date()).toISOString()),
      encoded,
    ).lastInsertRowid);
    return { status: 201, body: { ok: true, id, duplicate: false } };
  } catch (error) {
    if (String(error).includes('UNIQUE')) {
      const existing = db.prepare(`SELECT id FROM sched_jobs WHERE bot_id = ? AND key = ?`).get(botId, key) as { id: number } | undefined;
      if (existing) return { status: 200, body: { ok: true, id: existing.id, duplicate: true } };
    }
    throw error;
  }
}

export function boundDispatchKey(job: { key: string; payload: Record<string, unknown> }): string {
  const orchestration = job.payload.orchestration;
  if (!orchestration || typeof orchestration !== 'object') return '';
  const claimed = String((orchestration as { idempotencyKey?: unknown }).idempotencyKey || '');
  return claimed && claimed === job.key ? claimed : '';
}

export async function reportJobResult(
  env: NodeJS.ProcessEnv,
  job: { id: number; key: string; payload: Record<string, unknown> },
  status: 'done' | 'error' | 'retry',
  error: string,
  retries: number,
  evidence = '',
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const idempotencyKey = boundDispatchKey(job);
  if (!idempotencyKey) return;
  const hub = env.HUB_URL;
  const token = ensureRoleToken(env.INDUS_SHARED_DIR || path.join(process.cwd(), 'data', 'shared'), 'scheduler', env.INDUS_SCHEDULER_TOKEN, env.INDUS_BOT_TOKEN || '');
  if (!hub || !token) throw new Error('Hub is not configured, so the job result was not recorded.');
  const response = await fetchImpl(new URL('/api/internal/dispatches/result', hub), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-indus-bot': 'scheduler' },
    body: JSON.stringify({ idempotencyKey, jobId: job.id, status, error: error.slice(0, 500), retries, evidence: evidence.slice(0, 500) }),
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`Hub rejected the job result (${response.status}).`);
}
