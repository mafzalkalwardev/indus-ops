import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { taskId } from './ids.mjs';
import { DEFAULT_BUDGET_CENTS, MAX_ATTEMPTS } from './policy.mjs';

function blank(project) {
  return { project, paused: false, killed: false, tasks: [] };
}

export function openQueue(dir, project) {
  const root = path.join(dir, project);
  const file = path.join(root, 'queue.json');
  mkdirSync(root, { recursive: true });
  const load = () => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : blank(project);
  const save = (state) => writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);

  return {
    file,
    project,
    read() {
      return load();
    },
    enqueue({ source, externalId, instruction, budgetCents = DEFAULT_BUDGET_CENTS }) {
      const state = load();
      const id = taskId(project, source, externalId);
      const existing = state.tasks.find((task) => task.id === id);
      if (existing) return { created: false, task: existing };
      const now = new Date().toISOString();
      const task = {
        id,
        project,
        source,
        externalId: String(externalId),
        instruction: String(instruction || ''),
        status: 'queued',
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        budgetCents: Number(budgetCents) || 0,
        approval: { merge: false, deploy: false },
        result: null,
        createdAt: now,
        updatedAt: now,
      };
      state.tasks.push(task);
      save(state);
      return { created: true, task };
    },
    update(id, patch) {
      const state = load();
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      Object.assign(task, patch, { updatedAt: new Date().toISOString() });
      save(state);
      return task;
    },
    pause() {
      const state = load();
      state.paused = true;
      save(state);
    },
    resume() {
      const state = load();
      state.paused = false;
      save(state);
    },
    kill() {
      const state = load();
      state.killed = true;
      save(state);
    },
  };
}
