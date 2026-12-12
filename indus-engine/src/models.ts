import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type ModelRecord = {
  id: string;
  revision: string;
  role: string;
  license: string;
  runtime: string;
  files: string[];
  sha256: string | null;
  notes: string;
};

export type ModelFileReport = ModelRecord & {
  present: boolean;
  fileHashes: { file: string; sha256: string | null; bytes: number }[];
};

const catalogPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models', 'manifest.json');

export function loadModelCatalog(file = catalogPath): ModelRecord[] {
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { models: ModelRecord[] };
  return parsed.models;
}

export function hashFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function reportModels(modelRoot: string, catalog = loadModelCatalog()): Promise<ModelFileReport[]> {
  const reports: ModelFileReport[] = [];
  for (const model of catalog) {
    const fileHashes = [];
    for (const name of model.files) {
      const target = path.join(modelRoot, name);
      if (!existsSync(target)) {
        fileHashes.push({ file: name, sha256: null, bytes: 0 });
        continue;
      }
      const sha256 = await hashFile(target);
      const bytes = statSync(target).size;
      fileHashes.push({ file: name, sha256, bytes });
    }
    const present = model.files.length > 0 && fileHashes.every((item) => item.sha256 !== null);
    reports.push({ ...model, present, fileHashes, sha256: present ? fileHashes.map((item) => item.sha256).join(',') : null });
  }
  return reports;
}
