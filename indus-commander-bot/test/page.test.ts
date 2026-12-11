import { expect, it } from 'vitest';
import { commanderPage } from '../src/page';

it('renders the commander day controls', () => {
  const html = commanderPage();
  expect(html).toContain('Run the day');
  expect(html).toContain('id="goals"');
  expect(html).toContain('The morning pass has not run.');
});
