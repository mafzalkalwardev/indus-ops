import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMockAdapter, createPaidAdapter } from '../src/adapters.mjs';
import { createAudit } from '../src/audit.mjs';
import { discover } from '../src/discover.mjs';
import { taskId } from '../src/ids.mjs';
import { reconcileOutbox, runOnce } from '../src/orchestrator.mjs';
import { writeResult } from '../src/transport.mjs';
import { openQueue } from '../src/queue.mjs';

const repo = 'mafzalkalwardev/indus-ops';
const bridgeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function harness(project = 'indus-ops') {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-bridge-'));
  const queue = openQueue(path.join(dir, 'state'), project);
  const audit = createAudit(path.join(dir, 'state', project, 'audit.jsonl'));
  const outbox = path.join(dir, 'outbox');
  return { dir, queue, audit, outbox };
}

function job(externalId, extra = {}) {
  return {
    repo,
    source: 'inbox',
    externalId,
    instruction: extra.instruction || 'Record a note.',
    actions: extra.actions || ['record'],
    budgetCents: extra.budgetCents,
  };
}

test('task ids include the repository', () => {
  assert.equal(taskId('indus-ops', repo, 'github-issue', '9'), taskId('indus-ops', repo, 'github-issue', '9'));
  assert.notEqual(taskId('indus-ops', repo, 'github-issue', '9'), taskId('indus-ops', 'other/indus-ops', 'github-issue', '9'));
});

test('a restart reloads the same queued task', () => {
  const { dir } = harness();
  const created = openQueue(path.join(dir, 'state'), 'indus-ops').enqueue(job('task-1'));
  const second = openQueue(path.join(dir, 'state'), 'indus-ops');
  assert.equal(second.read().tasks[0].id, created.task.id);
  assert.equal(second.read().tasks[0].status, 'queued');
});

test('duplicate delivery of the same repository issue is one task', () => {
  const { queue } = harness();
  const issue = { number: 9, title: 'Bridge', body: 'Build the dry run.', repository: repo };
  const first = discover({ queue, repo, issues: [issue] });
  const second = discover({ queue, repo, issues: [issue] });
  assert.equal(first.accepted[0].created, true);
  assert.equal(second.accepted[0].created, false);
  assert.equal(queue.read().tasks.length, 1);
});

test('a shared inbox does not cross projects or repositories', () => {
  const { queue } = harness();
  const found = discover({
    queue,
    repo,
    inboxTasks: [
      { project: 'other', repo, id: 'a', instruction: 'no', actions: ['record'] },
      { project: 'indus-ops', repo: 'other/repo', id: 'b', instruction: 'no', actions: ['record'] },
      { project: 'indus-ops', repo, id: '../etc/passwd', instruction: 'no', actions: ['record'] },
      { project: 'indus-ops', repo, id: 'ok', instruction: 'Record.', actions: ['record'] },
    ],
    issues: [{ number: 3, title: 'Elsewhere', repository: 'other/repo' }],
  });
  assert.equal(found.rejected.length, 4);
  assert.equal(found.accepted.length, 1);
  assert.equal(queue.read().tasks.length, 1);
  assert.equal(queue.read().tasks[0].externalId, 'ok');
});

test('concurrent enqueues keep both tasks', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-bridge-'));
  const state = path.join(dir, 'state');
  const worker = `
    import { openQueue } from ${JSON.stringify(path.join(bridgeRoot, 'src/queue.mjs'))};
    const queue = openQueue(process.argv[2], 'indus-ops');
    queue.enqueue({ repo: ${JSON.stringify(repo)}, source: 'inbox', externalId: process.argv[3], instruction: 'record', actions: ['record'] });
  `;
  const file = path.join(dir, 'enqueue.mjs');
  writeFileSync(file, worker);
  const run = (id) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, state, id]);
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(stderr)));
  });
  await Promise.all([run('one'), run('two')]);
  assert.equal(openQueue(state, 'indus-ops').read().tasks.length, 2);
});

