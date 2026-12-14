import { createHmac } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Express } from 'express';
import { safeEqual } from './crypto';
import { delegableTasks } from './catalog';

const businesses = ['agency', 'carrier-directory', 'transports'];
const all = [...businesses, 'personal'];
type Sqlite = InstanceType<typeof Database>;

// These are read projections. Never invoke an agent's normal (possibly mutating) task.
function tool(
  name: string,
  agent: string,
  capability: string,
  workspaces: string[],
  description: string,
  query?: string,
) {
  if (!delegableTasks(agent).some((item) => item.task === capability)) throw Error('Unknown assessment capability');
  return { name, agent, capability, workspaces, description, query };
}
export const assessmentTools = [
  tool(
    'site-failures',
    'monitor',
    'check',
    businesses,
    'Failed checks in the past day',
    "SELECT sum(ok=0) FROM checks WHERE checked_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')",
  ),
  tool(
    'new-inquiries',
    'inquiries',
    'check',
    businesses,
    'New non-sample inquiries',
    "SELECT count(*) FROM inbox WHERE source <> 'sample' AND draft_status='new'",
  ),
  tool(
    'open-invoices',
    'invoice',
    'report',
    businesses,
    'Unpaid invoices excluding quotes',
    "SELECT count(*) FROM docs WHERE kind='invoice' AND status <> 'paid'",
  ),
  tool('clients', 'crm', 'sync', businesses, 'Client records', 'SELECT count(*) FROM clients'),
  tool('leads', 'leads', 'check', businesses, 'Lead records', 'SELECT count(*) FROM leads'),
  tool(
    'traffic',
    'analytics',
    'rollup',
    businesses,
    'Recorded page views today UTC',
    "SELECT count(*) FROM hits WHERE day=date('now')",
  ),
  tool('github-open', 'devops', 'triage', ['agency'], 'Open GitHub issues including pull requests'),
  tool('project-blockers', 'devops', 'triage', all, 'Open project or GitHub blockers'),
  tool('security-alerts', 'security', 'audit', businesses, 'Outstanding security alerts'),
  tool('backup-failures', 'backup', 'drill', businesses, 'Failed backup verifications'),
  tool('seo-issues', 'seo', 'check', ['agency'], 'Outstanding SEO findings'),
  tool('campaigns', 'marketing', 'draft', businesses, 'Campaigns awaiting review'),
  tool('mailforge', 'mailforge', 'check', ['agency'], 'Jobs returned in MailForge bulk history'),
  tool('voxyrn', 'support', 'refresh-docs', ['agency'], 'Voxyrn outstanding requests'),
  tool('agent-line', 'support', 'refresh-docs', ['agency'], 'Agent Line outstanding requests'),
  tool('ingestion-age', 'analytics', 'rollup', ['carrier-directory'], 'FMCSA ingest age in hours'),
  tool('invalid-carriers', 'analytics', 'rollup', ['carrier-directory'], 'Rows failing quality checks'),
  tool('search-errors', 'monitor', 'check', ['carrier-directory'], 'Carrier search failures'),
  tool('subscriptions', 'analytics', 'rollup', ['carrier-directory'], 'Active subscriptions'),
  tool('dispatch-backlog', 'crm', 'sync', ['transports'], 'Loads awaiting dispatch'),
  tool('follow-ups', 'crm', 'sync', businesses, 'Follow-ups due'),
  tool('sales-activity', 'crm', 'sync', ['transports'], 'Sales activities recorded'),
  tool('carriers', 'crm', 'sync', ['transports'], 'Registered carriers'),
  tool('revenue', 'invoice', 'report', businesses, 'Revenue in workspace currency minor units'),
  tool('expenses', 'invoice', 'report', businesses, 'Expenses in workspace currency minor units'),
  tool('calendar', 'commander', 'summary', ['personal'], 'Upcoming calendar commitments'),
  tool('goals', 'commander', 'summary', ['personal'], 'Open goals'),
  tool('education', 'commander', 'summary', ['personal'], 'Learning items due'),
  tool('opportunities', 'leads', 'check', ['personal'], 'Professional opportunities'),
];
export type AssessmentTool = (typeof assessmentTools)[number];
export type Reading = { value: number; observed: number; source: 'sqlite' | 'snapshot' | 'synthetic' | 'api' };
export function validReading(row: unknown, now: number): row is Reading {
  const r = row as Reading;
  return (
    !!r &&
    Number.isSafeInteger(r.value) &&
    r.value >= 0 &&
    Number.isSafeInteger(r.observed) &&
    r.observed <= now &&
    now - r.observed < 86400000 &&
    ['sqlite', 'snapshot', 'synthetic', 'api'].includes(r.source)
  );
}

