import { registerFleetConversations } from './fleet-conversations';
import { registerAssessments } from './assessment-routes';
import { registerDaily } from './daily';
import { missionReport, registerOperations } from './operations';
import { registerAdaptive } from './adaptive';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import Database from 'better-sqlite3';
import {
  bearer,
  FLEET_CATALOG,
  guardAsyncRoutes,
  jsonErrors,
  createVoiceService,
  defaultVoicePaths,
  ensureRoleToken,
  hashPassword,
  loadKey,
  loopbackHost,
  safeEqual,
  signSso,
  verifyPassword,
} from '@indus/bot-core';
import { inferenceStatus, readHardware } from '@indus/bot-core';
import { hostSample } from './host';
import { recall, recentInference, recordInference, remember } from './memory';
import { cancelWorkflow, createMission, dispatchReady, requestAssist } from './missions';
import { acceptEvent, opsFlag, reclaimDispatches, recordDispatchResult, recoverOrchestration, recentTrace, saveTasks, setOpsFlag, type JobPoster } from './orchestration';
import { fleetIdentity } from './fleet-auth';
import { escapeHtml, forwardHeaders, isBotId, publicTarget } from './proxy-policy';
import { hubPage } from './page';
import { createLiveRuntime, registerLive } from './live';
import { registerVoiceRoutes } from './voice-routes';
import { engineKey, intelligenceRoot, registerIntelligence } from './intelligence-routes';

const env = process.env;
const dataDir = path.resolve(env.DATA_DIR || path.join(process.cwd(), 'data'));
mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'hub.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, csrf TEXT NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS registry (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, base_url TEXT NOT NULL,
    version TEXT, capabilities TEXT, accent TEXT, seen_at TEXT NOT NULL
  );
