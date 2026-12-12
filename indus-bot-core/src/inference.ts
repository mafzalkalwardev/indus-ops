import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import os from 'node:os';
import { chooseModel } from './models';

export type MemoryPressure = 'unknown' | 'ok' | 'tight' | 'critical';
export type InferenceBackend = 'ollama' | 'llama.cpp';
export type WeightKind = 'dense' | 'moe';

export type HardwareProfile = {
  arch: string;
  arm64: boolean;
  neon: boolean;
  features: string[];
  cpuCount: number;
  memoryMb: { total: number; available: number } | null;
  pressure: MemoryPressure;
  disk: { totalGb: number; freeGb: number; usedPercent: number } | null;
  nvidia: boolean;
};

export type ModelCard = {
  id: string;
  kind: WeightKind;
  format: 'ollama' | 'gguf';
  totalParamsB: number;
  activeParamsB: number;
  experts: number | null;
  expertsPerToken: number | null;
  contextMax: number;
  fileGb: number | null;
  license: string;
  activation: 'default' | 'review' | 'experimental';
};

export const MODEL_CARDS: ModelCard[] = [
  {
    id: 'qwen2.5:3b',
    kind: 'dense',
    format: 'ollama',
    totalParamsB: 3,
    activeParamsB: 3,
    experts: null,
    expertsPerToken: null,
    contextMax: 32768,
    fileGb: null,
    license: 'Qwen research and Apache-2.0 terms, depending on the exact weights',
    activation: 'default',
  },
  {
    id: 'qwen2.5:7b',
    kind: 'dense',
    format: 'ollama',
    totalParamsB: 7,
    activeParamsB: 7,
    experts: null,
    expertsPerToken: null,
    contextMax: 32768,
    fileGb: null,
    license: 'Qwen license for the 7B weights',
    activation: 'review',
  },
  {
    id: 'LiquidAI/LFM2.5-24B-A2B-GGUF',
    kind: 'moe',
    format: 'gguf',
    totalParamsB: 24,
    activeParamsB: 2,
    experts: 64,
    expertsPerToken: 4,
    contextMax: 131072,
    fileGb: 9.5,
    license: 'LFM Open License v1.0. Commercial use is not covered for a legal entity with annual revenue of $10 million or more.',
    activation: 'experimental',
  },
];

export function parseCpuInfo(text: string, arch: string): { arm64: boolean; neon: boolean; features: string[] } {
  const features = new Set<string>();
  for (const match of text.matchAll(/^Features\s*:\s*(.+)$/gm)) {
    for (const feature of match[1].split(/\s+/)) if (feature) features.add(feature);
  }
  const arm64 = arch === 'arm64' || arch === 'aarch64' || /aarch64|arm64/i.test(text);
  const neon = features.has('asimd') || features.has('neon') || /neon/i.test(text);
  return { arm64, neon, features: [...features].sort() };
}

export function memoryPressure(totalMb: number | null, availableMb: number | null): MemoryPressure {
  if (totalMb == null || availableMb == null || totalMb <= 0) return 'unknown';
  const ratio = availableMb / totalMb;
  if (availableMb < 512 || ratio < 0.1) return 'critical';
  if (ratio < 0.25) return 'tight';
  return 'ok';
}

export function parseMeminfoMb(text: string): { total: number; available: number } | null {
  const total = /MemTotal:\s+(\d+)/.exec(text);
  const available = /MemAvailable:\s+(\d+)/.exec(text);
  if (!total || !available) return null;
  return { total: Math.round(Number(total[1]) / 1024), available: Math.round(Number(available[1]) / 1024) };
}

