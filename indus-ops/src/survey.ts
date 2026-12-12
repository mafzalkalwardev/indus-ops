import Database from 'better-sqlite3';
import { decryptString, encryptString } from '@indus/bot-core';

type Sqlite = InstanceType<typeof Database>;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

function hasPhone(text: string): boolean {
  const compact = text.replace(/[\s().-]/g, '');
  return /(?:\+|00)\d{8,15}(?!\d)/.test(compact) || /(?:^|\D)\d{10,15}(?!\d)/.test(compact);
}
const BANNED_KEY = /respondent|participant|email|e-mail|phone|full.?name|^name$|user.?id|\bip\b|address/i;

export type SurveyFinding = {
  statement: string;
  standing: 'opinion' | 'fact';
  confidence: number;
};

export function ensureSurvey(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS survey_findings (
      id INTEGER PRIMARY KEY,
      standing TEXT NOT NULL,
      statement_enc TEXT NOT NULL,
      confidence REAL NOT NULL,
      approved_at TEXT NOT NULL
    );
  `);
}

function bannedKey(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (BANNED_KEY.test(key)) return key;
    const nested = bannedKey((value as Record<string, unknown>)[key]);
    if (nested) return nested;
  }
  return '';
}

export function importSurveyFindings(db: Sqlite, key: Buffer, input: { ownerApproved?: boolean; findings?: SurveyFinding[]; [key: string]: unknown }, now = new Date()): { ok: true; imported: number } | { ok: false; error: string } {
  ensureSurvey(db);
  if (input?.ownerApproved !== true) return { ok: false, error: 'Anonymized findings stay out until the owner approves the import.' };
  const leaked = bannedKey(input);
  if (leaked) return { ok: false, error: `Respondent details are not accepted (${leaked}).` };
  const findings = Array.isArray(input.findings) ? input.findings : [];
  if (!findings.length || findings.length > 40) return { ok: false, error: 'Import 1 to 40 consolidated findings.' };
  const clean: SurveyFinding[] = [];
  for (const finding of findings) {
    const statement = String(finding?.statement || '').trim().slice(0, 500);
    const standing = finding?.standing;
    const confidence = Number(finding?.confidence);
    if (!statement || (standing !== 'opinion' && standing !== 'fact')) return { ok: false, error: 'Each finding needs a statement and a standing of opinion or fact.' };
    if (EMAIL.test(statement) || hasPhone(statement)) return { ok: false, error: 'A finding cannot contain an email address or a phone number.' };
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { ok: false, error: 'Confidence must be between 0 and 1.' };
    clean.push({ statement, standing, confidence });
  }
  const stamp = now.toISOString();
  const insert = db.prepare(`INSERT INTO survey_findings (standing, statement_enc, confidence, approved_at) VALUES (?, ?, ?, ?)`);
  db.transaction(() => {
    for (const finding of clean) insert.run(finding.standing, encryptString(finding.statement, key), finding.confidence, stamp);
  })();
  return { ok: true, imported: clean.length };
}

export function readSurveyFindings(db: Sqlite, key: Buffer): { id: number; standing: 'opinion' | 'fact'; statement: string; confidence: number; approvedAt: string; label: string }[] {
  ensureSurvey(db);
  const rows = db.prepare(`SELECT id, standing, statement_enc, confidence, approved_at FROM survey_findings ORDER BY id DESC`).all() as { id: number; standing: 'opinion' | 'fact'; statement_enc: string; confidence: number; approved_at: string }[];
  return rows.map((row) => ({
    id: row.id,
    standing: row.standing,
    statement: decryptString(row.statement_enc, key),
    confidence: row.confidence,
    approvedAt: row.approved_at,
    label: row.standing === 'fact' ? 'Owner-marked fact' : 'Opinion, not a verified fact',
  }));
}
