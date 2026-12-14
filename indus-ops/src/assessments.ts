import { proposeImprovement } from './improvement';
import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { assessmentTools, FLEET_CATALOG, validReading, type Reading, type AssessmentTool } from '@indus/bot-core';
import { WORKSPACES } from './owner';
import { ensureOrchestration, writeAudit } from './orchestration';
import { keyOf, limits, type Readers } from './readers';

type Sqlite = InstanceType<typeof Database>;
type Task = {
  parent: number | null;
  id: number;
  mission: string;
  workspace: string;
  tool: string;
  agent: string;
  status: string;
  attempts: number;
  generation: number;
  value: number | null;
  source: string | null;
  observed: number | null;
};
export const subscriptions: Record<string, [string, string]> = {
  'sites.down': ['monitor', 'project-blockers'],
  'security.alert': ['security', 'project-blockers'],
  'lead.found': ['leads', 'clients'],
  'crm.followup': ['crm', 'follow-ups'],
  'analytics.decline': ['analytics', 'campaigns'],
  'backup.failed': ['backup', 'project-blockers'],
};
const reactions: Record<string, string> = {
  'site-failures': 'sites.down',
  'security-alerts': 'security.alert',
  'backup-failures': 'backup.failed',
};
const remediation: Record<string, [number, string]> = {
  'site-failures': [5, 'Investigate failed site checks'],
  'security-alerts': [5, 'Review security alerts'],
  'backup-failures': [5, 'Investigate backup failures'],
  'invalid-carriers': [4, 'Check rejected carrier rows'],
  'search-errors': [4, 'Investigate carrier search failures'],
  'dispatch-backlog': [4, 'Review unassigned loads'],
  'new-inquiries': [3, 'Prepare customer replies'],
  'open-invoices': [3, 'Review unpaid invoices'],
  'follow-ups': [3, 'Prepare follow-ups'],
  'project-blockers': [3, 'Review project blockers'],
  'seo-issues': [2, 'Review SEO findings'],
};
const specFor = (name: string) => assessmentTools.find((t) => t.name === name)!;
export const objective =
  "Commander, assess all my businesses, identify operational problems, prioritize today's work and prepare an executive report.";

export class Assessments {
  private active = new Map<number, AbortController>();
  private pumping?: Promise<void>;