`);

const ownerKey = loadKey(env.INDUS_OWNER_KEY, dataDir);
const speech = env.INDUS_LIVE_VOICE === '1' ? createLiveRuntime() : undefined;
const voice = createVoiceService({ paths: defaultVoicePaths(env), maxConcurrent: 1, maxQueue: 8,
  managed: Boolean(speech), synth:speech?.synth });
const token = env.INDUS_BOT_TOKEN || 'dev-bot-token';
const ssoSecret = env.INDUS_SSO_SECRET || 'dev-sso-secret';
const host = loopbackHost(env.HOST);
const port = Number(env.PORT || 41731);
const attempts = new Map<string, number[]>();

function cookie(req: express.Request): string {
  const raw = req.headers.cookie || '';
  const hit = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith('indus.sid='));
  return hit?.match(/^indus\.sid=([a-f0-9]{48})$/)?.[1] || '';
}

function sessionOf(req: express.Request) {
  const id = cookie(req);
  if (!id) return null;
  const row = db.prepare(`SELECT id, user_id, csrf, expires_at FROM sessions WHERE id = ?`).get(id) as
    | { id: string; user_id: number; csrf: string; expires_at: number }
    | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  const user = db.prepare(`SELECT id, username FROM users WHERE id = ?`).get(row.user_id) as { id: number; username: string } | undefined;
  return user ? { ...user, csrf: row.csrf, sid: row.id } : null;
}

function setCookie(res: express.Response, sid: string) {
  const secure = env.COOKIE_SECURE === '1' ? '; Secure' : '';
  res.setHeader('set-cookie', `indus.sid=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`);
}

function allowLogin(ip: string): boolean {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter((stamp) => now - stamp < 15 * 60_000);
  if (recent.length >= 8) return false;
  recent.push(now);
  attempts.set(ip, recent);
  return true;
}

function bots() {
  return db.prepare(`SELECT * FROM registry ORDER BY id`).all() as {
    id: string; name: string; description: string; base_url: string; seen_at: string; accent: string;
  }[];
}

async function fleetState() {
  const rows = bots();
  const detailed = await Promise.all(rows.map(async (bot) => {
    const online = Date.now() - new Date(bot.seen_at).getTime() < 45_000;
    try {
      const response = await fetch(new URL('/api/internal/state', bot.base_url), { redirect: 'error',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return { ...bot, online, pendingApprovals: 0, lastSummary: null };
      const state = await response.json() as { pendingApprovals?: number; lastSummary?: string | null; status?: string };
      return { id: bot.id, name: bot.name, description: bot.description, accent: bot.accent, online: true, pendingApprovals: state.pendingApprovals || 0, lastSummary: state.lastSummary, status: state.status };
    } catch {
      return { id: bot.id, name: bot.name, description: bot.description, accent: bot.accent, online, pendingApprovals: 0, lastSummary: null, status: 'offline' };
    }
  }));
  return detailed;
}

function proxy(req: express.Request, res: express.Response, target: string, user?: { id: number; username: string }) {
  const url = new URL(target);
  const headers = forwardHeaders(req.headers, url.host);
  if (user) headers['x-indus-sso'] = signSso(ssoSecret, user, 90);
  const upstream = http.request(url, { method: req.method, headers }, (upstreamRes) => {
    const type = String(upstreamRes.headers['content-type'] || '');
    if (type.includes('text/html') && user) {
      const chunks: Buffer[] = [];
      upstreamRes.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      upstreamRes.on('end', () => {
        const session = sessionOf(req);
        let html = Buffer.concat(chunks).toString('utf8');
        if (session) html = html.replace('<head>', `<head><script>window.__INDUS_CSRF__=${JSON.stringify(session.csrf)};</script>`);
        res.status(upstreamRes.statusCode || 200);
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.send(html);
      });
      return;
    }
    const outHeaders = { ...upstreamRes.headers };
    if (req.originalUrl.startsWith('/public/')) outHeaders['access-control-allow-origin'] = '*';
    res.writeHead(upstreamRes.statusCode || 502, outHeaders);
    upstreamRes.pipe(res);
  });
  upstream.on('error', () => res.status(502).json({ error: 'That bot is not answering.' }));
  req.pipe(upstream);
}

const app = guardAsyncRoutes(express());
app.disable('x-powered-by');
// nginx on this host is the only proxy. Trusting loopback makes req.ip the real
// client, so the login limiter is per client instead of one shared bucket that
// any stranger could fill to lock the owner out.
app.set('trust proxy', 'loopback');
app.use((_req, res, next) => {
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  next();
});

app.get('/healthz', (_req, res) => res.json({ ok: true, service: 'indus-ops' }));

function publicProxy(prefix: string) {
  return (req: express.Request, res: express.Response) => {
    const target = publicTarget(prefix, req.method, req.originalUrl);
    if (prefix === '/public/support') res.setHeader('access-control-allow-origin', '*');
    if (!target) return res.status(404).end();
    if ('preflight' in target) return res.status(204).end();
    const bot = db.prepare(`SELECT base_url FROM registry WHERE id = ?`).get(target.bot) as { base_url: string } | undefined;
    if (!bot) return res.status(503).json({ error: `The ${target.bot} bot is not registered.` });
    proxy(req, res, new URL(target.path, bot.base_url).toString());
  };
}

app.use('/public/support', publicProxy('/public/support'));
app.use('/public/analytics', publicProxy('/public/analytics'));

app.use('/api/hooks/contact', (req, res) => {
  const bot = db.prepare(`SELECT base_url FROM registry WHERE id = 'inquiries'`).get() as { base_url: string } | undefined;
  if (!bot) return res.status(503).json({ error: 'Inquiries bot is not registered.' });
  proxy(req, res, new URL('/hooks/contact', bot.base_url).toString());
});

app.use('/bots/:name', (req, res) => {
  const user = sessionOf(req);
  if (!user) return res.status(401).type('html').send('<p>Sign in at the hub first.</p>');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const sent = req.get('x-csrf-token') || '';
    if (!sent || !safeEqual(sent, user.csrf)) return res.status(403).json({ error: 'Missing CSRF token.' });
  }
  const name = req.params.name;
  if (!isBotId(name)) return res.status(404).type('html').send('<p>No such bot.</p>');
  const bot = db.prepare(`SELECT base_url FROM registry WHERE id = ?`).get(name) as { base_url: string } | undefined;
  if (!bot) return res.status(404).type('html').send(`<p>${escapeHtml(name)} has not registered yet.</p>`);
  const rest = req.originalUrl.slice(`/bots/${name}`.length);
  // Bot pages call relative paths such as api/status, so they must load from /bots/<id>/.
  if (!rest.startsWith('/')) return res.redirect(`/bots/${name}/${rest}`);
  proxy(req, res, new URL(rest, bot.base_url).toString(), user);
});

app.use(express.json({ limit: '256kb' }));

const sharedDir = path.resolve(env.INDUS_SHARED_DIR || path.join(dataDir, 'shared'));
mkdirSync(sharedDir, { recursive: true });
const commanderToken = ensureRoleToken(sharedDir, 'commander', env.INDUS_COMMANDER_TOKEN, token);
const schedulerToken = ensureRoleToken(sharedDir, 'scheduler', env.INDUS_SCHEDULER_TOKEN, token);

function identity(req: express.Request) {
  return fleetIdentity({
    authorization: req.get('authorization') || undefined,
    botHeader: req.get('x-indus-bot') || undefined,
    fleetToken: token,
    commanderToken,
    schedulerToken,
  });
}

app.post('/api/internal/register', (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  const body = req.body || {};
  if (String(body.id || '') !== who.botId) return res.status(403).json({ error: 'A bot can only register itself.' });
  if (!Object.hasOwn(FLEET_CATALOG, who.botId) || typeof body.baseUrl !== 'string' ||
      !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(body.baseUrl) ||
      Number(body.baseUrl.split(':').pop()) > 65535) {
    return res.status(400).json({ error: 'A known agent and loopback service URL are required.' });
  }
  db.prepare(`INSERT INTO registry (id, name, description, base_url, version, capabilities, accent, seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, base_url=excluded.base_url,
      version=excluded.version, capabilities=excluded.capabilities, accent=excluded.accent, seen_at=excluded.seen_at`)
    .run(body.id, body.name, body.description, body.baseUrl, body.version || '', JSON.stringify(body.capabilities || []), body.accent || '', new Date().toISOString());
  if (Array.isArray(body.tasks)) saveTasks(db, String(body.id || ''), body.tasks);
  res.json({ ok: true });
});

function jobPoster(baseUrl: string): JobPoster {
  return async (job) => {
    try {
      const response = await fetch(new URL('/api/internal/jobs', baseUrl), { redirect: 'error',
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          botId: job.botId,
          task: job.task,
          group: job.task === 'render' ? 'video' : 'llm',
          payload: job.payload,
          runAt: new Date().toISOString(),
          idempotencyKey: job.idempotencyKey,
        }),
        signal: AbortSignal.timeout(3000),
      });
      const body = await response.json().catch(() => ({})) as { id?: number; error?: string };
      if (!response.ok || typeof body.id !== 'number') return { ok: false, error: body.error || `Scheduler answered HTTP ${response.status}.` };
      return { ok: true, jobId: body.id };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

async function schedulerGate(): Promise<{ baseUrl: string | null; paused: boolean; available: boolean }> {
  const scheduler = db.prepare(`SELECT base_url FROM registry WHERE id = 'scheduler'`).get() as { base_url: string } | undefined;
  if (!scheduler) return { baseUrl: null, paused: false, available: false };
  try {
    const response = await fetch(new URL('/api/internal/state', scheduler.base_url), { redirect: 'error',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return { baseUrl: scheduler.base_url, paused: false, available: false };
    const body = await response.json() as { paused?: boolean };
    return { baseUrl: scheduler.base_url, paused: Boolean(body.paused), available: true };
  } catch {
    return { baseUrl: scheduler.base_url, paused: false, available: false };
  }
}

app.post('/api/internal/events', async (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  if (String(req.body?.botId || '') !== who.botId) return res.status(403).json({ error: 'A bot can only announce its own events.' });
  const gate = await schedulerGate();
  const result = await acceptEvent(db, {
    name: String(req.body?.name || ''),
    botId: String(req.body?.botId || ''),
    payload: req.body?.payload,
    dryRun: req.body?.dryRun === true,
    eventId: req.body?.eventId,
  }, gate.baseUrl ? jobPoster(gate.baseUrl) : async () => ({ ok: false, error: 'Scheduler is not registered.' }), {
    paused: gate.paused,
    schedulerAvailable: gate.available,
  });
  if (!result.accepted) return res.status(result.status).json({ error: result.error });
  if (result.cancelJobIds?.length) await cancelSchedulerJobs(gate.baseUrl, result.cancelJobIds);
  res.status(result.status).json({ ok: result.status === 200 || result.status === 201, ...result });
});

app.post('/api/internal/dispatches/result', async (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  if (who.botId !== 'scheduler') return res.status(403).json({ error: 'Only the scheduler can record a job result.' });
  const status = req.body?.status;
  if (status !== 'done' && status !== 'error' && status !== 'retry') return res.status(400).json({ error: 'Result needs a done, retry, or error status.' });
  const result = recordDispatchResult(db, {
    idempotencyKey: String(req.body?.idempotencyKey || ''),
    jobId: Number(req.body?.jobId || 0) || undefined,
    status,
    error: String(req.body?.error || ''),
    retries: Number(req.body?.retries || 0),
    evidence: String(req.body?.evidence || ''),
  });
  if (!result.ok) return res.status(404).json(result);
  if (result.workflowId && status === 'done' && opsFlag(db, 'emergency') !== '1') {
    const gate = await schedulerGate();
    if (gate.available && !gate.paused && gate.baseUrl) {
      const ready = await dispatchReady(db, result.workflowId, jobPoster(gate.baseUrl));
      await cancelSchedulerJobs(gate.baseUrl, ready.cancelJobIds);
    }
  }
  res.json(result);
});

app.get('/api/internal/commander/reports', (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  if (who.botId !== 'commander') return res.status(403).json({ error: 'Commander only.' });
  const reports = db.transaction(() => {
    const rows = db.prepare(`SELECT w.id FROM workflows w JOIN events e ON e.event_id = w.event_id
      WHERE e.bot_id = 'commander' AND e.name = 'mission.created' ORDER BY w.id DESC LIMIT 20`)
      .all() as { id: number }[];
    return rows.map(row => missionReport(db, row.id));
  })();
  res.set('Cache-Control', 'no-store').json({ reports });
});

app.post('/api/internal/missions', async (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  if (who.botId !== 'commander') return res.status(403).json({ error: 'Only Commander can open a mission.' });
  const mission = createMission(db, { title: req.body?.title, actor: who.botId, actions: req.body?.actions, depth: Number(req.body?.depth || 0) });
  if (!mission.ok) return res.status(mission.status).json({ error: mission.error });
  if (req.body?.model) recordInference(db, { role: 'plan', model: String(req.body.model), durationMs: Number(req.body.durationMs || 0), ok: true, detail: 'Commander plan' });
  const gate = await schedulerGate();
  const ready = gate.available && !gate.paused && gate.baseUrl && opsFlag(db, 'emergency') !== '1'
    ? await dispatchReady(db, mission.workflowId, jobPoster(gate.baseUrl))
    : { queued: 0, cancelJobIds: [] as number[] };
  if (gate.baseUrl) await cancelSchedulerJobs(gate.baseUrl, ready.cancelJobIds);
  const queued = ready.queued;
  res.status(201).json({ ...mission, queued });
});

app.post('/api/internal/assist', async (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  if (String(req.body?.from || '') !== who.botId) return res.status(403).json({ error: 'A bot can only request help as itself.' });
  const mission = requestAssist(db, { from: who.botId, to: req.body?.to, task: req.body?.task, reason: req.body?.reason, depth: Number(req.body?.depth || 0) });
  if (!mission.ok) return res.status(mission.status).json({ error: mission.error });
  const gate = await schedulerGate();
  const ready = gate.available && !gate.paused && gate.baseUrl ? await dispatchReady(db, mission.workflowId, jobPoster(gate.baseUrl)) : { queued: 0, cancelJobIds: [] as number[] };
  if (gate.baseUrl) await cancelSchedulerJobs(gate.baseUrl, ready.cancelJobIds);
  const queued = ready.queued;
  res.status(201).json({ ...mission, queued });
});

app.post('/api/internal/memory', (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  const saved = remember(db, { ...(req.body || {}), botId: who.botId }, who.botId);
  if (!saved.ok) return res.status(400).json({ error: saved.error });
  res.status(201).json(saved);
});

app.get('/api/internal/memory/search', (req, res) => {
  const who = identity(req);
  if (!who.ok) return res.status(who.status).json({ error: who.error });
  const memories = recall(db, { q: String(req.query.q || ''), project: String(req.query.project || ''), namespace: String(req.query.namespace || ''), reader: who.botId });
  res.json({ memories });
});

function fleetOrCommander(req: express.Request): boolean {
  const presented = bearer(req.get('authorization'));
  if (!presented) return false;
  if (safeEqual(presented, token)) return true;
  return Boolean(commanderToken) && commanderToken !== token && safeEqual(presented, commanderToken);
}

app.get('/api/internal/events', (req, res) => {
  if (!fleetOrCommander(req)) return res.status(401).json({ error: 'Missing bot token.' });
  res.json(recentTrace(db));
});

app.get('/api/internal/fleet', (req, res) => {
  if (!fleetOrCommander(req)) return res.status(401).json({ error: 'Missing bot token.' });
  res.json({ bots: bots() });
});

app.get('/api/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = sessionOf(req);
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM users`).get() as { n: number }).n;
  res.json({
    setupRequired: count === 0,
    setupTokenRequired: Boolean(env.INDUS_SETUP_TOKEN),
    user: user ? { username: user.username } : null,
    csrf: user?.csrf || '',
  });
});