export function readHardware(read: { cpuinfo?: string; meminfo?: string; arch?: string; cpuCount?: number; disk?: HardwareProfile['disk']; nvidia?: boolean } = {}): HardwareProfile {
  const arch = read.arch || process.arch;
  const cpu = parseCpuInfo(read.cpuinfo ?? readText('/proc/cpuinfo'), arch);
  const memoryMb = read.meminfo !== undefined ? parseMeminfoMb(read.meminfo) : parseMeminfoMb(readText('/proc/meminfo'));
  return {
    arch,
    arm64: cpu.arm64,
    neon: cpu.neon,
    features: cpu.features,
    cpuCount: read.cpuCount || os.cpus().length || 1,
    memoryMb,
    pressure: memoryPressure(memoryMb?.total ?? null, memoryMb?.available ?? null),
    disk: read.disk === undefined ? readDisk() : read.disk,
    nvidia: read.nvidia ?? existsSync('/proc/driver/nvidia/version'),
  };
}

function readText(path: string): string {
  try { return readFileSync(path, 'utf8'); } catch { return ''; }
}

function readDisk(): HardwareProfile['disk'] {
  try {
    const stats = statfsSync('/');
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    if (total <= 0) return null;
    return { totalGb: Math.round(total / 1e9), freeGb: Math.round(free / 1e9), usedPercent: Math.round(((total - free) / total) * 100) };
  } catch {
    return null;
  }
}

export function threadBudget(cpuCount: number, env: NodeJS.ProcessEnv = {}): number {
  const cpus = Math.max(1, cpuCount);
  const requested = Number(env.INDUS_INFERENCE_THREADS || 0);
  if (Number.isInteger(requested) && requested > 0) return Math.min(requested, cpus);
  return Math.max(1, cpus - 1);
}

export function concurrencyLimit(env: NodeJS.ProcessEnv, pressure: MemoryPressure): number {
  const requested = Number(env.INDUS_INFERENCE_CONCURRENCY || 1);
  const cap = pressure === 'critical' || pressure === 'tight' ? 1 : 2;
  if (!Number.isInteger(requested) || requested < 1) return 1;
  return Math.min(requested, cap);
}

export function residencyBudgetMb(availableMb: number | null): number {
  if (availableMb == null) return 2048;
  return Math.max(512, Math.floor(availableMb * 0.6));
}

export function planResidency(resident: { id: string; mb: number; loadedAt: number }[], incoming: { id: string; mb: number }, budgetMb: number): { allow: boolean; unload: string[]; reason: string } {
  if (incoming.mb > budgetMb) return { allow: false, unload: [], reason: `${incoming.id} needs ${incoming.mb} MB and the residency budget is ${budgetMb} MB.` };
  const others = resident.filter((item) => item.id !== incoming.id).sort((a, b) => a.loadedAt - b.loadedAt);
  const unload: string[] = [];
  let othersMb = others.reduce((sum, item) => sum + item.mb, 0);
  for (const item of others) {
    if (othersMb + incoming.mb <= budgetMb) break;
    unload.push(item.id);
    othersMb -= item.mb;
  }
  if (othersMb + incoming.mb > budgetMb) return { allow: false, unload, reason: 'Unloading every other model still exceeds the memory budget.' };
  return { allow: true, unload, reason: unload.length ? `Unload ${unload.join(', ')} before loading ${incoming.id}.` : `${incoming.id} fits in the residency budget.` };
}

export function selectBackend(env: NodeJS.ProcessEnv): { backend: InferenceBackend; reason: string } {
  const wanted = String(env.INDUS_INFERENCE_BACKEND || 'ollama');
  if (wanted === 'llama.cpp') {
    if (!env.LLAMA_CPP_URL) return { backend: 'ollama', reason: 'llama.cpp was requested, but LLAMA_CPP_URL is empty. Ollama remains the backend.' };
    return { backend: 'llama.cpp', reason: 'llama.cpp server selected. Ollama is the fallback if that server fails.' };
  }
  return { backend: 'ollama', reason: 'Ollama is the configured backend.' };
}

export function contextBudget(card: ModelCard | null, env: NodeJS.ProcessEnv): number {
  const requested = Number(env.INDUS_CONTEXT_TOKENS || 4096);
  const cap = card?.contextMax || 32768;
  const tokens = Number.isInteger(requested) && requested >= 256 ? requested : 4096;
  return Math.min(tokens, cap, 8192);
}