test('pause and kill are checked between tasks', () => {
  const paused = harness();
  paused.queue.enqueue(job('p'));
  paused.queue.pause();
  assert.equal(runOnce({ queue: paused.queue, audit: paused.audit, adapter: createMockAdapter() }).held, 'paused');

  const stopped = harness();
  stopped.queue.enqueue(job('k1'));
  stopped.queue.enqueue(job('k2'));
  const adapter = {
    run(task) {
      if (task.externalId === 'k1') stopped.queue.kill();
      return { ok: true, dryRun: true, summary: 'mock' };
    },
  };
  const outcome = runOnce({ queue: stopped.queue, audit: stopped.audit, adapter });
  assert.equal(outcome.held, 'killed');
  assert.equal(outcome.ran.length, 1);
  assert.equal(stopped.queue.read().tasks.find((task) => task.externalId === 'k2').status, 'queued');
});

test('gated actions require an owner approval record', () => {
  const { queue, audit, outbox } = harness();
  queue.enqueue(job('d', { actions: ['record', 'deploy'], instruction: 'Ship the notes.' }));
  const outcome = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  assert.equal(outcome.ran[0].status, 'needs_approval');
  assert.equal(queue.grant(outcome.ran[0].id, 'deploy', 'someone-else').ok, false);
  const granted = queue.grant(outcome.ran[0].id, 'deploy', 'mafzalkalwardev');
  assert.equal(granted.ok, true);
  const adapter = createMockAdapter();
  const after = runOnce({ queue, audit, adapter, outbox });
  assert.equal(after.ran[0].status, 'done');
  assert.equal(after.ran[0].result.dryRun, true);
  assert.equal(adapter.calls.length, 0);
  assert.match(after.ran[0].result.summary, /not an authenticated approval/);
  assert.match(readFileSync(path.join(outbox, 'indus-ops', after.ran[0].id, 'RESULT.md'), 'utf8'), /not a live agent execution/);
});

test('the word deploy does not gate a record action', () => {
  const { queue, audit } = harness();
  queue.enqueue(job('word', { instruction: 'Do not deploy this note.', actions: ['record'] }));
  assert.equal(runOnce({ queue, audit, adapter: createMockAdapter() }).ran[0].status, 'done');
});

test('retries stop at the configured limit', () => {
  const { queue, audit } = harness();
  queue.enqueue(job('r'));
  const failing = { run: () => ({ ok: false, detail: 'mock failure' }) };
  runOnce({ queue, audit, adapter: failing });
  runOnce({ queue, audit, adapter: failing });
  assert.equal(runOnce({ queue, audit, adapter: failing }).ran[0].status, 'failed');
  assert.equal(runOnce({ queue, audit, adapter: failing }).ran.length, 0);
});

test('an adapter exception is retried and an expired lease is recovered', () => {
  const broken = harness();
  broken.queue.enqueue(job('boom'));
  const first = runOnce({ queue: broken.queue, audit: broken.audit, adapter: { run() { throw new Error('boom'); } } });
  assert.equal(first.ran[0].status, 'retry');
  assert.equal(first.ran[0].attempts, 1);

  const stalled = harness();
  const created = stalled.queue.enqueue(job('stale'));
  stalled.queue.update(created.task.id, { status: 'running', attempts: 1, leaseUntil: new Date(Date.now() - 1000).toISOString() });
  const outcome = runOnce({ queue: stalled.queue, audit: stalled.audit, adapter: createMockAdapter() });
  assert.equal(outcome.ran[0].status, 'done');
  assert.equal(outcome.ran[0].attempts, 2);
});

test('a missing outbox file is written again', () => {
  const { queue, audit, outbox } = harness();
  const { task } = queue.enqueue(job('pub'));
  runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  const file = path.join(outbox, 'indus-ops', task.id, 'RESULT.md');
  rmSync(file);
  assert.deepEqual(reconcileOutbox(queue, outbox), [task.id]);
  assert.match(readFileSync(file, 'utf8'), /Dry run only/);
});

test('an unknown action fails and a grant does not queue it again', () => {
  const { queue, audit } = harness();
  const { task } = queue.enqueue(job('bad', { actions: ['explode'] }));
  assert.equal(runOnce({ queue, audit, adapter: createMockAdapter() }).ran[0].status, 'failed');
  const auditRow = JSON.parse(readFileSync(audit.file, 'utf8').trim().split('\n').at(-1));
  assert.equal(auditRow.type, 'failed');
  assert.equal(auditRow.blocked, undefined);
  const granted = queue.grant(task.id, 'deploy', 'mafzalkalwardev');
  assert.equal(granted.ok, false);
  assert.equal(queue.read().tasks[0].status, 'failed');
});

