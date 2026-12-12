import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export function createAudit(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  return {
    file,
    append(entry) {
      const row = { at: new Date().toISOString(), ...entry };
      appendFileSync(file, `${JSON.stringify(row)}\n`);
      return row;
    },
  };
}
