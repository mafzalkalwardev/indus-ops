import { createHash } from 'node:crypto';

export function taskId(project, repo, source, externalId) {
  return createHash('sha256').update(`${project}\n${repo}\n${source}\n${externalId}`).digest('hex').slice(0, 20);
}

export function safeProject(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(value);
}

export function safeRepo(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) && !value.includes('..');
}

export function safeExternalId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._#-]{0,140}$/.test(value) && !value.includes('..') && !value.includes('/');
}
