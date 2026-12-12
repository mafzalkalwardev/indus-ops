import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createMockAdapter, createPaidAdapter } from '../src/adapters.mjs';
import { createAudit } from '../src/audit.mjs';
import { discover } from '../src/discover.mjs';
import { taskId } from '../src/ids.mjs';
import { runOnce } from '../src/orchestrator.mjs';
import { openQueue } from '../src/queue.mjs';

function harness() {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-bridge-'));
  const queue = openQueue(path.join(dir, 'state'), 'indus-ops');
  const audit = createAudit(path.join(dir, 'state', 'indus-ops', 'audit.jsonl'));
  const outbox = path.join(dir, 'outbox');
  return { dir, queue, audit, outbox };
}

test('task ids are stable and project-specific', () => {
  assert.equal(taskId('indus-ops', 'github-issue', '9'), taskId('indus-ops', 'github-issue', '9'));
  assert.notEqual(taskId('indus-ops', 'github-issue', '9'), taskId('other', 'github-issue', '9'));
});

test('a restart reloads the same queued task', () => {
  const { dir } = harness();
  const first = openQueue(path.join(dir, 'state'), 'indus-ops');
  const created = first.enqueue({ source: 'inbox', externalId: 'task-1', instruction: 'Describe the nav plan.' });
  const second = openQueue(path.join(dir, 'state'), 'indus-ops');
  assert.equal(second.read().tasks.length, 1);
  assert.equal(second.read().tasks[0].id, created.task.id);
  assert.equal(second.read().tasks[0].status, 'queued');
});

test('duplicate delivery does not create a second task', () => {
  const { queue } = harness();
  const issue = { number: 9, title: 'Bridge', body: 'Build the dry run.' };
  const first = discover({ queue, issues: [issue] });
  const second = discover({ queue, issues: [issue], inboxTasks: [{ id: '9', source: 'github-issue', instruction: 'again' }] });
  assert.equal(first[0].created, true);
  assert.equal(second[0].created, false);
  assert.equal(queue.read().tasks.length, 1);
  assert.equal(first[0].task.id, second[0].task.id);
});

test('projects do not share a queue', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-bridge-'));
  const ops = openQueue(path.join(dir, 'state'), 'indus-ops');
  const other = openQueue(path.join(dir, 'state'), 'other');
  ops.enqueue({ source: 'inbox', externalId: 'a', instruction: 'ops only' });
  assert.equal(other.read().tasks.length, 0);
  assert.equal(ops.read().tasks.length, 1);
});

test('pause and kill stop the runner', () => {
  const paused = harness();
  paused.queue.enqueue({ source: 'inbox', externalId: 'p', instruction: 'plan the link' });
  paused.queue.pause();
  const held = runOnce({ queue: paused.queue, audit: paused.audit, adapter: createMockAdapter(), outbox: paused.outbox });
  assert.equal(held.held, 'paused');
  assert.equal(paused.queue.read().tasks[0].status, 'queued');

  const killed = harness();
  killed.queue.enqueue({ source: 'inbox', externalId: 'k', instruction: 'plan the link' });
  killed.queue.kill();
  assert.equal(runOnce({ queue: killed.queue, audit: killed.audit, adapter: createMockAdapter() }).held, 'killed');
});

test('merge and deploy stay blocked without approval', () => {
  const { queue, audit, outbox } = harness();
  queue.enqueue({ source: 'inbox', externalId: 'd', instruction: 'Deploy the release to production.' });
  queue.enqueue({ source: 'inbox', externalId: 'm', instruction: 'Merge the pull request.' });
  const outcome = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  assert.deepEqual(outcome.ran.map((task) => task.status), ['needs_approval', 'needs_approval']);
  const approved = queue.update(outcome.ran[0].id, { status: 'queued', approval: { merge: false, deploy: true } });
  assert.equal(approved.approval.deploy, true);
  const after = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  const deploy = after.ran.find((task) => task.externalId === 'd');
  assert.equal(deploy.status, 'done');
  assert.equal(deploy.result.dryRun, true);
});

test('retries stop at the configured limit', () => {
  const { queue, audit } = harness();
  queue.enqueue({ source: 'inbox', externalId: 'r', instruction: 'Try the dry run.' });
  const failing = { run: () => ({ ok: false, detail: 'mock failure' }) };
  runOnce({ queue, audit, adapter: failing });
  runOnce({ queue, audit, adapter: failing });
  const third = runOnce({ queue, audit, adapter: failing });
  assert.equal(third.ran[0].status, 'failed');
  assert.equal(third.ran[0].attempts, 3);
  const fourth = runOnce({ queue, audit, adapter: failing });
  assert.equal(fourth.ran.length, 0);
});

test('paid adapters do not run at budget zero', () => {
  const adapter = createPaidAdapter({ name: 'openai', budgetCents: 0 });
  const blocked = adapter.run({ id: 'x' });
  assert.equal(blocked.blocked, 'budget');
  const funded = createPaidAdapter({ name: 'openai', budgetCents: 100 }).run({ id: 'x' });
  assert.equal(funded.blocked, 'not-enabled');
  assert.match(funded.detail, /No request was sent/);
});

test('a normal task completes in dry run and writes an outbox file', async () => {
  const { queue, audit, outbox } = harness();
  const { task } = queue.enqueue({ source: 'inbox', externalId: 'n', instruction: 'Add a return link plan only.' });
  const outcome = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  assert.equal(outcome.ran[0].status, 'done');
  const file = path.join(outbox, 'indus-ops', task.id, 'RESULT.md');
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(file, 'utf8'), /Dry run recorded/);
});
