import Database from 'better-sqlite3';
import { emitEvent, eventIdFor, screenEvent } from './catalog';

type Sql = Database.Database;

const MAX_ATTEMPTS = 5;

export function outboxBackoffMs(attempts: number): number {
  return [30_000, 120_000, 600_000, 1_800_000][Math.min(Math.max(attempts, 0), 3)];
}

export function ensureOutbox(db: Sql): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_outbox (
      event_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_attempt_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

export function saveOutbox(db: Sql, botId: string, name: string, payload: Record<string, unknown>, now = new Date()): {
  eventId: string;
  status: 'pending' | 'duplicate' | 'rejected';
  error?: string;
} {
  ensureOutbox(db);
  const screened = screenEvent({ name, botId, payload, now });
  if (!screened.ok) return { eventId: '', status: 'rejected', error: screened.error };
  const existing = db.prepare(`SELECT status FROM event_outbox WHERE event_id = ?`).get(screened.eventId) as { status: string } | undefined;
  if (existing) return { eventId: screened.eventId, status: 'duplicate' };
  db.prepare(`INSERT INTO event_outbox (event_id, name, payload_json, status, attempts, next_attempt_at, created_at) VALUES (?, ?, ?, 'pending', 0, ?, ?)`)
    .run(screened.eventId, screened.name, JSON.stringify(screened.payload), now.toISOString(), now.toISOString());
  return { eventId: screened.eventId, status: 'pending' };
}

export async function deliverOutbox(
  db: Sql,
  env: NodeJS.ProcessEnv,
  botId: string,
  fetchImpl: typeof fetch = fetch,
  now = new Date(),
): Promise<{ sent: number; failed: number; error?: string; pending?: number }> {
  ensureOutbox(db);
  db.prepare(`UPDATE event_outbox SET status = 'pending' WHERE status = 'sending'`).run();
  const due = db.prepare(`SELECT event_id, name, payload_json, attempts FROM event_outbox WHERE status = 'pending' AND attempts < ? AND next_attempt_at <= ? ORDER BY created_at`)
    .all(MAX_ATTEMPTS, now.toISOString()) as { event_id: string; name: string; payload_json: string; attempts: number }[];
  let sent = 0;
  let failed = 0;
  let pending = 0;
  let error = '';
  for (const row of due) {
    const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
    const result = await emitEvent(env, botId, row.name, payload, fetchImpl, row.event_id || eventIdFor(botId, row.name, payload, now));
    if (result.ok) {
      db.prepare(`UPDATE event_outbox SET status = 'sent', last_error = ? WHERE event_id = ?`).run(result.error || null, row.event_id);
      sent += 1;
      if (result.status === 202) {
        pending += 1;
        error = result.error || error;
      }
      continue;
    }
    failed += 1;
    error = result.error || 'The hub did not accept the event.';
    const attempts = row.attempts + 1;
    if (result.status === 400 || result.status === 403 || attempts >= MAX_ATTEMPTS) {
      db.prepare(`UPDATE event_outbox SET status = 'rejected', attempts = ?, last_error = ? WHERE event_id = ?`).run(attempts, error, row.event_id);
    } else {
      const next = new Date(now.getTime() + outboxBackoffMs(attempts - 1)).toISOString();
      db.prepare(`UPDATE event_outbox SET status = 'pending', attempts = ?, last_error = ?, next_attempt_at = ? WHERE event_id = ?`)
        .run(attempts, error, next, row.event_id);
    }
  }
  return { sent, failed, pending, error: error || undefined };
}
