const LARGE = /(^|[^a-z])(7b|14b|32b|72b)([^a-z]|$)/i;

export const INFERENCE_CONCURRENCY = 1;

export function parseInstalled(body: unknown): string[] {
  const models = body && typeof body === 'object' && Array.isArray((body as { models?: unknown }).models)
    ? (body as { models: { name?: unknown }[] }).models
    : [];
  return models.map((model) => String(model?.name || '')).filter(Boolean);
}

export function modelInstalled(installed: string[], name: string): boolean {
  return installed.some((item) => item === name || item.startsWith(`${name}:`));
}

export function chooseModel(env: NodeJS.ProcessEnv, installed: string[], role: 'light' | 'plan'): { model: string; reason: string } {
  const light = env.LLM_MODEL || env.OLLAMA_MODEL || 'qwen2.5:3b';
  if (role !== 'plan') return { model: light, reason: 'Lightweight specialist model.' };
  const wanted = String(env.INDUS_MODEL_PLAN || '').trim();
  if (!wanted) return { model: light, reason: 'No plan model is configured. The 7B model stays off until you set INDUS_MODEL_PLAN after a reviewed benchmark.' };
  if (LARGE.test(wanted) && env.INDUS_ALLOW_LARGE_MODEL !== '1') {
    return { model: light, reason: 'A larger model is configured but not activated. Set INDUS_ALLOW_LARGE_MODEL=1 only after the benchmark is reviewed.' };
  }
  if (installed.length && !modelInstalled(installed, wanted)) return { model: light, reason: `${wanted} is not installed. Using ${light}.` };
  return { model: wanted, reason: 'Configured plan model.' };
}

export function fallbackModel(env: NodeJS.ProcessEnv, installed: string[]): string | null {
  const name = String(env.INDUS_MODEL_FALLBACK || '').trim();
  if (!name) return null;
  if (/^https?:/i.test(name) || /openai|gpt-|claude|anthropic/i.test(name)) return null;
  if (LARGE.test(name) && env.INDUS_ALLOW_LARGE_MODEL !== '1') return null;
  if (installed.length && !modelInstalled(installed, name)) return null;
  return name;
}
