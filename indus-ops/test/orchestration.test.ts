import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { recordEvent, recentTrace, saveTasks } from '../src/orchestration';

it('records an inquiry event and queues only safe follow-up tasks', () => {
  const db = new Database(':memory:');
  const result = recordEvent(db, { name: 'inquiry.received', botId: 'inquiries', payload: { count: 1 } });
  expect(result.workflowId).toBeGreaterThan(0);
  expect(result.actions.map((step) => step.task)).toEqual(['sync']);
  const trace = recentTrace(db);
  expect(trace.events[0].name).toBe('inquiry.received');
  expect(trace.workflows[0].name).toBe('inquiry-followup');
  expect(trace.workflows[0].status).toBe('queued');
});

it('stores only the catalog tasks a bot is allowed to declare', () => {
  const db = new Database(':memory:');
  saveTasks(db, 'security', [
    { task: 'audit', risk: 'read', summary: 'Read the box.' },
    { task: 'apply-fix', risk: 'read', summary: 'Invented.' },
    { task: 'audit', risk: 'public', summary: 'Wrong risk.' },
  ]);
  const rows = db.prepare(`SELECT task, risk FROM bot_tasks`).all() as { task: string; risk: string }[];
  expect(rows).toEqual([{ task: 'audit', risk: 'read' }]);
});
