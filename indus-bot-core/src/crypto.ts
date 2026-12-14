import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { linkSync, chmodSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PREFIX = 'enc:v1:';

export function encryptString(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')}`;
}

export function decryptString(payload: string, key: Buffer): string {
  if (!payload.startsWith(PREFIX)) return payload;
  const parts = payload.split(':');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[2], 'hex'));
  decipher.setAuthTag(Buffer.from(parts[3], 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(parts[4], 'hex')), decipher.final()]).toString('utf8');
}

export function loadKey(envValue: string | undefined, dir: string): Buffer {
  const parse = (text: string) => {
    if (!/^[0-9a-f]{64}$/i.test(text.trim())) throw Error('Invalid encryption key. Restore the original key.');
    return Buffer.from(text.trim(), 'hex');
  };
  if (envValue) return parse(envValue);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'encryption.key');
  const read = () => {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { return parse(readFileSync(fd, 'utf8')); }
    finally { closeSync(fd); }
  };
  if (existsSync(file)) return read();
  // Publish only a complete file. Concurrent fleet starters adopt the winner.
  const temp = file + '.' + randomBytes(16).toString('hex');
  writeFileSync(temp, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  try {
    linkSync(temp, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    unlinkSync(temp);
  }
  return read();
}

function readRoleToken(file: string, fleetToken: string): string {
  if (!existsSync(file)) return '';
  const text = readFileSync(file, 'utf8').trim();
  return text.length >= 16 && text !== fleetToken ? text : '';
}

const ROLE_LOCK_PY = `
import fcntl, os, sys
lock_path, hold_path, ready_path = sys.argv[1], sys.argv[2], sys.argv[3]
fd = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o600)
try:
    fcntl.flock(fd, fcntl.LOCK_EX)
    hold = os.open(hold_path, os.O_RDONLY)
    ready = os.open(ready_path, os.O_WRONLY)
    os.write(ready, b'.')
    os.close(ready)
    while os.read(hold, 64):
        pass
    os.close(hold)
finally:
    fcntl.flock(fd, fcntl.LOCK_UN)
    os.close(fd)
`;

function readLockMark(fd: number, role: string): string {
  const buf = Buffer.alloc(1);
  const start = Date.now();
  for (;;) {
    try {
      const n = readSync(fd, buf, 0, 1, null);
      if (n === 1) return buf.toString();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
    }
    if (Date.now() - start > 3000) throw new Error(`The ${role} token lock was not released.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
}

function makeFifo(file: string, role: string): void {
  const made = spawnSync('mkfifo', [file]);
  if (made.status !== 0) throw new Error(`The ${role} token lock could not be created.`);
}

function withRoleLock<T>(dir: string, role: string, fn: () => T): T {
  const suffix = `${process.pid}.${randomBytes(4).toString('hex')}`;
  const lock = path.join(dir, `${role}.token.lock`);
  const holdPath = path.join(dir, `${role}.${suffix}.hold`);
  const readyPath = path.join(dir, `${role}.${suffix}.ready`);
  makeFifo(holdPath, role);
  try {
    makeFifo(readyPath, role);
  } catch (error) {
    try { unlinkSync(holdPath); } catch { /* already removed */ }
    throw error;
  }
  let readyFd = -1;
  let holdFd = -1;
  let child: ChildProcess | undefined;
  let held = false;
  try {
    readyFd = openSync(readyPath, constants.O_RDONLY | constants.O_NONBLOCK);
    holdFd = openSync(holdPath, constants.O_RDWR);
    child = spawn('python3', ['-c', ROLE_LOCK_PY, lock, holdPath, readyPath], { stdio: 'ignore' });
    child.unref();
    child.on('error', () => undefined);
    if (readLockMark(readyFd, role) !== '.') throw new Error(`The ${role} token lock helper failed.`);
    held = true;
    return fn();
  } finally {
    if (child && !held) child.kill();
    if (holdFd >= 0) {
      try { closeSync(holdFd); } catch { /* already closed */ }
    }
    if (readyFd >= 0) {
      try { closeSync(readyFd); } catch { /* already closed */ }
    }
    for (const fifo of [holdPath, readyPath]) {
      try { unlinkSync(fifo); } catch { /* already removed */ }
    }
  }
}

export function ensureRoleToken(dir: string, role: 'commander' | 'scheduler', envValue?: string, fleetToken = ''): string {
  if (envValue && envValue.length >= 16 && envValue !== fleetToken) return envValue;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${role}.token`);
  return withRoleLock(dir, role, () => {
    const existing = readRoleToken(file, fleetToken);
    if (existing) return existing;
    const created = randomBytes(24).toString('hex');
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${created}\n`, { mode: 0o600 });
    renameSync(tmp, file);
    return created;
  });
}

export function safeEqual(a: string, b: string): boolean {
  const left = createHmac('sha256', 'indus-eq').update(a).digest();
  const right = createHmac('sha256', 'indus-eq').update(b).digest();
  return timingSafeEqual(left, right);
}

export type SsoUser = { id: number; username: string };

export function signSso(secret: string, user: SsoUser, ttlSec = 60): string {
  const body = Buffer.from(JSON.stringify({ id: user.id, username: user.username, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySso(token: string, secret: string): SsoUser | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { id: number; username: string; exp: number };
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!payload.username || typeof payload.id !== 'number') return null;
    return { id: payload.id, username: payload.username };
  } catch {
    return null;
  }
}
