import { expect, it } from 'vitest';
import {
  activationDecision,
  cachedCompletion,
  clearCompletionCache,
  concurrencyLimit,
  engineFit,
  findCached,
  fitContext,
  invalidateCache,
  kvCacheMode,
  llamaCppBody,
  memoryPressure,
  parseCpuInfo,
  planResidency,
  readHardware,
  scoreBenchmark,
  selectBackend,
  storeCompletion,
  threadBudget,
} from '../src/inference';

const hardware = readHardware({
  cpuinfo: 'processor : 0\nFeatures : fp asimd aes\nCPU architecture: 8\n',
  meminfo: 'MemTotal: 24576000 kB\nMemAvailable: 6144000 kB\n',
  arch: 'arm64',
  cpuCount: 4,
  disk: { totalGb: 100, freeGb: 20, usedPercent: 80 },
  nvidia: false,
});

it('reads ARM64 NEON and memory pressure from the host text', () => {
  const cpu = parseCpuInfo('Features : fp asimd neon\n', 'aarch64');
  expect(cpu.arm64).toBe(true);
  expect(cpu.neon).toBe(true);
  expect(memoryPressure(24000, 1000)).toBe('critical');
  expect(hardware.pressure).toBe('ok');
  expect(threadBudget(4, {})).toBe(3);
  expect(threadBudget(4, { INDUS_INFERENCE_THREADS: '2' })).toBe(2);
  expect(concurrencyLimit({ INDUS_INFERENCE_CONCURRENCY: '4' }, 'tight')).toBe(1);
  expect(concurrencyLimit({ INDUS_INFERENCE_CONCURRENCY: '2' }, 'ok')).toBe(2);
});

it('keeps Ollama when llama.cpp is not configured and unloads models that do not fit', () => {
  expect(selectBackend({}).backend).toBe('ollama');
  expect(selectBackend({ INDUS_INFERENCE_BACKEND: 'llama.cpp' }).backend).toBe('ollama');
  expect(selectBackend({ INDUS_INFERENCE_BACKEND: 'llama.cpp', LLAMA_CPP_URL: 'http://127.0.0.1:8080/v1/chat/completions' }).backend).toBe('llama.cpp');
  expect(kvCacheMode('ollama', {})).toBe('unsupported');
  expect(llamaCppBody([{ role: 'user', content: 'hi' }], 'local', 'q8_0', 3).cache_type_k).toBe('q8_0');
  const plan = planResidency(
    [{ id: 'qwen2.5:3b', mb: 2500, loadedAt: 1 }, { id: 'qwen2.5:7b', mb: 5000, loadedAt: 2 }],
    { id: 'other', mb: 4000 },
    7000,
  );
  expect(plan.allow).toBe(true);
  expect(plan.unload).toEqual(['qwen2.5:3b', 'qwen2.5:7b']);
  expect(planResidency([], { id: 'huge', mb: 9000 }, 7000).allow).toBe(false);
});

