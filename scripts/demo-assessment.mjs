// A real local fleet subset, synthetic business data, no live adapter credentials.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

const home = await mkdtemp(path.join(tmpdir(), 'indus-assessment-'));
const secret = () => randomBytes(32).toString('hex');
const processes = [];
const agents = ['commander', 'monitor', 'invoice', 'crm', 'analytics', 'devops', 'leads'];
const urls = {},
  keys = {};
const shared = {
  PATH: process.env.PATH,
  HOME: home,
  HOST: '127.0.0.1',
  INDUS_BOT_TOKEN: secret(),
  INDUS_SSO_SECRET: secret(),
  INDUS_LLM_PROVIDER: 'mock',
  INDUS_HOLD_JOBS: '1',
  INDUS_SHARED_DIR: path.join(home, 'shared'),
  INDUS_SYNTHETIC_DATA: '1',
};
const hub = { INDUS_SETUP_TOKEN: secret(), INDUS_ASSESSMENT_DIR: home };
const scope = { monitor: 'agency', invoice: 'transports', crm: 'agency', analytics: 'carrier-directory' };
async function start(id, extra) {
  const name = id === 'hub' ? 'indus-ops' : 'indus-' + id + '-bot';
  const proc = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: new URL('../' + name + '/', import.meta.url),
    stdio: 'ignore',
    env: { ...shared, ...extra, PORT: new URL(urls[id]).port, DATA_DIR: path.join(home, id) },
  });
  processes.push(proc);
  for (let i = 0; i < 200; i++) {
    if (proc.exitCode !== null) throw Error(id + ' startup failed');
    const response = await fetch(urls[id] + '/healthz').catch(() => null);
    if (response?.ok && (await response.json()).service === (id === 'hub' ? 'indus-ops' : id)) return;
    await sleep(100);
  }
  throw Error('Health timeout for ' + id);
}
try {
  for (const id of ['hub', ...agents]) {
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    urls[id] = 'http://127.0.0.1:' + probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    if (id === 'hub') continue;
    keys[id] = secret();
    const prefix = 'INDUS_READ_' + id.toUpperCase();
    hub[prefix + '_URL'] = urls[id];
    hub[prefix + '_KEY'] = keys[id];
    if (scope[id]) hub[prefix + '_WORKSPACE'] = scope[id];
    await mkdir(path.join(home, id));
  }
  const sql = {
    monitor: "CREATE TABLE checks(ok,checked_at); INSERT INTO checks VALUES(0,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
    invoice:
      "CREATE TABLE docs(id INTEGER PRIMARY KEY, kind,number,client,total,status,created_at); INSERT INTO docs(kind,status) VALUES('invoice','unpaid'),('quote','unpaid')",
    crm: 'CREATE TABLE clients(id INTEGER PRIMARY KEY,email,name,stage,note,touched_at); INSERT INTO clients(id) VALUES(1)',
  };
  for (const [id, statement] of Object.entries(sql)) {
    const db = new Database(path.join(home, id, id + '.sqlite'));
    db.exec(statement);
    db.close();
  }
  for (const [workspace, name, value] of [
    ['carrier-directory', 'invalid-carriers', 3],
    ['agency', 'project-blockers', 0],
    ['personal', 'goals', 2],
  ]) {
    await writeFile(
      path.join(home, workspace + '.' + name + '.json'),
      JSON.stringify({ workspace, name, value, observed: Date.now(), source: 'synthetic' }),
    );
  }
  await start('hub', hub);
  for (const id of agents)
    await start(id, {
      HUB_URL: urls.hub,
      INDUS_ASSESSMENT_KEY: keys[id],
      ...(scope[id] ? { INDUS_ASSESSMENT_WORKSPACE: scope[id] } : {}),
    });
  const call = (route, body, headers = {}) =>
    fetch(urls.hub + '/api/' + route, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
  const setup = await call('setup', { username: 'fixture', password: secret(), token: hub.INDUS_SETUP_TOKEN });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const auth = { cookie, 'x-csrf-token': (await setup.json()).csrf };
  const route = 'v2/assessments';
  assert.equal((await call(route)).status, 401);
  const { objective } = await (await call(route, undefined, auth)).json();
  const arm = await fetch(urls.hub + '/api/v2/workspaces/agency/schedules/briefing', {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, approve: true }),
  });
  assert.equal(arm.status, 403);
  assert.equal((await call('v2/proposals/invalid/prepare', {}, auth)).status, 403);
  assert.equal((await call('v2/proposals/invalid/prepare', { approve: true }, auth)).status, 404);
  const body = { requestId: 'synthetic-morning', goal: objective };
  assert.equal((await call(route, body, { cookie })).status, 403);
  const response = await call(route, body, auth);
  assert.equal(response.status, 202);
  const { id } = await response.json();
  assert.equal((await (await call(route, body, auth)).json()).id, id);
  let report;
  for (let i = 0; i < 150; i++) {
    report = await (await call(route + '/' + id, undefined, auth)).json();
    if (report.state === 'reported') break;
    await sleep(100);
  }
  assert.equal(report.state, 'reported');
  assert.equal(report.summary.observed, report.summary.synthetic);
  assert.ok(report.summary.synthetic >= 6);
  assert.ok(report.plan.every((item) => item.source === 'synthetic'));
  assert.equal(report.summary.verifiedBusinessOutcomes, null);
  assert.equal(report.summary.coverage, 'partial');
  assert.equal(report.tasks.find((t) => t.workspace === 'transports' && t.tool === 'open-invoices').value, 1);
  assert.ok(report.events.some((event) => event.kind === 'sites.down'));
  assert.ok(report.plan.some((p) => p.workspace === 'carrier-directory' && p.count === 3));
  assert.equal(report.plan[0].priority, 5);
  const envelope = await (await call(route + '/' + id + '/summary?workspace=agency', undefined, auth)).json();
  assert.equal(envelope.payload.workspace, 'agency');
  assert.ok(envelope.signature);
  const task = report.tasks[0];
  assert.equal((await call(route + '/' + id + '/replay', { task: task.id }, auth)).status, 403);
  console.log(objective);
  console.log('SYNTHETIC ONLY. Real Commander, signed local observations and file fixtures.');
  console.log(report.summary);
  for (const row of report.plan)
    console.log('P' + row.priority, row.workspace, row.action, row.count, 'evidence', row.evidence);
  for (const workspace of Object.keys(Object.groupBy(report.tasks, (t) => t.workspace))) {
    console.log(
      workspace,
      'unavailable:',
      report.missing
        .filter((t) => t.workspace === workspace)
        .map((t) => t.tool)
        .join(', '),
    );
  }
} finally {
  await Promise.all(
    processes.map(async (proc) => {
      if (proc.exitCode !== null || proc.signalCode) return;
      const exit = once(proc, 'exit');
      proc.kill();
      await exit;
    }),
  );
  await rm(home, { recursive: true, force: true });
}