test('an expired final attempt rewrites the outbox as failed', () => {
  const { queue, audit, outbox } = harness();
  const { task } = queue.enqueue(job('lease'));
  queue.update(task.id, { status: 'retry', attempts: 2, result: { summary: 'still trying' } });
  writeResult(outbox, queue.read().tasks[0]);
  queue.update(task.id, { status: 'running', attempts: 3, leaseUntil: new Date(Date.now() - 1000).toISOString() });
  const outcome = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  assert.equal(outcome.ran[0].status, 'failed');
  assert.match(readFileSync(path.join(outbox, 'indus-ops', task.id, 'RESULT.md'), 'utf8'), /Status: failed/);
});

test('a stale queue lock does not block the next enqueue', () => {
  const { dir, queue } = harness();
  const lock = path.join(dir, 'state', 'indus-ops', 'queue.lock');
  mkdirSync(lock);
  writeFileSync(path.join(lock, 'owner'), '999999 1\n');
  const created = queue.enqueue(job('after-lock'));
  assert.equal(created.created, true);
});

test('a stale outbox report is replaced with the terminal result', () => {
  const { queue, outbox } = harness();
  const { task } = queue.enqueue(job('stale'));
  queue.update(task.id, { status: 'needs_approval', attempts: 0, result: { summary: 'waiting' } });
  writeResult(outbox, queue.read().tasks[0]);
  queue.update(task.id, { status: 'failed', attempts: 3, result: { summary: 'Retry limit reached.' } });
  assert.deepEqual(reconcileOutbox(queue, outbox), [task.id]);
  const body = readFileSync(path.join(outbox, 'indus-ops', task.id, 'RESULT.md'), 'utf8');
  assert.match(body, /Status: failed/);
  assert.doesNotMatch(body, /Status: needs_approval/);
});

test('reconcile keeps a newer result written by another run', () => {
  const { dir, queue, outbox } = harness();
  const { task } = queue.enqueue(job('fresh'));
  queue.update(task.id, { status: 'needs_approval', result: { summary: 'waiting' } });
  const later = openQueue(path.join(dir, 'state'), 'indus-ops');
  later.update(task.id, { status: 'done', attempts: 1, result: { summary: 'finished' } });
  writeResult(outbox, later.read().tasks[0]);
  assert.deepEqual(reconcileOutbox(queue, outbox), []);
  assert.match(readFileSync(path.join(outbox, 'indus-ops', task.id, 'RESULT.md'), 'utf8'), /Status: done/);
});

test('recovery does not overwrite a task that already finished', () => {
  const { queue } = harness();
  const { task } = queue.enqueue(job('race'));
  const lease = new Date(Date.now() - 1000).toISOString();
  const claimed = queue.claim(task.id, 'queued', 0, lease);
  assert.equal(queue.finish(task.id, claimed.attempts, { status: 'done', result: { summary: 'finished first' } }).status, 'done');
  assert.equal(queue.recover(task.id, claimed.attempts, lease, new Date().toISOString(), { status: 'retry', result: { summary: 'late' } }), null);
  assert.equal(queue.read().tasks[0].status, 'done');
});

test('claim waits while the queue is paused', () => {
  const { queue } = harness();
  const { task } = queue.enqueue(job('held'));
  queue.pause();
  assert.equal(queue.claim(task.id, 'queued', 0, new Date(Date.now() + 60_000).toISOString()), null);
  assert.equal(queue.read().tasks[0].status, 'queued');
});

test('a second claim does not take a running task', () => {
  const { queue } = harness();
  const { task } = queue.enqueue(job('once'));
  assert.ok(queue.claim(task.id, 'queued', 0, new Date(Date.now() + 60_000).toISOString()));
  assert.equal(queue.claim(task.id, 'queued', 0, new Date(Date.now() + 60_000).toISOString()), null);
});

test('paid adapters do not send a request', () => {
  assert.equal(createPaidAdapter({ name: 'openai', budgetCents: 0 }).run({ id: 'x' }).blocked, 'budget');
  const funded = createPaidAdapter({ name: 'openai', budgetCents: 100 }).run({ id: 'x' });
  assert.equal(funded.blocked, 'not-enabled');
  assert.match(funded.detail, /No request was sent/);
});
