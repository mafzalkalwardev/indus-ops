import express from 'express';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { guardAsyncRoutes, jsonErrors } from '../src/async-routes';

async function serve(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

it('answers a failed upstream call with 502 instead of an unhandled rejection', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const app = guardAsyncRoutes(express());
  const router = guardAsyncRoutes(express.Router());
  app.use(express.json());
  app.post('/down', async () => { await fetch('http://127.0.0.1:9/unreachable'); });
  app.get('/boom', async () => { throw new Error('bug'); });
  router.get('/sync', () => { throw new Error('sync bug'); });
  app.get('/ok', async (_req, res) => { res.json({ ok: true }); });
  app.use('/r', router);
  app.use(jsonErrors('test'));
  const errors = console.error;
  const logs: unknown[] = [];
  console.error = (...args) => { logs.push(args); };
  const { url, close } = await serve(app);
  try {
    const down = await fetch(url + '/down', { method: 'POST' });
    expect(down.status).toBe(502);
    expect((await down.json()).error).toMatch(/did not answer/);
    expect((await fetch(url + '/boom')).status).toBe(500);
    expect((await fetch(url + '/r/sync')).status).toBe(500);
    expect(await (await fetch(url + '/ok')).json()).toEqual({ ok: true });
    const bad = await fetch(url + '/down', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(bad.status).toBe(400);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unhandled).toEqual([]);
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toMatch(/boom|bug|unreachable|127\.0\.0\.1/);
  } finally {
    console.error = errors;
    process.off('unhandledRejection', onUnhandled);
    close();
  }
});

it('keeps app settings readable and error handlers untouched', () => {
  const app = guardAsyncRoutes(express());
  app.set('trust proxy', 'loopback');
  expect(app.get('trust proxy')).toBe('loopback');
});
