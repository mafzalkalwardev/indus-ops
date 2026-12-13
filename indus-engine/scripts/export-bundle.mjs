import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportBundle, sourceCommit } from '../src/index.ts';

const dest = path.resolve(process.argv[2] || 'indus-offline-bundle');
mkdirSync(path.dirname(dest), { recursive: true });
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const result = await exportBundle({
  dest,
  sourceCommit: sourceCommit(repoRoot),
  ownerDb: process.env.INDUS_OWNER_DB,
});
console.log(`Wrote ${result.files.length} files to ${dest}. Recordings and model weights were not included.`);
