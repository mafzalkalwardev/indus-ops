import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { AFZAL_V2, KOKORO_V1_ENGLISH } from '@indus/bot-core';
import { assertPortableFile, createEngine, exportBundle, importBundle, readEngineHardware, reportModels, URDU_SINDHI_ASR } from '../src/index';

it('maps every specialist to a published Kokoro voice and keeps Commander on AFZAL V2', () => {
  const engine = createEngine({ INDUS_HOME: '/tmp/indus-engine-home' }, {
    platform: 'linux',
    arch: 'x64',
    nvidiaPresent: false,
    meminfo: 'MemAvailable: 1048576\n',
    storageFreeBytes: 1024,
  });
  expect(engine.commander).toBe(AFZAL_V2);
  expect(engine.voices).toHaveLength(19);
  expect(engine.voices.filter((item) => item.agent !== 'commander').every((item) => item.knownKokoroVoice)).toBe(true);
  for (const item of engine.voices) {
    if (item.agent === 'commander') expect(item.voiceId).toBe('afzal-v2');
    else expect(KOKORO_V1_ENGLISH).toContain(item.voiceId);
  }
  expect(engine.hardware.platformId).toBe('linux-x64');
  expect(engine.hardware.acceleration).toBe('cpu');
  expect(engine.adapters.asr.urduSindhi).toEqual(URDU_SINDHI_ASR);
  expect(engine.adapters.englishTts.ready).toBe(false);
  expect(engine.describe().productionUntouched).toBe(true);
});

it('accepts Linux ARM64 and Windows x64, and uses NVIDIA only when VRAM is reported', () => {
  expect(readEngineHardware({ platform: 'linux', arch: 'arm64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 }).platformId).toBe('linux-arm64');
  expect(readEngineHardware({ platform: 'win32', arch: 'x64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 }).platformId).toBe('windows-x64');
  const gpu = readEngineHardware({ platform: 'linux', arch: 'x64', nvidiaPresent: true, nvidiaSmiMb: 8192, availKb: 1, storageFreeBytes: 1 });
  expect(gpu.acceleration).toBe('nvidia');
  expect(gpu.dedicatedVramBytes).toBe(8192 * 1024 * 1024);
  const unknown = readEngineHardware({ platform: 'linux', arch: 'x64', nvidiaPresent: true, nvidiaSmiMb: null, availKb: 1, storageFreeBytes: 1 });
  expect(unknown.acceleration).toBe('cpu');
  expect(unknown.sharedGpu).toBe(true);
  expect(readEngineHardware({ platform: 'darwin', arch: 'arm64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 }).platformId).toBe('unsupported');
});

it('pins the INDUS AI OS commit and does not invent model hashes', async () => {
  const engine = createEngine({ INDUS_HOME: '/tmp/indus-missing-models' }, { platform: 'linux', arch: 'x64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 });
  expect(engine.contract.commit).toBe('d3228c66c4bd4905d9c406ec9ce3f07f157e5749');
  expect(engine.contract.tested).toContain('was not executed');
  const models = await engine.models();
  expect(models.every((item) => item.sha256 === null && item.present === false)).toBe(true);
  const root = mkdtempSync(path.join(tmpdir(), 'indus-model-'));
  writeFileSync(path.join(root, 'kokoro-v1.0.onnx'), 'not-a-weight');
  writeFileSync(path.join(root, 'voices-v1.0.bin'), 'not-a-weight');
  const hashed = await reportModels(root);
  const kokoro = hashed.find((item) => item.id === 'kokoro-82m-v1.0');
  expect(kokoro?.present).toBe(true);
  expect(kokoro?.fileHashes[0].sha256).toMatch(/^[a-f0-9]{64}$/);
});

it('exports an offline bundle and restores voice map plus owner memory', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'indus-bundle-'));
  const db = path.join(root, 'owner.sqlite');
  writeFileSync(db, 'ciphertext-not-a-recording');
  const dest = path.join(root, 'out');
  const home = path.join(root, 'home');
  await exportBundle({ dest, ownerDb: db, sourceCommit: 'abc123', hardware: readEngineHardware({ platform: 'linux', arch: 'x64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 }) });
  const restored = await importBundle({ bundle: dest, destHome: home });
  expect(restored.voices).toBe(19);
  expect(restored.restoredOwnerDb).toBe(true);
  expect(readFileSync(path.join(home, 'data', 'owner.sqlite'), 'utf8')).toBe('ciphertext-not-a-recording');
  const assignments = JSON.parse(readFileSync(path.join(home, 'data', 'voice-assignments.json'), 'utf8')) as { agent: string; voiceId: string }[];
  expect(assignments.find((item) => item.agent === 'commander')?.voiceId).toBe('afzal-v2');
  writeFileSync(path.join(dest, 'payload', 'hardware.json'), '{"tampered":true}\n');
  await expect(importBundle({ bundle: dest, destHome: path.join(root, 'home-2') })).rejects.toThrow(/Checksum mismatch/);
});

it('refuses recordings, weights, symlink destinations, and unlisted databases', async () => {
  expect(() => assertPortableFile('note.wav')).toThrow(/Refusing/);
  expect(() => assertPortableFile('weights.gguf')).toThrow(/Refusing/);
  const root = mkdtempSync(path.join(tmpdir(), 'indus-refuse-'));
  const survey = path.join(root, 'survey-response.sqlite');
  writeFileSync(survey, 'raw');
  await expect(exportBundle({ dest: path.join(root, 'out'), ownerDb: survey })).rejects.toThrow(/Refusing/);
  await expect(importBundle({ bundle: root, destHome: '/opt/indus/data' })).rejects.toThrow(/Production/);
  const hardware = readEngineHardware({ platform: 'linux', arch: 'x64', nvidiaPresent: false, availKb: 1, storageFreeBytes: 1 });
  const prod = path.join(root, 'production');
  const link = path.join(root, 'link-home');
  mkdirSync(prod);
  symlinkSync(prod, link);
  const plain = path.join(root, 'plain');
  await exportBundle({ dest: plain, sourceCommit: 'abc', hardware });
  await expect(importBundle({ bundle: plain, destHome: link, productionRoots: [prod] })).rejects.toThrow(/Production/);
  const secret = path.join(root, 'secret-db');
  writeFileSync(secret, 'injected');
  const planted = path.join(plain, 'payload', 'owner.sqlite');
  symlinkSync(secret, planted);
  const home = path.join(root, 'restored');
  const restored = await importBundle({ bundle: plain, destHome: home });
  expect(restored.restoredOwnerDb).toBe(false);
  expect(() => readFileSync(path.join(home, 'data', 'owner.sqlite'))).toThrow();
  const owned = path.join(root, 'owned');
  const db = path.join(root, 'owner.sqlite');
  writeFileSync(db, 'ciphertext-not-a-recording');
  await exportBundle({ dest: owned, ownerDb: db, sourceCommit: 'abc', hardware });
  unlinkSync(path.join(owned, 'payload', 'owner.sqlite'));
  symlinkSync(secret, path.join(owned, 'payload', 'owner.sqlite'));
  await expect(importBundle({ bundle: owned, destHome: path.join(root, 'owned-home') })).rejects.toThrow(/regular file/);
});