app.post('/api/setup', async (req, res) => {
  if ((db.prepare(`SELECT COUNT(*) AS n FROM users`).get() as { n: number }).n > 0) return res.status(409).json({ error: 'The owner already exists.' });
  if (!allowLogin(req.ip || 'local')) return res.status(429).json({ error: 'Too many attempts. Wait and try again.' });
  if (env.INDUS_SETUP_TOKEN && !safeEqual(String(req.body?.token || ''), env.INDUS_SETUP_TOKEN)) return res.status(403).json({ error: 'Setup token does not match.' });
  const username = String(req.body?.username || '');
  const password = String(req.body?.password || '');
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username) || password.length < 10) return res.status(400).json({ error: 'Use a username of 3–32 letters and a password of at least 10 characters.' });
  // Hashing yields to other requests. Enforce the singleton in the write itself.
  const created = db.prepare(`INSERT INTO users (username, password_hash, created_at)
    SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`)
    .run(username, await hashPassword(password), new Date().toISOString());
  if (!created.changes) return res.status(409).json({ error: 'The owner already exists.' });
  const id = Number(created.lastInsertRowid);
  const sid = randomBytes(24).toString('hex');
  const csrf = randomBytes(18).toString('hex');
  db.prepare(`INSERT INTO sessions (id, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)`).run(sid, id, csrf, Date.now() + 7 * 864e5);
  setCookie(res, sid);
  res.json({ ok: true, csrf, username });
});

