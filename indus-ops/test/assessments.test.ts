import Database from 'better-sqlite3';
import { expect, it, vi } from 'vitest';
import { catalogFor, type Reading } from '@indus/bot-core';
import { Assessments } from '../src/assessments';
import { saveTasks, setOpsFlag } from '../src/orchestration';
import type { Readers } from '../src/readers';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';

const sample = (value = 1): Reading => ({ value, observed: Date.now(), source: 'synthetic' });
function setup(readers: Readers) {
  const db = new Database(':memory:');
  const engine = new Assessments(db, readers);
  for (const agent of ['invoice', 'monitor', 'crm', 'leads', 'devops', 'analytics'])
    saveTasks(db, agent, catalogFor(agent));
  return { db, engine };
}

it('decomposes across registered tools, honors priority and caps concurrency', async () => {
  let running = 0,
    peak = 0;
  const order: string[] = [];
  const readers: Readers = new Map();
  for (const name of ['open-invoices', 'clients', 'leads', 'traffic']) {
    readers.set('agency:' + name, async () => {
      order.push(name);
      peak = Math.max(++running, peak);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running--;
      return sample();
    });
  }
  const { engine } = setup(readers);
  const low = engine.create('low', ['agency'], 1, 'low', ['clients']);
  const high = engine.create('high', ['agency'], 5, 'high', ['open-invoices', 'traffic', 'leads']);
  await Promise.all([engine.run(), engine.run()]);
  expect(peak).toBe(3);
  expect(order.at(-1)).toBe('clients');
  expect(engine.report(high)?.summary).toMatchObject({ observed: 3, synthetic: 3 });
  expect(engine.report(low)?.state).toBe('reported');
  expect(engine.workforce()).toHaveLength(19);
});

it('never crosses workspace boundaries or trusts unsupported capabilities', async () => {
  const read = vi.fn(async () => sample());
  const { engine } = setup(
    new Map([
      ['agency:clients', read],
      ['transports:security-alerts', read],
    ]),
  );
  const id = engine.create('same', ['transports']);
  expect(engine.create('same', ['agency'])).not.toBe(id);
  expect(engine.report(id)?.summary.coverage).toBe('unavailable');
  expect(read).not.toHaveBeenCalled();
  expect(() => engine.create('x', ['other'])).toThrow();
  expect(() => engine.receive('crm', 'sites.down', 'agency', 'e1')).toThrow();
  expect(() => engine.receive('monitor', 'sites.down', 'personal', 'e1')).toThrow();
  expect(engine.tools('personal').some((t) => t.name === 'clients')).toBe(false);
});

it('correlates one-hop investigations and deduplicates incoming events', async () => {
  const read = vi.fn(async () => sample());
  const { engine } = setup(
    new Map([
      ['agency:site-failures', read],
      ['agency:project-blockers', read],
    ]),
  );
  const id = engine.create('check', ['agency'], 3, 'site', ['site-failures']);
  await engine.run();
  const report = engine.report(id)!;
  expect(report.tasks[1].parent).toBe(report.tasks[0].id);
  expect(report.events).toContainEqual(expect.objectContaining({ kind: 'sites.down', correlationId: id }));
  expect(report.plan[0].priority).toBe(5);
  const event = engine.receive('monitor', 'sites.down', 'agency', 'e1');
  expect(engine.receive('monitor', 'sites.down', 'agency', 'e1')).toBe(event);
  await engine.run();
  expect(read).toHaveBeenCalledTimes(3);
});

it('preserves queued work across emergency stop and fences late cancellation', async () => {
  let release!: (reading: Reading) => void;
  const { engine, db } = setup(
    new Map([
      [
        'agency:clients',
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      ],
    ]),
  );
  const id = engine.create('pause', ['agency'], 3, 'review', ['clients']);
  setOpsFlag(db, 'emergency', '1');
  await engine.run();
  expect(engine.report(id)?.tasks[0].attempts).toBe(0);
  expect(() => engine.create('blocked', ['agency'])).toThrow();
  setOpsFlag(db, 'emergency', '0');
  const pending = engine.run();
  expect(engine.cancel(id)).toBe(true);
  release(sample());
  await pending;
  expect(engine.report(id)?.tasks[0]).toMatchObject({ status: 'cancelled', value: null });
});

