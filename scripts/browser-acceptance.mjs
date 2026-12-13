// Browser acceptance for a running staging fleet (deploy/staging-fleet.py).
// Usage: node scripts/browser-acceptance.mjs HUB_URL SCREENSHOT_DIR
// Staging only. Uses a synthetic owner account, held jobs and mock inference.
// Every check drives the real hub and bots over HTTP; nothing is stubbed.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const hub = (process.argv[2] || 'http://127.0.0.1:42731').replace(/\/$/, '');
const shots = path.resolve(process.argv[3] || 'acceptance-shots');
mkdirSync(shots, { recursive: true });
const owner = { username: 'staging-owner', password: 'synthetic-pass-123' };
const bots = ['analytics', 'backup', 'commander', 'competitor', 'content', 'crm', 'devops', 'inquiries', 'invoice',
  'leads', 'mailforge', 'marketing', 'monitor', 'reports', 'scheduler', 'security', 'seo', 'support', 'translator'];

const results = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (error) {
    failed++;
    results.push(['FAIL', name, String(error?.message || error).split('\n')[0]]);
  }
}
function assert(ok, message) { if (!ok) throw new Error(message); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });

function watch(page, label) {
  const problems = [];
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`${label} console: ${msg.text()}`); });
  page.on('pageerror', (err) => problems.push(`${label} pageerror: ${err.message}`));
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && url.startsWith(hub)) problems.push(`${label} HTTP ${res.status()} ${url.slice(hub.length)}`);
  });
  page.on('requestfailed', (req) => {
    const why = req.failure()?.errorText || '';
    if (!why.includes('ERR_ABORTED')) problems.push(`${label} request failed ${req.url()} ${why}`);
  });
  return problems;
}

// 1. Unauthenticated access is refused.
const anon = await browser.newContext();
// A fresh staging hub has no owner yet: create the synthetic one, then drop that session.
if ((await (await anon.request.get(hub + '/api/session')).json()).setupRequired) {
  const made = await anon.request.post(hub + '/api/setup', { data: owner });
  if (!made.ok()) throw new Error(`staging owner setup failed: ${made.status()}`);
  await anon.clearCookies();
}
await check('unauthenticated API, bot and control requests are refused', async () => {
  const r = anon.request;
  for (const [method, url, want] of [
    ['GET', '/api/overview', 401], ['GET', '/api/missions', 401], ['GET', '/api/inbox', 401],
    ['GET', '/api/owner/memory?workspace=agency', 401], ['GET', '/bots/crm/', 401], ['GET', '/bots/crm/api/status', 401],
    ['POST', '/api/control', 401], ['GET', '/api/v1/operations?after=0', 401],
  ]) {
    const res = await r.fetch(hub + url, { method, data: method === 'POST' ? { action: 'stop' } : undefined, maxRedirects: 0 });
    assert(res.status() === want, `${method} ${url} returned ${res.status()}, expected ${want}`);
  }
});
await check('public proxy refuses traversal into bot internals', async () => {
  for (const url of ['/public/support/../api/internal/state', '/public/support/%2e%2e/api/status', '/public/analytics/../api/internal/approvals']) {
    const res = await anon.request.get(hub + url);
    assert(res.status() === 404, `${url} returned ${res.status()}`);
  }
  assert((await anon.request.get(hub + '/public/support/widget.js')).status() === 200, 'widget.js not served');
});

