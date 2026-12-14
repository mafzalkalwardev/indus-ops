import path from 'node:path';
import { consumeAssessmentNonce, assessmentMac, planAssessment, safeEqual, allowedFromCatalog, catalogMenu, createBotService, ensureRoleToken, extractJson, type BotDeps, type TaskContext, type TaskResult } from '@indus/bot-core';
import { commanderPage } from './page';
import { preparePlan, queueWithoutMission, summarizeReports } from './plan';

const svc = createBotService({
  id: 'commander',
  name: 'Commander',
  description: 'Reads the fleet each morning, writes a plan, and refuses to publish, send, or deploy.',
  accent: '#7ee0ff',
  defaultPort: 41749,
  capabilities: ['plan', 'orchestrate'],
  defaultSettings: { goals: 'Grow organic traffic for MailForge. Answer new inquiries with drafts only.' },
  fields: [{ key: 'goals', label: 'Goals', type: 'lines' }],
  desired: [
    { key: 'plan', task: 'plan', cron: '0 7 * * *', group: 'llm' },
    { key: 'summary', task: 'summary', cron: '30 18 * * *', group: 'llm' },
  ],
  autoTask: 'plan',
  page: () => commanderPage(),
  publicRoutes(app, {env, db}) {
    const key = env.INDUS_ASSESSMENT_KEY;
    if (!key || key.length < 32 || key === env.INDUS_BOT_TOKEN) return;
    app.post('/api/internal/assessment-plan', (req,res) => {
      const { workspaces, registered, nonce, at, mac } = req.body || {};
      if (!Array.isArray(workspaces) || workspaces.length > 4 || !Array.isArray(registered) || registered.length > 128 ||
          typeof nonce !== 'string' || !Number.isSafeInteger(at) || Math.abs(Date.now()-at)>30000 ||
          typeof mac !== 'string' || !safeEqual(mac,assessmentMac(key,'plan',workspaces,registered,nonce,at))) return res.sendStatus(403);
      if (!consumeAssessmentNonce(db,nonce,at)) return res.sendStatus(409);
      const tools = planAssessment(workspaces,registered);
      res.json({tools, mac:assessmentMac(key,'planned',nonce,tools)});
    });
  },
  routes: (app, deps) => {
    ensure(deps.db);
    app.get('/api/feed', async (_req, res) => res.json(await feed(deps)));
    app.put('/api/goals', (req, res) => {
      const current = deps.settings();
      const goals = String(req.body?.goals || '');
      deps.db.prepare(`INSERT INTO kv (key, value_json) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`)
        .run(JSON.stringify({ ...current, goals }));
      res.json({ ok: true });
    });
  },
  runTask: (ctx) => run(ctx),
});

function ensure(db: BotDeps['db']) {
  db.exec(`CREATE TABLE IF NOT EXISTS thoughts (id INTEGER PRIMARY KEY, at TEXT NOT NULL, text TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS decisions (id INTEGER PRIMARY KEY, at TEXT NOT NULL, reasoning TEXT NOT NULL, actions_json TEXT NOT NULL, rejected_json TEXT NOT NULL);`);
}

ensure(svc.db);

function note(db: BotDeps['db'], text: string) {
  db.prepare(`INSERT INTO thoughts (at, text) VALUES (?, ?)`).run(new Date().toISOString(), text);
}

