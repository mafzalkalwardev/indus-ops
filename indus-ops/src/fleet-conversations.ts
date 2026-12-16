import { registerFleetWorkflows } from './fleet-workflows';
import { createHmac, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Express, Request, RequestHandler } from 'express';
import { bearer, decryptString, encryptString, FLEET_CATALOG, safeEqual, type VoiceChunk } from '@indus/bot-core';
import { WORKSPACES } from './owner';
import { ensureOrchestration, opsFlag, writeAudit } from './orchestration';

type Sqlite = InstanceType<typeof Database>;
type Owner = { id: number; sid: string };
type Kind = 'instruction' | 'observation' | 'suggestion' | 'draft' | 'unavailable' | 'briefing' | 'decision';
type Evidence = { id: string; at: string; source: string; classification: 'synthetic' | 'observed'; confidence: number; mission?: number };
type Content = { text: string; evidence: Evidence[] };
type Message = {
  seq: number; id: string; workspace: string; thread: string; origin: string; target: string;
  kind: Kind; priority: number; cause: string | null; depth: number; data: string; at: number;
  expires: number; delivery: string; attempts: number; retry_at: number; lease: string | null;
  speech: string; later: number; idem: string;
};
type NewMessage = {
  workspace: string; thread: string; origin: string; target: string; kind: Kind; text: string;
  evidence?: Evidence[]; priority?: number; cause?: string; depth?: number; pending?: boolean;
  speech?: boolean; idem: string;
};

const day = 86400000;
const validWorkspace = (id: unknown): id is string => WORKSPACES.some(w => w.id === id);
const validAgent = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(FLEET_CATALOG, id);
const keyPattern = /^[a-zA-Z0-9_.:-]{1,100}$/;
const idPattern = /^[a-f0-9-]{36}$/;
const validText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const reactions: Record<string, { origin: string; target: string; follow?: string; label: string; priority: number }> = {
  'sites.down': { origin: 'monitor', target: 'devops', follow: 'commander', label: 'Monitor reported a failed availability check.', priority: 5 },
  'analytics.rollup': { origin: 'analytics', target: 'marketing', follow: 'commander', label: 'Analytics recorded a partial UTC-day traffic aggregate.', priority: 2 },
  'disk.high': { origin: 'monitor', target: 'backup', follow: 'commander', label: 'Monitor reported high disk usage.', priority: 5 },
  'lead.found': { origin: 'leads', target: 'crm', follow: 'mailforge', label: 'Leads reported a candidate. Customer identity and outreach status are unverified.', priority: 3 },
  'inquiry.received': { origin: 'inquiries', target: 'crm', follow: 'commander', label: 'Inquiries reported new activity.', priority: 3 },
};
const routines = ['morning', 'fleet-health', 'workspace-review', 'anomalies', 'approvals', 'project-progress', 'evening', 'weekly'] as const;
const timezone = 'Asia/Karachi';

type Mode = 'ask' | 'open' | 'commander' | 'silent';
type Settings = { mode: Mode; muted: boolean; agents: Record<string, 'mute' | 'allow'>; categories: string[] };
const defaults: Settings = { mode: 'ask', muted: false, agents: {}, categories: [] };

