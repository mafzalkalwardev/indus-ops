import Database from 'better-sqlite3';
import { catalogFor, reactionsFor, screenEvent, verifyEvidence } from '@indus/bot-core';

type Sqlite = InstanceType<typeof Database>;

const MAX_DISPATCH_ATTEMPTS = 5;

export function dispatchBackoffMs(attempts: number): number {
  return [30_000, 120_000, 600_000, 1_800_000][Math.min(Math.max(attempts, 0), 3)];
}

type DispatchRow = {
  id: number;
  event_id: string;
  workflow_id: number;
  step_index: number;
  bot_id: string;
  task: string;
  reason: string;
  idempotency_key: string;
  status: string;
  scheduler_job_id: number | null;
  attempts: number;
  last_error: string | null;
};

export type JobPoster = (job: {
  botId: string;
  task: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}) => Promise<{ ok: true; jobId: number } | { ok: false; error: string }>;

export type AcceptResult = {
  accepted: boolean;
  status: number;
  error?: string;
  duplicate?: boolean;
  dryRun?: boolean;
  paused?: boolean;
  eventId?: string;
  workflowId?: number | null;
  queued: number;
  pending: number;
  failed: { idempotencyKey: string; error: string }[];
  cancelJobIds?: number[];
};

export function ensureOrchestration(db: Sqlite): void {
  const eventColumns = db.prepare(`PRAGMA table_info(events)`).all() as { name: string }[];
  if (eventColumns.length && !eventColumns.some((column) => column.name === 'event_id')) {
    db.exec(`ALTER TABLE events RENAME TO events_legacy;`);
    const workflowColumns = db.prepare(`PRAGMA table_info(workflows)`).all() as { name: string }[];
    if (workflowColumns.length && !workflowColumns.some((column) => column.name === 'event_id')) {
      db.exec(`ALTER TABLE workflows RENAME TO workflows_legacy;`);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      event_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workflows (
      id INTEGER PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      event_name TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dispatches (
      id INTEGER PRIMARY KEY,
      event_id TEXT NOT NULL,
      workflow_id INTEGER NOT NULL,
      step_index INTEGER NOT NULL,
      bot_id TEXT NOT NULL,
      task TEXT NOT NULL,
      reason TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      depends_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      scheduler_job_id INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      evidence TEXT,
      next_attempt_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      ref TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ops_flags (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bot_tasks (
      bot_id TEXT NOT NULL,
      task TEXT NOT NULL,
      risk TEXT NOT NULL,
      summary TEXT NOT NULL,
      PRIMARY KEY (bot_id, task)
    );
  `);
  const dispatchColumns = db.prepare(`PRAGMA table_info(dispatches)`).all() as { name: string }[];
  if (dispatchColumns.length && !dispatchColumns.some((column) => column.name === 'depends_json')) {
    db.exec(`ALTER TABLE dispatches ADD COLUMN depends_json TEXT NOT NULL DEFAULT '[]';`);
  }
  const evidenceColumns = db.prepare(`PRAGMA table_info(dispatches)`).all() as { name: string }[];
  if (evidenceColumns.length && !evidenceColumns.some((column) => column.name === 'evidence')) {
    db.exec(`ALTER TABLE dispatches ADD COLUMN evidence TEXT;`);
  }
}

export function writeAudit(db: Sqlite, actor: string, action: string, ref: string, detail: string, now = new Date()): void {
  ensureOrchestration(db);
  db.prepare(`INSERT INTO audit (at, actor, action, ref, detail) VALUES (?, ?, ?, ?, ?)`).run(now.toISOString(), actor.slice(0, 40), action.slice(0, 40), ref.slice(0, 120), detail.slice(0, 500));
}

export function setOpsFlag(db: Sqlite, key: 'emergency', value: '0' | '1'): void {
  ensureOrchestration(db);
  db.prepare(`INSERT INTO ops_flags (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
  writeAudit(db, 'hub', value === '1' ? 'emergency-stop' : 'emergency-clear', key, value === '1' ? 'New work is held.' : 'New work can be queued again.');
}

export function opsFlag(db: Sqlite, key: 'emergency'): string {
  ensureOrchestration(db);
  const row = db.prepare(`SELECT value FROM ops_flags WHERE key = ?`).get(key) as { value: string } | undefined;
  return row?.value || '0';
}

function stamp(now: Date): string {
  return now.toISOString();
}

function rollup(db: Sqlite, workflowId: number, now: string): void {
  const workflow = db.prepare(`SELECT status FROM workflows WHERE id = ?`).get(workflowId) as { status: string } | undefined;
  if (workflow?.status === 'cancelled') return;
  const rows = db.prepare(`SELECT status FROM dispatches WHERE workflow_id = ?`).all(workflowId) as { status: string }[];
  const statuses = rows.map((row) => row.status);
  let status = 'skipped';
  if (!statuses.length) status = 'skipped';
  else if (statuses.every((item) => item === 'done')) status = 'done';
  else if (statuses.every((item) => item === 'held')) status = 'held';
  else if (statuses.every((item) => item === 'failed')) status = 'failed';
  else if (statuses.every((item) => item === 'cancelled')) status = 'cancelled';
  else if (statuses.some((item) => item === 'unverified')) status = 'unverified';
  else if (statuses.every((item) => item === 'queued' || item === 'done')) status = 'queued';
  else if (statuses.some((item) => item === 'failed') && statuses.every((item) => item === 'failed' || item === 'done' || item === 'queued')) status = 'partial';
  else if (statuses.some((item) => item === 'held')) status = 'held';
  else status = 'pending';
  db.prepare(`UPDATE workflows SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, workflowId);
}

function counts(db: Sqlite, workflowId: number | null): { queued: number; pending: number; failed: { idempotencyKey: string; error: string }[] } {
  if (!workflowId) return { queued: 0, pending: 0, failed: [] };
  const rows = db.prepare(`SELECT status, idempotency_key, last_error, attempts FROM dispatches WHERE workflow_id = ?`).all(workflowId) as {
    status: string; idempotency_key: string; last_error: string | null; attempts: number;
  }[];
  return {
    queued: rows.filter((row) => row.status === 'queued' || row.status === 'done').length,
    pending: rows.filter((row) => row.status === 'pending' || row.status === 'dispatching' || row.status === 'held' || row.status === 'waiting').length,
    failed: rows.filter((row) => row.last_error && row.status !== 'queued' && row.status !== 'done').map((row) => ({
      idempotencyKey: row.idempotency_key,
      error: row.last_error || 'Dispatch failed.',
    })),
  };
}

function existingResult(db: Sqlite, eventId: string): AcceptResult {
  const event = db.prepare(`SELECT status FROM events WHERE event_id = ?`).get(eventId) as { status: string } | undefined;
  const workflow = db.prepare(`SELECT id, status FROM workflows WHERE event_id = ? ORDER BY id DESC LIMIT 1`).get(eventId) as { id: number; status: string } | undefined;
  const tally = counts(db, workflow?.id || null);
  return {
    accepted: true,
    status: 200,
    duplicate: true,
    dryRun: event?.status === 'dry-run',
    paused: workflow?.status === 'held',
    eventId,
    workflowId: workflow?.id || null,
    ...tally,
  };
}

export async function acceptEvent(
  db: Sqlite,
  input: { name: string; botId: string; payload?: unknown; dryRun?: boolean; eventId?: unknown },
  postJob: JobPoster,
  options: { paused?: boolean; schedulerAvailable?: boolean; now?: Date } = {},
): Promise<AcceptResult> {
  ensureOrchestration(db);
  const now = options.now || new Date();
  if (opsFlag(db, 'emergency') === '1' && input.dryRun !== true) {
    writeAudit(db, String(input.botId || 'hub'), 'blocked', String(input.name || ''), 'Emergency stop refused a live event.', now);
    return { accepted: false, status: 409, error: 'Emergency stop is on.', queued: 0, pending: 0, failed: [] };
  }
  const screened = screenEvent({ ...input, now });
  if (!screened.ok) return { accepted: false, status: screened.status, error: screened.error, queued: 0, pending: 0, failed: [] };
  const prior = db.prepare(`SELECT event_id FROM events WHERE event_id = ?`).get(screened.eventId);
  if (prior) return existingResult(db, screened.eventId);
  const created = stamp(now);
  const plan = reactionsFor(screened.name);
  const paused = options.paused === true;
  const schedulerAvailable = options.schedulerAvailable !== false;
  let workflowId: number | null = null;
  try {
    workflowId = db.transaction(() => {
      db.prepare(`INSERT INTO events (event_id, name, bot_id, payload_json, status, detail, created_at) VALUES (?, ?, ?, ?, ?, '', ?)`)
        .run(screened.eventId, screened.name, screened.botId, JSON.stringify(screened.payload), screened.dryRun ? 'dry-run' : 'accepted', created);
      if (screened.dryRun) return null;
      const id = Number(db.prepare(`INSERT INTO workflows (event_id, name, event_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(screened.eventId, plan?.workflow || screened.name, screened.name, paused ? 'held' : 'pending', created, created).lastInsertRowid);
      const insert = db.prepare(`INSERT INTO dispatches (event_id, workflow_id, step_index, bot_id, task, reason, idempotency_key, depends_json, status, attempts, last_error, next_attempt_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`);
      screened.steps.forEach((step, index) => {
        const depends = (step.dependsOn || []).filter((item) => Number.isInteger(item) && item >= 0 && item < index);
        const waiting = depends.length > 0;
        insert.run(
          screened.eventId,
          id,
          index,
          step.botId,
          step.task,
          step.reason,
          `orch-${screened.eventId}-${index}`,
          JSON.stringify(depends),
          paused ? 'held' : waiting ? 'waiting' : 'pending',
          !waiting && !schedulerAvailable ? 'Scheduler is not registered.' : null,
          created,
          created,
          created,
        );
      });
      return id;
    })();
  } catch (error) {
    if (String(error).includes('UNIQUE')) return existingResult(db, screened.eventId);
    throw error;
  }
  if (screened.dryRun || paused || !schedulerAvailable || !workflowId) {
    const tally = counts(db, workflowId);
    return {
      accepted: true,
      status: screened.dryRun ? 200 : 202,
      dryRun: screened.dryRun,
      paused,
      eventId: screened.eventId,
      workflowId,
      ...tally,
    };
  }
  const flushed = await flushDispatches(db, postJob, now, workflowId);
  return { accepted: true, status: flushed.pending === 0 && flushed.failed.length === 0 ? 201 : 202, eventId: screened.eventId, workflowId, ...flushed };
}

export async function flushDispatches(db: Sqlite, postJob: JobPoster, now = new Date(), workflowId?: number): Promise<{ queued: number; pending: number; failed: { idempotencyKey: string; error: string }[]; cancelJobIds: number[] }> {
  ensureOrchestration(db);
  const due = (workflowId
    ? db.prepare(`SELECT id, workflow_id FROM dispatches WHERE status IN ('pending', 'failed') AND attempts < ? AND next_attempt_at <= ? AND workflow_id = ? ORDER BY id`).all(MAX_DISPATCH_ATTEMPTS, stamp(now), workflowId)
    : db.prepare(`SELECT id, workflow_id FROM dispatches WHERE status IN ('pending', 'failed') AND attempts < ? AND next_attempt_at <= ? ORDER BY id`).all(MAX_DISPATCH_ATTEMPTS, stamp(now))) as { id: number; workflow_id: number }[];
  const touched = new Set<number>();
  const cancelJobIds: number[] = [];
  for (const candidate of due) {
    // A stop can arrive while the previous scheduler request is in flight.
    if (opsFlag(db, 'emergency') === '1') break;
    const claimed = db.prepare(`UPDATE dispatches SET status = 'dispatching', updated_at = ? WHERE id = ? AND status IN ('pending', 'failed') AND attempts < ?`).run(stamp(now), candidate.id, MAX_DISPATCH_ATTEMPTS);
    if (claimed.changes !== 1) continue;
    const row = db.prepare(`SELECT * FROM dispatches WHERE id = ?`).get(candidate.id) as DispatchRow;
    touched.add(row.workflow_id);
    let result: { ok: true; jobId: number } | { ok: false; error: string };
    try {
      result = await postJob({
        botId: row.bot_id,
        task: row.task,
        idempotencyKey: row.idempotency_key,
        payload: { orchestration: { eventId: row.event_id, workflowId: row.workflow_id, step: row.step_index, idempotencyKey: row.idempotency_key } },
      });
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const attempts = row.attempts + 1;
    const stillOurs = `WHERE id = ? AND status = 'dispatching'`;
    if (result.ok) {
      const queued = db.prepare(`UPDATE dispatches SET status = 'queued', scheduler_job_id = ?, attempts = ?, last_error = NULL, updated_at = ? ${stillOurs}`)
        .run(result.jobId, attempts, stamp(now), row.id);
      if (queued.changes !== 1) {
        const kept = db.prepare(`UPDATE dispatches SET scheduler_job_id = ?, updated_at = ? WHERE id = ? AND status = 'cancelled' AND scheduler_job_id IS NULL`)
          .run(result.jobId, stamp(now), row.id);
        if (kept.changes === 1) cancelJobIds.push(result.jobId);
      }
    } else if (attempts >= MAX_DISPATCH_ATTEMPTS) {
      db.prepare(`UPDATE dispatches SET status = 'failed', attempts = ?, last_error = ?, updated_at = ? ${stillOurs}`)
        .run(attempts, result.error, stamp(now), row.id);
    } else {
      const next = new Date(now.getTime() + dispatchBackoffMs(attempts - 1)).toISOString();
      db.prepare(`UPDATE dispatches SET status = 'pending', attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? ${stillOurs}`)
        .run(attempts, result.error, next, stamp(now), row.id);
    }
  }
  const ids = workflowId ? [workflowId] : [...touched];
  for (const id of ids) unblockWorkflow(db, id, now);
  return ids.reduce((sum, id) => {
    const one = counts(db, id);
    return { queued: sum.queued + one.queued, pending: sum.pending + one.pending, failed: [...sum.failed, ...one.failed], cancelJobIds };
  }, { queued: 0, pending: 0, failed: [] as { idempotencyKey: string; error: string }[], cancelJobIds });
}

export function reclaimDispatches(db: Sqlite): number {
  ensureOrchestration(db);
  return db.prepare(`UPDATE dispatches SET status = 'pending' WHERE status = 'dispatching'`).run().changes;
}

function dependenciesOf(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw || '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item) => Number.isInteger(item)) as number[] : [];
  } catch {
    return [];
  }
}

export function unblockWorkflow(db: Sqlite, workflowId: number, now = new Date()): void {
  const rows = db.prepare(`SELECT id, step_index, status, depends_json FROM dispatches WHERE workflow_id = ? ORDER BY step_index`).all(workflowId) as {
    id: number; step_index: number; status: string; depends_json: string;
  }[];
  const done = new Set(rows.filter((row) => row.status === 'done').map((row) => row.step_index));
  const failed = new Set(rows.filter((row) => row.status === 'failed').map((row) => row.step_index));
  for (const row of rows) {
    if (row.status !== 'waiting') continue;
    const depends = dependenciesOf(row.depends_json);
    if (depends.some((step) => failed.has(step))) {
      failed.add(row.step_index);
      db.prepare(`UPDATE dispatches SET status = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`)
        .run(MAX_DISPATCH_ATTEMPTS, 'A step it was waiting on failed.', stamp(now), row.id);
    } else if (depends.every((step) => done.has(step))) {
      db.prepare(`UPDATE dispatches SET status = 'pending', next_attempt_at = ?, updated_at = ? WHERE id = ?`).run(stamp(now), stamp(now), row.id);
    }
  }
  rollup(db, workflowId, stamp(now));
}

export function releaseHeld(db: Sqlite, now = new Date()): number {
  ensureOrchestration(db);
  const rows = db.prepare(`SELECT id, workflow_id, depends_json FROM dispatches WHERE status = 'held'`).all() as { id: number; workflow_id: number; depends_json: string }[];
  const doneByWorkflow = new Map<number, Set<number>>();
  for (const row of rows) {
    if (!doneByWorkflow.has(row.workflow_id)) {
      const done = db.prepare(`SELECT step_index FROM dispatches WHERE workflow_id = ? AND status = 'done'`).all(row.workflow_id) as { step_index: number }[];
      doneByWorkflow.set(row.workflow_id, new Set(done.map((item) => item.step_index)));
    }
    const ready = dependenciesOf(row.depends_json).every((step) => doneByWorkflow.get(row.workflow_id)?.has(step));
    db.prepare(`UPDATE dispatches SET status = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?`)
      .run(ready ? 'pending' : 'waiting', stamp(now), stamp(now), row.id);
  }
  for (const workflowId of new Set(rows.map((row) => row.workflow_id))) unblockWorkflow(db, workflowId, now);
  return rows.length;
}

export async function recoverOrchestration(db: Sqlite, postJob: JobPoster, options: { paused: boolean; schedulerAvailable: boolean; now?: Date }): Promise<{ queued: number; pending: number; failed: { idempotencyKey: string; error: string }[]; cancelJobIds: number[]; paused?: boolean }> {
  if (opsFlag(db, 'emergency') === '1') return { queued: 0, pending: 0, failed: [], cancelJobIds: [], paused: true };
  if (!options.schedulerAvailable) return { queued: 0, pending: 0, failed: [], cancelJobIds: [], paused: options.paused };
  if (options.paused) return { queued: 0, pending: 0, failed: [], cancelJobIds: [], paused: true };
  releaseHeld(db, options.now);
  const flushed = await flushDispatches(db, postJob, options.now);
  return flushed;
}

export function recordDispatchResult(db: Sqlite, input: { idempotencyKey: string; jobId?: number; status: 'done' | 'error' | 'retry'; error?: string; retries?: number; evidence?: string }): { ok: true; workflowId: number; verified: boolean } | { ok: false; error: string } {
  return db.transaction(() => applyResult(db, input)).immediate();
}

function applyResult(db: Sqlite, input: { idempotencyKey: string; jobId?: number; status: 'done' | 'error' | 'retry'; error?: string; retries?: number; evidence?: string }): { ok: true; workflowId: number; verified: boolean } | { ok: false; error: string } {
  ensureOrchestration(db);
  const row = db.prepare(`SELECT id, workflow_id, attempts, scheduler_job_id, status FROM dispatches WHERE idempotency_key = ?`).get(input.idempotencyKey) as {
    id: number; workflow_id: number; attempts: number; scheduler_job_id: number | null; status: string;
  } | undefined;
  if (!row) return { ok: false, error: 'Unknown dispatch.' };
  if (!row.scheduler_job_id || input.jobId !== row.scheduler_job_id) return { ok: false, error: 'That job does not belong to this dispatch.' };
  // Ignore duplicate or late callbacks without changing evidence or adding another audit row.
  if (['done', 'failed', 'cancelled'].includes(row.status) ||
      (row.status === 'unverified' && input.status !== 'done')) {
    return { ok: true, workflowId: row.workflow_id, verified: row.status === 'done' };
  }
  const now = new Date().toISOString();
  const jobId = input.jobId || row.scheduler_job_id;
  let verified = false;
  if (input.status === 'done') {
    const verdict = verifyEvidence(input.evidence);
    if (verdict.ok) {
      verified = true;
      db.prepare(`UPDATE dispatches SET status = 'done', scheduler_job_id = ?, last_error = NULL, evidence = ?, updated_at = ? WHERE id = ?`).run(jobId, verdict.text, now, row.id);
      writeAudit(db, 'scheduler', 'verified', input.idempotencyKey, verdict.text);
    } else {
      db.prepare(`UPDATE dispatches SET status = 'unverified', scheduler_job_id = ?, last_error = ?, evidence = NULL, updated_at = ? WHERE id = ?`).run(jobId, verdict.reason, now, row.id);
      writeAudit(db, 'scheduler', 'unverified', input.idempotencyKey, verdict.reason);
    }
  } else if (input.status === 'retry') {
    db.prepare(`UPDATE dispatches SET status = 'queued', scheduler_job_id = ?, last_error = ?, attempts = ?, updated_at = ? WHERE id = ?`)
      .run(jobId, input.error || 'The job will be tried again.', Math.max(row.attempts, input.retries || 0), now, row.id);
  } else {
    db.prepare(`UPDATE dispatches SET status = 'failed', scheduler_job_id = ?, last_error = ?, attempts = ?, updated_at = ? WHERE id = ?`)
      .run(jobId, input.error || 'The job failed.', MAX_DISPATCH_ATTEMPTS, now, row.id);
  }
  if (input.status !== 'done') writeAudit(db, 'scheduler', input.status, input.idempotencyKey, '', new Date(now));
  unblockWorkflow(db, row.workflow_id, new Date(now));
  return { ok: true, workflowId: row.workflow_id, verified };
}

export function recentTrace(db: Sqlite, limit = 8): {
  events: { event_id: string; name: string; bot_id: string; payload_json: string; status: string; created_at: string }[];
  workflows: { id: number; event_id: string; name: string; event_name: string; status: string; created_at: string }[];
  dispatches: DispatchRow[];
} {
  ensureOrchestration(db);
  return {
    events: db.prepare(`SELECT event_id, name, bot_id, payload_json, status, created_at FROM events WHERE status<>'fleet' ORDER BY created_at DESC LIMIT ?`).all(limit) as { event_id: string; name: string; bot_id: string; payload_json: string; status: string; created_at: string }[],
    workflows: db.prepare(`SELECT id, event_id, name, event_name, status, created_at FROM workflows ORDER BY id DESC LIMIT ?`).all(limit) as { id: number; event_id: string; name: string; event_name: string; status: string; created_at: string }[],
    dispatches: db.prepare(`SELECT id, event_id, workflow_id, step_index, bot_id, task, reason, idempotency_key, depends_json, status, scheduler_job_id, attempts, last_error FROM dispatches ORDER BY id DESC LIMIT ?`).all(limit) as DispatchRow[],
  };
}

export function saveTasks(db: Sqlite, botId: string, tasks: { task: string; risk: string; summary: string }[]): void {
  ensureOrchestration(db);
  const known = new Map(catalogFor(botId).map((item) => [item.task, item]));
  const rows = tasks.filter((row) => {
    const spec = known.get(String(row?.task || ''));
    return Boolean(spec && spec.risk === row?.risk && spec.risk !== 'public');
  });
  const replace = db.transaction((accepted: typeof rows) => {
    db.prepare(`DELETE FROM bot_tasks WHERE bot_id = ?`).run(botId);
    const insert = db.prepare(`INSERT INTO bot_tasks (bot_id, task, risk, summary) VALUES (?, ?, ?, ?)`);
    for (const row of accepted) insert.run(botId, row.task, row.risk, row.summary);
  });
  replace(rows);
}