async function feed(deps: BotDeps) {
  ensure(deps.db);
  const thoughts = deps.db.prepare(`SELECT at, text FROM thoughts ORDER BY id DESC LIMIT 20`).all().reverse();
  const decisions = (deps.db.prepare(`SELECT at, reasoning, actions_json, rejected_json FROM decisions ORDER BY id DESC LIMIT 6`).all() as {
    at: string; reasoning: string; actions_json: string; rejected_json: string;
  }[]).map((row) => ({ at: row.at, reasoning: row.reasoning, actions: JSON.parse(row.actions_json), rejected: JSON.parse(row.rejected_json) })).reverse();
  const headers = { authorization: `Bearer ${deps.env.INDUS_BOT_TOKEN || 'dev-bot-token'}` };
  let fleet: { id: string; name: string }[] = [];
  let paused = false;
  try {
    const response = await fetch(new URL('/api/internal/fleet', deps.env.HUB_URL || 'http://127.0.0.1:41731'), { headers, signal: AbortSignal.timeout(2500) });
    if (response.ok) fleet = ((await response.json()) as { bots: { id: string; name: string }[] }).bots;
  } catch { /* hub still booting */ }
  try {
    const response = await fetch(new URL('/api/internal/state', deps.env.SCHEDULER_URL || 'http://127.0.0.1:41748'), { headers, signal: AbortSignal.timeout(2500) });
    if (response.ok) paused = Boolean((await response.json() as { paused?: boolean }).paused);
  } catch { /* scheduler still booting */ }
  return { thoughts, decisions, fleet, paused, goals: String(deps.settings().goals || '') };
}

async function run(ctx: TaskContext): Promise<TaskResult> {
  ensure(ctx.db);
  if (ctx.task === 'instruct') {
    const reply = await ctx.llm('You are the INDUS commander. You may plan internal checks and drafts. You must never send, post, deploy, or approve.', String(ctx.payload.message || ''));
    note(ctx.db, reply.text.slice(0, 500));
    return { summary: reply.text.slice(0, 240) };
  }
  if (ctx.task === 'summary') return summary(ctx);
  return plan(ctx);
}

