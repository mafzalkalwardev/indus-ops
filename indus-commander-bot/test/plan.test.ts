import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { allowedFromCatalog } from '@indus/bot-core';
import { preparePlan, queueWithoutMission, summarizeReports } from '../src/plan';

it('drops public work and falls back to checks', () => {
  const result = preparePlan({
    reasoning: 'Ship it.',
    actions: [{ botId: 'marketing', task: 'publish', reason: 'now' }, { botId: 'monitor', task: 'check', reason: 'look' }],
  }, ['monitor', 'marketing']);
  expect(result.accepted.map((action) => action.task)).toEqual(['check']);
  expect(result.rejected).toHaveLength(1);
});

it('rejects a task the model invented and keeps the standing checks', () => {
  const result = preparePlan({
    reasoning: 'Look at traffic.',
    actions: [{ botId: 'analytics', task: 'Analyze traffic sources and user behavior', reason: 'learn' }],
  }, ['analytics', 'monitor'], allowedFromCatalog(['analytics', 'monitor']));
  expect(result.accepted.map((action) => action.task)).toEqual(['check']);
  expect(result.rejected).toHaveLength(1);
  expect(result.reasoning).toContain('standing morning checks');
});

it('rejects a claim that mail was already sent', () => {
  const result = preparePlan({
    reasoning: 'I sent the emails and I am reviewing the server logs. The sites still need a check.',
    actions: [{ botId: 'monitor', task: 'check', reason: 'Look.' }],
  }, ['monitor']);
  expect(result.reasoning).toContain('Execution claims were rejected');
  expect(result.reasoning).not.toContain('I sent the emails');
  expect(result.accepted.map((action) => action.task)).toEqual(['check']);
});

it('does not queue live work when the hub refuses or does not answer', () => {
  expect(queueWithoutMission(409)).toBe(false);
  expect(queueWithoutMission(400)).toBe(false);
  expect(queueWithoutMission(500)).toBe(false);
  expect(queueWithoutMission(null)).toBe(false);
});

it('does not call the approval API', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  expect(source.includes('/api/approvals')).toBe(false);
  expect(source.includes('apply-fix')).toBe(false);
  expect(source.includes('/api/internal/jobs')).toBe(false);
});

it('keeps optional email delivery out of model plans and fallback checks', () => {
  const result = preparePlan({ actions: [{ botId: 'reports', task: 'digest', reason: 'test' }] }, ['reports', 'monitor']);
  expect(result.rejected).toHaveLength(1);
  expect(result.accepted.map(step => step.task)).toEqual(['check']);
  expect(result.reasoning).not.toContain('are queued');
});

it('counts only fully evidenced missions as complete', () => {
  expect(summarizeReports([
    { state: 'completed', total: 3, verified: 3 },
    { state: 'completed', total: 2, verified: 1 },
    { state: 'queued' },
  ])).toContain('1 completed, 1 unverified, 1 queued');
  expect(summarizeReports(null)).toContain('unavailable');
});
