import path from 'node:path';
import { importBundle } from '../src/index.ts';

const bundle = path.resolve(process.argv[2] || '');
const dest = path.resolve(process.argv[3] || process.env.INDUS_HOME || '');
if (!bundle || !dest) {
  console.error('Usage: import-bundle.mjs BUNDLE DEST_HOME');
  process.exit(2);
}
const result = await importBundle({ bundle, destHome: dest });
console.log(`Restored ${result.voices} voice assignments. Owner database restored: ${result.restoredOwnerDb}. Production was not modified.`);
