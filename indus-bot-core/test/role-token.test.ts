import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ensureRoleToken } from '../src/crypto';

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
