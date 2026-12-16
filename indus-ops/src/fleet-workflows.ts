import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Express, Request } from 'express';
import { FLEET_CATALOG } from '@indus/bot-core';
import { WORKSPACES } from './owner';
import { opsFlag, writeAudit } from './orchestration';

type Sqlite = InstanceType<typeof Database>;
type Step = {
  kind: 'review' | 'approval';
  agent?: string;
  dependsOn: number | null;
  condition: 'always' | 'success' | 'failure';
  retries: number;
};
type Definition = { name: string; trigger: 'manual' | 'daily' | 'observation'; time?: string; event?: string; steps: Step[] };
type Stored = { id: string; workspace: string; definition: string; active: number; last_day: string | null };
type Run = { id: string; workflow: string; workspace: string; definition: string; thread: string; state: string;
  source: string; created: number; updated: number };
type State = { position: number; state: string; message: string | null; attempts: number; retry_at: number };
type Queue = (input: {
  workspace: string; thread: string; agent: string; run: string; position: number; attempt: number; evidenceId?: string;
}) => string;
type WorkflowStatus = (id: string, workspace: string) => 'queued' | 'done' | 'failed';
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
const terminal = ['done', 'failed', 'rejected', 'skipped'];

export function validateFleetWorkflow(input: unknown, eventNames: string[]): Definition | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Definition;
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120 ||
      !['manual', 'daily', 'observation'].includes(value.trigger) ||
      (value.trigger === 'daily' && (typeof value.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))) ||
      (value.trigger === 'observation' && (typeof value.event !== 'string' || !eventNames.includes(value.event))) ||
      !Array.isArray(value.steps) || !value.steps.length || value.steps.length > 8) return null;
  const steps: Step[] = [];
  for (const [position, step] of value.steps.entries()) {
    if (!step || !['review', 'approval'].includes(step.kind) || !Number.isInteger(step.retries) || step.retries < 0 || step.retries > 2 ||
        !['always', 'success', 'failure'].includes(step.condition) ||
        (step.dependsOn !== null && (!Number.isInteger(step.dependsOn) || step.dependsOn < 0 || step.dependsOn >= position)) ||
        (step.dependsOn === null && step.condition !== 'always') ||
        (step.kind === 'review' && (typeof step.agent !== 'string' || !Object.hasOwn(FLEET_CATALOG, step.agent))) ||
        (step.kind === 'approval' && step.retries !== 0)) return null;
    steps.push({ kind: step.kind, agent: step.kind === 'review' ? step.agent : undefined,
      dependsOn: step.dependsOn, condition: step.condition, retries: step.retries });
  }
  if (!steps.some(step => step.kind === 'review')) return null;
  return { name: value.name.trim(), trigger: value.trigger, time: value.trigger === 'daily' ? value.time : undefined,
    event: value.trigger === 'observation' ? value.event : undefined, steps };
}