export function kvCacheMode(backend: InferenceBackend, env: NodeJS.ProcessEnv): 'f16' | 'q8_0' | 'q4_0' | 'unsupported' {
  if (backend !== 'llama.cpp') return 'unsupported';
  const mode = String(env.INDUS_KV_CACHE || 'q8_0');
  if (mode === 'f16' || mode === 'q8_0' || mode === 'q4_0') return mode;
  return 'q8_0';
}

export type ChatTurn = { role: 'system' | 'user' | 'assistant'; content: string };

export function fitContext(messages: ChatTurn[], budgetChars: number): { messages: ChatTurn[]; dropped: number } {
  const system = messages.filter((message) => message.role === 'system');
  const rest = messages.filter((message) => message.role !== 'system');
  const size = (items: ChatTurn[]) => items.reduce((sum, item) => sum + item.content.length, 0);
  const kept = [...rest];
  let dropped = 0;
  while (kept.length > 1 && size([...system, ...kept]) > budgetChars) {
    kept.shift();
    dropped += 1;
  }
  if (kept.length && size([...system, ...kept]) > budgetChars) {
    const last = kept[kept.length - 1];
    const room = Math.max(0, budgetChars - size(system));
    kept[kept.length - 1] = { ...last, content: last.content.slice(0, room) };
  }
  return { messages: [...system, ...kept], dropped };
}

export function cardFor(id: string): ModelCard | null {
  return MODEL_CARDS.find((card) => card.id === id)
    || MODEL_CARDS.find((card) => card.activation === 'experimental' && id.includes('LFM2.5-24B-A2B'))
    || null;
}

export function activationDecision(card: ModelCard, hardware: HardwareProfile, env: NodeJS.ProcessEnv): { allowed: boolean; reason: string } {
  if (card.activation === 'default') return { allowed: true, reason: 'This is the working local model.' };
  if (card.activation === 'review' && env.INDUS_ALLOW_LARGE_MODEL !== '1') {
    return { allowed: false, reason: 'This model stays off until INDUS_ALLOW_LARGE_MODEL=1 after a reviewed benchmark.' };
  }
  if (card.activation === 'experimental') {
    if (env.INDUS_ALLOW_EXPERIMENTAL !== '1') return { allowed: false, reason: 'Experimental models are not activated. Nothing is downloaded.' };
    if (env.INDUS_LFM_COMMERCIAL_OK !== '1') {
      return { allowed: false, reason: 'LFM Open License v1.0 does not cover commercial use at or above $10 million annual revenue. Set INDUS_LFM_COMMERCIAL_OK=1 only when that limit does not apply, or obtain a Liquid commercial license.' };
    }
    if (!env.INDUS_LFM_GGUF) return { allowed: false, reason: 'No local GGUF path is configured. This process will not download the model.' };
    if (!env.LLAMA_CPP_URL) return { allowed: false, reason: 'This GGUF needs a llama.cpp server. Ollama stays in use.' };
    const needMb = Math.ceil((card.fileGb || 0) * 1024) + 2048;
    if (!hardware.memoryMb) return { allowed: false, reason: 'Free memory was not measured, so this model stays off.' };
    if (hardware.memoryMb.available < needMb) {
      return { allowed: false, reason: `Need about ${needMb} MB free for the ${card.fileGb} GB GGUF plus a 2 GB reserve. ${hardware.memoryMb.available} MB is free.` };
    }
    if (!hardware.disk) return { allowed: false, reason: 'Free disk was not measured, so this model stays off.' };
    if (card.fileGb && hardware.disk.freeGb < card.fileGb + 2) {
      return { allowed: false, reason: 'Not enough free disk for this GGUF plus 2 GB spare.' };
    }
  }
  return { allowed: true, reason: 'The configured gates passed. Loading still requires the file to already be on disk.' };
}

