import type Database from 'better-sqlite3';
import type { Express, RequestHandler } from 'express';
import { WORKSPACES } from './owner';

type Sqlite = InstanceType<typeof Database>;

export function missionReport(db: Sqlite, id: number) {
  const mission = db.prepare('SELECT id, status, created_at, updated_at FROM workflows WHERE id = ?')
    .get(id) as { id: number; status: string; created_at: string; updated_at: string } | undefined;
  if (!mission) return null;
  const steps = db.prepare(`SELECT step_index AS position, bot_id AS agent, task, status, attempts,
      scheduler_job_id AS jobId, updated_at AS updatedAt,
      CASE WHEN status = 'done' AND length(trim(evidence)) > 0 THEN 1 ELSE 0 END AS verified
      FROM dispatches WHERE workflow_id = ? ORDER BY step_index`).all(id) as {
    position: number; agent: string; task: string; status: string; attempts: number;
    jobId: number | null; updatedAt: string; verified: number;
  }[];
  const verified = steps.filter(step => step.verified).length;
  const failures = steps.filter(step => step.status === 'failed').length;
  const outstanding = steps.some(step => ['pending','dispatching','waiting','held','queued'].includes(step.status));
  const state = mission.status === 'cancelled' ? 'cancelled'
    : steps.length && verified === steps.length ? 'completed'
    : steps.some(step => step.status === 'unverified' || (step.status === 'done' && !step.verified)) ? 'unverified'
    : failures && !outstanding ? 'failed'
    : steps.some(step => step.status === 'dispatching') ? 'dispatching'
    : steps.some(step => step.status === 'queued') ? 'queued'
    : steps.length ? 'planned' : 'unverified';
  return { ...mission, state, verified, failures, total: steps.length,
    steps: steps.map(step => ({ ...step, verified: Boolean(step.verified) })) };
}

// A projection of persisted hub state. No raw payloads, owner text or scheduler credentials.
export function operations(db: Sqlite, after: number, now = new Date()) {
  const events = db.prepare('SELECT id, at, actor, action FROM audit WHERE id > ? ORDER BY id LIMIT 101')
    .all(after) as { id: number; at: string; actor: string; action: string }[];
  const tasks = db.prepare('SELECT task, risk FROM bot_tasks WHERE bot_id = ? ORDER BY task');
  const agents = db.prepare('SELECT id, seen_at AS lastSeen FROM registry ORDER BY id')
    .all() as { id: string; lastSeen: string }[];
  const queue = db.prepare('SELECT status, count(*) AS count FROM dispatches GROUP BY status ORDER BY status').all();
  const recent = db.prepare('SELECT id FROM workflows ORDER BY id DESC LIMIT 20').all() as { id: number }[];
  const emergency = db.prepare("SELECT value FROM ops_flags WHERE key = 'emergency'").pluck().get() === '1';
  return {
    version: 1, asOf: now.toISOString(), source: 'hub', emergency,
    workspaces: WORKSPACES.map(({ id, name }) => ({ id, name })),
    agents: agents.map(agent => ({ ...agent, tasks: tasks.all(agent.id) })),
    queue, missions: recent.map(row => missionReport(db, row.id)),
    activity: events.slice(0, 100), next: events[Math.min(events.length, 100) - 1]?.id ?? after,
    more: events.length > 100,
  };
}

export function registerOperations(app: Express, db: Sqlite, requireUser: RequestHandler) {
  app.get('/api/v1/operations', requireUser, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const raw = req.query.after ?? '0';
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
      return res.status(400).json({ error: 'Invalid activity cursor.' });
    }
    res.json(db.transaction(() => operations(db, Number(raw)))());
  });
  app.get('/api/v1/missions/:id', requireUser, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
      return res.status(400).json({ error: 'Invalid mission ID.' });
    }
    const report = db.transaction(() => missionReport(db, id))();
    if (!report) return res.status(404).json({ error: 'Unknown mission.' });
    res.json(report);
  });
}
