import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [, , url, ...agents] = process.argv;
const origin = new URL(url);
assert.equal(origin.hostname, '127.0.0.1');
assert.equal(agents.length, 19);
const screenshots = process.env.HQ_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const setup = await page.request.post(new URL('/api/setup', origin).href, {
    data: { username: 'synthetic-fleet', password: process.env.INDUS_FIXTURE_OWNER_PASSWORD || 'Synthetic-Fleet-Only-2026' },
  });
  assert.equal(setup.status(), 200, 'synthetic owner setup');
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  for (const agent of agents) {
    const dashboard = new URL('/bots/' + agent + '/', origin);
    const response = await page.goto(dashboard.href);
    assert.equal(response.status(), 200, agent);
    assert(await page.locator('a[href="/"]').first().isVisible(), `${agent} return link`);
    const status = await page.request.get(new URL('api/status', dashboard).href);
    assert.equal(status.status(), 200, `${agent} authenticated status`);
    assert.deepEqual(problems, [], agent);
    if (screenshots && ['commander', 'crm', 'support'].includes(agent)) {
      await page.screenshot({ path: path.join(screenshots, `agent-${agent}-desktop.png`), fullPage: true });
    }
    console.log('Dashboard passed:', agent);
  }
} finally {
  await browser.close();
}