export function engineFit(engine: 'ninfer' | 'basalt', hardware: HardwareProfile): { usable: boolean; reason: string } {
  if (engine === 'basalt') {
    return { usable: false, reason: 'Basalt needs NVIDIA Blackwell (sm_120, or sm_121 on GB10). This host is not that machine, so Basalt stays unused.' };
  }
  if (!hardware.nvidia) {
    return { usable: false, reason: 'NInfer needs an NVIDIA GPU from Pascal through consumer Blackwell. This host has no NVIDIA driver visible, so it stays unused.' };
  }
  return { usable: false, reason: 'NInfer needs an NVIDIA GPU from Pascal through consumer Blackwell, CUDA, and at least 8 GB of GPU memory. It is not enabled on this CPU host.' };
}

export function llamaCppBody(messages: ChatTurn[], model: string, kv: 'f16' | 'q8_0' | 'q4_0', threads: number): Record<string, unknown> {
  return {
    model,
    messages,
    temperature: 0.4,
    stream: false,
    cache_prompt: true,
    n_threads: threads,
    cache_type_k: kv,
    cache_type_v: kv,
  };
}

export type CacheRow = { tenant: string; model: string; prompt: string; response: string; expiresAt: number };

export function promptKey(tenant: string, model: string, prompt: string): string {
  return createHash('sha256').update(`${tenant}\n${model}\n${prompt}`).digest('hex');
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
}

export function jaccard(left: string, right: string): number {
  const a = wordSet(left);
  const b = wordSet(right);
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? shared / union : 0;
}

export function findCached(rows: CacheRow[], query: { tenant: string; model: string; prompt: string; now: number; threshold?: number }): CacheRow | null {
  const threshold = query.threshold ?? 0.9;
  const mine = rows.filter((row) => row.tenant === query.tenant && row.model === query.model && row.expiresAt > query.now);
  const exact = mine.find((row) => row.prompt === query.prompt);
  if (exact) return exact;
  let best: { row: CacheRow; score: number } | null = null;
  for (const row of mine) {
    const score = jaccard(row.prompt, query.prompt);
    if (!best || score > best.score) best = { row, score };
  }
  return best && best.score >= threshold ? best.row : null;
}

const liveCache: CacheRow[] = [];

export function cachedCompletion(tenant: string, model: string, prompt: string, now = Date.now()): string | null {
  return findCached(liveCache, { tenant, model, prompt, now, threshold: 0.92 })?.response || null;
}

export function storeCompletion(tenant: string, model: string, prompt: string, response: string, ttlMs = 10 * 60_000, now = Date.now()): void {
  liveCache.push({ tenant, model, prompt, response, expiresAt: now + ttlMs });
  if (liveCache.length > 200) liveCache.shift();
}

export function clearCompletionCache(filter: { tenant?: string; model?: string } = {}): void {
  const kept = invalidateCache(liveCache, filter);
  liveCache.splice(0, liveCache.length, ...kept);
}

export function invalidateCache(rows: CacheRow[], filter: { tenant?: string; model?: string }): CacheRow[] {
  if (!filter.tenant && !filter.model) return rows;
  return rows.filter((row) => {
    const tenantHit = !filter.tenant || row.tenant === filter.tenant;
    const modelHit = !filter.model || row.model === filter.model;
    return !(tenantHit && modelHit);
  });
}

export type BenchmarkObservation = {
  backend: string;
  model: string;
  promptTokens: number | null;
  outputTokens: number | null;
  startedMs: number;
  firstTokenMs: number | null;
  endedMs: number;
  output: string;
  ramBeforeMb: number | null;
  ramAfterMb: number | null;
  cpuBefore: number | null;
  cpuAfter: number | null;
  expectJson: boolean;
  expectedTool: string | null;
  checklist: string[];
  phase?: 'cold' | 'warm';
  loadMs?: number | null;
};

