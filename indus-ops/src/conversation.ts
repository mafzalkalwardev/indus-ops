import Database from 'better-sqlite3';

type Sqlite = InstanceType<typeof Database>;

export function ensureConversation(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_turns (
      id INTEGER PRIMARY KEY,
      agent TEXT NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_pref (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL
    );
  `);
}

export function recordTurn(db: Sqlite, turn: { agent: string; role: 'owner' | 'agent'; text: string; detail: string }, now = new Date()): void {
  ensureConversation(db);
  const text = String(turn.text || '').trim().slice(0, 2000);
  if (!text) return;
  db.prepare(`INSERT INTO voice_turns (agent, role, text, detail, created_at) VALUES (?, ?, ?, ?, ?)`).run(turn.agent, turn.role, text, String(turn.detail || '').slice(0, 300), now.toISOString());
  db.prepare(`DELETE FROM voice_turns WHERE id <= (SELECT MAX(id) - 200 FROM voice_turns)`).run();
}

export function recentTurns(db: Sqlite, limit = 30): { id: number; agent: string; role: string; text: string; detail: string; createdAt: string }[] {
  ensureConversation(db);
  const rows = db.prepare(`SELECT id, agent, role, text, detail, created_at FROM voice_turns ORDER BY id DESC LIMIT ?`).all(Math.min(50, Math.max(1, limit))) as { id: number; agent: string; role: string; text: string; detail: string; created_at: string }[];
  return rows.reverse().map((row) => ({ id: row.id, agent: row.agent, role: row.role, text: row.text, detail: row.detail, createdAt: row.created_at }));
}

export function loadVoicePref(db: Sqlite): Record<string, unknown> | null {
  ensureConversation(db);
  const row = db.prepare(`SELECT json FROM voice_pref WHERE id = 1`).get() as { json: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.json) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveVoicePref(db: Sqlite, settings: unknown): void {
  ensureConversation(db);
  db.prepare(`INSERT INTO voice_pref (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json`).run(JSON.stringify(settings));
}