app.post('/api/login', async (req, res) => {
  if (!allowLogin(req.ip || 'local')) return res.status(429).json({ error: 'Too many attempts. Wait and try again.' });
  const user = db.prepare(`SELECT id, username, password_hash FROM users WHERE username = ?`).get(String(req.body?.username || '')) as
    | { id: number; username: string; password_hash: string }
    | undefined;
  const ok = user ? await verifyPassword(user.password_hash, String(req.body?.password || '')) : false;
  if (!user || !ok) return res.status(401).json({ error: 'Those credentials do not match.' });
  // Attempts are reserved before the password check so parallel guesses stay bounded;
  // a correct sign-in clears them so the owner is never locked out by their own logins.
  attempts.delete(req.ip || 'local');
  const sid = randomBytes(24).toString('hex');
  const csrf = randomBytes(18).toString('hex');
  db.prepare(`INSERT INTO sessions (id, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)`).run(sid, user.id, csrf, Date.now() + 7 * 864e5);
  setCookie(res, sid);
  res.json({ ok: true, csrf, username: user.username });
});

app.post('/api/logout', requireUser, (req, res) => {
  const user = sessionOf(req);
  if (user) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(user.sid);
    speech?.stopSession(user.sid);
    stopFleetSession?.(user.sid);
    conversations.stopVoice();
  }
  res.clearCookie('indus.sid', {path:'/', httpOnly:true, sameSite:'lax', secure: env.COOKIE_SECURE === '1'});
  res.json({ ok: true });
});

