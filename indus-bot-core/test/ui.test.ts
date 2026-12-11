import { expect, it } from 'vitest';
import { renderBotPage } from '../src/ui';

it('renders the shared bot page with approval copy and relative actions', () => {
  const html = renderBotPage({
    id: 'monitor',
    name: 'Monitor',
    description: 'Uptime and disk.',
    accent: '#9ec4a0',
    fields: [{ key: 'sites', label: 'Sites', type: 'lines' }, { key: 'token', label: 'Token', type: 'text', secret: true }],
    settings: { sites: ['https://induswebagency.com'] },
    secretsSet: { token: true },
  });
  expect(html).toContain('Nothing here is sent, posted, or deployed until you approve it');
  expect(html).toContain('id="run"');
  expect(html).toContain('id="pill"');
  expect(html).toContain('id="jobs"');
  expect(html).toContain('id="approvals"');
  expect(html).toContain('id="logs"');
  expect(html).toContain('id="settings"');
  expect(html).toContain('Queuing...');
  expect(html).toContain('Saved. Leave blank to keep it.');
  expect(html).toContain('__INDUS_CSRF__');
  expect(html).toContain("api('api/jobs/run'");
  expect(html).not.toContain("fetch('/");
});