it('recovers expired leases from disk after restart without duplicate completion', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'phase2-'));
  const file = path.join(dir, 'hub.sqlite');
  const readers: Readers = new Map([['agency:clients', async () => sample()]]);
  let db = new Database(file);
  try {
    saveTasks(db, 'crm', catalogFor('crm'));
    const id = new Assessments(db, readers).create('restart', ['agency'], 3, 'review', ['clients']);
    db.exec("UPDATE assessment_tasks SET status='running', attempts=1, ticket='stale', lease=0");
    db.close();
    db = new Database(file);
    const resumed = new Assessments(db, readers);
    await resumed.run();
    db.exec('UPDATE assessment_tasks SET due=0');
    await resumed.run();
    expect(resumed.report(id)?.tasks[0]).toMatchObject({ status: 'observed', attempts: 2 });
    expect(resumed.report(id)?.events.filter((e: any) => e.kind === 'observed')).toHaveLength(1);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('bounds retries and replay, redacts failures and proposes review', async () => {
  const readers: Readers = new Map([
    [
      'agency:clients',
      async () => {
        throw Error('private provider detail');
      },
    ],
  ]);
  const { engine, db } = setup(readers);
  const id = engine.create('failed', ['agency'], 3, 'test', ['clients']);
  for (let i = 0; i < 3; i++) {
    db.exec('UPDATE assessment_tasks SET due=0');
    await engine.run();
  }
  const report = engine.report(id)!;
  expect(report.tasks[0]).toMatchObject({ attempts: 3, status: 'dead' });
  expect(JSON.stringify(report)).not.toContain('private provider');
  expect(engine.proposals()[0].status).toBe('owner-review');
  expect(engine.replay(id, report.tasks[0].id)).toBe(true);
  expect(engine.replay(id, report.tasks[0].id)).toBe(false);
  readers.set('agency:clients', async () => sample(0));
  await engine.run();
  expect(engine.report(id)?.tasks[0]).toMatchObject({ value: 0, status: 'observed', generation: 1 });
});

it('times out a stuck reader and does not classify it as verified', async () => {
  vi.useFakeTimers();
  try {
    const { engine } = setup(new Map([['agency:clients', () => new Promise(() => {})]]));
    const id = engine.create('stuck', ['agency'], 3, 'test', ['clients']);
    const pending = engine.run();
    await vi.advanceTimersByTimeAsync(4100);
    await pending;
    expect(engine.report(id)?.summary.observed).toBe(0);
    expect(engine.workforce().find((a) => a.agent === 'crm')?.failures).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it('consumes durable accepted events once and keeps the cursor behind the stop gate', async () => {
  const { subscribe } = await import('../src/assessment-events');
  const { engine, db } = setup(new Map([['agency:project-blockers', async () => sample(0)]]));
  const consume = subscribe(db, engine, 'agency');
  const insert = db.prepare("INSERT INTO events VALUES(?, 'sites.down','monitor','{}',?,'','2026-01-01')");
  insert.run('a', 'dry-run');
  insert.run('b', 'accepted');
  setOpsFlag(db, 'emergency', '1');
  consume();
  expect(engine.history()).toHaveLength(0);
  setOpsFlag(db, 'emergency', '0');
  consume();
  subscribe(db, engine, 'agency')();
  await engine.run();
  expect(engine.history()).toHaveLength(1);
  expect(engine.history()[0]).toMatchObject({ intent: 'sites.down', state: 'reported' });
});

it('authenticates summary scope and signature, omitting raw measurements', async () => {
  const { signedSummary, verifySummary } = await import('../src/assessment-summary');
  const { engine } = setup(new Map([['agency:clients', async () => sample(42)]]));
  const id = engine.create('signed', ['agency'], 3, 'test', ['clients']);
  await engine.run();
  const key = Buffer.alloc(32, 1);
  const envelope = signedSummary(engine, key, id, 'agency')!;
  expect(verifySummary(envelope, key, id, 'agency')).toBe(true);
  expect(verifySummary(envelope, key, id, 'personal')).toBe(false);
  expect(signedSummary(engine, key, id, 'personal')).toBeNull();
  envelope.payload.agents[0].sqlite++;
  expect(verifySummary(envelope, key, id, 'agency')).toBe(false);
});

it('deduplicates weekly and daily work by workspace local date', async () => {
  const { scheduleTick } = await import('../src/assessment-routes');
  const { db, engine } = setup(new Map());
  db.exec(
    'CREATE TABLE daily_preferences(workspace, template, preferences); CREATE TABLE assessment_schedules(workspace,template)',
  );
  db.exec("INSERT INTO assessment_schedules VALUES ('agency','weekly'),('agency','evening')");
  db.prepare('INSERT INTO daily_preferences VALUES (?,?,?)').run(
    'agency',
    'evening',
    JSON.stringify({
      permission: 'preview',
      time: '00:30',
      timeZone: 'Asia/Karachi',
      priority: 4,
      notifyAfterFailures: 2,
    }),
  );
  const now = new Date('2026-12-12T19:30:00Z');
  scheduleTick(db, engine, now);
  scheduleTick(db, engine, now);
  expect(engine.history()).toHaveLength(2);
  scheduleTick(db, engine, new Date('2026-12-13T19:30:00Z'));
  expect(engine.history()).toHaveLength(3);
});

it('generates review artifacts only for a supported tool, without including incident data', async () => {
  const { prepareReview, proposeImprovement } = await import('../src/improvement');
  const proposal = proposeImprovement('transports', 'clients', 4);
  const artifacts = prepareReview(proposal);
  expect(artifacts.published).toBe(false);
  expect(artifacts.regression.path).toBe('indus-ops/test/review-clients.check.ts');
  expect(JSON.stringify(artifacts)).not.toContain('transports');
  expect(() => proposeImprovement('transports', '../file', 3)).toThrow();
});
