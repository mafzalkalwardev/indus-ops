import { spawn, type ChildProcess } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs';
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
  if (envValue && /^[0-9a-f]{64}$/i.test(envValue.trim())) return Buffer.from(envValue.trim(), 'hex');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'encryption.key');
  if (existsSync(file)) {
    const text = readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(text)) return Buffer.from(text, 'hex');
  }
  const key = randomBytes(32);
  writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* not unix */ }
  return key;
}

function readRoleToken(file: string, fleetToken: string): string {
  if (!existsSync(file)) return '';
  const text = readFileSync(file, 'utf8').trim();
  return text.length >= 16 && text !== fleetToken ? text : '';
}

const ROLE_LOCK_PY = `
import fcntl, os, sys
fd = os.open(sys.argv[1], os.O_RDWR | os.O_CREAT, 0o600)
try:
    fcntl.flock(fd, fcntl.LOCK_EX)
    sys.stdout.buffer.write(b'.')
    sys.stdout.buffer.flush()
    sys.stdin.buffer.read()
finally:
    fcntl.flock(fd, fcntl.LOCK_UN)
    os.close(fd)
sys.stdout.buffer.write(b'!')
sys.stdout.buffer.flush()
`;

function pipeFd(stream: unknown, role: string): number {
  const fd = (stream as { _handle?: { fd?: number } } | null)?._handle?.fd;
  if (typeof fd !== 'number' || fd < 0) throw new Error(`The ${role} token lock helper did not stay attached.`);
  return fd;
}

function readLockMark(fd: number, role: string): string {
  const buf = Buffer.alloc(1);
  const start = Date.now();
  for (;;) {
    try {
      const n = readSync(fd, buf, 0, 1, null);
      if (n === 1) return buf.toString();
      if (n === 0) throw new Error(`The ${role} token lock helper closed its pipe.`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
    }
    if (Date.now() - start > 3000) throw new Error(`The ${role} token lock was not released.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
}

function withRoleLock<T>(dir: string, role: string, fn: () => T): T {
  const lock = path.join(dir, `${role}.token.lock`);
  const child: ChildProcess = spawn('python3', ['-c', ROLE_LOCK_PY, lock], { stdio: ['pipe', 'pipe', 'ignore'] });
  child.unref();
  child.on('error', () => undefined);
  child.stdin?.on('error', () => undefined);
  child.stdout?.on('error', () => undefined);
  const outFd = pipeFd(child.stdout, role);
  const inFd = pipeFd(child.stdin, role);
  let held = false;
  try {
    if (readLockMark(outFd, role) !== '.') throw new Error(`The ${role} token lock helper failed.`);
    held = true;
    return fn();
  } finally {
    try { closeSync(inFd); } catch { /* the helper already exited */ }
    if (held) {
      try { readLockMark(outFd, role); } catch { child.kill(); }
    } else {
      child.kill();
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