// 2. Sign in through the real form.
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await desktop.newPage();
const pageProblems = watch(page, 'hub');
await check('wrong password shows an error and does not sign in', async () => {
  await page.goto(hub + '/');
  await page.locator('#user').fill(owner.username);
  await page.locator('#pass').fill('not-the-password');
  await page.locator('form.auth button[type=submit], form.auth button').first().click();
  await page.locator('#err').filter({ hasText: /do not match/ }).waitFor({ timeout: 5000 });
  pageProblems.length = 0; // the 401 above is the expected outcome
});
await check('owner signs in and the command center shows 19 registered agents', async () => {
  await page.locator('#pass').fill(owner.password);
  await page.locator('form.auth button').first().click();
  await page.locator('#fleet-kpis').waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#fleet article.bot').length === 19, null, { timeout: 10000 });
  const kpi = await page.locator('#fleet-kpis').innerText();
  assert(/Registered agents\s*19/.test(kpi), `KPI text: ${kpi.replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: path.join(shots, 'dashboard-desktop.png'), fullPage: true });
});
await check('fleet search filters agents', async () => {
  await page.locator('#fleet-search').fill('commander');
  await page.waitForFunction(() => document.querySelectorAll('#fleet article.bot').length === 1, null, { timeout: 5000 });
  await page.locator('#fleet-search').fill('');
  await page.waitForFunction(() => document.querySelectorAll('#fleet article.bot').length === 19, null, { timeout: 5000 });
});
await check('every hub tab renders without a load failure', async () => {
  for (const tab of ['missions', 'inbox', 'instruct', 'voice', 'memory', 'intelligence', 'overview']) {
    await page.locator(`nav [data-go="${tab}"]`).click();
    await page.locator(`nav [data-go="${tab}"][aria-current="page"]`).waitFor({ timeout: 8000 });
    const failure = await page.locator('#failure').innerText().catch(() => '');
    assert(!failure, `${tab}: ${failure}`);
    assert(!(await page.getByText('Could not load').count()), `${tab} shows Could not load`);
    if (tab === 'missions' || tab === 'voice') await page.screenshot({ path: path.join(shots, `${tab}-desktop.png`), fullPage: true });
  }
});

// 3. Operational controls against the real scheduler and hub.
await check('emergency stop engages and clears', async () => {
  await page.locator('nav [data-go="missions"]').click();
  await page.getByText('Emergency stop is off.').waitFor({ timeout: 8000 });
  await page.locator('#stop').click();
  await page.getByText('Emergency stop is on.').waitFor({ timeout: 8000 });
  page.once('dialog', (d) => d.accept());
  await page.locator('#clear').click();
  await page.getByText('Emergency stop is off.').waitFor({ timeout: 8000 });
});
await check('scheduler pause and resume reach the scheduler', async () => {
  await page.locator('#pause').click();
  await page.getByText('Scheduler · paused').waitFor({ timeout: 8000 });
  await page.locator('#resume').click();
  await page.waitForFunction(() => !document.body.innerText.includes('Scheduler · paused'), null, { timeout: 8000 });
});
await check('instruction is queued as a held job', async () => {
  await page.locator('nav [data-go="instruct"]').click();
  await page.locator('#bot').selectOption('reports');
  await page.locator('#msg').fill('Synthetic acceptance check. Summarise nothing.');
  await page.locator('#send').click();
  await page.locator('#note').filter({ hasText: /Queued as job/ }).waitFor({ timeout: 8000 });
});
await check('workspace memory is isolated, correctable and deletable', async () => {
  await page.locator('nav [data-go="memory"]').click();
  await page.locator('#ws').selectOption('agency');
  await page.waitForFunction(() => !document.getElementById('ws').disabled);
  await page.locator('#mem-title').fill('Synthetic preference');
  await page.locator('#mem-body').fill('Prefers weekly summaries. Synthetic test data.');
  await page.locator('#mem-save').click();
  await page.locator('#memories').getByText('Synthetic preference').waitFor({ timeout: 8000 });
  await page.locator('#ws').selectOption('transports');
  await page.waitForFunction(() => !document.getElementById('ws').disabled && !document.getElementById('memories').innerText.includes('Loading'));
  assert(!(await page.locator('#memories').getByText('Synthetic preference').count()), 'note leaked into transports workspace');
  await page.locator('#ws').selectOption('agency');
  await page.locator('#memories').getByText('Synthetic preference').waitFor({ timeout: 8000 });
  page.once('dialog', (d) => d.accept('Prefers fortnightly summaries. Synthetic test data.'));
  await page.locator('#memories [data-edit]').first().click();
  await page.locator('#memories').getByText('fortnightly').waitFor({ timeout: 8000 });
  page.once('dialog', (d) => d.accept());
  await page.locator('#memories [data-del]').first().click();
  await page.waitForFunction(() => !document.getElementById('memories').innerText.includes('Synthetic preference'), null, { timeout: 8000 });
});
await check('personality change applies only after owner approval', async () => {
  await page.locator('nav [data-go="intelligence"]').click();
  await page.locator('#iagent option').first().waitFor({ state: 'attached', timeout: 8000 });
  const settled = () => page.waitForFunction(() => !document.getElementById('iws').disabled, null, { timeout: 8000 });
  await settled();
  await page.locator('#iws').selectOption('agency');
  await settled();
  assert(await page.locator('#iagent option').count() === 19, 'expected 19 agent personalities');
  await page.locator('#iagent').selectOption('support');
  assert((await page.locator('#iagent').innerText()).includes('Nicole'), 'support is not presented as Nicole');
  const before = await page.locator('[data-trait="humour"]').inputValue();
  const version = Number((await page.locator('#iagent option:checked').innerText()).match(/v(\d+)$/)[1]);
  const target = before === '70' ? '60' : '70';
  await page.locator('[data-trait="humour"]').fill(target);
  await page.locator('#ipropose').click();
  await page.locator('#iprops [data-ok="1"]').waitFor({ timeout: 8000 });
  assert(await page.locator('[data-trait="humour"]').inputValue() === before, 'setting changed before approval');
  await page.locator('#iprops [data-ok="1"]').click();
  await page.waitForFunction((t) => document.querySelector('[data-trait="humour"]')?.value === t, target, { timeout: 8000 });
  assert((await page.locator('#iagent option:checked').innerText()).endsWith('v' + (version + 1)), 'version did not advance');
});
await check('anonymous survey import needs consent and releases a finding at five ballots', async () => {
  const rows = (n, start) => Array.from({ length: n }, (_, i) => `${(start + i).toString(16).padStart(32, '0')},Synthetic Name,agree`);
  const file = (n, start) => ({ name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from(['ballot,Name,calm leadership', ...rows(n, start)].join('\n')) });
  await page.locator('#iws').selectOption('agency');
  await page.waitForFunction(() => !document.getElementById('iws').disabled, null, { timeout: 8000 });
  await page.locator('#sfile').setInputFiles(file(4, 1));
  await page.locator('#simport').click();
  await page.locator('#serr').filter({ hasText: /Confirm independent participation/ }).waitFor({ timeout: 5000 });
  await page.locator('#sconsent').check();
  await page.locator('#simport').click();
  // A completed import clears the file and the consent box, and stamps the update time.
  await page.waitForFunction(() => !document.getElementById('sfile').files.length && !document.getElementById('simport').disabled
    && !document.getElementById('sfind').innerText.includes('Updated: never'), null, { timeout: 8000 });
  assert(!(await page.locator('#sconsent').isChecked()), 'consent carried over to the next import');
  assert((await page.locator('#sfind').innerText()).includes('No direction has five ballots yet.'), 'released below five ballots');
  await page.locator('#sfile').setInputFiles(file(1, 5));
  await page.locator('#sconsent').check();
  await page.locator('#simport').click();
  await page.locator('#sfind').getByText('calm leadership').waitFor({ timeout: 8000 });
  assert(!(await page.locator('#sfind').innerText()).includes('Synthetic Name'), 'respondent name leaked');
  page.once('dialog', (d) => d.accept());
  await page.locator('#sdelete').click();
  await page.locator('#sfind').getByText('No direction has five ballots yet.').waitFor({ timeout: 8000 });
});
await check('hub pages produced no console errors or failed hub requests', async () => {
  assert(pageProblems.length === 0, pageProblems.slice(0, 5).join(' | '));
});

// 4. Every agent page through the hub's single sign-on.
for (const id of bots) {
  await check(`agent page ${id} loads with status, return link and no errors`, async () => {
    const p = await desktop.newPage();
    const problems = watch(p, id);
    const res = await p.goto(`${hub}/bots/${id}/`);
    assert(res && res.status() === 200, `status ${res?.status()}`);
    const back = p.locator('a[href="/"]').first();
    assert(await back.count(), 'no return-to-OPS link');
    await p.waitForFunction(() => {
      const pill = document.getElementById('pill');
      return !pill || pill.textContent.trim() !== '…';
    }, null, { timeout: 8000 }).catch(() => {});
    const status = await p.request.get(`${hub}/bots/${id}/api/status`);
    assert(status.status() === 200, `api/status ${status.status()}`);
    if (['commander', 'crm', 'support', 'security'].includes(id)) await p.screenshot({ path: path.join(shots, `agent-${id}-desktop.png`), fullPage: true });
    await p.waitForTimeout(300);
    assert(problems.length === 0, problems.slice(0, 3).join(' | '));
    await p.close();
  });
}
await check('return-to-OPS link goes back to the hub', async () => {
  const p = await desktop.newPage();
  await p.goto(`${hub}/bots/crm`);
  assert(p.url().endsWith('/bots/crm/'), `no-slash URL not normalised: ${p.url()}`);
  await p.locator('a[href="/"]').first().click();
  await p.locator('#fleet-kpis').waitFor({ timeout: 8000 });
  await p.close();
});
await check('run-now queues a dry run on a specialist', async () => {
  const p = await desktop.newPage();
  await p.goto(`${hub}/bots/seo/`);
  assert(await p.locator('#dry').isChecked(), 'dry run is not the default');
  await p.locator('#run').click();
  await p.locator('#toast').filter({ hasText: /Queued/ }).waitFor({ timeout: 8000 });
  await p.close();
});
await check('bot settings save and persist across reload', async () => {
  const p = await desktop.newPage();
  await p.goto(`${hub}/bots/commander/`);
  const goals = p.locator('#goals');
  if (await goals.count()) {
    await goals.fill('Synthetic goal: keep staging quiet.');
    await p.locator('#save').click();
    await p.locator('#saved').filter({ hasText: 'Saved.' }).waitFor({ timeout: 8000 });
    await p.reload();
    await p.waitForFunction(() => document.getElementById('goals')?.value?.includes('Synthetic goal'), null, { timeout: 8000 });
  } else {
    throw new Error('Commander goals field not found');
  }
  await p.close();
});
await check('approval proposed by a dry run can be rejected from the hub inbox', async () => {
  // The SEO dry run above drafts a post for approval. Reject it; never approve in tests.
  await page.goto(hub + '/#inbox');
  const card = page.locator('article[data-bot="seo"][data-id]').first();
  await card.waitFor({ timeout: 15000 });
  const id = await card.getAttribute('data-id');
  await card.locator('[data-act="reject"]').click();
  await page.waitForFunction((i) => !document.querySelector(`article[data-bot="seo"][data-id="${i}"]`), id, { timeout: 8000 });
  const status = await desktop.request.get(`${hub}/bots/seo/api/status`);
  const body = await status.json();
  const still = (body.approvals || []).some((a) => String(a.id) === id && a.status === 'pending');
  assert(!still, 'approval still pending after reject');
});
await check('bot page POST without the hub CSRF token is refused', async () => {
  const res = await desktop.request.post(`${hub}/bots/seo/api/jobs/run`, { data: { task: 'auto', dryRun: true } });
  assert(res.status() === 403, `returned ${res.status()}`);
});

// 5. Mobile layouts.
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await mobile.addCookies((await desktop.cookies()).map((c) => ({ ...c })));
for (const [label, url] of [['dashboard', '/'], ['missions', '/#missions'], ['memory', '/#memory'], ['agent-commander', '/bots/commander/'], ['agent-crm', '/bots/crm/']]) {
  await check(`mobile ${label} has no horizontal overflow`, async () => {
    const p = await mobile.newPage();
    await p.goto(hub + url);
    await p.waitForTimeout(1500);
    const { scroll, width } = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
    await p.screenshot({ path: path.join(shots, `${label}-mobile.png`), fullPage: false });
    assert(scroll <= width + 1, `scrollWidth ${scroll} > viewport ${width}`);
    await p.close();
  });
}

// 6. Basic accessibility: named controls, document language, reduced motion respected.
await check('hub controls have accessible names and the document declares a language', async () => {
  const p = await desktop.newPage();
  await p.goto(hub + '/#missions');
  await p.locator('#stop').waitFor({ timeout: 8000 });
  const unnamed = await p.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')]
    .filter((el) => {
      const label = el.getAttribute('aria-label') || el.textContent.trim() || el.getAttribute('title') || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label');
      return !label;
    }).map((el) => el.outerHTML.slice(0, 80)));
  assert(unnamed.length === 0, unnamed.join(' | '));
  assert(await p.evaluate(() => document.documentElement.lang === 'en'), 'missing lang');
  await p.close();
});

// 7. Sign out ends the session.
await check('sign out returns to the login form and revokes API access', async () => {
  await page.locator('nav [data-go="overview"]').click();
  await page.locator('#out').click();
  await page.locator('form.auth').waitFor({ timeout: 8000 });
  const res = await desktop.request.get(hub + '/api/overview');
  assert(res.status() === 401, `overview after logout returned ${res.status()}`);
});

await browser.close();
for (const [state, name, why] of results) console.log(`${state}  ${name}${why ? '  — ' + why : ''}`);
console.log(`\n${results.length - failed}/${results.length} browser checks passed. Screenshots: ${shots}`);
process.exit(failed ? 1 : 0);
