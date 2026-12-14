import { prepareReview } from './improvement';
import type { Express, RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { subscribe } from './assessment-events';
import { Assessments, objective, subscriptions } from './assessments';
import { signedSummary } from './assessment-summary';
import { commanderPlan, configuredReaders } from './readers';
import { WORKSPACES } from './owner';
import { dailyPlan } from './daily';
import { writeAudit } from './orchestration';

type Sqlite = InstanceType<typeof Database>;
const templates: Record<string, string[]> = {
  briefing: [],
  planning: [],
  evening: [],
  weekly: [],
  performance: ['traffic', 'subscriptions', 'revenue', 'expenses'],
  'server-health': ['site-failures'],
  security: ['security-alerts'],
  'backup-verification': ['backup-failures'],
  'website-health': ['site-failures', 'seo-issues'],
  leads: ['leads', 'follow-ups'],
  email: ['mailforge'],
  inquiries: ['new-inquiries', 'follow-ups'],
  'project-progress': ['project-blockers', 'github-open', 'goals', 'education'],
  competitors: ['campaigns'],
  revenue: ['revenue', 'expenses', 'open-invoices'],
};

export function scheduleTick(db: Sqlite, engine: Assessments, now: Date) {
  const armed = db.prepare('SELECT workspace, template FROM assessment_schedules').all() as {
    workspace: string;
    template: string;
  }[];
  for (const { workspace, template } of armed) {
    const pref = dailyPlan(db, workspace, now)?.find((t) => t.id === (template === 'weekly' ? 'evening' : template));
    if (!pref?.matchesMinute || !Object.hasOwn(templates, template)) continue;
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: pref.timeZone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const fields = Object.fromEntries(format.formatToParts(now).map((p) => [p.type, p.value]));
    if (template === 'weekly' && fields.weekday !== 'Sun') continue;
    const selected = templates[template];
    const day = [fields.year, fields.month, fields.day].join('-');
    engine.create(day, [workspace], pref.priority, 'daily.' + template, selected.length ? selected : undefined);
  }
}

export function registerAssessments(
  app: Express,
  db: Sqlite,
  user: RequestHandler,
  env: NodeJS.ProcessEnv,
  ownerKey: Buffer,
) {
  const engine = new Assessments(db, configuredReaders(db, env));
  db.exec(
    'CREATE TABLE IF NOT EXISTS assessment_schedules(workspace TEXT,template TEXT,PRIMARY KEY(workspace,template))',
  );
  const lab = env.INDUS_PHASE2_LAB === '1' && env.NODE_ENV !== 'production' && env.INDUS_HOLD_JOBS !== '1';
  const consume = lab && env.INDUS_EVENT_WORKSPACE ? subscribe(db, engine, env.INDUS_EVENT_WORKSPACE) : undefined;
  const run = () =>
    void engine.run().catch(() => console.error('Assessment worker failed. Pending leases will retry.'));
  const scoped = (workspace: string) => WORKSPACES.some((w) => w.id === workspace);
  app.use('/api/v2', user, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/v2/assessments', (_req, res) => res.json({ objective, missions: engine.history() }));
  app.get('/api/v2/assessments/:id', (req, res) => {
    const report = engine.report(req.params.id);
    if (!report) return res.sendStatus(404);
    res.json(report);
  });
  app.get('/api/v2/assessments/:id/summary', (req, res) => {
    if (typeof req.query.workspace !== 'string' || !scoped(req.query.workspace)) return res.sendStatus(400);
    const envelope = signedSummary(engine, ownerKey, req.params.id, req.query.workspace);
    if (!envelope) return res.sendStatus(404);
    res.json(envelope);
  });
  app.post('/api/v2/assessments', async (req, res) => {
    const { requestId, workspaces, priority, goal } = req.body || {};
    if (goal !== undefined && goal !== objective) return res.sendStatus(400);
    try {
      const scopes = workspaces === undefined ? WORKSPACES.map((w) => w.id) : workspaces;
      if (!Array.isArray(scopes) || !scopes.length || scopes.length > 4 || !scopes.every(scoped))
        return res.sendStatus(400);
      const planned = await commanderPlan(db, env, scopes);
      const id = engine.create(requestId, scopes, priority, 'assess', undefined, planned);
      res.status(202).json({ id });
      run();
    } catch (e) {
      res.sendStatus(e instanceof Error && e.message === 'Invalid request' ? 400 : 409);
    }
  });
  app.post('/api/v2/assessments/:id/cancel', (req, res) => res.sendStatus(engine.cancel(req.params.id) ? 200 : 409));
  app.post('/api/v2/assessments/:id/replay', (req, res) => {
    if (req.body?.approve !== true) return res.sendStatus(403);
    if (!Number.isSafeInteger(req.body.task) || !engine.replay(req.params.id, req.body.task))
      return res.sendStatus(409);
    res.sendStatus(202);
    run();
  });
  app.post('/api/v2/proposals/:id/prepare', (req, res) => {
    if (req.body?.approve !== true) return res.sendStatus(403);
    const proposal = engine.proposals().find((item) => item.id === req.params.id);
    if (!proposal) return res.sendStatus(404);
    const artifacts = prepareReview(proposal);
    writeAudit(db, 'owner', 'prepare-review', proposal.id, 'Local artifacts only');
    res.json(artifacts);
  });
  app.get('/api/v2/dead-letters', (_req, res) => res.json({ tasks: engine.deadLetters() }));
  app.get('/api/v2/workforce', (_req, res) =>
    res.json({ agents: engine.workforce(), proposals: engine.proposals(), subscriptions }),
  );
  app.get('/api/v2/workspaces/:workspace/tools', (req, res) => {
    if (!scoped(req.params.workspace)) return res.sendStatus(404);
    res.json({ tools: engine.tools(req.params.workspace) });
  });
  app.put('/api/v2/workspaces/:workspace/schedules/:template', (req, res) => {
    const { workspace, template } = req.params;
    if (!scoped(workspace) || !Object.hasOwn(templates, template)) return res.sendStatus(404);
    if (typeof req.body?.enabled !== 'boolean') return res.sendStatus(400);
    if (req.body.enabled && (!lab || req.body.approve !== true)) return res.sendStatus(403);
    db.transaction(() => {
      db.prepare(
        req.body.enabled
          ? 'INSERT OR IGNORE INTO assessment_schedules VALUES(?,?)'
          : 'DELETE FROM assessment_schedules WHERE workspace=? AND template=?',
      ).run(workspace, template);
      writeAudit(db, 'owner', req.body.enabled ? 'arm-assessment' : 'disarm-assessment', template, workspace);
    })();
    res.json({ armed: req.body.enabled, lab });
  });
  // Owner-originated event replay has no arbitrary target, URL, payload or agent credentials.
  app.post('/api/v2/events', (req, res) => {
    const { source, kind, workspace, eventId } = req.body || {};
    if (typeof kind !== 'string') return res.sendStatus(400);
    try {
      const id = engine.receive(source, kind, workspace, eventId);
      res.status(202).json({ id });
      run();
    } catch {
      res.sendStatus(409);
    }
  });
  setInterval(() => {
    if (lab) {
      try {
        consume?.();
        scheduleTick(db, engine, new Date());
      } catch (error) {
        if (!(error instanceof Error && error.message === 'Paused or capacity reached'))
          console.error('Assessment tick failed');
      }
    }
    run();
  }, 5000).unref();
  return engine;
}
