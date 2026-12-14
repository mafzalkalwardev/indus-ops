import { expect, it } from 'vitest';
import { once } from 'node:events';
import Database from 'better-sqlite3';
import express from 'express';
import { assessmentTools, assessmentMac, consumeAssessmentNonce } from '@indus/bot-core';
import { serveAssessment } from '../../indus-bot-core/src/assessment';
import { configuredReaders, specialistReader } from '../src/readers';
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

it('authenticates loopback projections, excludes quotes and binds the database to one workspace', async () => {
  const db = new Database(':memory:');
  db.exec(
    "CREATE TABLE docs(kind,status); INSERT INTO docs VALUES ('invoice','paid'),('quote','unpaid'),('invoice','unpaid')",
  );
  const app = express();
  app.use(express.json());
  const key = 'synthetic'.repeat(5);
  serveAssessment(app, db, 'invoice', { INDUS_ASSESSMENT_WORKSPACE: 'agency', INDUS_ASSESSMENT_KEY: key });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address() as { port: number };
    const url = 'http://127.0.0.1:' + address.port;
    const tool = assessmentTools.find((t) => t.name === 'open-invoices')!;
    const read = (scope: string, secret = key) => specialistReader(url, secret, scope, tool)(AbortSignal.timeout(2000));
    expect(await read('agency')).toMatchObject({ value: 1, source: 'sqlite' });
    const nonce = 'a'.repeat(32),
      at = Date.now();
    const mac = assessmentMac(key, 'request', 'agency', 'invoice', tool.name, at, nonce);
    const repeat = () =>
      fetch(url + '/api/internal/assessment', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: tool.name, at, nonce, mac }),
      });
    expect((await repeat()).status).toBe(200);
    expect((await repeat()).status).toBe(409);
    await expect(read('transports')).rejects.toThrow();
    await expect(read('agency', 'x'.repeat(40))).rejects.toThrow();
  } finally {
    server.close();
    db.close();
  }
});

it('rejects mismatched, stale and linked evidence', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tools-'));
  const db = new Database(':memory:');
  try {
    const readers = configuredReaders(db, { INDUS_ASSESSMENT_DIR: dir });
    const src = path.join(dir, 'agency.clients.json');
    const read = () => readers.get('agency:clients')!(AbortSignal.timeout(2000));
    expect(await read()).toBeNull();
    const sample = { workspace: 'agency', name: 'clients', value: 42, observed: Date.now(), source: 'synthetic' };
    writeFileSync(src, JSON.stringify(sample));
    expect(await read()).toMatchObject({ value: 42, source: 'synthetic' });
    symlinkSync(src, path.join(dir, 'transports.clients.json'));
    await expect(readers.get('transports:clients')!(AbortSignal.timeout(2000))).rejects.toThrow();
    for (const bad of [{ workspace: 'transports' }, { observed: 1 }, { value: -1 }]) {
      writeFileSync(src, JSON.stringify({ ...sample, ...bad }));
      await expect(read()).rejects.toThrow();
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('covers positive clock skew, refuses expired messages and bounds nonce retention', () => {
  const db = new Database(':memory:');
  const nonce = '0'.repeat(32);
  expect(consumeAssessmentNonce(db, nonce, 30000, 0)).toBe(true);
  expect(consumeAssessmentNonce(db, nonce, 30000, 60000)).toBe(false);
  expect(consumeAssessmentNonce(db, nonce, 30000, 60001)).toBe(false);
  expect(consumeAssessmentNonce(db, '1'.repeat(32), 60001, 60001)).toBe(true);
  expect(db.prepare('SELECT count(*) FROM assessment_nonces').pluck().get()).toBe(1);
});

it('binds opt-in GitHub and MailForge reads to fixed scopes, paths and GET only', async () => {
  const { businessReaders } = await import('../src/business-readers');
  const env = {
    INDUS_AGENCY_GITHUB_REPO: 'example/demo',
    INDUS_AGENCY_MAILFORGE_ORIGIN: 'http://127.0.0.1:5000',
    INDUS_AGENCY_MAILFORGE_READ_TOKEN: 'synthetic',
  };
  expect(businessReaders(env).size).toBe(0);
  const readers = businessReaders({ ...env, INDUS_ALLOW_BUSINESS_READS: '1' }, async (url, init) => {
    expect(init?.method).toBe('GET');
    expect(init?.redirect).toBe('error');
    if (url === 'https://api.github.com/repos/example/demo') {
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
      return Response.json({ full_name: 'example/demo', open_issues_count: 3 });
    }
    expect(url).toBe('http://127.0.0.1:5000/api/history/bulk-jobs');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer synthetic');
    return Response.json({ jobs: [{ _id: 'synthetic' }] });
  });
  const signal = AbortSignal.timeout(2000);
  expect(await readers.get('agency:github-open')!(signal)).toMatchObject({ value: 3 });
  expect(await readers.get('agency:mailforge')!(signal)).toMatchObject({ value: 1 });
  expect(readers.has('personal:mailforge')).toBe(false);
  await expect(readers.get('agency:mailforge')!(signal)).rejects.toThrow('rate limited');
});