function requireUser(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = sessionOf(req);
  if (!user) return res.status(401).json({ error: 'Sign in first.' });
  if (!['GET', 'HEAD'].includes(req.method) && !safeEqual(req.get('x-csrf-token') || '', user.csrf)) return res.status(403).json({ error: 'Missing CSRF token.' });
  (req as express.Request & { user: typeof user }).user = user;
  next();
}

registerOperations(app, db, requireUser);
const conversations = registerFleetConversations(app, db, ownerKey, env, requireUser, voice, async () => {
  const fleet = (await fleetState()).filter(s => s.status && s.status !== 'offline');
  if (!fleet.length) return undefined;
  return { online: fleet.length, checked: fleet.length, running: fleet.filter(s => s.status === 'running').length,
    warning: fleet.filter(s => s.status === 'error').length,
    pending: fleet.reduce((count, s) => count + s.pendingApprovals, 0) };
});
registerDaily(app, db, requireUser);
const assessments = registerAssessments(app, db, requireUser, env, ownerKey);

app.get('/api/overview', requireUser, async (_req, res) => {
  const list = await fleetState();
  let paused = false;
  const scheduler = db.prepare(`SELECT base_url FROM registry WHERE id = 'scheduler'`).get() as { base_url: string } | undefined;
  if (scheduler) {
    try {
      const response = await fetch(new URL('/api/internal/state', scheduler.base_url), { redirect: 'error', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000) });
      if (response.ok) paused = Boolean((await response.json() as { paused?: boolean }).paused);
    } catch { /* scheduler can be down */ }
  }
  res.json({ bots: list, pending: list.reduce((sum, bot) => sum + (bot.pendingApprovals || 0), 0), paused });
});

