import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

export function writeResult(outbox, task) {
  const dir = path.join(outbox, task.project, task.id);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'RESULT.md');
  const body = [
    `# ${task.id}`,
    '',
    `Project: ${task.project}`,
    `Source: ${task.source}`,
    `External id: ${task.externalId}`,
    `Status: ${task.status}`,
    `Attempts: ${task.attempts}`,
    '',
    task.result?.summary || task.result?.detail || 'No result recorded.',
    '',
  ].join('\n');
  writeFileSync(file, body);
  return file;
}

export function readInbox(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.task.json'))
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')));
}