export function registerFleetWorkflows(app: Express, db: Sqlite, options: {
  enabled: boolean; eventNames: string[]; queue: Queue; status: WorkflowStatus;
  revoke: (id: string, workspace: string) => void;
  emit: (event: string, actor: string, id: string) => void;
  availableEvidence: (workspace: string, id: string) => boolean;
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fleet_workflow_definitions (
      id TEXT PRIMARY KEY, workspace TEXT NOT NULL, definition TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, last_day TEXT
    );
    CREATE INDEX IF NOT EXISTS fleet_workflow_scope ON fleet_workflow_definitions(workspace);
    CREATE TABLE IF NOT EXISTS fleet_workflow_runs (
      id TEXT PRIMARY KEY, workflow TEXT NOT NULL, workspace TEXT NOT NULL, definition TEXT NOT NULL, thread TEXT NOT NULL,
      source TEXT NOT NULL, trigger_key TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
      UNIQUE(workflow,trigger_key)
    );
    CREATE TABLE IF NOT EXISTS fleet_workflow_steps (
      run TEXT NOT NULL, position INTEGER NOT NULL, state TEXT NOT NULL, message TEXT,
      attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(run,position)
    );
    CREATE TABLE IF NOT EXISTS fleet_workflow_timeline (
      id INTEGER PRIMARY KEY, run TEXT NOT NULL, position INTEGER NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fleet_workflow_timeline_run ON fleet_workflow_timeline(run,id);
  `);
  const scoped = (req: Request) => WORKSPACES.some(w => w.id === req.params.workspace) ? req.params.workspace : null;
  const definitions = (workspace: string) =>
    db.prepare('SELECT * FROM fleet_workflow_definitions WHERE workspace=? ORDER BY rowid DESC LIMIT 40').all(workspace) as Stored[];
  const runById = (workspace: string, id: string) =>
    db.prepare('SELECT * FROM fleet_workflow_runs WHERE workspace=? AND id=?').get(workspace, id) as Run | undefined;
  const steps = (run: string) => db.prepare('SELECT * FROM fleet_workflow_steps WHERE run=? ORDER BY position').all(run) as State[];
  const item = (workflow: Stored) => ({ id: workflow.id, active: !!workflow.active, ...(JSON.parse(workflow.definition) as Definition) });
  const transition = db.prepare("INSERT INTO fleet_workflow_timeline(run,position,state,at) VALUES(?,?,?,?)");
  function runView(run: Run) {
    const plan = JSON.parse(run.definition) as Definition;
    return { id: run.id, workflow: run.workflow, thread: run.thread, state: run.state, name: plan.name,
      createdAt: new Date(run.created).toISOString(), updatedAt: new Date(run.updated).toISOString(),
      steps: steps(run.id).map(step => ({ ...step, agent: plan.steps[step.position].agent, dependsOn: plan.steps[step.position].dependsOn })),
      timeline: db.prepare("SELECT position,state,at FROM fleet_workflow_timeline WHERE run=? ORDER BY id LIMIT 100").all(run.id),
    };
  }
  function start(workflow: Stored, triggerKey: string, evidence = '', now = Date.now()) {
    const prior = db.prepare('SELECT id FROM fleet_workflow_runs WHERE workflow=? AND trigger_key=?').pluck().get(workflow.id, triggerKey);
    if (prior) return String(prior);
    const active = Number(db.prepare("SELECT count(*) FROM fleet_workflow_runs WHERE state='running'").pluck().get());
    const daily = Number(db.prepare('SELECT count(*) FROM fleet_workflow_runs WHERE workspace=? AND created>?')
      .pluck().get(workflow.workspace, now - 86400000));
    if (active >= 12 || daily >= 32) return null;
    const id = randomUUID();
    db.prepare("INSERT INTO fleet_workflow_runs VALUES(?,?,?,?,?,?,?,'running',?,?)")
      .run(id, workflow.id, workflow.workspace, workflow.definition, randomUUID(), evidence, triggerKey, now, now);
    const plan = JSON.parse(workflow.definition) as Definition;
    const add = db.prepare("INSERT INTO fleet_workflow_steps(run,position,state) VALUES(?,?,'waiting')");
    plan.steps.forEach((_, index) => add.run(id, index));
    writeAudit(db, 'hub', 'fleet-workflow-started', id, workflow.id);
    return id;
  }
  app.get('/api/fleet/:workspace/workflows', (req, res) => {
    const workspace = scoped(req);
    if (!workspace) return res.status(404).json({ error: 'Unknown workspace.' });
    const runs = db.prepare('SELECT * FROM fleet_workflow_runs WHERE workspace=? ORDER BY created DESC LIMIT 20').all(workspace) as Run[];
    res.json({ enabled: options.enabled, events: options.eventNames, workflows: definitions(workspace).map(item), runs: runs.map(runView) });
  });
  app.post('/api/fleet/:workspace/workflows', (req, res) => {
    const workspace = scoped(req);
    if (!workspace) return res.status(404).json({ error: 'Unknown workspace.' });
    const definition = validateFleetWorkflow(req.body?.definition, options.eventNames);
    if (!definition) return res.status(400).json({ error: 'Invalid workflow. Use up to eight nodes, earlier dependencies and at most two retries.' });
    if (req.body?.dryRun === true) return res.json({ definition, executed: false });
    const id = db.transaction(() => {
      if (definitions(workspace).length >= 40) return null;
      const id = randomUUID();
      db.prepare('INSERT INTO fleet_workflow_definitions(id,workspace,definition) VALUES(?,?,?)')
        .run(id, workspace, JSON.stringify(definition));
      writeAudit(db, 'owner', 'fleet-workflow-saved', id, '');
      return id;
    }).immediate();
    if (!id) return res.status(429).json({ error: 'Workspace workflow limit reached.' });
    res.status(201).json({ id, active: false });
  });
  app.post('/api/fleet/:workspace/workflows/:id', (req, res) => {
    const workspace = scoped(req), { id } = req.params;
    if (!workspace || !validId(id)) return res.status(404).json({ error: 'Unknown workflow.' });
    const workflow = definitions(workspace).find(w => w.id === id);
    if (!workflow) return res.status(404).json({ error: 'Unknown workflow.' });
    const { action, requestId, evidenceId } = req.body || {};
    if (action === 'deactivate') {
      db.prepare('UPDATE fleet_workflow_definitions SET active=0 WHERE id=?').run(id);
      writeAudit(db, 'owner', 'fleet-workflow-deactivated', id, '');
      return res.json({ active: false });
    }
    if (!options.enabled || opsFlag(db, 'emergency') === '1')
      return res.status(409).json({ error: 'Fleet workflow execution is disabled or paused.' });
    const plan = JSON.parse(workflow.definition) as Definition;
    if (action === 'activate' && plan.trigger !== 'manual' && workspace !== 'personal') {
      db.prepare('UPDATE fleet_workflow_definitions SET active=1 WHERE id=?').run(id);
      writeAudit(db, 'owner', 'fleet-workflow-activated', id, plan.trigger);
      return res.json({ active: true });
    }
    if (action !== 'run' || plan.trigger !== 'manual' || !validId(requestId))
      return res.status(400).json({ error: 'Invalid workflow action or trigger.' });
    if (evidenceId !== undefined && (!validId(evidenceId) || !options.availableEvidence(workspace, evidenceId)))
      return res.status(404).json({ error: 'Observation unavailable in this workspace.' });
    const run = db.transaction(() => start(workflow, 'manual:' + requestId, evidenceId)).immediate();
    if (!run) return res.status(429).json({ error: 'Workflow run budget reached.' });
    res.status(201).json({ run });
  });
  app.post('/api/fleet/:workspace/workflow-runs/:id', (req, res) => {
    const workspace = scoped(req), { id } = req.params;
    if (!workspace || !validId(id)) return res.status(404).json({ error: 'Unknown workflow run.' });
    const { action, position } = req.body || {};
    const outcome = db.transaction(() => {
      const run = runById(workspace, id);
      if (!run || run.state !== 'running') return 'missing';
      if (action === 'cancel') {
        for (const step of steps(id)) if (step.message && step.state === 'queued') options.revoke(step.message, workspace);
        db.prepare("UPDATE fleet_workflow_runs SET state='cancelled',updated=? WHERE id=?").run(Date.now(), id);
        writeAudit(db, 'owner', 'fleet-workflow-cancelled', id, '');
        return 'ok';
      }
      if (!['approve', 'reject'].includes(action) || !Number.isInteger(position)) return 'invalid';
      if (opsFlag(db, 'emergency') === '1') return 'paused';
      const decision = action === 'approve' ? 'done' : 'rejected';
      const changed = db.prepare("UPDATE fleet_workflow_steps SET state=? WHERE run=? AND position=? AND state='approval'")
        .run(decision, id, position).changes;
      if (!changed) return 'invalid';
      transition.run(id, position, decision === 'done' ? 'approved' : 'rejected', Date.now());
      db.prepare('UPDATE fleet_workflow_runs SET updated=? WHERE id=?').run(Date.now(), id);
      options.emit(action === 'approve' ? 'OwnerPermissionGranted' : 'OwnerPermissionRevoked', 'owner', id);
      return 'ok';
    }).immediate();
    if (outcome === 'missing') return res.status(404).json({ error: 'Active workflow run unavailable.' });
    if (outcome === 'invalid' || outcome === 'paused') return res.status(409).json({ error: 'Workflow step is paused or no longer waiting for review.' });
    res.json({ ok: true });
  });
  function observation(workspace: string, event: string, id: string) {
    if (!options.enabled) return;
    const active = definitions(workspace).filter(row => {
      const d = JSON.parse(row.definition) as Definition;
      return row.active && d.trigger === 'observation' && d.event === event;
    });
    for (const row of active.slice(0, 4)) start(row, 'event:' + id, id);
  }
  function advance(run: Run, now: number) {
    const plan = JSON.parse(run.definition) as Definition;
    const states = steps(run.id);
    const change = db.prepare('UPDATE fleet_workflow_steps SET state=?,message=?,attempts=?,retry_at=? WHERE run=? AND position=?');
    const set = (step: State, state: string, message = step.message, attempts = step.attempts, retryAt = 0) => {
      change.run(state, message, attempts, retryAt, run.id, step.position);
      transition.run(run.id, step.position, state, now);
      db.prepare('UPDATE fleet_workflow_runs SET updated=? WHERE id=?').run(now, run.id);
      step.state = state;
    };
    if (now - run.created > 86400000) {
      for (const step of states) if (step.state === 'queued' && step.message) options.revoke(step.message, run.workspace);
      db.prepare("UPDATE fleet_workflow_runs SET state='expired',updated=? WHERE id=?").run(now, run.id);
      options.emit('MissionSummaryReady', 'hub', run.id);
      return;
    }
    for (const step of states) {
      if (terminal.includes(step.state) || step.state === 'approval') continue;
      const d = plan.steps[step.position];
      if (step.state === 'queued' && step.message) {
        const status = options.status(step.message, run.workspace);
        if (status === 'done') set(step, 'done');
        if (status === 'failed') {
          if (step.attempts > d.retries) set(step, 'failed');
          else set(step, 'waiting', null, step.attempts, now + 30000 * 2 ** (step.attempts - 1));
        }
        continue;
      }
      if (step.retry_at > now) continue;
      const parent = d.dependsOn === null ? null : states[d.dependsOn];
      if (parent && !terminal.includes(parent.state)) continue;
      // A rejected approval blocks its dependents, including unconditional steps.
      if (parent && (['skipped', 'rejected'].includes(parent.state) ||
          (d.condition === 'success' && parent.state !== 'done') ||
          (d.condition === 'failure' && parent.state !== 'failed'))) {
        set(step, 'skipped');
      } else if (d.kind === 'approval') {
        set(step, 'approval');
        options.emit('ApprovalRequested', 'hub', run.id);
      } else {
        const message = options.queue({ workspace: run.workspace, thread: run.thread, run: run.id,
          position: step.position, attempt: step.attempts + 1, agent: d.agent!, evidenceId: run.source || undefined });
        set(step, 'queued', message, step.attempts + 1);
      }
    }
    const complete = states.every(step => terminal.includes(step.state));
    if (complete) {
      const result = states.some(step => step.state === 'failed' || step.state === 'rejected') ? 'review-needed' : 'completed';
      db.prepare('UPDATE fleet_workflow_runs SET state=?,updated=? WHERE id=?').run(result, now, run.id);
      options.emit('MissionSummaryReady', 'hub', run.id);
    }
  }
  function run(now: number, today: string, time: string) {
    const before = now - 90 * 86400000;
    db.transaction(() => {
      db.prepare("DELETE FROM fleet_workflow_steps WHERE run IN (SELECT id FROM fleet_workflow_runs WHERE state<>'running' AND created<?)").run(before);
      db.prepare("DELETE FROM fleet_workflow_timeline WHERE run IN (SELECT id FROM fleet_workflow_runs WHERE state<>'running' AND created<?)").run(before);
      db.prepare("DELETE FROM fleet_workflow_runs WHERE state<>'running' AND created<?").run(before);
    }).immediate();
    if (!options.enabled) return;
    const daily = db.prepare("SELECT * FROM fleet_workflow_definitions WHERE active=1 AND (last_day IS NULL OR last_day<>?)").all(today) as Stored[];
    for (const row of daily) {
      const plan = JSON.parse(row.definition) as Definition;
      if (plan.trigger !== 'daily' || plan.time !== time) continue;
      db.transaction(() => {
        if (start(row, 'daily:' + today, '', now)) {
          db.prepare('UPDATE fleet_workflow_definitions SET last_day=? WHERE id=?').run(today, row.id);
        }
      }).immediate();
    }
    const active = db.prepare("SELECT * FROM fleet_workflow_runs WHERE state='running' ORDER BY created LIMIT 12").all() as Run[];
    for (const entry of active) {
      try {
        db.transaction(() => advance(entry, now)).immediate();
      } catch (error) {
        if ((error as { status?: number }).status !== 429) throw error;
      }
    }
  }
  return { observation, run };
}
