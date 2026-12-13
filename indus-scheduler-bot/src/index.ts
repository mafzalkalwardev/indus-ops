import { commandNav, commandStyles } from '../../indus-bot-core/src/identity';
import path from 'node:path';
import { createBotService, type BotDeps } from '@indus/bot-core';
import { backoffMs, canStart, dueJobs, followingRun, reconcile, type SchedJob } from './engine';
import { cancelOnceJob, insertOnceJob, reportJobResult, taskPayload } from './once';

type BotTarget = { botId: string; baseUrl: string };

const svc = createBotService({
  id: 'scheduler',
  name: 'Scheduler',
  description: 'The only clock. Cron, intervals, one-off jobs, retries, and a pause that stops every bot.',
  accent: '#d7c4a3',
  defaultPort: 41748,
  capabilities: ['schedule', 'pause'],
  defaultSettings: { maxRetries: 3 },
  fields: [{ key: 'maxRetries', label: 'Retries before the next cron slot', type: 'number' }],
  autoTask: 'tick',
  runTask: async (ctx) => {
    if (ctx.task === 'instruct') return { summary: 'The scheduler takes times, not prose. Add a job from the timeline.' };
    const ran = await tick(ctx.db, ctx.settings, process.env, ctx.log);
    return { summary: ran ? `Dispatched ${ran}.` : 'Nothing was due.' };
  },
  publicRoutes: (app, deps) => installInternal(app, deps),
  routes: (app, deps) => {
    app.get('/api/board', (_req, res) => res.json(board(deps)));
    app.post('/api/pause', (_req, res) => { setPaused(deps.db, true); res.json({ paused: true }); });
    app.post('/api/resume', (_req, res) => { setPaused(deps.db, false); res.json({ paused: false }); });
    app.post('/api/jobs/:id', (req, res) => {
      deps.db.prepare(`UPDATE sched_jobs SET cron = ?, cron_override = 1 WHERE id = ?`).run(String(req.body?.cron || ''), Number(req.params.id));
      res.json({ ok: true });
    });
  },
  page: () => page(),
});

ensureTables(svc.db);
const running = new Set<number>();

