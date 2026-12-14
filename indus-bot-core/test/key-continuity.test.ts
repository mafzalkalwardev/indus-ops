import {it, expect} from 'vitest';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadKey} from '../src/crypto';

it('keeps the winning key across restarts and refuses malformed keys without replacement', () => {
  const dir = mkdtempSync(join(tmpdir(),'key-check-'));
  try {
    const file = join(dir,'encryption.key');
    const key = loadKey(undefined,dir);
    expect(loadKey(undefined,dir).equals(key)).toBe(true);
    expect(() => loadKey('invalid',dir)).toThrow(/Invalid encryption key/);
    writeFileSync(file,'damaged');
    expect(() => loadKey(undefined,dir)).toThrow(/Invalid encryption key/);
    expect(readFileSync(file,'utf8')).toBe('damaged');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
