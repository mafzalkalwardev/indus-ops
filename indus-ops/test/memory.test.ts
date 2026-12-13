import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { purgeExpired, recall, remember } from '../src/memory';

const now = new Date('2026-12-11T15:00:00.000Z');

it('isolates project notes and owner-only decisions', () => {
  const db = new Database(':memory:');
  expect(remember(db, { botId: 'seo', kind: 'observation', title: 'Price', body: 'Competitor price changed.', project: 'mailforge' }, 'leads', now).ok).toBe(false);
  const saved = remember(db, { botId: 'leads', kind: 'observation', title: 'Price', body: 'Competitor price changed.', project: 'mailforge', source: 'leads' }, 'leads', now);
  expect(saved.ok).toBe(true);
  remember(db, { botId: 'commander', kind: 'decision', title: 'Keep drafts', body: 'Do not send the Friday quote.', project: 'agency', sensitivity: 'owner', source: 'owner' }, 'commander', now);
  expect(recall(db, { q: 'price', reader: 'seo' }, now)).toHaveLength(0);
  expect(recall(db, { q: 'price', reader: 'leads', project: 'mailforge' }, now)).toHaveLength(1);
  expect(recall(db, { q: 'quote', reader: 'leads' }, now)).toHaveLength(0);
  expect(recall(db, { q: 'quote', reader: 'commander' }, now)[0].source).toBe('owner');
});

it('drops expired observations', () => {
  const db = new Database(':memory:');
  remember(db, { kind: 'observation', title: 'Old', body: 'Disk was high last quarter.', project: 'agency' }, 'monitor', now);
  db.prepare(`UPDATE memories SET expires_at = ?`).run('2026-01-01T00:00:00.000Z');
  expect(purgeExpired(db, now)).toBe(1);
  expect(recall(db, { reader: 'monitor' }, now)).toHaveLength(0);
});
