import { expect, it } from 'vitest';
import { schedulerPage } from '../src/page';

it('renders the scheduler with pause, queue, and the approval rule', () => {
  const html = schedulerPage();
  expect(html).toContain('Nothing here is sent, posted, or deployed until you approve it');
  expect(html).toContain('id="pause"');
  expect(html).toContain('id="lane"');
  expect(html).toContain('id="lock"');
  expect(html).toContain('CPU lock');
  expect(html).toContain('Paused. Nothing will start.');
  expect(html).toContain("__INDUS_CSRF__");
  expect(html).toContain("fetch('api/board'");
  expect(html).not.toContain("fetch('/");
});