export type BenchmarkReport = {
  measured: boolean;
  tokensPerSecond: number | null;
  timeToFirstTokenMs: number | null;
  promptTokensPerSecond: number | null;
  peakRamMb: number | null;
  cpuPercent: number | null;
  totalMs: number | null;
  jsonValid: boolean | null;
  toolCallAccurate: boolean | null;
  reasoningChecklist: { passed: number; total: number } | null;
  phase: 'cold' | 'warm' | 'unseparated';
  loadMs: number | null;
  note: string;
};

export function scoreBenchmark(observation: BenchmarkObservation): BenchmarkReport {
  const totalMs = Math.max(0, observation.endedMs - observation.startedMs);
  const generated = observation.outputTokens;
  const tokensPerSecond = generated && totalMs > 0 ? Math.round((generated / (totalMs / 1000)) * 100) / 100 : null;
  const first = observation.firstTokenMs == null ? null : Math.max(0, observation.firstTokenMs - observation.startedMs);
  const promptTokensPerSecond = observation.promptTokens && first ? Math.round((observation.promptTokens / (first / 1000)) * 100) / 100 : null;
  let jsonValid: boolean | null = null;
  let toolCallAccurate: boolean | null = null;
  if (observation.expectJson || observation.expectedTool) {
    try {
      const parsed = JSON.parse(observation.output) as { tool?: string };
      jsonValid = true;
      toolCallAccurate = observation.expectedTool ? parsed.tool === observation.expectedTool : null;
    } catch {
      jsonValid = false;
      toolCallAccurate = observation.expectedTool ? false : null;
    }
  }
  const reasoningChecklist = observation.checklist.length
    ? { passed: observation.checklist.filter((item) => observation.output.toLowerCase().includes(item.toLowerCase())).length, total: observation.checklist.length }
    : null;
  const measured = tokensPerSecond != null || first != null;
  return {
    measured,
    tokensPerSecond,
    timeToFirstTokenMs: first,
    promptTokensPerSecond,
    peakRamMb: observation.ramBeforeMb == null && observation.ramAfterMb == null ? null : Math.max(observation.ramBeforeMb || 0, observation.ramAfterMb || 0),
    cpuPercent: observation.cpuBefore == null || observation.cpuAfter == null ? null : Math.round(((observation.cpuBefore + observation.cpuAfter) / 2) * 100) / 100,
    totalMs,
    jsonValid,
    toolCallAccurate,
    reasoningChecklist,
    phase: observation.phase || 'unseparated',
    loadMs: observation.loadMs ?? null,
    note: measured ? 'Computed from this run. Cold and warm are reported separately and are not a published model score.' : 'This run did not include token counts, so speed is not reported.',
  };
}

export function inferenceStatus(env: NodeJS.ProcessEnv, hardware: HardwareProfile): Record<string, unknown> {
  const backend = selectBackend(env);
  const light = chooseModel(env, [], 'light');
  const plan = chooseModel(env, [], 'plan');
  const experimental = MODEL_CARDS.filter((card) => card.activation === 'experimental').map((card) => ({
    id: card.id,
    kind: card.kind,
    format: card.format,
    license: card.license,
    ...activationDecision(card, hardware, env),
  }));
  return {
    backend: backend.backend,
    backendReason: backend.reason,
    threads: threadBudget(hardware.cpuCount, env),
    concurrency: concurrencyLimit(env, hardware.pressure),
    pressure: hardware.pressure,
    arm64: hardware.arm64,
    neon: hardware.neon,
    features: hardware.features.slice(0, 12),
    residencyBudgetMb: residencyBudgetMb(hardware.memoryMb?.available ?? null),
    kvCache: kvCacheMode(backend.backend, env),
    contextTokens: contextBudget(null, env),
    models: { light: light.model, plan: plan.model, planReason: plan.reason },
    experimental,
    engines: {
      ninfer: engineFit('ninfer', hardware),
      basalt: engineFit('basalt', hardware),
    },
    benchmarks: [],
    benchmarkNote: 'No inference benchmark has been recorded. Speed, RAM, and accuracy figures are not estimated.',
  };
}
