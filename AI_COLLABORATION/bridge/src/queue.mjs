import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { safeExternalId, safeProject, safeRepo, taskId } from './ids.mjs';
import { checkActions, DEFAULT_BUDGET_CENTS, GATED_ACTIONS, MAX_ATTEMPTS, OWNER } from './policy.mjs';

function blank(project) {
  return { project, paused: false, killed: false, tasks: [] };
}

function lockIsStale(lockDir) {
  try {
    const [pid, at] = readFileSync(path.join(lockDir, 'owner'), 'utf8').trim().split(' ');
    if (!Number(pid) || Date.now() - Number(at) > 30_000) return true;
    try {
      process.kill(Number(pid), 0);
      return false;
    } catch {
      return true;
    }
  } catch {
    try {
      return Date.now() - statSync(lockDir).mtimeMs > 2_000;
    } catch {
      return true;
    }
  }
}

function withLock(lockDir, fn) {
  const start = Date.now();
  while (true) {
    try {
      mkdirSync(lockDir);
      writeFileSync(path.join(lockDir, 'owner'), `${process.pid} ${Date.now()}\n`);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (lockIsStale(lockDir)) {
        rmSync(lockDir, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - start > 2000) throw new Error('Queue lock timed out.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
}

export function openQueue(dir, project) {
  if (!safeProject(project)) throw new Error('Malformed project name.');
  const root = path.join(dir, project);
  const file = path.join(root, 'queue.json');
  const lockDir = path.join(root, 'queue.lock');
  mkdirSync(root, { recursive: true });
  const load = () => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : blank(project);
  const save = (state) => {
    const next = `${file}.${process.pid}.tmp`;
    writeFileSync(next, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(next, file);
  };
  const change = (fn) => withLock(lockDir, () => {
    const state = load();
    const result = fn(state);
    save(state);
    return result;
  });

  return {
    file,
    project,
    read() {
      return load();
    },
    locked(fn) {
      return withLock(lockDir, () => fn(load()));
    },
    enqueue({ repo, source, externalId, instruction, actions, budgetCents = DEFAULT_BUDGET_CENTS }) {
      if (!safeRepo(repo) || !safeExternalId(externalId) || typeof source !== 'string' || !safeExternalId(source)) {
        return { created: false, rejected: 'Malformed repo, source, or id.' };
      }
      if (!Array.isArray(actions) || actions.length === 0) return { created: false, rejected: 'A task needs an actions list.' };
      return change((state) => {
        const id = taskId(project, repo, source, externalId);
        const existing = state.tasks.find((task) => task.id === id);
        if (existing) return { created: false, task: existing };
        const now = new Date().toISOString();
        const task = {
          id,
          project,
          repo,
          source,
          externalId,
          instruction: String(instruction || ''),
          actions,
          status: 'queued',
          attempts: 0,
          maxAttempts: MAX_ATTEMPTS,
          budgetCents: Number(budgetCents) || 0,
          approvals: [],
          leaseUntil: null,
          result: null,
          createdAt: now,
          updatedAt: now,
        };
        state.tasks.push(task);
        return { created: true, task };
      });
    },
    update(id, patch) {
      return change((state) => {
        const task = state.tasks.find((item) => item.id === id);
        if (!task) return null;
        Object.assign(task, patch, { updatedAt: new Date().toISOString() });
        return task;
      });
    },
    claim(id, fromStatus, fromAttempts, leaseUntil) {
      return change((state) => {
        if (state.paused || state.killed) return null;
        const task = state.tasks.find((item) => item.id === id);
        if (!task || task.status !== fromStatus || task.attempts !== fromAttempts) return null;
        if (fromStatus !== 'queued' && fromStatus !== 'retry') return null;
        task.status = 'running';
        task.attempts = fromAttempts + 1;
        task.leaseUntil = leaseUntil;
        task.updatedAt = new Date().toISOString();
        return task;
      });
    },
    recover(id, fromAttempts, fromLease, nowIso, patch) {
      return change((state) => {
        const task = state.tasks.find((item) => item.id === id);
        if (!task || task.status !== 'running' || task.attempts !== fromAttempts || task.leaseUntil !== fromLease) return null;
        if (task.leaseUntil && task.leaseUntil > nowIso) return null;
        Object.assign(task, patch, { leaseUntil: null, updatedAt: new Date().toISOString() });
        return task;
      });
    },
    finish(id, attempt, patch) {
      return change((state) => {
        const task = state.tasks.find((item) => item.id === id);
        if (!task || task.status !== 'running' || task.attempts !== attempt) return null;
        Object.assign(task, patch, { leaseUntil: null, updatedAt: new Date().toISOString() });
        return task;
      });
    },
    grant(id, action, owner) {
      if (owner !== OWNER || !GATED_ACTIONS.has(action)) return { ok: false, error: 'Approval must name the owner and a gated action.' };
      return change((state) => {
        const task = state.tasks.find((item) => item.id === id);
        if (!task || task.status === 'failed') return { ok: false, error: 'That task cannot be approved.' };
        task.approvals.push({ taskId: id, action, owner, at: new Date().toISOString() });
        const gate = checkActions(task.actions, task.approvals, task.id);
        if (task.status === 'needs_approval' && gate.ok) task.status = 'queued';
        task.updatedAt = new Date().toISOString();
        return { ok: true, task };
      });
    },
    pause() {
      change((state) => { state.paused = true; });
    },
    resume() {
      change((state) => { state.paused = false; });
    },
    kill() {
      change((state) => { state.killed = true; });
    },
  };
}
