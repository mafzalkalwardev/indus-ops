import { expect, it } from 'vitest';
import { once } from 'node:events';
import Database from 'better-sqlite3';
import express from 'express';
import { assessmentTools } from '@indus/bot-core';
import { serveAssessment } from '../../indus-bot-core/src/assessment';
import { configuredReaders, specialistReader } from '../src/readers';
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

it('authenticates loopback projections, excludes quotes and binds the database to one workspace', async () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE docs(kind,status); INSERT INTO docs VALUES ('invoice','paid'),('quote','unpaid'),('invoice','unpaid')");
  const app = express();
  app.use(express.json());
  const key = 'synthetic'.repeat(5);
  serveAssessment(app, db, 'invoice', { INDUS_ASSESSMENT_WORKSPACE: 'agency', INDUS_ASSESSMENT_KEY: key });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address() as { port: number };
    const url = 'http://127.0.0.1:' + address.port;
    const tool = assessmentTools.find(t => t.name === 'open-invoices')!;
    const read = (scope: string, secret = key) => specialistReader(url, secret, scope, tool)(AbortSignal.timeout(2000));
    expect(await read('agency')).toMatchObject({ value: 1, source: 'sqlite' });
    await expect(read('transports')).rejects.toThrow();
    await expect(read('agency', 'x'.repeat(40))).rejects.toThrow();
  } finally { server.close(); db.close(); }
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
  } finally { db.close(); rmSync(dir, {recursive:true, force:true}); }
});
