import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { allowedFromCatalog } from '@indus/bot-core';
import { preparePlan } from '../src/plan';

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

it('does not call the approval API', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  expect(source.includes('/api/approvals')).toBe(false);
  expect(source.includes('apply-fix')).toBe(false);
});
