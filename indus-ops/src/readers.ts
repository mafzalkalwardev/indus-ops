import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { assessmentMac, assessmentTools, safeEqual, validReading, type AssessmentTool, type Reading } from '@indus/bot-core';

export type Reader = (signal: AbortSignal) => Promise<Reading | null>;
export type Readers = Map<string, Reader>;
export const keyOf = (workspace: string, tool: string) => workspace + ':' + tool;
export const limits = { concurrent: 3, attempts: 3, timeoutMs: 4000, maxOpen: 8, bytes: 4096 };

async function readSnapshot(root: string, workspace: string, name: string): Promise<Reading | null> {
  let file;
  try {
    file = await open(path.join(root, workspace + '.' + name + '.json'),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limits.bytes) throw Error('Invalid snapshot');
    const buffer = Buffer.alloc(limits.bytes + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== stat.size) throw Error('Snapshot changed');
    const data = JSON.parse(buffer.toString('utf8', 0, bytesRead));
    if (data.workspace !== workspace || data.name !== name || !validReading(data, Date.now()) ||
        !['snapshot', 'synthetic'].includes(data.source)) throw Error('Invalid snapshot');
    return { source: data.source, value: data.value, observed: data.observed };
  } finally { await file.close(); }
}

export function specialistReader(url: string, key: string, workspace: string, tool: AssessmentTool): Reader {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(url) || key.length < 32 ||
      !tool.workspaces.includes(workspace) || !tool.query) throw Error('Invalid specialist binding');
  return async signal => {
    const at = Date.now(), nonce = randomBytes(16).toString('hex');
    const mac = assessmentMac(key, 'request', workspace, tool.agent, tool.name, at, nonce);
    const response = await fetch(url + '/api/internal/assessment', {
      method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: tool.name, at, nonce, mac }),
    });
    if (response.status === 503) return null;
    const size = Number(response.headers.get('content-length'));
    if (!response.ok || !size || size > limits.bytes) throw Error('Specialist unavailable');
    const data = await response.json() as { reading: Reading; mac: string };
    if (typeof data.mac !== 'string' || !safeEqual(data.mac, assessmentMac(key, 'result', nonce, data.reading)) ||
        !validReading(data.reading, Date.now()) || data.reading.source !== 'sqlite') throw Error('Invalid evidence');
    return data.reading;
  };
}

export function configuredReaders(db: InstanceType<typeof Database>, env: NodeJS.ProcessEnv): Readers {
  const readers: Readers = new Map();
  const root = env.INDUS_ASSESSMENT_DIR;
  for (const tool of assessmentTools) for (const workspace of tool.workspaces) {
    const id = keyOf(workspace, tool.name);
    const prefix = 'INDUS_READ_' + tool.agent.toUpperCase();
    const key = env[prefix + '_KEY'], url = env[prefix + '_URL'];
    if (tool.query && env[prefix + '_WORKSPACE'] === workspace && key && url && key !== env.INDUS_BOT_TOKEN) {
      const read = specialistReader(url, key, workspace, tool);
      readers.set(id, signal => {
        const bound = db.prepare('SELECT 1 FROM registry WHERE id=? AND base_url=?').get(tool.agent, url);
        return bound ? read(signal) : Promise.resolve(null);
      });
    } else if (root && path.isAbsolute(root)) {
      readers.set(id, () => readSnapshot(root, workspace, tool.name));
    }
  }
  return readers;
}
