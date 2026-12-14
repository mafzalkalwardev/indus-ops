// Resolve every runtime import from each workspace after dev packages are pruned.
// A package that is only hoisted, or only listed as a devDependency, fails this check.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const rootPkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const failures = [];
const loaded = new Set();

function filesIn(dir) {
  const out = [];
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return out;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesIn(full));
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function packageName(specifier) {
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/');
  return specifier.split('/')[0];
}

function specifiers(file) {
  const found = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('import type ') || trimmed.startsWith('export type ')) continue;
    if (/:\s*import\(/.test(trimmed)) continue;
    const re = /(?:from\s+|import\()\s*['"]([^'"]+)['"]/g;
    let match;
    while ((match = re.exec(trimmed))) {
      const spec = match[1];
      if (!spec || spec.startsWith('.') || spec.startsWith('node:') || spec.startsWith('node/')) continue;
      found.add(spec);
    }
  }
  return found;
}

for (const workspace of rootPkg.workspaces || []) {
  const dir = path.join(root, workspace);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const declared = new Set(Object.keys(manifest.dependencies || {}));
  const devOnly = new Set(Object.keys(manifest.devDependencies || {}));
  const specs = new Set();
  for (const file of filesIn(path.join(dir, 'src'))) {
    for (const spec of specifiers(file)) specs.add(spec);
  }
  const require = createRequire(path.join(dir, 'package.json'));
  for (const spec of specs) {
    const name = packageName(spec);
    if (!declared.has(name)) {
      const where = devOnly.has(name) ? 'is a devDependency' : 'is not declared';
      failures.push(`${workspace} imports ${name} but it ${where}`);
      continue;
    }
    let resolved;
    try {
      resolved = require.resolve(spec);
    } catch (error) {
      failures.push(`${workspace} cannot resolve ${spec}: ${error instanceof Error ? error.message : error}`);
      continue;
    }
    // Workspace packages export TypeScript. Resolution proves the symlink. Node loads them through tsx.
    if (name.startsWith('@indus/')) continue;
    if (loaded.has(resolved)) continue;
    try {
      await import(resolved);
      loaded.add(resolved);
    } catch (error) {
      failures.push(`${workspace} cannot load ${spec}: ${error instanceof Error ? error.message : error}`);
    }
  }
}

const rootDeps = rootPkg.dependencies || {};
if (!rootDeps.tsx) failures.push('tsx must be a production dependency of the repo root so prune keeps the loader');
try {
  createRequire(path.join(root, 'package.json')).resolve('tsx');
} catch (error) {
  failures.push(`tsx did not resolve from the install root: ${error instanceof Error ? error.message : error}`);
}

// The production launcher runs TypeScript via tsx. These runtime reads
// are invisible to the import scanner and must survive packaging too.
if (rootPkg.workspaces?.includes('indus-ops')) {
  // Recovery validates older snapshots with this same checker.
  const source = file => readFileSync(path.join(root, 'indus-ops/src', file), 'utf8');
  const assets = [];
  if (source('page.ts').includes('headquarters.')) assets.push('src/headquarters.js', 'src/headquarters.css');
  if (source('index.ts').includes('registerLive')) assets.push(
    'src/live.ts', 'live/lab.html',
    'live/client.mjs', 'live/capture.mjs', 'live/worker.py',
    'live/runtime.py', 'live/private.py', 'live/conversation.py',
  );
  for (const file of assets) {
    const info = statSync(path.join(root, 'indus-ops', file), {throwIfNoEntry:false});
    if (!info?.isFile() || !info.size) failures.push('Missing runtime asset: ' + file);
  }
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`Runtime imports resolved from ${root}.`);
