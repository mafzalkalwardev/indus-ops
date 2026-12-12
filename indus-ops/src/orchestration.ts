import Database from 'better-sqlite3';
import { catalogFor, reactionsFor, type TaskSpec } from '@indus/bot-core';

type Sqlite = InstanceType<typeof Database>;

type EventRow = { id: number; name: string; bot_id: string; payload_json: string; created_at: string };
type WorkflowRow = { id: number; name: string; event_name: string; status: string; steps_json: string; created_at: string };

export function ensureOrchestration(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workflows (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      event_name TEXT NOT NULL,
      status TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bot_tasks (
      bot_id TEXT NOT NULL,
      task TEXT NOT NULL,
      risk TEXT NOT NULL,
      summary TEXT NOT NULL,
      PRIMARY KEY (bot_id, task)
    );
  `);
}

export function saveTasks(db: Sqlite, botId: string, tasks: TaskSpec[]): void {
  ensureOrchestration(db);
  const known = new Map(catalogFor(botId).map((item) => [item.task, item]));
  const rows = tasks.filter((row) => {
    const spec = known.get(String(row?.task || ''));
    return Boolean(spec && spec.risk === row?.risk && spec.risk !== 'public');
  });
  const replace = db.transaction((accepted: TaskSpec[]) => {
    db.prepare(`DELETE FROM bot_tasks WHERE bot_id = ?`).run(botId);
    const insert = db.prepare(`INSERT INTO bot_tasks (bot_id, task, risk, summary) VALUES (?, ?, ?, ?)`);
    for (const row of accepted) insert.run(botId, row.task, row.risk, row.summary);
  });
  replace(rows);
}

export function recordEvent(db: Sqlite, event: { name: string; botId: string; payload?: Record<string, unknown> }): {
  actions: { botId: string; task: string; reason: string }[];
  workflowId: number | null;
} {
  ensureOrchestration(db);
  const created = new Date().toISOString();
  db.prepare(`INSERT INTO events (name, bot_id, payload_json, created_at) VALUES (?, ?, ?, ?)`)
    .run(event.name, event.botId, JSON.stringify(event.payload || {}), created);
  const plan = reactionsFor(event.name);
  if (!plan || !plan.steps.length) return { actions: [], workflowId: null };
  const workflowId = Number(db.prepare(`INSERT INTO workflows (name, event_name, status, steps_json, created_at) VALUES (?, ?, 'queued', ?, ?)`)
    .run(plan.workflow, event.name, JSON.stringify(plan.steps), created).lastInsertRowid);
  return { actions: plan.steps, workflowId };
}

export function recentTrace(db: Sqlite, limit = 8): { events: EventRow[]; workflows: WorkflowRow[] } {
  ensureOrchestration(db);
  const events = db.prepare(`SELECT id, name, bot_id, payload_json, created_at FROM events ORDER BY id DESC LIMIT ?`).all(limit) as EventRow[];
  const workflows = db.prepare(`SELECT id, name, event_name, status, steps_json, created_at FROM workflows ORDER BY id DESC LIMIT ?`).all(limit) as WorkflowRow[];
  return { events, workflows };
}