app.get('/api/inbox', requireUser, async (_req, res) => {
  const approvals = [];
  for (const bot of bots()) {
    try {
      const response = await fetch(new URL('/api/internal/approvals', bot.base_url), { redirect: 'error', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2500) });
      if (!response.ok) continue;
      const rows = await response.json() as { status: string }[];
      approvals.push(...rows.filter((row) => row.status === 'pending'));
    } catch { /* skip */ }
  }
  res.json({ approvals });
});

app.post('/api/inbox/:botId/:id/:action', requireUser, async (req, res) => {
  if (!/^\d+$/.test(req.params.id) || !['approve', 'reject', 'edit'].includes(req.params.action)) return res.status(400).json({ error: 'Unknown approval action.' });
  const bot = db.prepare(`SELECT base_url FROM registry WHERE id = ?`).get(req.params.botId) as { base_url: string } | undefined;
  if (!bot) return res.status(404).json({ error: 'Bot is not registered.' });
  const user = (req as express.Request & { user: { id: number; username: string } }).user;
  const response = await fetch(new URL(`/api/approvals/${req.params.id}/${req.params.action}`, bot.base_url), { redirect: 'error',
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-indus-sso': signSso(ssoSecret, user, 60) },
    body: JSON.stringify(req.body || {}),
  });
  const body = await response.json().catch(() => ({}));
  res.status(response.status).json(body);
});

app.post('/api/instruct', requireUser, async (req, res) => {
  const scheduler = db.prepare(`SELECT base_url FROM registry WHERE id = 'scheduler'`).get() as { base_url: string } | undefined;
  if (!scheduler) return res.status(503).json({ error: 'Scheduler is not registered yet.' });
  const response = await fetch(new URL('/api/internal/jobs', scheduler.base_url), { redirect: 'error',
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      botId: req.body?.botId,
      task: 'instruct',
      group: 'llm',
      payload: { message: String(req.body?.message || '').slice(0, 4000) },
    }),
  });
  const body = await response.json().catch(() => ({}));
  res.status(response.status).json(body);
});

