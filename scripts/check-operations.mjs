// Real loopback HTTP and SQLite. Only this temporary hub is started.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const home = await mkdtemp(path.join(tmpdir(), 'ops-check-'));
const secret = () => randomBytes(32).toString('hex');
const env = {
  PATH: process.env.PATH, HOME: home, DATA_DIR: home, HOST: '127.0.0.1',
  INDUS_SETUP_TOKEN: secret(), INDUS_COMMANDER_TOKEN: secret(), INDUS_BOT_TOKEN: secret(),
  INDUS_SSO_SECRET: secret(), INDUS_LLM_PROVIDER: 'mock', INDUS_HOLD_JOBS: '1',
};
let child;
let base;
async function start() {
  const probe = createServer();
  probe.listen(0, env.HOST);
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  base = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: new URL('../indus-ops/', import.meta.url), env: { ...env, PORT: String(port) }, stdio: 'ignore',
  });
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw Error('Hub startup failed');
    if (await fetch(base + '/healthz').then(r => r.ok, () => false)) return;
    await sleep(100);
  }
  throw Error('Hub startup timeout');
}
async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
}
const request = (url, headers = {}, body) => fetch(base + '/api/' + url, {
  headers: { 'content-type': 'application/json', ...headers },
  method: body ? 'POST' : 'GET', body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
});
try {
  await start();
  assert.equal((await request('v1/operations')).status, 401);
  const attempts = await Promise.all(['fixture','other'].map(username =>
    request('setup', {}, { username, password: secret(), token: env.INDUS_SETUP_TOKEN })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200,409]);
  const setup = attempts.find(r => r.ok);
  assert.equal(setup.status, 200);
  const owner = { cookie: setup.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await setup.json();
  assert.equal((await request('logout', owner, {})).status, 403);
  assert.equal((await request('v1/operations', {cookie:'indus.sid=%'})).status, 401);
  assert.equal((await request('voice/live/lab.html', owner)).status, 404);
  assert.equal((await request('session', owner)).headers.get('cache-control'), 'no-store');
  const daily = base + '/api/v1/workspaces/agency/daily/briefing';
  const save = headers => fetch(daily, {
    method: 'PUT', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ time: '08:00', timeZone: 'America/New_York', priority: 5, notifyAfterFailures: 2, permission: 'preview' }),
  });
  assert.equal((await save(owner)).status, 403);
  assert.deepEqual(await (await save({ ...owner, 'x-csrf-token': csrf })).json(), { ok: true, active: false });
  const fleet = { authorization: 'Bearer ' + env.INDUS_BOT_TOKEN, 'x-indus-bot': 'monitor' };
  assert.equal((await request('v1/operations', fleet)).status, 401);
  assert.equal((await request('v1/operations?after=-1', owner)).status, 400);
  assert.equal((await request('internal/register', fleet, { id: 'monitor', baseUrl: 'https://invalid.example' })).status, 400);
  const objective = { title: 'private fixture title', actions: [{ botId: 'monitor', task: 'check', reason: 'internal only' }] };
  assert.equal((await request('internal/missions', fleet, objective)).status, 403);
  const commander = { authorization: 'Bearer ' + env.INDUS_COMMANDER_TOKEN, 'x-indus-bot': 'commander' };
  const created = await request('internal/missions', commander, objective);
  assert.equal(created.status, 201);
  const { workflowId } = await created.json();
  await stop();
  await start();
  assert.equal((await request('v1/missions/' + workflowId)).status, 401);
  const report = await (await request('v1/missions/' + workflowId, owner)).json();
  const readDaily = async workspace => (await (await request('v1/workspaces/' + workspace + '/daily', owner)).json()).plan;
  assert.equal((await readDaily('agency'))[0].timeZone, 'America/New_York');
  assert.ok((await readDaily('personal')).every(item => item.timeZone === 'Asia/Karachi' && !item.active));
  assert.equal(report.state, 'planned');
  assert.equal((await request('internal/commander/reports', fleet)).status, 403);
  const { reports } = await (await request('internal/commander/reports', commander)).json();
  assert.deepEqual(reports, [report]);
  assert.equal(report.verified, 0);
  const feed = await request('v1/operations', owner);
  assert.equal(feed.headers.get('cache-control'), 'no-store');
  const state = await feed.json();
  assert.equal(state.missions.length, 1);
  assert.equal(state.workspaces.length, 4);
  assert.equal(state.missions[0].id, workflowId);
  assert.doesNotMatch(JSON.stringify(state), /private fixture title|internal only/);
  const hits = [];
  const bot = httpServer((req,res) => {
    hits.push(req.url);
    res.writeHead(req.url === '/outside' ? 200 : 302, {location:'/outside'});
    res.end('{}');
  }).listen(0,env.HOST);
  await once(bot,'listening');
  try {
    const registration = {id:'monitor',name:'Monitor',description:'Redirect test',
      baseUrl:'http://127.0.0.1:' + bot.address().port};
    assert.equal((await request('internal/register',fleet,registration)).status,200);
    assert.equal((await request('overview',owner)).status,200);
    assert.ok(hits.includes('/api/internal/state'));
    assert.ok(!hits.includes('/outside'));
  } finally { bot.close(); }
  assert.equal((await request('logout', {...owner,'x-csrf-token':csrf}, {})).status, 200);
  assert.equal((await request('v1/operations', owner)).status, 401);
  console.log('Owner authentication, role checks, redaction and real hub restart passed.');
} finally {
  await stop();
  await rm(home, { recursive: true, force: true });
}