  constructor(
    private db: Sqlite,
    private readers: Readers,
  ) {
    ensureOrchestration(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS assessments(
        id TEXT PRIMARY KEY, request TEXT UNIQUE NOT NULL, intent TEXT NOT NULL, scopes TEXT NOT NULL,
        priority INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, finished INTEGER);
      CREATE TABLE IF NOT EXISTS assessment_tasks(
        id INTEGER PRIMARY KEY, mission TEXT NOT NULL, workspace TEXT NOT NULL, tool TEXT NOT NULL, agent TEXT NOT NULL,
        status TEXT NOT NULL, attempts INTEGER DEFAULT 0, generation INTEGER DEFAULT 0, due INTEGER DEFAULT 0,
        lease INTEGER DEFAULT 0, ticket TEXT, value INTEGER, source TEXT, observed INTEGER, elapsed INTEGER DEFAULT 0,
        parent INTEGER, UNIQUE(mission,workspace,tool));
      CREATE INDEX IF NOT EXISTS assessment_due ON assessment_tasks(status,due);
      CREATE TABLE IF NOT EXISTS assessment_events(
        id INTEGER PRIMARY KEY, mission TEXT NOT NULL, workspace TEXT NOT NULL, task INTEGER, kind TEXT NOT NULL,
        at INTEGER NOT NULL, generation INTEGER NOT NULL, UNIQUE(task,kind,generation));
      CREATE TABLE IF NOT EXISTS assessment_attempts(
        ticket TEXT PRIMARY KEY, task INTEGER NOT NULL, agent TEXT NOT NULL, result TEXT NOT NULL,
        started INTEGER NOT NULL, elapsed INTEGER, attempt INTEGER NOT NULL);
    `);
  }

  private stopped() {
    return this.db.prepare("SELECT value FROM ops_flags WHERE key='emergency'").pluck().get() === '1';
  }

  private registered(spec: Pick<AssessmentTool, 'agent' | 'capability'>) {
    return !!this.db
      .prepare("SELECT 1 FROM bot_tasks WHERE bot_id=? AND task=? AND risk IN ('read','draft')")
      .get(spec.agent, spec.capability);
  }

  tools(workspace: string) {
    return assessmentTools
      .filter((t) => t.workspaces.includes(workspace))
      .map(({ query, ...t }) => ({
        ...t,
        permission: 'assessment.read',
        approval: 'owner-request',
        risk: 'read',
        audit: true,
        input: { workspace, name: t.name },
        output: {
          value: 'nonnegative integer',
          observed: 'epoch ms',
          source: ['snapshot', 'sqlite', 'synthetic', 'api'],
        },
        limits,
        registered: this.registered(t),
        configured: this.readers.has(keyOf(workspace, t.name)),
        lastResult:
          this.db
            .prepare('SELECT status FROM assessment_tasks WHERE workspace=? AND tool=? ORDER BY id DESC LIMIT 1')
            .pluck()
            .get(workspace, t.name) ?? 'unknown',
      }));
  }

  private enqueue(
    mission: string,
    workspace: string,
    spec: AssessmentTool,
    parent: number | null = null,
    permitted = true,
  ) {
    if (!spec.workspaces.includes(workspace)) return;
    const status =
      permitted && this.registered(spec) && this.readers.has(keyOf(workspace, spec.name)) ? 'ready' : 'unavailable';
    const result = this.db
      .prepare('INSERT OR IGNORE INTO assessment_tasks(mission,workspace,tool,agent,status,parent) VALUES(?,?,?,?,?,?)')
      .run(mission, workspace, spec.name, spec.agent, status, parent);
    if (result.changes) this.event(mission, workspace, Number(result.lastInsertRowid), status, 0);
  }

  private event(mission: string, workspace: string, task: number | null, kind: string, generation: number) {
    this.db
      .prepare('INSERT OR IGNORE INTO assessment_events(mission,workspace,task,kind,at,generation) VALUES(?,?,?,?,?,?)')
      .run(mission, workspace, task, kind, Date.now(), generation);
  }

  create(request: string, scopes: string[], priority = 3, intent = 'assess', selected?: string[], planned?: string[]) {
    if (
      typeof request !== 'string' ||
      !/^[a-zA-Z0-9_.:-]{1,120}$/.test(request) ||
      !Number.isInteger(priority) ||
      priority < 1 ||
      priority > 5 ||
      !Array.isArray(scopes) ||
      !scopes.length ||
      scopes.length > WORKSPACES.length ||
      new Set(scopes).size !== scopes.length ||
      scopes.some((scope) => !WORKSPACES.some((w) => w.id === scope))
    )
      throw Error('Invalid request');
    const hash = createHash('sha256')
      .update(JSON.stringify([intent, [...scopes].sort(), request]))
      .digest('hex');
    return this.db
      .transaction(() => {
        const prior = this.db.prepare('SELECT id FROM assessments WHERE request=?').pluck().get(hash) as
          | string
          | undefined;
        if (prior) return prior;
        if (
          this.stopped() ||
          Number(this.db.prepare("SELECT count(*) FROM assessments WHERE state='open'").pluck().get()) >= limits.maxOpen
        )
          throw Error('Paused or capacity reached');
        const id = randomUUID();
        this.db
          .prepare("INSERT INTO assessments VALUES(?,?,?,?,?,'open',?,NULL)")
          .run(id, hash, intent, JSON.stringify(scopes), priority, Date.now());
        for (const workspace of scopes) {
          for (const spec of assessmentTools) {
            if (!selected || selected.includes(spec.name))
              this.enqueue(id, workspace, spec, null, !planned || planned.includes(spec.name));
          }
        }
        if (Object.hasOwn(subscriptions, intent)) this.event(id, scopes[0], null, intent, 0);
        writeAudit(this.db, 'commander', 'assessment-created', id, intent);
        this.finish(id);
        return id;
      })
      .immediate();
  }

  receive(source: string, kind: string, workspace: string, eventId: string) {
    if (!Object.hasOwn(subscriptions, kind) || subscriptions[kind][0] !== source) throw Error('Unsupported event');
    const target = subscriptions[kind][1];
    if (
      !assessmentTools.some((t) => t.agent === source && t.workspaces.includes(workspace)) ||
      !specFor(target).workspaces.includes(workspace)
    )
      throw Error('Not in scope');
    return this.create(eventId, [workspace], 4, kind, [target]);
  }

  private finish(id: string) {
    const pending = this.db
      .prepare("SELECT 1 FROM assessment_tasks WHERE mission=? AND status IN ('running','ready')")
      .get(id);
    if (!pending)
      this.db
        .prepare("UPDATE assessments SET state='reported', finished=? WHERE id=? AND state='open'")
        .run(Date.now(), id);
  }

  private claim() {
    return this.db
      .transaction(() => {
        const now = Date.now();
        const expired = this.db
          .prepare("SELECT * FROM assessment_tasks WHERE status='running' AND lease<=?")
          .all(now) as Task[];
        for (const task of expired) {
          this.db
            .prepare(
              "UPDATE assessment_attempts SET result='interrupted', elapsed=?-started WHERE task=? AND result='running'",
            )
            .run(now, task.id);
          this.fail(task);
          this.finish(task.mission);
        }
        if (
          this.stopped() ||
          Number(this.db.prepare("SELECT count(*) FROM assessment_tasks WHERE status='running'").pluck().get()) >=
            limits.concurrent
        )
          return;
        const task = this.db
          .prepare(
            `SELECT t.* FROM assessment_tasks t JOIN assessments m ON t.mission=m.id
        WHERE m.state='open' AND t.status='ready' AND t.due<=?
        AND NOT EXISTS (SELECT 1 FROM assessment_tasks r WHERE r.status='running' AND r.agent=t.agent)
        ORDER BY m.priority DESC, t.id LIMIT 1`,
          )
          .get(now) as Task | undefined;
        if (!task) return;
        const ticket = randomUUID();
        this.db
          .prepare("UPDATE assessment_tasks SET status='running', attempts=attempts+1, ticket=?, lease=? WHERE id=?")
          .run(ticket, now + limits.timeoutMs + 5000, task.id);
        this.db
          .prepare("INSERT INTO assessment_attempts VALUES(?,?,?,'running',?,NULL,?)")
          .run(ticket, task.id, task.agent, now, ++task.attempts);
        return { task, ticket };
      })
      .immediate();
  }

  private fail(task: Task) {
    const status = task.attempts >= limits.attempts ? 'dead' : 'ready';
    this.db
      .prepare('UPDATE assessment_tasks SET status=?, due=?, ticket=NULL WHERE id=?')
      .run(status, Date.now() + 1000 * 2 ** task.attempts, task.id);
    this.event(
      task.mission,
      task.workspace,
      task.id,
      status === 'dead' ? 'dead' : 'retry-' + task.attempts,
      task.generation,
    );
  }

  private async execute(task: Task, ticket: string) {
    const started = Date.now();
    const controller = new AbortController();
    this.active.set(task.id, controller);
    const timeout = setTimeout(() => controller.abort(), limits.timeoutMs);
    let result: Reading | null | undefined;
    try {
      const read = this.readers.get(keyOf(task.workspace, task.tool));
      if (!read || !this.registered(specFor(task.tool))) result = null;
      else {
        const reading = await Promise.race([
          read(controller.signal),
          new Promise<never>((_, reject) =>
            controller.signal.addEventListener('abort', () => reject(Error('Aborted')), { once: true }),
          ),
        ]);
        if (reading === null || validReading(reading, Date.now())) result = reading;
      }
    } catch {
      /* Never store raw provider errors or payloads. */
    } finally {
      clearTimeout(timeout);
      this.active.delete(task.id);
    }
    this.db
      .transaction(() => {
        if (
          !this.db
            .prepare("SELECT 1 FROM assessment_tasks WHERE id=? AND ticket=? AND status='running'")
            .get(task.id, ticket)
        )
          return;
        const elapsed = Date.now() - started;
        const status = this.stopped()
          ? 'paused'
          : result === undefined
            ? 'failed'
            : result === null
              ? 'unavailable'
              : 'observed';
        this.db
          .prepare('UPDATE assessment_attempts SET result=?, elapsed=? WHERE ticket=?')
          .run(status, elapsed, ticket);
        if (status === 'paused') {
          this.db
            .prepare("UPDATE assessment_tasks SET status='ready', attempts=attempts-1, ticket=NULL WHERE id=?")
            .run(task.id);
        } else if (status === 'failed') this.fail(task);
        else {
          this.db
            .prepare(
              'UPDATE assessment_tasks SET status=?, value=?, source=?, observed=?, elapsed=?, ticket=NULL WHERE id=?',
            )
            .run(status, result?.value ?? null, result?.source ?? null, result?.observed ?? null, elapsed, task.id);
          this.event(task.mission, task.workspace, task.id, status, task.generation);
          const kind = reactions[task.tool];
          if (kind && result?.value && !task.parent) {
            this.event(task.mission, task.workspace, task.id, kind, task.generation);
            this.enqueue(task.mission, task.workspace, specFor(subscriptions[kind][1]), task.id);
          }
        }
        this.finish(task.mission);
      })
      .immediate();
  }

  run() {
    if (!this.pumping) {
      const worker = async () => {
        for (let i = 0; i < 32; i++) {
          const work = this.claim();
          if (!work) return;
          await this.execute(work.task, work.ticket);
        }
      };
      this.pumping = Promise.all(Array.from({ length: limits.concurrent }, worker))
        .then(() => {})
        .finally(() => {
          this.pumping = undefined;
        });
    }
    return this.pumping;
  }

  interrupt() {
    for (const controller of this.active.values()) controller.abort();
  }

  cancel(id: string) {
    return this.db
      .transaction(() => {
        if (
          !this.db
            .prepare("UPDATE assessments SET state='cancelled',finished=? WHERE id=? AND state='open'")
            .run(Date.now(), id).changes
        )
          return false;
        for (const { id: task } of this.db
          .prepare("SELECT id FROM assessment_tasks WHERE mission=? AND status IN ('running','ready')")
          .all(id) as { id: number }[]) {
          this.active.get(task)?.abort();
          this.db
            .prepare(
              "UPDATE assessment_attempts SET result='cancelled',elapsed=?-started WHERE task=? AND result='running'",
            )
            .run(Date.now(), task);
        }
        this.db
          .prepare(
            "UPDATE assessment_tasks SET status='cancelled', ticket=NULL WHERE mission=? AND status IN ('running','ready')",
          )
          .run(id);
        writeAudit(this.db, 'owner', 'assessment-cancel', id, '');
        return true;
      })
      .immediate();
  }

  replay(id: string, task: number) {
    return this.db
      .transaction(() => {
        if (this.stopped() || !this.db.prepare("SELECT 1 FROM assessments WHERE id=? AND state='reported'").get(id))
          return false;
        if (
          Number(this.db.prepare("SELECT count(*) FROM assessments WHERE state='open'").pluck().get()) >= limits.maxOpen
        )
          return false;
        if (
          !this.db
            .prepare(
              "UPDATE assessment_tasks SET generation=generation+1, attempts=0, due=0, status='ready' WHERE mission=? AND id=? AND status='dead' AND generation<2",
            )
            .run(id, task).changes
        )
          return false;
        this.db.prepare("UPDATE assessments SET state='open',finished=NULL WHERE id=?").run(id);
        writeAudit(this.db, 'owner', 'assessment-replay', id, String(task));
        return true;
      })
      .immediate();
  }

  report(id: string) {
    const row = this.db
      .prepare('SELECT id, intent, priority, state, created, finished FROM assessments WHERE id=?')
      .get(id) as
      | { id: string; intent: string; priority: number; state: string; created: number; finished: number | null }
      | undefined;
    if (!row) return null;
    const tasks = this.db
      .prepare(
        `SELECT id, mission, workspace, agent, tool, status, attempts, generation,
      observed, source, value, elapsed, parent FROM assessment_tasks WHERE mission=? ORDER BY id`,
      )
      .all(id) as Task[];
    const plan = tasks
      .flatMap((t) => {
        const action = remediation[t.tool];
        if (t.status !== 'observed' || !action || !t.value) return [];
        return [
          {
            workspace: t.workspace,
            priority: action[0],
            action: action[1],
            evidence: t.id,
            count: t.value,
            source: t.source,
          },
        ];
      })
      .sort((a, b) => b.priority - a.priority);
    const observed = tasks.filter((t) => t.status === 'observed');
    const missing = tasks
      .filter((t) => ['unavailable', 'dead'].includes(t.status))
      .map((t) => ({ workspace: t.workspace, tool: t.tool, status: t.status }));
    const summary = {
      observed: observed.length,
      synthetic: observed.filter((t) => t.source === 'synthetic').length,
      total: tasks.length,
      unavailable: missing.length,
      verifiedBusinessOutcomes: null,
      coverage:
        row.state !== 'reported'
          ? row.state
          : !observed.length
            ? 'unavailable'
            : missing.length
              ? 'partial'
              : 'complete',
    };
    const events = this.db
      .prepare(
        'SELECT id, mission AS correlationId, workspace, task, kind, at, generation FROM assessment_events WHERE mission=? ORDER BY id',
      )
      .all(id);
    const executive = [
      'Assessment ' +
        summary.coverage +
        '. ' +
        observed.length +
        ' of ' +
        tasks.length +
        ' checks returned evidence (' +
        summary.synthetic +
        ' synthetic).',
      ...plan.map(
        (p) => p.workspace + ': ' + p.action + ' (' + p.count + ', ' + p.source + ', evidence ' + p.evidence + ').',
      ),
      missing.length + ' unavailable or exhausted. No business outcomes confirmed.',
    ].join(' ');
    return {
      ...row,
      executive,
      objective: row.intent === 'assess' ? objective : row.intent,
      summary,
      plan,
      missing,
      tasks,
      events,
    };
  }

  history() {
    return this.db
      .prepare('SELECT id,intent,priority,state,created,finished FROM assessments ORDER BY rowid DESC LIMIT 50')
      .all();
  }

  deadLetters() {
    return this.db
      .prepare(
        `SELECT id,mission AS correlationId,workspace,agent,tool,attempts,generation
      FROM assessment_tasks WHERE status='dead' ORDER BY id DESC LIMIT 100`,
      )
      .all();
  }

  workforce() {
    const all = Number(this.db.prepare('SELECT count(*) FROM assessment_attempts').pluck().get());
    const aggregate = this.db
      .prepare(`SELECT count(*) AS attempts, count(*) FILTER(WHERE result='observed') AS completed,
      count(*) FILTER(WHERE result IN ('failed','interrupted')) AS failures,
      count(*) FILTER(WHERE attempt>1) AS retries, avg(elapsed) AS averageMs,
      sum(elapsed) AS workerMs FROM assessment_attempts WHERE agent=?`);
    return Object.keys(FLEET_CATALOG).map((agent) => {
      const stats = aggregate.get(agent) as { attempts: number; completed: number; failures: number; retries: number };
      const fraction = (n: number) => (stats.attempts ? n / stats.attempts : null);
      return {
        agent,
        ...stats,
        successRate: fraction(stats.completed),
        failureRate: fraction(stats.failures),
        retryRate: fraction(stats.retries),
        workload: all ? stats.attempts / all : null,
        verifiedBusinessOutcomes: null,
        approval: 'owner-request',
      };
    });
  }

  proposals() {
    const repeated = this.db
      .prepare(
        `SELECT t.workspace, t.tool, count(*) failures FROM assessment_attempts a
      JOIN assessment_tasks t ON t.id=a.task WHERE a.result IN ('failed','interrupted')
      GROUP BY t.workspace,t.tool HAVING count(*)>=2 ORDER BY failures DESC LIMIT 20`,
      )
      .all() as { workspace: string; tool: string; failures: number }[];
    return repeated.map(({ workspace, tool, failures }) => proposeImprovement(workspace, tool, failures));
  }
}