app.get('/api/missions', requireUser, (_req, res) => {
  const trace = recentTrace(db, 20);
  const audit = db.prepare(`SELECT at, actor, action, ref, detail FROM audit ORDER BY id DESC LIMIT 20`).all();
  res.json({
    emergency: opsFlag(db, 'emergency') === '1',
    ...trace,
    audit,
    inference: recentInference(db),
    inferenceManager: inferenceStatus(process.env, readHardware()),
    host: hostSample(),
  });
});

app.post('/api/control', requireUser, async (req, res) => {
  const action = String(req.body?.action || '');
  if (action === 'stop') {
    setOpsFlag(db, 'emergency', '1');
    assessments.interrupt();
    conversations.stopVoice();
    return res.json({ emergency: true });
  }
  if (action === 'clear') {
    setOpsFlag(db, 'emergency', '0');
    return res.json({ emergency: false });
  }
  const gate = await schedulerGate();
  if (!gate.baseUrl) return res.status(503).json({ error: 'Scheduler is not registered yet.' });
  if (action !== 'pause' && action !== 'resume') return res.status(400).json({ error: 'Unknown control.' });
  const response = await fetch(new URL(action === 'pause' ? '/api/internal/pause' : '/api/internal/resume', gate.baseUrl), { redirect: 'error',
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(3000),
  });
  const body = await response.json().catch(() => ({}));
  res.status(response.status).json(body);
});

async function cancelSchedulerJobs(baseUrl: string | null, ids: number[]): Promise<void> {
  if (!baseUrl) return;
  for (const id of ids) {
    await fetch(new URL(`/api/internal/jobs/${id}/cancel`, baseUrl), { redirect: 'error',
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2000),
    }).catch(() => undefined);
  }
}

const repoRoot = env.INDUS_ROOT
  ? path.resolve(env.INDUS_ROOT)
  : existsSync(path.join(process.cwd(), 'indus-ops', 'package.json'))
    ? process.cwd()
    : path.resolve(process.cwd(), '..');
// One encrypted store per workspace: the Personality tab and the adaptive API share it.
registerAdaptive(app, requireUser, intelligenceRoot(dataDir), engineKey(ownerKey), speech?.invalidateWorkspace);
registerVoiceRoutes(app, { voice, db, root: repoRoot, ownerKey, requireUser,
  runtime:speech, session:req => cookie(req) });
registerIntelligence(app, { ownerKey, dataDir, requireUser, invalidateWorkspace:speech?.invalidateWorkspace });
const stopFleetSession = speech ? registerLive(app, requireUser, db, speech,
  {session:cookie, root:intelligenceRoot(dataDir), key:engineKey(ownerKey)}) : undefined;

app.post('/api/missions/:id/cancel', requireUser, async (req, res) => {
  const result = cancelWorkflow(db, Number(req.params.id), 'owner');
  if (!result.ok) return res.status(400).json(result);
  const gate = await schedulerGate();
  if (gate.baseUrl) {
    for (const id of result.jobIds) {
      await fetch(new URL(`/api/internal/jobs/${id}/cancel`, gate.baseUrl), { redirect: 'error',
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(2000),
      }).catch(() => undefined);
    }
  }
  res.json(result);
});

app.get('/', (_req, res) => res.type('html').send(hubPage()));
app.use(jsonErrors('indus-ops'));

const server = app.listen(port, host, () => {
  console.log(`INDUS Ops hub on http://${host}:${port}`);
  reclaimDispatches(db);
  setInterval(() => {
    void (async () => {
      const gate = await schedulerGate();
      const outcome = await recoverOrchestration(db, gate.baseUrl ? jobPoster(gate.baseUrl) : async () => ({ ok: false, error: 'Scheduler is not registered.' }), {
        paused: gate.paused,
        schedulerAvailable: gate.available,
      });
      if (gate.baseUrl && outcome.cancelJobIds?.length) await cancelSchedulerJobs(gate.baseUrl, outcome.cancelJobIds);
      if (outcome.failed.length) console.warn(`Orchestration dispatch failed: ${outcome.failed.map((item) => item.error).join('; ')}`);
    })().catch((error: unknown) => {
      console.warn(`Orchestration recovery failed: ${error instanceof Error ? error.message : error}`);
    });
  }, 30_000).unref?.();
});

if (speech) {
  const shutdown = async () => {
    server.close();
    server.closeAllConnections();
    await speech.close();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