export function assessmentMac(key: string, ...fields: unknown[]) {
  return createHmac('sha256', key).update(JSON.stringify(fields)).digest('hex');
}

// Store only random nonce IDs, never credentials. A future-dated request can
// remain valid for up to 60s after first receipt under the 30s clock tolerance.
export function consumeAssessmentNonce(db: Sqlite, nonce: string, at: number, now = Date.now()) {
  if (
    typeof nonce !== 'string' ||
    !/^[a-f0-9]{32}$/.test(nonce) ||
    !Number.isSafeInteger(at) ||
    Math.abs(now - at) > 30000
  )
    return false;
  return db
    .transaction(() => {
      db.exec('CREATE TABLE IF NOT EXISTS assessment_nonces(nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
      db.prepare('DELETE FROM assessment_nonces WHERE expires < ?').run(now);
      if (Number(db.prepare('SELECT count(*) FROM assessment_nonces').pluck().get()) >= 1024) return false;
      return (
        db.prepare('INSERT OR IGNORE INTO assessment_nonces VALUES(?,?)').run(nonce, Math.max(now, at) + 30000)
          .changes === 1
      );
    })
    .immediate();
}

// Bind the entire bot database to exactly one workspace in trusted host configuration.
export function serveAssessment(app: Express, db: Sqlite, agent: string, env: NodeJS.ProcessEnv) {
  const key = env.INDUS_ASSESSMENT_KEY;
  const workspace = env.INDUS_ASSESSMENT_WORKSPACE;
  if (!key || key.length < 32 || !workspace || key === env.INDUS_BOT_TOKEN) return;
  app.post('/api/internal/assessment', (req, res) => {
    const { name, at, nonce, mac } = req.body || {};
    const spec = assessmentTools.find((t) => t.agent === agent && t.workspaces.includes(workspace) && t.name === name);
    if (
      !spec?.query ||
      typeof nonce !== 'string' ||
      !/^[a-f0-9]{32}$/.test(nonce) ||
      !Number.isSafeInteger(at) ||
      Math.abs(Date.now() - at) > 30000 ||
      typeof mac !== 'string' ||
      !safeEqual(mac, assessmentMac(key, 'request', workspace, agent, name, at, nonce))
    ) {
      return res.sendStatus(403);
    }
    if (!consumeAssessmentNonce(db, nonce, at)) return res.sendStatus(409);
    try {
      const value = db.prepare(spec.query).pluck().get();
      const reading = {
        value,
        observed: Date.now(),
        source: env.INDUS_SYNTHETIC_DATA === '1' ? 'synthetic' : 'sqlite',
      };
      if (!validReading(reading, Date.now())) return res.sendStatus(503);
      res.set('Cache-Control', 'no-store').json({ reading, mac: assessmentMac(key, 'result', nonce, reading) });
    } catch {
      res.sendStatus(503);
    }
  });
}

// Commander only orders existing projections. Missing capability stays visible to the owner.
export function planAssessment(workspaces: string[], registered: string[]) {
  const available = new Set(registered);
  return assessmentTools
    .filter((t) => t.workspaces.some((w) => workspaces.includes(w)) && available.has(t.agent + ':' + t.capability))
    .map((t) => t.name);
}