function ensureTables(db: BotDeps['db']) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sched_jobs (
      id INTEGER PRIMARY KEY,
      bot_id TEXT NOT NULL,
      key TEXT NOT NULL,
      task TEXT NOT NULL,
      cron TEXT,
      every_ms INTEGER,
      group_name TEXT NOT NULL,
      next_run TEXT,
      status TEXT NOT NULL,
      retries INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 3,
      kind TEXT NOT NULL,
      cron_override INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL DEFAULT '{}',
      last_error TEXT,
      UNIQUE (bot_id, key)
    );
    CREATE TABLE IF NOT EXISTS sched_bots (
      bot_id TEXT PRIMARY KEY,
      base_url TEXT NOT NULL,
      seen_at TEXT NOT NULL
    );
  `);
}

function rowToJob(row: Record<string, unknown>): SchedJob {
  return {
    id: Number(row.id),
    botId: String(row.bot_id),
    key: String(row.key),
    task: String(row.task),
    cron: row.cron ? String(row.cron) : null,
    everyMs: row.every_ms ? Number(row.every_ms) : null,
    groupName: String(row.group_name),
    nextRun: row.next_run ? String(row.next_run) : null,
    status: String(row.status),
    retries: Number(row.retries || 0),
    maxRetries: Number(row.max_retries || 3),
    kind: row.kind as SchedJob['kind'],
    cronOverride: Number(row.cron_override) === 1,
    payload: JSON.parse(String(row.payload_json || '{}')),
  };
}

function listJobs(db: BotDeps['db']): SchedJob[] {
  return (db.prepare(`SELECT * FROM sched_jobs`).all() as Record<string, unknown>[]).map(rowToJob);
}

function paused(db: BotDeps['db']): boolean {
  const row = db.prepare(`SELECT value_json FROM kv WHERE key = 'paused'`).get() as { value_json: string } | undefined;
  return row ? JSON.parse(row.value_json) === true : false;
}

function setPaused(db: BotDeps['db'], value: boolean) {
  db.prepare(`INSERT INTO kv (key, value_json) VALUES ('paused', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`).run(JSON.stringify(value));
}

function board(deps: BotDeps) {
  const jobs = listJobs(deps.db).map((job) => ({
    ...job,
    when: job.nextRun,
  }));
  return { paused: paused(deps.db), running: running.size, jobs };
}

async function tick(db: BotDeps['db'], settings: Record<string, unknown>, env: NodeJS.ProcessEnv, log: (level: 'info' | 'warn' | 'error', message: string) => void) {
  if (env.INDUS_HOLD_JOBS === '1') return '';
  const now = new Date();
  const jobs = dueJobs(listJobs(db), now);
  const live = listJobs(db).filter((job) => running.has(job.id)).map((job) => ({ botId: job.botId, groupName: job.groupName }));
  const hold = paused(db);
  let dispatched = 0;
  for (const job of jobs) {
    if (!canStart(job, live, hold)) continue;
    const target = db.prepare(`SELECT base_url FROM sched_bots WHERE bot_id = ?`).get(job.botId) as { base_url: string } | undefined;
    if (!target) {
      log('warn', `No address for ${job.botId}.`);
      continue;
    }
    running.add(job.id);
    live.push({ botId: job.botId, groupName: job.groupName });
    db.prepare(`UPDATE sched_jobs SET status = 'running' WHERE id = ?`).run(job.id);
    dispatched += 1;
    void runJob(db, job, target.base_url, env, Number(settings.maxRetries || 3), log);
  }
  return dispatched ? `${dispatched} job${dispatched === 1 ? '' : 's'}` : '';
}

async function runJob(db: BotDeps['db'], job: SchedJob, baseUrl: string, env: NodeJS.ProcessEnv, maxRetries: number, log: (level: 'info' | 'warn' | 'error', message: string) => void) {
  const token = env.INDUS_BOT_TOKEN || 'dev-bot-token';
  try {
    const response = await fetch(new URL('/api/internal/tasks', baseUrl), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ task: job.task, payload: taskPayload(job.payload), dryRun: false }),
      signal: AbortSignal.timeout(Number(env.LLM_TIMEOUT_MS || 240_000) + 20_000),
    });
    const body = await response.json().catch(() => ({})) as { error?: string; summary?: string };
    if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
    const next = followingRun(job, new Date());
    db.prepare(`UPDATE sched_jobs SET status = ?, retries = 0, next_run = ?, last_error = NULL WHERE id = ?`)
      .run(job.kind === 'once' ? 'done' : 'scheduled', next, job.id);
    log('info', `${job.botId} ${job.task} finished. ${body.summary || ''}`);
    await reportJobResult(env, job, 'done', '', 0, String(body.summary || '')).catch((reportError: unknown) => {
      log('warn', `Could not record ${job.botId} ${job.task} on the hub: ${reportError instanceof Error ? reportError.message : reportError}`);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const retries = job.retries + 1;
    const gaveUp = retries > maxRetries;
    if (gaveUp) {
      const next = followingRun(job, new Date());
      db.prepare(`UPDATE sched_jobs SET status = ?, retries = 0, next_run = ?, last_error = ? WHERE id = ?`)
        .run(job.kind === 'once' ? 'error' : 'scheduled', next, message, job.id);
      log('error', `${job.botId} ${job.task} gave up: ${message}`);
    } else {
      const next = new Date(Date.now() + backoffMs(retries - 1)).toISOString();
      db.prepare(`UPDATE sched_jobs SET status = 'scheduled', retries = ?, next_run = ?, last_error = ? WHERE id = ?`)
        .run(retries, next, message, job.id);
      log('warn', `${job.botId} ${job.task} retry ${retries}: ${message}`);
    }
    await reportJobResult(env, job, gaveUp ? 'error' : 'retry', message, retries).catch((reportError: unknown) => {
      log('warn', `Could not record ${job.botId} ${job.task} on the hub: ${reportError instanceof Error ? reportError.message : reportError}`);
    });
  } finally {
    running.delete(job.id);
  }
}

function installInternal(app: import('express').Express, deps: BotDeps) {
  const db = deps.db;
  const token = deps.env.INDUS_BOT_TOKEN || 'dev-bot-token';
  app.put('/api/internal/desired', (req, res, next) => guard(req, res, token, next), (req, res) => {
    const botId = String(req.body?.botId || '');
    const baseUrl = String(req.body?.baseUrl || '');
    if (!botId || !baseUrl) {
      res.status(400).json({ error: 'botId and baseUrl are required.' });
      return;
    }
    db.prepare(`INSERT INTO sched_bots (bot_id, base_url, seen_at) VALUES (?, ?, ?)
      ON CONFLICT(bot_id) DO UPDATE SET base_url = excluded.base_url, seen_at = excluded.seen_at`)
      .run(botId, baseUrl, new Date().toISOString());
    const existing = listJobs(db).filter((job) => job.botId === botId);
    const desired = Array.isArray(req.body?.jobs) ? req.body.jobs : [];
    const plan = reconcile(existing, desired, new Date());
    for (const key of plan.disableKeys) db.prepare(`UPDATE sched_jobs SET status = 'disabled' WHERE bot_id = ? AND key = ?`).run(botId, key);
    for (const job of plan.upserts) {
      db.prepare(`INSERT INTO sched_jobs (bot_id, key, task, cron, every_ms, group_name, next_run, status, kind, max_retries, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, '{}')
        ON CONFLICT(bot_id, key) DO UPDATE SET
          task = excluded.task,
          cron = CASE WHEN sched_jobs.cron_override = 1 THEN sched_jobs.cron ELSE excluded.cron END,
          every_ms = excluded.every_ms,
          group_name = excluded.group_name,
          status = CASE WHEN sched_jobs.status = 'disabled' THEN 'scheduled' ELSE sched_jobs.status END`)
        .run(botId, job.key, job.task, job.cron || null, job.everyMs || null, job.group || 'default', job.nextRun, job.everyMs ? 'interval' : 'cron', 3);
    }
    res.json({ ok: true });
  });

  app.post('/api/internal/jobs', (req, res, next) => guard(req, res, token, next), (req, res) => {
    const result = insertOnceJob(db, {
      botId: String(req.body?.botId || ''),
      task: String(req.body?.task || ''),
      group: String(req.body?.group || 'default'),
      runAt: String(req.body?.runAt || new Date().toISOString()),
      payload: req.body?.payload,
      idempotencyKey: req.body?.idempotencyKey,
    });
    res.status(result.status).json(result.body);
  });

  app.post('/api/internal/jobs/:id/cancel', (req, res, next) => guard(req, res, token, next), (req, res) => {
    res.json(cancelOnceJob(db, Number(req.params.id)));
  });

  app.get('/api/internal/state', (req, res, next) => guard(req, res, token, next), (_req, res) => {
    res.json({ paused: paused(db), jobs: listJobs(db) });
  });
  app.post('/api/internal/pause', (req, res, next) => guard(req, res, token, next), (_req, res) => {
    setPaused(db, true);
    res.json({ paused: true });
  });
  app.post('/api/internal/resume', (req, res, next) => guard(req, res, token, next), (_req, res) => {
    setPaused(db, false);
    res.json({ paused: false });
  });
}

function guard(req: { get(name: string): string | undefined }, res: { status(code: number): { json(body: unknown): void } }, token: string, next: () => void) {
  const header = req.get('authorization') || '';
  const got = header.toLowerCase().startsWith('bearer ') ? header.slice(7) : '';
  if (got !== token) {
    res.status(401).json({ error: 'Missing bot token.' });
    return;
  }
  next();
}

function page(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Scheduler · INDUS</title>
<style>
  :root { color-scheme: dark; --brass:#e0b15c; --ink:#f3ecdf; --muted:#b7ab9a; --line:#3a342c; --ok:#8fbf98; --bad:#e07a6a; }
  * { box-sizing:border-box; }
  body { margin:0; background:radial-gradient(900px 320px at 0 -10%, rgba(224,177,92,.2), transparent 55%), #14120f; color:var(--ink); font:15px/1.45 "Avenir Next", "Segoe UI", sans-serif; min-height:100vh; }
  header { position:relative; display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; padding:28px 22px 20px; border-bottom:1px solid var(--line); overflow:hidden; }
  header::after { content:""; position:absolute; left:0; bottom:0; width:100%; height:2px; background:linear-gradient(90deg, transparent, var(--brass), transparent) no-repeat; background-size:40% 100%; animation:sweep 2.4s linear infinite; }
  @keyframes sweep { from { background-position:-40% 0; } to { background-position:140% 0; } }
  body.paused header::after { animation:none; background:var(--brass); opacity:.5; background-size:100% 100%; }
  main { padding:18px 22px 48px; }
  .mark { letter-spacing:.16em; color:var(--brass); font-size:12px; margin:0; animation:fade .8s both; }
  h1 { font-family:Georgia, serif; font-weight:500; font-size:36px; margin:2px 0 0; letter-spacing:-.03em; animation:rise .7s both; }
  .row { display:flex; gap:12px; align-items:center; }
  .state { display:inline-flex; align-items:center; gap:8px; color:var(--muted); }
  .state i { width:9px; height:9px; border-radius:50%; background:var(--ok); animation:beat 1.6s infinite; }
  body.paused .state i { background:var(--brass); animation:none; }
  @keyframes beat { 0% { box-shadow:0 0 0 0 rgba(143,191,152,.7); } 100% { box-shadow:0 0 0 9px transparent; } }
  button { background:var(--brass); color:#221a0c; font:inherit; font-weight:600; border:0; border-radius:999px; padding:9px 18px; cursor:pointer; transition:transform .15s, filter .15s; }
  button:hover:not(:disabled) { filter:brightness(1.1); transform:translateY(-1px); }
  button:active:not(:disabled) { transform:scale(.97); }
  button:disabled { opacity:.6; cursor:progress; }
  button:focus-visible { outline:2px solid var(--brass); outline-offset:2px; }
  .lane { display:grid; gap:10px; }
  .job { display:grid; grid-template-columns:170px 1fr auto; gap:12px; align-items:center; padding:12px 14px; border:1px solid var(--line); border-radius:14px; background:rgba(29,26,22,.92); animation:rise .55s cubic-bezier(.2,.7,.2,1) both; animation-delay:calc(var(--i, 0) * 45ms); transition:border-color .25s, transform .25s; }
  .job:hover { border-color:var(--brass); transform:translateY(-2px); }
  .when { color:#d7c4a3; font-variant-numeric:tabular-nums; }
  .job small { display:block; color:var(--muted); }
  .chip { border:1px solid var(--line); border-radius:999px; padding:2px 10px; font-size:12px; }
  .chip.running { color:var(--brass); border-color:var(--brass); animation:pulse 1.4s infinite; }
  .chip.error { color:var(--bad); border-color:var(--bad); }
  @keyframes pulse { 50% { box-shadow:0 0 0 6px rgba(224,177,92,.12); } }
  @keyframes rise { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:none; } }
  @keyframes fade { from { opacity:0; } to { opacity:1; } }
  .empty { color:var(--muted); }
  @media (max-width:700px) { .job { grid-template-columns:1fr; } header, main { padding-left:14px; padding-right:14px; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation:none !important; transition:none !important; } }
${commandStyles}
</style></head>
<body>
  ${commandNav('scheduler')}
<header><div><p class="mark">INDUS · TIME</p><h1>Scheduler</h1></div>
<div class="row"><span class="state"><i></i><span id="state">Loading…</span></span><button id="pause" type="button">Pause all</button></div></header>
<main><div class="lane" id="lane"><p class="empty">Loading the board…</p></div></main>
<script>
  function headers(){const h={'content-type':'application/json'}; if(window.__INDUS_CSRF__) h['x-csrf-token']=window.__INDUS_CSRF__; return h;}
  function esc(v){return String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
  let last = '';
  async function load(){
    try {
      const res = await fetch('api/board', {headers: headers()});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      document.body.classList.toggle('paused', !!data.paused);
      document.getElementById('state').textContent = data.paused ? 'Paused. Nothing will start.' : 'Running.';
      document.getElementById('pause').textContent = data.paused ? 'Resume' : 'Pause all';
      document.getElementById('pause').dataset.paused = data.paused ? '1' : '0';
      const jobs = (data.jobs||[]).filter(j=>j.status!=='disabled').sort((a,b)=>String(a.nextRun||'~').localeCompare(String(b.nextRun||'~')));
      const html = jobs.map((j, i) => '<div class="job" style="--i:'+Math.min(i, 20)+'"><div class="when">'+esc(j.nextRun?new Date(j.nextRun).toLocaleString([], {weekday:'short', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'}):j.status)+'</div><div><b>'+esc(j.botId)+'</b> · '+esc(j.task)+'<small>'+esc(j.groupName)+' · '+esc(j.kind)+(j.cron?' · '+esc(j.cron):'')+'</small></div><span class="chip '+esc(j.status)+'">'+esc(j.status)+'</span></div>').join('') || '<p class="empty">No jobs registered yet. Bots check in every few seconds.</p>';
      if (html !== last) { document.getElementById('lane').innerHTML = html; last = html; }
    } catch (error) { document.getElementById('state').textContent = error.message; }
  }
  document.getElementById('pause').onclick = async (event) => {
    const button = event.target; button.disabled = true;
    const paused = button.dataset.paused === '1';
    try { const result = await fetch(paused ? 'api/resume' : 'api/pause', { method:'POST', headers: headers() }); if (!result.ok) throw new Error('Scheduler control unavailable'); await load(); } catch (error) { document.getElementById('state').textContent = error.message; } finally { button.disabled = false; }
  };
  load(); setInterval(() => { if (!document.hidden) load(); }, 4000);
</script>
</body></html>`;
}

setInterval(() => {
  void tick(svc.db, svc.readSettings(), process.env, () => undefined);
}, 5000).unref?.();

svc.start().catch((error) => {
  console.error(error);
  process.exit(1);
});
