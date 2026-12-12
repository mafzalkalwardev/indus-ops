import { createHash } from 'node:crypto';
import { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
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

function readRegular(file: string): Buffer {
  const info = lstatSync(file);
  if (!info.isFile()) throw new Error(`Refusing ${path.basename(file)} because it is not a regular file.`);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function writeRegular(file: string, data: Buffer | string, mode = 0o600): void {
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, mode);
  try {
    writeFileSync(fd, data);
  } finally {
    closeSync(fd);
  }
}

export function assertPortableFile(file: string): void {
  const base = path.basename(file);
  if (BLOCKED.test(base) || BLOCKED_NAME.test(base)) {
    throw new Error(`Refusing to pack ${base}. Recordings, secrets, and model weights stay off the bundle.`);
  }
}

function canonicalPath(dest: string): string {
  const resolved = path.resolve(dest);
  const missing: string[] = [];
  let cursor = resolved;
  while (!existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    missing.push(path.basename(cursor));
    cursor = parent;
  }
  let real = realpathSync(cursor);
  for (const part of missing.reverse()) real = path.join(real, part);
  return real;
}

export function assertSafeDestination(dest: string, productionRoots = ['/opt/indus', '/etc']): void {
  const resolved = canonicalPath(dest);
  for (const root of productionRoots) {
    const lexical = path.resolve(root);
    let banned = lexical;
    try { banned = realpathSync(lexical); } catch { /* the production path is not present */ }
    if (resolved === banned || resolved.startsWith(`${banned}${path.sep}`) || resolved === lexical || resolved.startsWith(`${lexical}${path.sep}`)) {
      throw new Error(`Refusing to write ${resolved}. Production paths stay unchanged until a deploy is approved.`);
    }
  }
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeRegular(file, `${JSON.stringify(value, null, 2)}\n`);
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
    const bytes = readRegular(options.ownerDb);
    if (bytes.length > 32 * 1024 * 1024) throw new Error('The owner database must be a regular file under 32 MB.');
    const target = path.join(payload, 'owner.sqlite');
    writeRegular(target, bytes);
  }
  const files: BundleFile[] = [];
  for (const name of readdirSync(payload).sort()) {
    const file = path.join(payload, name);
    assertPortableFile(file);
    const body = readRegular(file);
    files.push({ path: `payload/${name}`, sha256: sha256(body), bytes: body.length });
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
  const payloads = new Map<string, Buffer>();
  for (const item of manifest.files) {
    if (!/^payload\/[A-Za-z0-9._-]+$/.test(item.path)) throw new Error('Refusing a bundle path that escapes the payload.');
    const file = path.join(options.bundle, item.path);
    assertPortableFile(file);
    const body = readRegular(file);
    if (sha256(body) !== item.sha256) throw new Error(`Checksum mismatch for ${item.path}.`);
    payloads.set(item.path, body);
  }
  const dataDir = path.join(options.destHome, 'data');
  mkdirSync(options.destHome, { recursive: true });
  if (existsSync(dataDir) && lstatSync(dataDir).isSymbolicLink()) throw new Error(`Refusing to write through a symlink at ${dataDir}.`);
  mkdirSync(dataDir, { recursive: true });
  if (lstatSync(dataDir).isSymbolicLink()) throw new Error(`Refusing to write through a symlink at ${dataDir}.`);
  const owner = payloads.get('payload/owner.sqlite');
  if (owner) writeRegular(path.join(dataDir, 'owner.sqlite'), owner);
  const voiceBytes = payloads.get('payload/voice-assignments.json');
  if (!voiceBytes) throw new Error('The bundle has no voice assignments.');
  const voices = JSON.parse(voiceBytes.toString('utf8')) as unknown[];
  writeRegular(path.join(dataDir, 'voice-assignments.json'), `${JSON.stringify(voices, null, 2)}\n`);
  return { restoredOwnerDb: Boolean(owner), voices: voices.length };
}