export function registerFleetConversations(app: Express, db: Sqlite, ownerKey: Buffer, env: NodeJS.ProcessEnv,
  requireUser: RequestHandler, voice: ReturnType<typeof import('@indus/bot-core').createVoiceService>,
  readHealth: () => Promise<{ online: number; running: number; warning: number; pending: number; checked: number } | undefined>) {
  ensureOrchestration(db);
  const key = createHmac('sha256', ownerKey).update('indus:fleet-conversations:v1').digest();
  const synthetic = env.NODE_ENV !== 'production' && env.INDUS_FLEET_SYNTHETIC === '1';
  const classification = synthetic ? 'synthetic' : 'observed';
  const scheduleEnabled = env.INDUS_FLEET_ROUTINES === '1' && env.INDUS_HOLD_JOBS !== '1';
  const eventBindings = new Map<string, Set<string>>();
  const claimedEvents = new Set<string>();
  const bind = (workspace: string, names: unknown) => {
    if (!validWorkspace(workspace) || workspace === 'personal' || !Array.isArray(names) || !names.length ||
        !names.every(name => typeof name === 'string' && Object.hasOwn(reactions, name) && !claimedEvents.has(name)) ||
        new Set(names).size !== names.length) throw Error('Invalid Fleet event bindings.');
    eventBindings.set(workspace, new Set(names));
    names.forEach(name => claimedEvents.add(name));
  };
  if (env.INDUS_FLEET_EVENT_BINDINGS) {
    for (const [workspace, names] of Object.entries(JSON.parse(env.INDUS_FLEET_EVENT_BINDINGS) as Record<string, unknown>)) {
      bind(workspace, names);
    }
  } else if (validWorkspace(env.INDUS_EVENT_WORKSPACE) && env.INDUS_EVENT_WORKSPACE !== 'personal') {
    bind(env.INDUS_EVENT_WORKSPACE, env.INDUS_FLEET_EVENT_SOURCES
      ? env.INDUS_FLEET_EVENT_SOURCES.split(',').map(name => name.trim()) : Object.keys(reactions));
  }
  const credentials = new Map<string, { key: string; workspaces: string[] }>();
  for (const [id, config] of Object.entries(JSON.parse(env.INDUS_FLEET_AGENT_KEYS || '{}') as Record<string, {
    key?: string; workspaces?: string[];
  }>)) {
    if (!validAgent(id) || !config || !validText(config.key, 256) || config.key.length < 32 ||
        !Array.isArray(config.workspaces) || !config.workspaces.length || !config.workspaces.every(validWorkspace) ||
        [...credentials.values()].some(value => safeEqual(value.key, config.key!))) throw Error('Invalid Fleet agent credential configuration.');
    credentials.set(id, { key: config.key, workspaces: config.workspaces });
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS fleet_messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, idem TEXT NOT NULL,
      workspace TEXT NOT NULL, thread TEXT NOT NULL, origin TEXT NOT NULL, target TEXT NOT NULL,
      kind TEXT NOT NULL, priority INTEGER NOT NULL, cause TEXT, depth INTEGER NOT NULL,
      data TEXT NOT NULL, at INTEGER NOT NULL, expires INTEGER NOT NULL, delivery TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL, lease TEXT,
      speech TEXT NOT NULL, later INTEGER NOT NULL DEFAULT 0, UNIQUE(workspace, origin, idem)
    );
    CREATE INDEX IF NOT EXISTS fleet_messages_scope ON fleet_messages(workspace, seq);
    CREATE INDEX IF NOT EXISTS fleet_messages_delivery ON fleet_messages(target, delivery, retry_at);
    CREATE TABLE IF NOT EXISTS fleet_preferences (owner INTEGER PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS fleet_retention (workspace TEXT PRIMARY KEY, days INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fleet_cursor (workspace TEXT PRIMARY KEY, cursor INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fleet_goals (
      id TEXT PRIMARY KEY, workspace TEXT NOT NULL, title TEXT NOT NULL, agent TEXT NOT NULL,
      priority INTEGER NOT NULL, state TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fleet_routines (
      workspace TEXT NOT NULL, name TEXT NOT NULL, time TEXT NOT NULL, active INTEGER NOT NULL,
      last_day TEXT, PRIMARY KEY(workspace, name)
    );
  `);
  for (const workspace of eventBindings.keys()) {
    db.prepare('INSERT OR IGNORE INTO fleet_cursor SELECT ?,coalesce(max(rowid),0) FROM events').run(workspace);
  }

  const get = db.prepare('SELECT * FROM fleet_messages WHERE workspace = ? AND id = ?');
  const find = (workspace: string, id: string) => get.get(workspace, id) as Message | undefined;
  const content = (message: Message) => JSON.parse(decryptString(message.data, key)) as Content;
  const publicMessage = (m: Message) => ({
    id: m.id, seq: m.seq, workspace: m.workspace, thread: m.thread, origin: m.origin, target: m.target,
    kind: m.kind, priority: m.priority, cause: m.cause, correlationId: m.thread, audience: 'owner-and-target',
    at: new Date(m.at).toISOString(), expiresAt: new Date(m.expires).toISOString(),
    category: m.kind === 'briefing' ? m.idem.split(':')[0] : m.kind,
    delivery: m.delivery, speech: m.speech, later: m.later, ...content(m),
  });

  // Keep private payloads and workspace membership out of the legacy fleet-wide journal projection.
  const journal = db.prepare("INSERT INTO events(event_id,name,bot_id,payload_json,status,detail,created_at) VALUES(?,?,?,'{}','fleet','',?)");
  function signal(name: string, origin: string, id: string, now = Date.now()) {
    journal.run(randomUUID(), name, origin, new Date(now).toISOString());
    writeAudit(db, origin, name, id, '', new Date(now));
  }

  const tally = db.prepare(`SELECT count(*) AS total, count(*) FILTER(WHERE workspace=@workspace) AS scoped,
    count(*) FILTER(WHERE origin=@origin) AS agent, count(*) FILTER(WHERE target=@target AND delivery IN ('queued','leased')) AS pending
    FROM fleet_messages WHERE at > @since`);
  const insert = db.prepare(`INSERT INTO fleet_messages(id,idem,workspace,thread,origin,target,kind,priority,cause,depth,
    data,at,expires,delivery,retry_at,speech) VALUES(@id,@idem,@workspace,@thread,@origin,@target,@kind,@priority,@cause,@depth,
    @data,@at,@expires,@delivery,@at,@speech)`);
  function add(input: NewMessage, now = Date.now()) {
    const prior = db.prepare('SELECT * FROM fleet_messages WHERE workspace=? AND origin=? AND idem=?')
      .get(input.workspace, input.origin, input.idem) as Message | undefined;
    if (prior) return prior;
    if (input.origin === input.target || (input.depth ?? 0) > 3) throw new FleetError(409, 'Message routing limit reached.');
    const { total, scoped, agent, pending } = tally.get({
      workspace: input.workspace, origin: input.origin, target: input.target, since: now - 60000,
    }) as { total: number; scoped: number; agent: number; pending: number };
    const actorLimit = input.origin === 'owner' ? 60 : 24;
    if (total >= 120 || scoped >= 45 || agent >= actorLimit || (input.pending && pending >= 12)) {
      throw new FleetError(429, 'Fleet message budget reached. Try again shortly.');
    }
    const id = randomUUID();
    insert.run({ ...input, id, at: now, depth: input.depth ?? 0, cause: input.cause ?? null, priority: input.priority ?? 3,
      expires: now + 60 * 60000, delivery: input.pending ? 'queued' : 'delivered',
      speech: input.speech ? 'pending' : 'none',
      data: encryptString(JSON.stringify({ text: input.text, evidence: input.evidence ?? [] }), key) });
    signal('AgentMessageProposed', input.origin, id, now);
    signal('AgentMessageAccepted', input.origin, id, now);
    if (input.pending) signal('TaskAssigned', input.origin, id, now);
    if (input.kind === 'observation') signal('EvidenceObserved', input.origin, id, now);
    if (input.speech) signal('SpeechRequested', input.origin, id, now);
    return find(input.workspace, id)!;
  }

  function deliver(input: NewMessage) {
    if (credentials.get(input.target)?.workspaces.includes(input.workspace)) {
      return add({ ...input, pending: true });
    }
    const m = add(input);
    add({
      workspace: input.workspace, thread: input.thread, origin: 'hub', target: 'owner',
      kind: 'unavailable', cause: m.id, depth: (input.depth ?? 0) + 1, idem: 'missing:' + m.id,
      text: `${input.target} has no Fleet review channel configured for this workspace. No specialist reply was received.`,
    });
    db.prepare("UPDATE fleet_messages SET delivery='dead' WHERE id=?").run(m.id);
    signal('AgentMessageRejected', 'hub', m.id);
    return find(input.workspace, m.id)!;
  }

  function scopeFrom(req: Request) {
    if (!validWorkspace(req.params.workspace)) throw new FleetError(404, 'Unknown workspace.');
    return req.params.workspace;
  }
  const owner = (req: Request) => (req as Request & { user: Owner }).user;
  const pref = (id: number): Settings => {
    const saved = db.prepare('SELECT value FROM fleet_preferences WHERE owner=?').pluck().get(id) as string | undefined;
    return saved ? JSON.parse(saved) : { ...defaults };
  };
  const savePref = (id: number, value: Settings) =>
    db.prepare('INSERT OR REPLACE INTO fleet_preferences VALUES(?,?)').run(id, JSON.stringify(value));

  app.use('/api/fleet', requireUser, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/fleet/:workspace/messages', (req, res) => {
    const workspace = scopeFrom(req);
    const raw = req.query.after, before = req.query.before, thread = req.query.thread;
    const cursorValid = (value: unknown) => typeof value === 'string' && /^\d{1,15}$/.test(value);
    if ((raw !== undefined && !cursorValid(raw)) || (before !== undefined && !cursorValid(before)) ||
        (thread !== undefined && (typeof thread !== 'string' || !idPattern.test(thread))) ||
        (raw !== undefined && before !== undefined)) throw new FleetError(400, 'Invalid conversation filter.');
    const criteria = [workspace];
    let condition = 'workspace=?';
    if (typeof thread === 'string') { condition += ' AND thread=?'; criteria.push(thread); }
    if (raw !== undefined) { condition += ' AND seq>?'; criteria.push(String(raw)); }
    if (before !== undefined) { condition += ' AND seq<?'; criteria.push(String(before)); }
    const rows = db.prepare(`SELECT * FROM fleet_messages WHERE ${condition} ORDER BY seq ${raw === undefined ? 'DESC' : 'ASC'} LIMIT 100`)
      .all(...criteria) as Message[];
    if (raw === undefined) rows.reverse();
    const notices = db.prepare(`SELECT * FROM fleet_messages WHERE workspace=? AND speech='pending'
      AND later<=? AND expires>? ORDER BY priority DESC, seq LIMIT 12`).all(workspace, Date.now(), Date.now()) as Message[];
    const updates = db.prepare('SELECT id,delivery,speech FROM fleet_messages WHERE workspace=? ORDER BY seq DESC LIMIT 100').all(workspace);
    res.json({ messages: rows.map(publicMessage), notices: notices.map(publicMessage), updates,
      settings: pref(owner(req).id), retention: retention(workspace), speaking: audio?.playing ? audio.agent : null });
  });

  app.get('/api/fleet/:workspace/export', (req, res) => {
    const workspace = scopeFrom(req);
    const raw = req.query.before ?? String(Number.MAX_SAFE_INTEGER);
    if (typeof raw !== 'string' || !/^\d{1,16}$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new FleetError(400, 'Invalid cursor.');
    const rows = db.prepare('SELECT * FROM fleet_messages WHERE workspace=? AND seq<? ORDER BY seq DESC LIMIT 1001')
      .all(workspace, Number(raw)) as Message[];
    res.attachment('indus-fleet-' + workspace + '.json').json({
      workspace, messages: rows.slice(0, 1000).map(publicMessage), before: rows.length > 1000 ? rows[999].seq : null,
    });
  });

  app.post('/api/fleet/:workspace/messages', (req, res) => {
    const workspace = scopeFrom(req);
    const { target, text, requestId, thread: suppliedThread, kind, evidenceId } = req.body || {};
    if (!validAgent(target) || !validText(text, 1600) || typeof requestId !== 'string' || !keyPattern.test(requestId) ||
        (suppliedThread !== undefined && (typeof suppliedThread !== 'string' || !idPattern.test(suppliedThread))) ||
        (kind !== undefined && kind !== 'decision')) throw new FleetError(400, 'Invalid Fleet message.');
    if (evidenceId !== undefined && (typeof evidenceId !== 'string' || !idPattern.test(evidenceId)))
      throw new FleetError(400, 'Invalid evidence reference.');
    if (opsFlag(db, 'emergency') === '1' && kind !== 'decision') throw new FleetError(409, 'Fleet execution is paused.');
    const thread = suppliedThread ?? randomUUID();
    const message = db.transaction(() => {
      const prior = db.prepare("SELECT * FROM fleet_messages WHERE workspace=? AND origin='owner' AND idem=?")
        .get(workspace, requestId) as Message | undefined;
      if (prior) return prior;
      const parent = suppliedThread ? db.prepare('SELECT * FROM fleet_messages WHERE workspace=? AND thread=? ORDER BY seq DESC LIMIT 1').get(workspace, thread) as Message | undefined : undefined;
      if (suppliedThread && !parent) throw new FleetError(404, 'Thread unavailable in this workspace.');
      const cited = evidenceId ? find(workspace, evidenceId) : undefined;
      if (evidenceId && (!cited || cited.kind !== 'observation')) throw new FleetError(404, 'Observation unavailable in this workspace.');
      const input: NewMessage = { workspace, thread, origin: 'owner', target, kind: kind || 'instruction',
        text: text.trim(), cause: parent?.id, evidence: cited ? content(cited).evidence : parent ? content(parent).evidence : [], idem: requestId };
      if (kind === 'decision') return add(input);
      deliver(input);
      signal('AgentMentioned', 'owner', target);
      return db.prepare("SELECT * FROM fleet_messages WHERE workspace=? AND origin='owner' AND idem=?").get(workspace, requestId) as Message;
    }).immediate();
    res.status(201).json(publicMessage(message));
  });

  const retention = (workspace: string) =>
    (db.prepare('SELECT days FROM fleet_retention WHERE workspace=?').pluck().get(workspace) as number | undefined) ?? 30;
  app.put('/api/fleet/:workspace/retention', (req, res) => {
    const workspace = scopeFrom(req);
    const days = req.body?.days;
    if (![7, 30, 90].includes(days)) throw new FleetError(400, 'Choose 7, 30 or 90 days.');
    if (days < retention(workspace) && req.body?.confirm !== true) throw new FleetError(409, 'Confirm the shorter retention period.');
    db.transaction(() => {
      db.prepare('INSERT OR REPLACE INTO fleet_retention VALUES(?,?)').run(workspace, days);
      db.prepare('DELETE FROM fleet_messages WHERE workspace=? AND at<?').run(workspace, Date.now() - days * day);
      writeAudit(db, 'owner', 'fleet-retention', workspace, String(days));
    }).immediate();
    res.json({ days });
  });

  function agentOf(req: Request) {
    const id = req.params.agent;
    const credential = credentials.get(id);
    const token = bearer(req.get('authorization'));
    if (!credential || !token || !safeEqual(token, credential.key)) throw new FleetError(403, 'Agent channel unavailable.');
    return { id, workspaces: credential.workspaces };
  }

  app.post('/api/internal/fleet/:agent/claim', (req, res) => {
    const { id, workspaces } = agentOf(req);
    res.set('Cache-Control', 'no-store');
    if (opsFlag(db, 'emergency') === '1') return res.json({ turn: null });
    const now = Date.now();
    const turn = db.transaction(() => {
      const m = db.prepare(`SELECT * FROM fleet_messages WHERE target=? AND workspace IN (${workspaces.map(() => '?').join(',')})
        AND delivery IN ('queued','leased') AND retry_at<=? AND expires>? AND attempts<3
        ORDER BY priority DESC, seq LIMIT 1`).get(id, ...workspaces, now, now) as Message | undefined;
      if (!m) return null;
      const lease = randomUUID();
      db.prepare("UPDATE fleet_messages SET delivery='leased', lease=?, attempts=attempts+1, retry_at=? WHERE id=?")
        .run(lease, now + 30000 * 2 ** m.attempts, m.id);
      signal('TaskStarted', id, m.id, now);
      const { text, evidence } = content(m);
      return { id: m.id, lease, workspace: m.workspace, purpose: m.kind,
        // The credential, assigned recipient and workspace were checked before disclosing text.
        instruction: m.origin === 'owner' ? text : null,
        observation: m.origin === 'owner' ? null : text, evidence, priority: m.priority, correlationId: m.thread };
    }).immediate();
    res.json({ turn });
  });

  app.post('/api/internal/fleet/:agent/reply', (req, res) => {
    const { id, workspaces } = agentOf(req);
    const { workspace, messageId, lease, text, kind } = req.body || {};
    if (!workspaces.includes(workspace) || typeof messageId !== 'string' || !idPattern.test(messageId) ||
        typeof lease !== 'string' || !idPattern.test(lease) || !validText(text, 1500) ||
        !['suggestion', 'unavailable', 'draft'].includes(kind)) throw new FleetError(400, 'Invalid Fleet reply.');
    if (opsFlag(db, 'emergency') === '1') throw new FleetError(409, 'Fleet execution is paused.');
    const message = db.transaction(() => {
      const parent = find(workspace, messageId);
      if (!parent || parent.target !== id || parent.lease !== lease || parent.expires <= Date.now() ||
          (!['leased', 'delivered'].includes(parent.delivery) || (parent.delivery === 'leased' && parent.retry_at <= Date.now()))) throw new FleetError(409, 'The turn lease is no longer valid.');
      const prior = db.prepare('SELECT * FROM fleet_messages WHERE workspace=? AND origin=? AND idem=?')
        .get(workspace, id, 'reply:' + parent.id) as Message | undefined;
      if (prior) return prior;
      const evidence = content(parent).evidence;
      const follow = parent.depth === 0 && kind !== 'unavailable'
        ? Object.values(reactions).find(r => r.origin === parent.origin && r.target === id &&
          evidence.some(e => e.source.startsWith(r.origin + ':') && reactions[e.source.split(':')[1]] === r))?.follow
        : undefined;
      const route: NewMessage = { workspace, thread: parent.thread, origin: id, target: follow || 'owner',
        kind, text: text.trim(), cause: parent.id, depth: parent.depth + 1, priority: parent.priority,
        evidence, speech: !follow && kind !== 'unavailable', idem: 'reply:' + parent.id };
      const result = follow ? deliver(route) : add(route);
      db.prepare("UPDATE fleet_messages SET delivery='delivered' WHERE id=?").run(parent.id);
      signal('TaskCompleted', id, parent.id);
      if (kind === 'draft') signal('ApprovalRequested', id, result.id);
      return result;
    }).immediate();
    res.json({ id: message.id });
  });

  function sweep(now: number) {
    for (const w of WORKSPACES) db.prepare('DELETE FROM fleet_messages WHERE workspace=? AND at<?').run(w.id, now - retention(w.id) * day);
    db.prepare('DELETE FROM fleet_draft_reviews WHERE at<?').run(now - 90 * day);
    const dead = db.prepare(`SELECT * FROM fleet_messages WHERE delivery IN ('queued','leased')
      AND (expires<=? OR (attempts>=3 AND retry_at<=?)) LIMIT 32`).all(now, now) as Message[];
    for (const m of dead) {
      db.prepare("UPDATE fleet_messages SET delivery='dead',lease=NULL WHERE id=?").run(m.id);
      signal('TaskFailed', 'hub', m.id, now);
    }
    db.prepare("UPDATE fleet_messages SET speech='expired' WHERE speech='pending' AND expires<=?").run(now);
    db.prepare("DELETE FROM events WHERE status='fleet' AND created_at<?").run(new Date(now - 90 * day).toISOString());
  }

  type JournalEvent = { seq: number; event_id: string; name: string; bot_id: string; created_at: string; status: string; payload_json: string; mission: number | null };
  function ingest(workspace: string, sources: Set<string>, now: number) {
    const cursor = db.prepare('SELECT cursor FROM fleet_cursor WHERE workspace=?').pluck().get(workspace);
    const rows = db.prepare(`SELECT events.rowid AS seq,events.event_id,events.name,events.bot_id,events.created_at,events.status,events.payload_json,
      (SELECT min(id) FROM workflows WHERE event_id=events.event_id) AS mission
      FROM events WHERE events.rowid>? AND events.status<>'fleet' ORDER BY events.rowid LIMIT 8`).all(cursor) as JournalEvent[];
    for (const event of rows) {
      const rule = Object.hasOwn(reactions, event.name) ? reactions[event.name] : undefined;
      if (event.status === 'accepted' && sources.has(event.name) && rule?.origin === event.bot_id && now - Date.parse(event.created_at) < 3600000) {
        const payload = JSON.parse(event.payload_json);
        const detail = event.name === 'analytics.rollup' ? ` ${Number(payload.count)} hits on ${payload.utcDay} UTC through the recorded timestamp. Attribution and conversion data are unavailable.`
          : event.name === 'sites.down' ? ` ${Number(payload.down)} of ${Number(payload.total)} checks failed.`
          : event.name === 'disk.high' ? ` Reported usage: ${Number(payload.disk)}%.` : '';
        const observed = deliver({ workspace, thread: randomUUID(), origin: event.bot_id, target: rule.target, kind: 'observation',
          text: (synthetic ? 'Synthetic fixture. ' : '') + rule.label + detail, priority: rule.priority, idem: 'journal:' + event.event_id,
          evidence: [{ id: event.event_id, at: event.created_at, source: event.bot_id + ':' + event.name,
            classification, confidence: 1, mission: event.mission ?? undefined }] });
        workflow.observation(workspace, event.name, observed.id);
        if (rule.priority >= 5) signal('OperationalWarning', event.bot_id, event.event_id, now);
      }
      db.prepare('UPDATE fleet_cursor SET cursor=? WHERE workspace=?').run(event.seq, workspace);
    }
  }

  type Goal = { id: string; title: string; agent: string; priority: number; state: string; updated: number };
  const goals = (workspace: string) => (db.prepare("SELECT id,title,agent,priority,state,updated FROM fleet_goals WHERE workspace=? ORDER BY state='done',priority DESC,updated DESC LIMIT 100")
    .all(workspace) as Goal[]).map(g => ({ ...g, title: decryptString(g.title, key) }));
  app.get('/api/fleet/:workspace/summary', (req, res) => {
    const workspace = scopeFrom(req);
    const latest = db.prepare("SELECT * FROM fleet_messages WHERE workspace=? AND kind='briefing' ORDER BY seq DESC LIMIT 1")
      .get(workspace) as Message | undefined;
    const activity = db.prepare(`SELECT delivery,count(*) AS count FROM fleet_messages WHERE workspace=? AND at>?
      GROUP BY delivery ORDER BY delivery`).all(workspace, Date.now() - day);
    res.json({ workspace, latest: latest ? publicMessage(latest) : null, activity,
      priorities: goals(workspace).filter(g => g.state === 'open').slice(0, 5) });
  });
  app.get('/api/fleet/:workspace/goals', (req, res) => res.json({ goals: goals(scopeFrom(req)) }));
  app.post('/api/fleet/:workspace/goals', (req, res) => {
    const workspace = scopeFrom(req);
    const { title, agent, priority, state = 'open', id = randomUUID() } = req.body || {};
    if (!validAgent(agent) || !validText(title, 220) || !Number.isInteger(priority) || priority < 1 || priority > 5 ||
        !['open', 'done'].includes(state) || typeof id !== 'string' || !idPattern.test(id)) throw new FleetError(400, 'Invalid operational goal.');
    db.transaction(() => {
      if (db.prepare('SELECT 1 FROM fleet_goals WHERE id=? AND workspace<>?').get(id, workspace)) throw new FleetError(404, 'Goal unavailable.');
      if (!db.prepare('SELECT 1 FROM fleet_goals WHERE id=?').get(id) && goals(workspace).length >= 100)
        throw new FleetError(429, 'Workspace goal limit reached.');
      db.prepare(`INSERT INTO fleet_goals VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,agent=excluded.agent,priority=excluded.priority,state=excluded.state,updated=excluded.updated`)
        .run(id, workspace, encryptString(title.trim(), key), agent, priority, state, Date.now());
      writeAudit(db, 'owner', 'fleet-goal-' + state, id, '');
    }).immediate();
    res.json({ id });
  });

  function briefing(workspace: string, category: string, idem: string, health?: Awaited<ReturnType<typeof readHealth>>) {
    const active = goals(workspace).filter(g => g.state === 'open').slice(0, 5);
    const findings = db.prepare(`SELECT * FROM fleet_messages WHERE workspace=? AND kind='observation' AND at>?
      ORDER BY priority DESC,seq DESC LIMIT 5`).all(workspace, Date.now() - day) as Message[];
    const failures = db.prepare("SELECT count(*) FROM fleet_messages WHERE workspace=? AND delivery='dead' AND at>?")
      .pluck().get(workspace, Date.now() - day);
    const overdue = db.prepare("SELECT count(*) FROM fleet_messages WHERE workspace=? AND delivery='leased' AND retry_at<=?")
      .pluck().get(workspace, Date.now());
    const sampled = new Date().toISOString();
    const evidence: Evidence[] = findings.flatMap(m => content(m).evidence);
    evidence.push({ id: 'message-delivery:' + sampled, at: sampled, source: 'hub:workspace-message-delivery', classification, confidence: 1 });
    if (health) evidence.push({ id: 'fleet-health:' + sampled, at: sampled, source: 'hub:registered-service-state', classification, confidence: 1 });
    const text = [
      synthetic ? 'Synthetic fixture briefing.' : 'Executive briefing.',
      health ? `Fleet-wide health snapshot: ${health.online} reachable, ${health.running} running, ${health.warning} reporting warnings, ${health.pending} pending approvals reported by ${health.checked} responding services.` : 'Live fleet health and approvals were unavailable for this briefing.',
      ...active.map(g => `Priority ${g.priority}: ${g.title} (${g.agent}).`),
      ...findings.map(m => content(m).text),
      `${failures} undelivered Fleet messages in the past 24 hours. ${overdue} turns due for retry.`,
      failures ? 'Suggested next action: review undelivered threads and check the relevant specialist channels. Resource estimate unavailable.' : 'No specialist capacity estimate is available.',
      findings.length ? 'Business outcomes require independent verification.' : 'No scoped observations were recorded in the past 24 hours.',
    ].join(' ').slice(0, 1950);
    const thread = randomUUID();
    const m = add({ workspace, thread, origin: 'commander', target: 'owner', kind: 'briefing',
      text, evidence, priority: findings[0]?.priority ?? 3,
      idem: category + ':' + idem, speech: true });
    if (m.thread === thread) signal('BriefingReady', 'commander', m.id);
    return m;
  }
  app.post('/api/fleet/:workspace/briefing', async (req, res) => {
    const workspace = scopeFrom(req);
    const id = req.body?.requestId;
    if (typeof id !== 'string' || !keyPattern.test(id)) throw new FleetError(400, 'Invalid briefing request.');
    const health = await readHealth();
    res.status(201).json(publicMessage(db.transaction(() => briefing(workspace, 'manual', id, health)).immediate()));
  });

  app.get('/api/fleet/:workspace/routines', (req, res) => {
    const workspace = scopeFrom(req);
    res.json({ timezone, enabled: scheduleEnabled, routines: routines.map((name) =>
      db.prepare('SELECT name,time,active FROM fleet_routines WHERE workspace=? AND name=?').get(workspace, name) ??
      { name, time: name === 'evening' ? '18:30' : '07:00', active: 0 }) });
  });
  app.put('/api/fleet/:workspace/routines/:name', (req, res) => {
    const workspace = scopeFrom(req);
    const name = req.params.name;
    const { time, active } = req.body || {};
    if (!routines.some(r => r === name) || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        typeof active !== 'boolean') throw new FleetError(400, 'Invalid routine.');
    if (active && !scheduleEnabled) throw new FleetError(409, 'The Fleet routine worker is disabled on this host.');
    db.transaction(() => {
      db.prepare(`INSERT INTO fleet_routines(workspace,name,time,active) VALUES(?,?,?,?)
        ON CONFLICT(workspace,name) DO UPDATE SET time=excluded.time,active=excluded.active`).run(workspace, name, time, Number(active));
      writeAudit(db, 'owner', active ? 'fleet-routine-activated' : 'fleet-routine-disabled', workspace + ':' + name, time);
    }).immediate();
    res.json({ active });
  });

  // Fleet voice lifecycle is provided below. The synthesis queue and playback lease are separate.
  db.exec(`CREATE TABLE IF NOT EXISTS fleet_draft_reviews (
    message_id TEXT PRIMARY KEY, decision TEXT NOT NULL, at INTEGER NOT NULL
  )`);
  app.get('/api/fleet/drafts', (_req, res) => {
    const rows = db.prepare(`SELECT m.* FROM fleet_messages m LEFT JOIN fleet_draft_reviews r ON r.message_id=m.id
      WHERE m.kind='draft' AND r.message_id IS NULL ORDER BY m.priority DESC,m.seq DESC LIMIT 50`).all() as Message[];
    res.json({ drafts: rows.map(publicMessage) });
  });
  app.post('/api/fleet/:workspace/drafts/:id', (req, res) => {
    const workspace = scopeFrom(req);
    const m = find(workspace, req.params.id);
    if (!m || m.kind !== 'draft') throw new FleetError(404, 'Draft unavailable.');
    const decision = req.body?.decision;
    if (!['reviewed', 'rejected'].includes(decision)) throw new FleetError(400, 'Choose a review decision.');
    db.transaction(() => {
      const result = db.prepare('INSERT OR IGNORE INTO fleet_draft_reviews VALUES(?,?,?)').run(m.id, decision, Date.now());
      if (result.changes) signal('DraftReviewed', 'owner', m.id);
    }).immediate();
    res.json({ ok: true });
  });

  type AudioLease = { id: string; workspace: string; message: string; agent: string; sid: string;
    owner: number; playing: boolean; deadline: number; cancel: () => void };
  let audio: AudioLease | null = null;

  function release(turn: AudioLease, outcome: 'ended' | 'interrupted' | 'text') {
    if (audio !== turn) return;
    audio = null;
    if (outcome !== 'ended') turn.cancel();
    db.prepare('UPDATE fleet_messages SET speech=? WHERE id=?').run(outcome, turn.message);
    const event = outcome === 'ended' ? 'SpeechEnded' : outcome === 'text' ? 'SpeechUnavailable' : 'SpeechInterrupted';
    signal(event, turn.agent, turn.message);
  }

  const categoryOf = (m: Message) => m.kind === 'briefing' ? m.idem.split(':')[0] : m.kind;
  const eligible = (m: Message, settings: Settings) => !settings.muted && settings.mode !== 'silent' &&
    (settings.mode !== 'commander' || m.origin === 'commander') && settings.agents[m.origin] !== 'mute' &&
    !settings.categories.includes(categoryOf(m));

  app.put('/api/fleet/settings', (req, res) => {
    const user = owner(req);
    const settings = pref(user.id);
    const { mode, muted, agent, permission, category } = req.body || {};
    if (mode !== undefined && !['ask', 'open', 'commander', 'silent'].includes(mode)) throw new FleetError(400, 'Invalid voice mode.');
    if (muted !== undefined && typeof muted !== 'boolean') throw new FleetError(400, 'Invalid mute setting.');
    if (agent !== undefined && (!validAgent(agent) || !['mute', 'allow', 'default'].includes(permission)))
      throw new FleetError(400, 'Invalid agent preference.');
    if (category !== undefined && !['manual', ...routines, 'suggestion', 'draft'].includes(category))
      throw new FleetError(400, 'Invalid briefing category.');
    if (mode !== undefined) settings.mode = mode;
    if (muted !== undefined) settings.muted = muted;
    if (agent !== undefined) {
      if (permission === 'default') delete settings.agents[agent];
      else settings.agents[agent] = permission;
    }
    if (category !== undefined) settings.categories = [...new Set([...settings.categories, category])];
    if (req.body?.clearCategories === true) settings.categories = [];
    savePref(user.id, settings);
    if (audio && audio.owner === user.id && (mode !== undefined || muted === true ||
        (permission === 'mute' && audio.agent === agent) || category !== undefined)) release(audio, 'interrupted');
    signal(muted || permission === 'mute' || mode === 'silent' || category ? 'OwnerPermissionRevoked' : 'OwnerPermissionGranted',
      'owner', 'fleet-voice');
    res.json(settings);
  });

  app.post('/api/fleet/speech/stop', (req, res) => {
    if (audio?.owner === owner(req).id) release(audio, 'interrupted');
    db.prepare("UPDATE fleet_messages SET speech='interrupted' WHERE speech='pending'").run();
    signal('OwnerPermissionRevoked', 'owner', 'fleet-voice-stop');
    res.json({ ok: true });
  });

  app.post('/api/fleet/:workspace/speech/:id', async (req, res) => {
    const workspace = scopeFrom(req);
    const user = owner(req);
    const m = find(workspace, req.params.id);
    if (!m || !validAgent(m.origin)) throw new FleetError(404, 'Speech request unavailable.');
    const { action, auto, turnId, stream } = req.body || {};
    if (action === 'request') {
      if (m.expires <= Date.now() || m.speech === 'preparing') throw new FleetError(409, 'This message is outside the replay window or already playing.');
      db.prepare("UPDATE fleet_messages SET speech='pending',later=0 WHERE id=?").run(m.id);
      signal('SpeechRequested', 'owner', m.id);
      return res.json({ ok: true });
    }
    if (['started', 'ended', 'interrupt', 'heartbeat'].includes(action)) {
      const current = audio;
      if (!current || current.id !== turnId || current.sid !== user.sid || current.message !== m.id || current.workspace !== workspace)
        throw new FleetError(409, 'The playback lease has ended.');
      if (action === 'started' && !current.playing) {
        current.playing = true;
        signal('SpeechStarted', m.origin, m.id);
      }
      if (action === 'heartbeat' || action === 'started') current.deadline = Date.now() + 12000;
      if (action === 'ended') release(current, current.playing ? 'ended' : 'text');
      if (action === 'interrupt') release(current, 'interrupted');
      return res.json({ ok: true });
    }
    if (m.speech !== 'pending' || m.expires <= Date.now()) throw new FleetError(409, 'Speech request expired or resolved.');
    if (action === 'later' || action === 'dismiss' || action === 'read') {
      db.prepare('UPDATE fleet_messages SET speech=?, later=? WHERE id=?')
        .run(action === 'later' ? 'pending' : action === 'read' ? 'text' : 'dismissed', action === 'later' ? Date.now() + 15 * 60000 : 0, m.id);
      return res.json({ ok: true });
    }
    if (action !== 'allow' && action !== 'always') throw new FleetError(400, 'Unknown speech action.');
    const settings = pref(user.id);
    if (!eligible(m, settings) || (auto === true && !(settings.mode === 'open' || settings.agents[m.origin] === 'allow' ||
      settings.mode === 'commander'))) throw new FleetError(403, 'Current preferences require consent or suppress this voice.');
    if (audio) throw new FleetError(409, 'Another Fleet turn has the playback lease.');
    if (action === 'always') {
      settings.agents[m.origin] = 'allow';
      savePref(user.id, settings);
    }
    signal('OwnerPermissionGranted', 'owner', m.id);
    const turn: AudioLease = { id: randomUUID(), workspace, agent: m.origin, owner: user.id, sid: user.sid,
      message: m.id, playing: false, deadline: Date.now() + 60000, cancel: () => {} };
    audio = turn;
    db.prepare("UPDATE fleet_messages SET speech='preparing' WHERE id=?").run(m.id);
    res.once('close', () => { if (!res.writableFinished) release(turn, 'interrupted'); });
    if (stream === true) {
      res.set({ 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' });
      res.write(JSON.stringify({ type: 'lease', turnId: turn.id }) + '\n');
    }
    const finish = (result: { spoken: boolean; reason: string; turnId?: string }) => {
      if (stream !== true) return res.json(result);
      if (!res.destroyed) res.end(JSON.stringify({ type: 'done', spoken: result.spoken, reason: result.reason }) + '\n');
    };
    const onChunk = stream === true ? (chunk: VoiceChunk) => {
      if (audio !== turn || res.destroyed || !chunk.wavBase64) return;
      if (res.writableLength > 4_000_000) {
        release(turn, 'interrupted');
        res.destroy();
        return;
      }
      res.write(JSON.stringify({ type: 'chunk', chunk }) + '\n');
    } : undefined;
    try {
      const result = await voice.speak({ agent: m.origin, text: content(m).text.slice(0, 2000),
        registeredOnly: true, onChunk, onStart: id => { turn.cancel = () => { voice.cancel(id); }; } });
      if (audio !== turn) return finish({ spoken: false, reason: 'Speech interrupted.' });
      if (!result.spoken) {
        release(turn, 'text');
        return finish({ spoken: false, reason: result.reason });
      }
      turn.deadline = Date.now() + 12000;
      finish({ ...result, turnId: turn.id });
    } catch {
      release(turn, 'text');
      finish({ spoken: false, reason: 'Registered voice unavailable. The transcript is ready to read.' });
    }
  });

  const workflow = registerFleetWorkflows(app, db, {
    enabled: env.INDUS_FLEET_WORKFLOWS === '1' && env.INDUS_HOLD_JOBS !== '1',
    eventNames: Object.keys(reactions),
    queue: (step) => {
      const observation = step.evidenceId ? find(step.workspace, step.evidenceId) : undefined;
      return deliver({ workspace: step.workspace, thread: step.thread, origin: 'hub', target: step.agent,
        kind: 'instruction', text: observation ? content(observation).text : 'Review the scoped workflow intake.',
        evidence: observation ? content(observation).evidence : [], idem: `workflow:${step.run}:${step.position}:${step.attempt}` }).id;
    },
    status: (id, workspace) => {
      const message = find(workspace, id);
      if (!message || message.delivery === 'dead') return 'failed';
      if (message.delivery !== 'delivered') return 'queued';
      const reply = db.prepare('SELECT kind FROM fleet_messages WHERE workspace=? AND origin=? AND idem=?')
        .pluck().get(workspace, message.target, 'reply:' + id);
      return reply && reply !== 'unavailable' ? 'done' : 'failed';
    },
    revoke: (id, workspace) => {
      db.prepare("UPDATE fleet_messages SET delivery='dead',lease=NULL WHERE id=? AND workspace=? AND delivery IN ('queued','leased')").run(id, workspace);
    },
    emit: signal,
    availableEvidence: (workspace, id) => find(workspace, id)?.kind === 'observation',
  });

  db.prepare("UPDATE fleet_messages SET speech='interrupted' WHERE speech='preparing'").run();
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const tick = async () => {
    const now = Date.now();
    if (audio && (audio.deadline <= now || !db.prepare('SELECT 1 FROM sessions WHERE id=? AND expires_at>?').get(audio.sid, now))) {
      release(audio, 'interrupted');
    }
    db.transaction(() => sweep(now)).immediate();
    if (opsFlag(db, 'emergency') === '1') return;
    for (const [workspace, sources] of eventBindings) {
      db.transaction(() => ingest(workspace, sources, now)).immediate();
    }
    if (!scheduleEnabled && env.INDUS_FLEET_WORKFLOWS !== '1') return;
    const stamp = Object.fromEntries(clock.formatToParts(now).map(p => [p.type, p.value]));
    const today = [stamp.year, stamp.month, stamp.day].join('-');
    const time = stamp.hour + ':' + stamp.minute;
    workflow.run(now, today, time);
    if (!scheduleEnabled) return;
    const due = db.prepare('SELECT workspace,name FROM fleet_routines WHERE active=1 AND time=? AND (last_day IS NULL OR last_day<>?)')
      .all(time, today) as { workspace: string; name: string }[];
    const health = due.length ? await readHealth() : undefined;
    if (opsFlag(db, 'emergency') === '1') return;
    for (const row of due) {
      if (row.name === 'weekly' && stamp.weekday !== 'Sun') continue;
      db.transaction(() => {
        briefing(row.workspace, row.name, today, health);
        db.prepare('UPDATE fleet_routines SET last_day=? WHERE workspace=? AND name=?').run(today, row.workspace, row.name);
      }).immediate();
    }
  };
  let ticking = false;
  const interval = setInterval(() => {
    if (ticking) return;
    ticking = true;
    void tick().catch(error => {
      if (!(error instanceof FleetError && error.status === 429)) console.error('Fleet maintenance failed. Pending work will retry.');
    }).finally(() => { ticking = false; });
  }, 3000);
  interval.unref();
  const handleError: import('express').ErrorRequestHandler = (error, _req, res, next) => {
    if (!(error instanceof FleetError)) return next(error);
    res.status(error.status).json({ error: error.message });
  };
  app.use(handleError);
  return { close: () => clearInterval(interval), tick, stopVoice: () => { if (audio) release(audio, 'interrupted'); } };
}

class FleetError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
