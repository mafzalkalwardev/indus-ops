import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { voiceAssignments } from './adapters';
import { readEngineHardware, type EngineHardware } from './hardware';
import { loadModelCatalog } from './models';

const BLOCKED = /\.(wav|mp3|flac|ogg|opus|webm|m4a|gguf|onnx|safetensors|pt|pth|bin|pem|key)$/i;
const BLOCKED_NAME = /(recording|survey-response|credential|\.env$)/i;

export type BundleFile = { path: string; sha256: string; bytes: number };

function sha256(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

function hashFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function assertPortableFile(file: string): void {
  const base = path.basename(file);
  if (BLOCKED.test(base) || BLOCKED_NAME.test(base)) {
    throw new Error(`Refusing to pack ${base}. Recordings, secrets, and model weights stay off the bundle.`);
  }
}

export function assertSafeDestination(dest: string, productionRoots = ['/opt/indus', '/etc']): void {
  const resolved = path.resolve(dest);
  if (resolved.includes('..')) throw new Error('Refusing a destination that escapes its root.');
  for (const root of productionRoots) {
    const banned = path.resolve(root);
    if (resolved === banned || resolved.startsWith(`${banned}${path.sep}`)) {
      throw new Error(`Refusing to write ${resolved}. Production paths stay unchanged until a deploy is approved.`);
    }
  }
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

export async function exportBundle(options: {
  dest: string;
  ownerDb?: string;
  sourceCommit?: string;
  hardware?: EngineHardware;
  productionRoots?: string[];
}): Promise<{ files: BundleFile[]; manifestSha256: string }> {
  assertSafeDestination(options.dest, options.productionRoots);
  if (existsSync(options.dest) && readdirSync(options.dest).length > 0) {
    throw new Error('Refusing to export into a directory that already has files.');
  }
  const payload = path.join(options.dest, 'payload');
  mkdirSync(payload, { recursive: true });
  writeJson(path.join(payload, 'voice-assignments.json'), voiceAssignments());
  writeJson(path.join(payload, 'model-manifest.json'), loadModelCatalog());
  writeJson(path.join(payload, 'hardware.json'), options.hardware ?? readEngineHardware());
  if (options.ownerDb) {
    assertPortableFile(options.ownerDb);
    const info = lstatSync(options.ownerDb);
    if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error('The owner database must be a regular file under 32 MB.');
    const target = path.join(payload, 'owner.sqlite');
    writeFileSync(target, readFileSync(options.ownerDb), { mode: 0o600 });
  }
  const files: BundleFile[] = [];
  for (const name of readdirSync(payload).sort()) {
    const file = path.join(payload, name);
    assertPortableFile(file);
    const bytes = lstatSync(file).size;
    files.push({ path: `payload/${name}`, sha256: await hashFile(file), bytes });
  }
  const checksumBody = files.map((item) => `${item.sha256}  ${item.path}`).join('\n') + '\n';
  writeFileSync(path.join(options.dest, 'CHECKSUMS.sha256'), checksumBody, { mode: 0o644 });
  const manifest = {
    format: 'indus-engine-bundle-1',
    sourceCommit: options.sourceCommit || 'unknown',
    indusAiOsCommit: 'd3228c66c4bd4905d9c406ec9ce3f07f157e5749',
    files,
    checksumsSha256: sha256(checksumBody),
    privateAssets: 'Recordings, survey responses, secrets, and model weights are not in this bundle.',
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(path.join(options.dest, 'MANIFEST.json'), manifestText, { mode: 0o644 });
  return { files, manifestSha256: sha256(manifestText) };
}

export async function importBundle(options: {
  bundle: string;
  destHome: string;
  productionRoots?: string[];
}): Promise<{ restoredOwnerDb: boolean; voices: number }> {
  assertSafeDestination(options.destHome, options.productionRoots);
  const manifest = JSON.parse(readFileSync(path.join(options.bundle, 'MANIFEST.json'), 'utf8')) as {
    format: string;
    files: BundleFile[];
    checksumsSha256: string;
  };
  if (manifest.format !== 'indus-engine-bundle-1') throw new Error('Unrecognized bundle format.');
  const checksumBody = readFileSync(path.join(options.bundle, 'CHECKSUMS.sha256'));
  if (sha256(checksumBody) !== manifest.checksumsSha256) throw new Error('Bundle checksum file does not match the manifest.');
  for (const item of manifest.files) {
    if (item.path.split(/[/\\]/).includes('..')) throw new Error('Refusing a bundle path that escapes the payload.');
    const file = path.join(options.bundle, item.path);
    assertPortableFile(file);
    const actual = await hashFile(file);
    if (actual !== item.sha256) throw new Error(`Checksum mismatch for ${item.path}.`);
  }
  mkdirSync(path.join(options.destHome, 'data'), { recursive: true });
  let restoredOwnerDb = false;
  const owner = path.join(options.bundle, 'payload', 'owner.sqlite');
  if (existsSync(owner)) {
    writeFileSync(path.join(options.destHome, 'data', 'owner.sqlite'), readFileSync(owner), { mode: 0o600 });
    restoredOwnerDb = true;
  }
  const voices = JSON.parse(readFileSync(path.join(options.bundle, 'payload', 'voice-assignments.json'), 'utf8')) as unknown[];
  writeFileSync(path.join(options.destHome, 'data', 'voice-assignments.json'), `${JSON.stringify(voices, null, 2)}\n`, { mode: 0o600 });
  return { restoredOwnerDb, voices: voices.length };
}
