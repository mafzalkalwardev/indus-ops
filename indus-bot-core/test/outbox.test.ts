import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { deliverOutbox, saveOutbox } from '../src/outbox';

const now = new Date('2026-12-11T15:00:00.000Z');

it('sends a saved event once and retries a hub outage', async () => {
  const db = new Database(':memory:');
  const saved = saveOutbox(db, 'inquiries', 'inquiry.received', { count: 1, extra: true }, now);
  expect(saved.status).toBe('pending');
  expect(saveOutbox(db, 'inquiries', 'inquiry.received', { count: 1 }, now).status).toBe('duplicate');
  const refused = saveOutbox(db, 'leads', 'disk.high', { disk: 95 }, now);
  expect(refused.status).toBe('rejected');
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    if (calls === 1) throw new Error('hub down');
    return new Response(JSON.stringify({ ok: true }), { status: 201 });
  };
  const first = await deliverOutbox(db, { HUB_URL: 'http://127.0.0.1:41731', INDUS_BOT_TOKEN: 'token' }, 'inquiries', fetchImpl, now);
  expect(first.failed).toBe(1);
  const second = await deliverOutbox(db, { HUB_URL: 'http://127.0.0.1:41731', INDUS_BOT_TOKEN: 'token' }, 'inquiries', fetchImpl, now);
  expect(second.sent).toBe(0);
  const third = await deliverOutbox(db, { HUB_URL: 'http://127.0.0.1:41731', INDUS_BOT_TOKEN: 'token' }, 'inquiries', fetchImpl, new Date(now.getTime() + 30_000));
  expect(third.sent).toBe(1);
  expect((db.prepare(`SELECT status FROM event_outbox WHERE name = 'inquiry.received'`).get() as { status: string }).status).toBe('sent');
});
