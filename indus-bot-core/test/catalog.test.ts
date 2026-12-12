import { expect, it } from 'vitest';
import { allowedFromCatalog, catalogMenu, reactionsFor } from '../src/catalog';

it('hides public work from the menu the commander may order', () => {
  const allowed = allowedFromCatalog(['monitor', 'inquiries', 'security']);
  expect(allowed.monitor).toContain('check');
  expect(allowed.inquiries).not.toContain('send');
  expect(allowed.security).toEqual(['audit', 'instruct']);
  expect(catalogMenu(['monitor'])).toContain('monitor: check (read)');
});

it('turns a disk event into a read-only workflow', () => {
  const plan = reactionsFor('disk.high');
  expect(plan?.workflow).toBe('disk-pressure');
  expect(plan?.steps.map((step) => `${step.botId}:${step.task}`)).toEqual(['security:audit', 'backup:drill']);
  expect(reactionsFor('publish.now')).toBeNull();
});
