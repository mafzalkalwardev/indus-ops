import { createHash } from 'node:crypto';

export function taskId(project, source, externalId) {
  return createHash('sha256').update(`${project}\n${source}\n${externalId}`).digest('hex').slice(0, 20);
}
