import type Database from 'better-sqlite3';
import type { Express, RequestHandler } from 'express';
import { delegableTasks } from '@indus/bot-core';
import { WORKSPACES } from './owner';
import { writeAudit } from './orchestration';

type Sqlite = InstanceType<typeof Database>;
const templates = [
  ['briefing', '07:00', 'commander', 'summary'],
  ['performance', '08:00', 'analytics', 'rollup'],
  ['server-health', '08:10', 'monitor', 'check'],
  ['security', '08:20', 'security', 'audit'],
  ['backup-verification', '08:30', 'backup', 'drill'],
  ['website-health', '08:40', 'monitor', 'check'],
  ['leads', '09:00', 'leads', 'check'],
  ['email', '09:15', 'mailforge', 'check'],
  ['inquiries', '09:30', 'inquiries', 'check'],
  ['project-progress', '10:00', 'devops', 'triage'],
  ['competitors', '11:00', 'competitor', 'scan'],
  ['revenue', '17:00', 'invoice', 'report'],
  ['planning', '07:15', 'commander', 'plan'],
  ['evening', '18:30', 'commander', 'summary'],
] as const;

type Preferences = {
  time: string; timeZone: string; priority: number; notifyAfterFailures: number;
  permission: 'disabled' | 'preview';
};

export function validPreferences(value: unknown): value is Preferences {
  if (!value || typeof value !== 'object') return false;
  const p = value as Preferences;
  if (Object.keys(value).some(key => !['time', 'timeZone', 'priority', 'notifyAfterFailures', 'permission'].includes(key)) ||
      typeof p.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ||
      typeof p.timeZone !== 'string' || !p.timeZone || p.timeZone.length > 64 ||
      !Number.isInteger(p.priority) || p.priority < 1 || p.priority > 5 ||
      !Number.isInteger(p.notifyAfterFailures) || p.notifyAfterFailures < 1 || p.notifyAfterFailures > 100 ||
      !['disabled', 'preview'].includes(p.permission)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: p.timeZone }); return true; }
  catch { return false; }
}

export function dailyPlan(db: Sqlite, workspace: string, now = new Date()) {
  if (!WORKSPACES.some(item => item.id === workspace)) return null;
  const read = db.prepare('SELECT preferences FROM daily_preferences WHERE workspace = ? AND template = ?');
  return templates.map(([id, time, agent, task]) => {
    const row = read.get(workspace, id) as { preferences: string } | undefined;
    const settings: Preferences = row ? JSON.parse(row.preferences) : {
      time, timeZone: 'Asia/Karachi', priority: 3, notifyAfterFailures: 1, permission: 'disabled',
    };
    const localTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit',
      timeZone: settings.timeZone, hourCycle: 'h23' }).format(now);
    const risk = delegableTasks(agent).find(item => item.task === task)?.risk;
    return { id, agent, task, ...settings, active: false, risk: risk ?? 'owner-only',
      matchesMinute: settings.permission === 'preview' && settings.time === localTime };
  }).sort((a, b) => b.priority - a.priority || a.time.localeCompare(b.time));
}

export function registerDaily(app: Express, db: Sqlite, requireUser: RequestHandler) {
  db.exec(`CREATE TABLE IF NOT EXISTS daily_preferences (
    workspace TEXT NOT NULL, template TEXT NOT NULL, preferences TEXT NOT NULL,
    PRIMARY KEY(workspace, template))`);
  app.get('/api/v1/workspaces/:workspace/daily', requireUser, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const plan = dailyPlan(db, req.params.workspace);
    if (!plan) return res.status(404).json({ error: 'Unknown workspace.' });
    res.json({ mode: 'preview', plan });
  });
  app.put('/api/v1/workspaces/:workspace/daily/:id', requireUser, (req, res) => {
    const { workspace, id } = req.params;
    if (!WORKSPACES.some(item => item.id === workspace) || !templates.some(item => item[0] === id)) {
      return res.status(404).json({ error: 'Unknown workspace or workflow.' });
    }
    if (!validPreferences(req.body)) return res.status(400).json({ error: 'Invalid preview settings.' });
    db.transaction(() => {
      db.prepare(`INSERT INTO daily_preferences VALUES (?, ?, ?)
        ON CONFLICT(workspace, template) DO UPDATE SET preferences = excluded.preferences`)
        .run(workspace, id, JSON.stringify(req.body));
      writeAudit(db, 'owner', 'schedule-preview', id, 'Preview preferences saved.');
    })();
    res.json({ ok: true, active: false });
  });
}
