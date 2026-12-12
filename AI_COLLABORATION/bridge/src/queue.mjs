import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { safeExternalId, safeProject, safeRepo, taskId } from './ids.mjs';
import { DEFAULT_BUDGET_CENTS, GATED_ACTIONS, MAX_ATTEMPTS, OWNER } from './policy.mjs';

function blank(project) {
  return { project, paused: false, killed: false, tasks: [] };
}

function withLock(lockDir, fn) {
  const start = Date.now();
  while (true) {
    try {
      mkdirSync(lockDir);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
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
    grant(id, action, owner) {
      if (owner !== OWNER || !GATED_ACTIONS.has(action)) return { ok: false, error: 'Approval must name the owner and a gated action.' };
      return change((state) => {
        const task = state.tasks.find((item) => item.id === id);
        if (!task) return { ok: false, error: 'Unknown task.' };
        task.approvals.push({ taskId: id, action, owner, at: new Date().toISOString() });
        if (task.status === 'needs_approval') task.status = 'queued';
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