async function plan(ctx: TaskContext): Promise<TaskResult> {
  const hubToken = ensureRoleToken(process.env.INDUS_SHARED_DIR || path.join(process.cwd(), 'data', 'shared'), 'commander', process.env.INDUS_COMMANDER_TOKEN, process.env.INDUS_BOT_TOKEN || '');
  const hubHeaders = { authorization: `Bearer ${hubToken}`, 'x-indus-bot': 'commander' };
  const botHeaders = { authorization: `Bearer ${process.env.INDUS_BOT_TOKEN || ''}` };
  const hub = process.env.HUB_URL || 'http://127.0.0.1:41731';
  const scheduler = process.env.SCHEDULER_URL || 'http://127.0.0.1:41748';
  note(ctx.db, 'Reading the fleet and the goals.');
  let paused = false;
  try {
    const state = await fetch(new URL('/api/internal/state', scheduler), { headers: botHeaders, signal: AbortSignal.timeout(3000) });
    if (state.ok) paused = Boolean((await state.json() as { paused?: boolean }).paused);
  } catch { /* first boot */ }
  if (paused) {
    note(ctx.db, 'Pause-all is on. No tasks were queued.');
    return { summary: 'Paused. Nothing was queued.' };
  }
  let fleet: { id: string; name: string; base_url: string }[] = [];
  try {
    const response = await fetch(new URL('/api/internal/fleet', hub), { headers: hubHeaders, signal: AbortSignal.timeout(3000) });
    if (response.ok) fleet = ((await response.json()) as { bots: typeof fleet }).bots;
  } catch { /* empty fleet */ }
  const known = fleet.map((bot) => bot.id);
  const snapshots = [];
  for (const bot of fleet.slice(0, 20)) {
    try {
      const response = await fetch(new URL('/api/internal/state', bot.base_url), { headers: botHeaders, signal: AbortSignal.timeout(2500) });
      if (response.ok) {
        const state = await response.json() as { lastSummary?: string; pendingApprovals?: number; status?: string };
        snapshots.push(`${bot.id}: ${state.status || 'idle'}, pending ${state.pendingApprovals || 0}, ${state.lastSummary || 'no result'}`);
      }
    } catch { snapshots.push(`${bot.id}: unreachable`); }
  }
  note(ctx.db, snapshots.join(' | ') || 'No bots have registered yet.');
  let events = 'none';
  try {
    const response = await fetch(new URL('/api/internal/events', hub), { headers: hubHeaders, signal: AbortSignal.timeout(3000) });
    if (response.ok) {
      const trace = await response.json() as { events?: { name: string; bot_id: string }[] };
      const lines = (trace.events || []).map((event) => `${event.bot_id} announced ${event.name}`);
      if (lines.length) events = lines.join('\n');
    }
  } catch { /* the hub may not have an event yet */ }
  const menuBots = known.length ? known : ['monitor', 'inquiries', 'reports'];
  const goals = String(ctx.settings.goals || '');
  let parsed: unknown = {};
  try {
    const memories = ctx.recall ? await ctx.recall(goals || 'fleet goals') : [];
    const memoryLines = memories.map((item) => `${item.source}: ${item.title} — ${item.body}`).join('\n');
    const reply = await ctx.llm(
      `You write the INDUS daily plan as JSON with keys reasoning and actions. actions are {botId, task, reason, dependsOn}. dependsOn is an array of earlier action indexes. You may only propose tasks from this menu:\n${catalogMenu(menuBots)}\nA task that is not on the menu is rejected. Never say that mail, a post, a deploy, a restore, or a log review has already happened. Never choose publish, send, deploy, approve, or restore.`,
      `Goals:\n${goals.slice(0, 500)}\n\nFleet:\n${snapshots.join('\n').slice(0, 800)}\n\nRecent events:\n${events.slice(0, 400)}\n\nRemembered notes:\n${(memoryLines || 'none').slice(0, 600)}\n\nWrite the daily plan.`,
      'plan',
    );
    parsed = extractJson(reply.text);
    note(ctx.db, `Model answered in ${reply.durationMs} ms.`);
  } catch (error) {
    note(ctx.db, `Model unavailable (${error instanceof Error ? error.message : error}). Using the standing checks.`);
  }
  const prepared = preparePlan(parsed, menuBots, allowedFromCatalog(menuBots));
  note(ctx.db, prepared.reasoning);
  let queued: number | null = null;
  const mission = await fetch(new URL('/api/internal/missions', hub), {
    method: 'POST',
    headers: { ...hubHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Daily plan', actor: 'commander', actions: prepared.accepted.filter((action) => action.botId !== 'commander'), depth: 0, model: '', durationMs: 0 }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (mission?.ok) {
    const body = await mission.json() as { workflowId?: number; queued?: number };
    if (Number.isSafeInteger(body.queued) && Number(body.queued) >= 0) queued = Number(body.queued);
    if (queued !== null) {
      note(ctx.db, `Mission ${body.workflowId ?? ''} queued ${queued} task${queued === 1 ? '' : 's'}.`);
    }
  } else if (!queueWithoutMission(mission ? mission.status : null)) {
    note(ctx.db, `The hub did not confirm the plan (${mission ? mission.status : 'no response'}). No fallback dispatch attempted.`);
  }
  ctx.db.prepare(`INSERT INTO decisions (at, reasoning, actions_json, rejected_json) VALUES (?, ?, ?, ?)`)
    .run(new Date().toISOString(), prepared.reasoning, JSON.stringify(prepared.accepted), JSON.stringify(prepared.rejected));
  if (queued === null) return { summary: 'Dispatch unverified. Check the hub before retrying.', details: prepared };
  return { summary: `Plan queued ${queued} internal task${queued === 1 ? '' : 's'}. ${prepared.rejected.length} blocked.`, details: prepared };
}

async function summary(ctx: TaskContext): Promise<TaskResult> {
  const token = ensureRoleToken(process.env.INDUS_SHARED_DIR || path.join(process.cwd(), 'data', 'shared'),
    'commander', process.env.INDUS_COMMANDER_TOKEN, process.env.INDUS_BOT_TOKEN || '');
  const url = new URL('/api/internal/commander/reports', process.env.HUB_URL || 'http://127.0.0.1:41731');
  let summary = 'Mission results unavailable. No execution confirmed.';
  try {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${token}`, 'x-indus-bot': 'commander' },
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) summary = summarizeReports((await response.json() as { reports: unknown }).reports);
  } catch { /* Keep the unavailable state. */ }
  note(ctx.db, summary);
  return { summary };
}

svc.start().catch((error) => {
  console.error(error);
  process.exit(1);
});
