import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { recall } from '../src/memory';
import { recentTurns, recordTurn } from '../src/conversation';
import { correctOwner, deleteOwner, exportOwner, readKnowledge, recallOwner, refreshKnowledge, rememberOwner } from '../src/owner';
import { importSurveyFindings, readSurveyFindings } from '../src/survey';
import { prepareOutreach, registerSocialAccount } from '../src/outreach';

const key = randomBytes(32);

it('keeps owner memory encrypted, isolated, correctable, and deletable', () => {
  const db = new Database(':memory:');
  const saved = rememberOwner(db, key, { workspace: 'personal', kind: 'note', title: 'Call me Afzal', body: 'Use a direct explanation.', provenance: 'owner-statement', confidence: 1 });
  expect(saved.ok).toBe(true);
  if (!saved.ok) return;
  const stored = db.prepare(`SELECT title_enc, body_enc FROM owner_memory WHERE id = ?`).get(saved.id) as { title_enc: string; body_enc: string };
  expect(stored.body_enc).not.toContain('direct explanation');
  expect(recallOwner(db, key, 'agency')).toEqual([]);
  expect(recallOwner(db, key, 'personal')[0].body).toContain('direct explanation');
  expect(rememberOwner(db, key, { workspace: 'personal', kind: 'note', title: 'secret', body: 'api_key: sk-live-secretvalue123', provenance: 'no', confidence: 1 }).ok).toBe(false);
  expect(rememberOwner(db, key, { workspace: 'personal', kind: 'note', title: 'key', body: '-----BEGIN RSA PRIVATE KEY-----\nMIIEsecret\n-----END RSA PRIVATE KEY-----', provenance: 'no', confidence: 1 }).ok).toBe(false);
  const corrected = correctOwner(db, key, saved.id, { workspace: 'personal', kind: 'correction', title: 'Call me Afzal', body: 'Prefer the short version.', provenance: 'owner-correction', confidence: 1 });
  expect(corrected.ok).toBe(true);
  expect(recallOwner(db, key, 'personal').map((row) => row.body)).toEqual(['Prefer the short version.']);
  const current = recallOwner(db, key, 'personal')[0];
  expect(deleteOwner(db, current.id, 'personal').ok).toBe(true);
  const wiped = db.prepare(`SELECT title_enc, body_enc FROM owner_memory`).all() as { title_enc: string; body_enc: string }[];
  expect(wiped.length).toBeGreaterThan(1);
  expect(wiped.every((row) => row.title_enc === '' && row.body_enc === '')).toBe(true);
  expect(exportOwner(db, key, 'personal').records).toEqual([]);
  expect(rememberOwner(db, key, { workspace: 'personal', kind: 'note', title: 'task', body: 'Ask about task-1.', provenance: 'owner-panel', confidence: 1 }).ok).toBe(true);
  expect(recall(db, { reader: 'commander' }).some((row) => row.body.includes('Afzal'))).toBe(false);
});

it('imports only owner-approved anonymized findings', () => {
  const db = new Database(':memory:');
  expect(importSurveyFindings(db, key, { ownerApproved: false, findings: [{ statement: 'Owners prefer short answers.', standing: 'opinion', confidence: 0.4 }] }).ok).toBe(false);
  expect(importSurveyFindings(db, key, { ownerApproved: true, respondentEmail: 'a@b.c', findings: [{ statement: 'Short answers.', standing: 'opinion', confidence: 0.4 }] }).ok).toBe(false);
  expect(importSurveyFindings(db, key, { ownerApproved: true, findings: [{ statement: 'Call +92 300 1234567 or 0300-1234567.', standing: 'opinion', confidence: 0.4 }] }).ok).toBe(false);
  expect(importSurveyFindings(db, key, { ownerApproved: true, findings: [{ statement: 'Reach (021) 111-222-333.', standing: 'opinion', confidence: 0.4 }] }).ok).toBe(false);
  const saved = importSurveyFindings(db, key, { ownerApproved: true, findings: [{ statement: 'Consolidated respondents prefer a direct explanation.', standing: 'opinion', confidence: 0.6 }, { statement: 'The public profile name is Muhammad Afzal Kalwar.', standing: 'fact', confidence: 1 }] });
  expect(saved.ok).toBe(true);
  const rows = readSurveyFindings(db, key);
  expect(rows.map((row) => row.standing)).toEqual(['fact', 'opinion']);
  expect(rows.find((row) => row.standing === 'opinion')?.label).toContain('not a verified fact');
  expect(importSurveyFindings(db, key, { ownerApproved: true, findings: [{ statement: 'Use two or three sentences.', standing: 'opinion', confidence: 0.4 }] }).ok).toBe(true);
  const stored = db.prepare(`SELECT statement_enc FROM survey_findings`).all() as { statement_enc: string }[];
  expect(stored.every((row) => !row.statement_enc.includes('direct explanation'))).toBe(true);
  recordTurn(db, { agent: 'commander', role: 'owner', text: 'Check the host.', detail: 'typed' });
  recordTurn(db, { agent: 'commander', role: 'agent', text: 'English spans were spoken.', detail: 'reply' });
  expect(recentTurns(db).map((turn) => turn.role)).toEqual(['owner', 'agent']);
});

it('records project evidence without inventing completion', () => {
  const db = new Database(':memory:');
  const root = mkdtempSync(path.join(tmpdir(), 'indus-root-'));
  const rows = refreshKnowledge(db, root);
  expect(rows.find((row) => row.id === 'indus-ops')?.status).toBe('not-verified');
  expect(rows.find((row) => row.id === 'indus-ai-os')?.evidence).toContain('not invented');
  const real = refreshKnowledge(db, path.resolve(process.cwd(), '..'));
  expect(real.find((row) => row.id === 'indus-ops')?.status).toBe('checkout-present');
  const ai = readKnowledge(db).find((row) => (row as { id: string }).id === 'indus-ai-os') as { status: string; evidence: string };
  expect(ai.status).toBe('not-verified');
  expect(ai.evidence).toContain('not invented');
});

it('prepares outreach only with consent and refuses impersonation', () => {
  expect(prepareOutreach({ workspace: 'carrier-directory', leadId: 'c1', channel: 'email', consent: false, suppressed: false, accountId: 'mailforge' }).ok).toBe(false);
  expect(prepareOutreach({ workspace: 'carrier-directory', leadId: 'c1', channel: 'call', consent: true, suppressed: true, accountId: 'voxyrn' }).ok).toBe(false);
  const prepared = prepareOutreach({ workspace: 'carrier-directory', leadId: 'c1', channel: 'email', consent: true, suppressed: false, accountId: 'mailforge' });
  expect(prepared.ok).toBe(true);
  if (prepared.ok) expect(prepared.sent).toBe(false);
  expect(registerSocialAccount({ platform: 'github', handle: 'mafzalkalwardev', responsibility: 'engineering', impersonation: true }).ok).toBe(false);
});
