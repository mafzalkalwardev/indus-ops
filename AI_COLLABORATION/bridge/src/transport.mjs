import { mkdirSync, writeFileSync, renameSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

export function resultBody(task) {
  return [
    `# ${task.id}`,
    '',
    `Project: ${task.project}`,
    `Repository: ${task.repo}`,
    `Source: ${task.source}`,
    `External id: ${task.externalId}`,
    `Status: ${task.status}`,
    `Attempts: ${task.attempts}`,
    `Actions: ${(task.actions || []).join(', ') || 'none'}`,
    '',
    'Dry run only. A mock result is not a live agent execution.',
    '',
    task.result?.summary || task.result?.detail || 'No result recorded.',
    '',
  ].join('\n');
}

export function writeResult(outbox, task) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(task.project) || !/^[a-f0-9]{20}$/.test(task.id)) {
    throw new Error('Refusing to publish a result outside the project outbox.');
  }
  const dir = path.join(outbox, task.project, task.id);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'RESULT.md');
  const tmp = path.join(dir, `RESULT.${process.pid}.tmp`);
  writeFileSync(tmp, resultBody(task));
  renameSync(tmp, file);
  return file;
}

export function readInbox(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.task.json') && !name.includes('..') && !name.includes('/'))
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')));
}
