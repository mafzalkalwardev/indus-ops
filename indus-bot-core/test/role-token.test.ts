import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ensureRoleToken } from '../src/crypto';

function mintInProcess(dir: string): Promise<string> {
  const cwd = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '--import', 'tsx',
      '--input-type=module',
      '-e',
      "import { ensureRoleToken } from './src/crypto.ts'; process.stdout.write(ensureRoleToken(process.argv[1], 'commander', '', 'fleet'));",
      dir,
    ], { cwd });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve(out) : reject(new Error(err || `mint exited ${code}`)));
  });
}

it('keeps the first role token when another caller arrives', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-role-'));
  const first = ensureRoleToken(dir, 'commander', '', 'fleet');
  const second = ensureRoleToken(dir, 'commander', '', 'fleet');
  expect(second).toBe(first);
  expect(readFileSync(path.join(dir, 'commander.token'), 'utf8').trim()).toBe(first);
  expect(ensureRoleToken(dir, 'commander', 'env-token-value-ok', 'fleet')).toBe('env-token-value-ok');
  writeFileSync(path.join(dir, 'scheduler.token'), 'short\n');
  const replaced = ensureRoleToken(dir, 'scheduler', '', 'fleet');
  expect(replaced.length).toBeGreaterThanOrEqual(16);
  expect(ensureRoleToken(dir, 'scheduler', '', 'fleet')).toBe(replaced);
});

it('mints one commander token when several processes start together', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-role-'));
  const minted = await Promise.all(Array.from({ length: 8 }, () => mintInProcess(dir)));
  expect(new Set(minted).size).toBe(1);
  expect(minted[0].length).toBeGreaterThanOrEqual(16);
  expect(readFileSync(path.join(dir, 'commander.token'), 'utf8').trim()).toBe(minted[0]);
  // Eight Node processes start at once. The release runs this suite on the
  // production host while the fleet is still up, so allow a loaded small VPS.
}, 60_000);

it('does not close a file opened after the lock helper exits', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'indus-role-'));
  const first = ensureRoleToken(dir, 'commander', '', 'fleet');
  for (let i = 0; i < 4; i += 1) expect(ensureRoleToken(dir, 'commander', '', 'fleet')).toBe(first);
  await new Promise((resolve) => setImmediate(resolve));
  const probe = path.join(dir, 'probe');
  const fd = openSync(probe, 'w');
  writeSync(fd, 'ok');
  await new Promise((resolve) => setImmediate(resolve));
  writeSync(fd, '!');
  closeSync(fd);
  expect(readFileSync(probe, 'utf8')).toBe('ok!');
  expect(readFileSync(path.join(dir, 'commander.token'), 'utf8').trim()).toBe(first);
});
