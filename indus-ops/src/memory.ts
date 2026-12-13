import Database from 'better-sqlite3';

type Sqlite = InstanceType<typeof Database>;

const KINDS = new Set(['business', 'project', 'result', 'preference', 'observation', 'incident', 'decision', 'conversation', 'lesson']);
const KEEP = new Set(['business', 'project', 'preference', 'decision', 'incident', 'lesson']);

export type MemoryInput = {
  namespace?: string;
  project?: string;
  kind?: string;
  title?: string;
  body?: string;
  source?: string;
  botId?: string;
  sensitivity?: string;
};

export type MemoryRow = {
  id: number;
  namespace: string;
  project: string;
  kind: string;
  title: string;
  body: string;
  source: string;
  bot_id: string;
  sensitivity: string;
  created_at: string;
};

export function ensureMemory(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY,
      namespace TEXT NOT NULL,
      project TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      source TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      sensitivity TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS inference_log (
      id INTEGER PRIMARY KEY,
      role TEXT NOT NULL,
      model TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      ok INTEGER NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function clean(value: unknown, max: number): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function remember(db: Sqlite, input: MemoryInput, actor: string, now = new Date()): { ok: true; id: number } | { ok: false; error: string } {
  ensureMemory(db);
  const botId = clean(input.botId || actor, 40);
  if (!/^[a-z0-9-]{1,40}$/.test(actor) || (actor !== 'commander' && actor !== 'hub' && actor !== botId)) {
    return { ok: false, error: 'A bot can only store its own notes.' };
  }
  const kind = KINDS.has(String(input.kind)) ? String(input.kind) : '';
  if (!kind) return { ok: false, error: 'Memory needs a known kind.' };
  const body = clean(input.body, 2000);
  const title = clean(input.title, 160) || body.slice(0, 80);
  if (!body) return { ok: false, error: 'Memory needs a body.' };
  const project = clean(input.project || 'agency', 40) || 'agency';
  const namespace = clean(input.namespace || 'fleet', 40) || 'fleet';
  if (!/^[a-z0-9-]{1,40}$/.test(project) || !/^[a-z0-9-]{1,40}$/.test(namespace)) return { ok: false, error: 'Project and namespace must be short names.' };
  const sensitivity = input.sensitivity === 'owner' ? 'owner' : 'fleet';
  const expires = KEEP.has(kind) ? null : new Date(now.getTime() + (kind === 'conversation' ? 30 : 90) * 864e5).toISOString();
  const id = Number(db.prepare(`INSERT INTO memories (namespace, project, kind, title, body, source, bot_id, sensitivity, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(namespace, project, kind, title, body, clean(input.source || actor, 80), botId, sensitivity, now.toISOString(), expires).lastInsertRowid);
  return { ok: true, id };
}

export function purgeExpired(db: Sqlite, now = new Date()): number {
  ensureMemory(db);
  return db.prepare(`DELETE FROM memories WHERE expires_at IS NOT NULL AND expires_at <= ?`).run(now.toISOString()).changes;
}

export function recall(db: Sqlite, query: { q?: string; project?: string; namespace?: string; reader: string; limit?: number }, now = new Date()): MemoryRow[] {
  ensureMemory(db);
  purgeExpired(db, now);
  const reader = query.reader;
  const privileged = reader === 'commander' || reader === 'hub';
  const project = clean(query.project || '', 40);
  const namespace = clean(query.namespace || '', 40);
  const rows = db.prepare(`SELECT id, namespace, project, kind, title, body, source, bot_id, sensitivity, created_at FROM memories ORDER BY id DESC LIMIT 400`).all() as MemoryRow[];
  const terms = clean(query.q, 200).toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2).slice(0, 8);
  return rows.filter((row) => {
    if (row.sensitivity === 'owner' && !privileged) return false;
    if (!privileged && row.project !== 'shared' && row.project !== 'agency' && row.project !== reader && row.bot_id !== reader) return false;
    if (project && row.project !== project) return false;
    if (namespace && row.namespace !== namespace) return false;
    if (!terms.length) return true;
    const hay = `${row.title} ${row.body} ${row.source}`.toLowerCase();
    return terms.every((term) => hay.includes(term));
  }).slice(0, Math.min(query.limit || 8, 20));
}

export function recordInference(db: Sqlite, input: { role: string; model: string; durationMs: number; ok: boolean; detail?: string }, now = new Date()): void {
  ensureMemory(db);
  db.prepare(`INSERT INTO inference_log (role, model, duration_ms, ok, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(clean(input.role, 20), clean(input.model, 80), Math.max(0, Math.round(input.durationMs)), input.ok ? 1 : 0, clean(input.detail, 200), now.toISOString());
}

export function recentInference(db: Sqlite, limit = 8): { role: string; model: string; duration_ms: number; ok: number; detail: string; created_at: string }[] {
  ensureMemory(db);
  return db.prepare(`SELECT role, model, duration_ms, ok, detail, created_at FROM inference_log ORDER BY id DESC LIMIT ?`).all(Math.min(limit, 20)) as { role: string; model: string; duration_ms: number; ok: number; detail: string; created_at: string }[];
}