it('compresses old turns, isolates cache tenants, and scores only measured runs', () => {
  const fitted = fitContext([
    { role: 'system', content: 'Stay local.' },
    { role: 'user', content: 'x'.repeat(50) },
    { role: 'assistant', content: 'y'.repeat(50) },
    { role: 'user', content: 'keep' },
  ], 70);
  expect(fitted.dropped).toBeGreaterThan(0);
  expect(fitted.messages[0].content).toBe('Stay local.');
  expect(fitted.messages.at(-1)?.content).toContain('keep');
  const rows = [
    { tenant: 'agency', model: 'qwen2.5:3b', prompt: 'check the disk on the server', response: 'high', expiresAt: 200 },
    { tenant: 'other', model: 'qwen2.5:3b', prompt: 'check the disk on the server', response: 'secret', expiresAt: 200 },
  ];
  expect(findCached(rows, { tenant: 'agency', model: 'qwen2.5:3b', prompt: 'check the disk on the server', now: 100 })?.response).toBe('high');
  expect(findCached(rows, { tenant: 'agency', model: 'qwen2.5:3b', prompt: 'check the disk on the server', now: 500 })).toBeNull();
  expect(findCached(rows, { tenant: 'other', model: 'qwen2.5:3b', prompt: 'check the disk on the server', now: 100 })?.response).toBe('secret');
  expect(invalidateCache(rows, { tenant: 'agency' })).toHaveLength(1);
  clearCompletionCache();
  storeCompletion('agency', 'qwen2.5:3b', 'check the disk on the server', 'high', 60_000, 1_000);
  expect(cachedCompletion('other', 'qwen2.5:3b', 'check the disk on the server', 1_100)).toBeNull();
  expect(cachedCompletion('agency', 'qwen2.5:3b', 'check the disk on the server', 1_100)).toBe('high');
  const scored = scoreBenchmark({
    backend: 'fixture',
    model: 'fixture',
    promptTokens: 20,
    outputTokens: 10,
    startedMs: 0,
    firstTokenMs: 1000,
    endedMs: 2000,
    output: '{"tool":"audit","note":"disk is high"}',
    ramBeforeMb: 1000,
    ramAfterMb: 1400,
    cpuBefore: 10,
    cpuAfter: 30,
    expectJson: true,
    expectedTool: 'audit',
    checklist: ['disk is high'],
  });
  expect(scored.measured).toBe(true);
  expect(scored.tokensPerSecond).toBe(5);
  expect(scored.timeToFirstTokenMs).toBe(1000);
  expect(scored.jsonValid).toBe(true);
  expect(scored.toolCallAccurate).toBe(true);
  expect(scored.reasoningChecklist).toEqual({ passed: 1, total: 1 });
  expect(scored.note).toContain('not a published model score');
});

it('refuses LFM2.5 and GPU engines until their gates pass', () => {
  const card = activationDecision(
    { id: 'LiquidAI/LFM2.5-24B-A2B-GGUF', kind: 'moe', format: 'gguf', totalParamsB: 24, activeParamsB: 2, experts: 64, expertsPerToken: 4, contextMax: 131072, fileGb: 9.5, license: 'LFM Open License v1.0', activation: 'experimental' },
    hardware,
    {},
  );
  expect(card.allowed).toBe(false);
  expect(card.reason).toContain('not activated');
  const tight = { ...hardware, memoryMb: { total: 8000, available: 3000 } };
  const opened = activationDecision(
    { id: 'LiquidAI/LFM2.5-24B-A2B-GGUF', kind: 'moe', format: 'gguf', totalParamsB: 24, activeParamsB: 2, experts: 64, expertsPerToken: 4, contextMax: 131072, fileGb: 9.5, license: 'LFM Open License v1.0', activation: 'experimental' },
    tight,
    { INDUS_ALLOW_EXPERIMENTAL: '1', INDUS_LFM_COMMERCIAL_OK: '1', INDUS_LFM_GGUF: '/models/lfm.gguf', LLAMA_CPP_URL: 'http://127.0.0.1:8080' },
  );
  expect(opened.allowed).toBe(false);
  expect(opened.reason).toContain('MB free');
  const unread = activationDecision(
    { id: 'LiquidAI/LFM2.5-24B-A2B-GGUF', kind: 'moe', format: 'gguf', totalParamsB: 24, activeParamsB: 2, experts: 64, expertsPerToken: 4, contextMax: 131072, fileGb: 9.5, license: 'LFM Open License v1.0', activation: 'experimental' },
    { ...hardware, memoryMb: null, disk: null },
    { INDUS_ALLOW_EXPERIMENTAL: '1', INDUS_LFM_COMMERCIAL_OK: '1', INDUS_LFM_GGUF: '/models/lfm.gguf', LLAMA_CPP_URL: 'http://127.0.0.1:8080' },
  );
  expect(unread.allowed).toBe(false);
  expect(unread.reason).toContain('not measured');
  expect(engineFit('ninfer', hardware).usable).toBe(false);
  expect(engineFit('basalt', hardware).reason).toContain('Blackwell');
});
