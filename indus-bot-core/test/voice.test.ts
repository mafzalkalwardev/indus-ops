import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { pcmToWav } from '../src/voice/wav';
import { planDelivery } from '../src/voice/delivery';
import { assignmentReport, AGENT_VOICES, KOKORO_V1_ENGLISH } from '../src/voice/registry';
import { createVoiceService, kokoroLoadCount, resetVoiceRuntime } from '../src/voice/service';
import { probeVoiceAssets, type VoicePaths } from '../src/voice/assets';
import { renderBotPage } from '../src/ui';

const wav = () => pcmToWav(Buffer.alloc(48), 24000);

function readyPaths(): VoicePaths {
  const root = mkdtempSync(path.join(tmpdir(), 'indus-voice-'));
  const file = (name: string) => {
    const target = path.join(root, name);
    writeFileSync(target, 'model');
    return target;
  };
  const dir = (name: string) => {
    const target = path.join(root, name);
    mkdirSync(target);
    return target;
  };
  return {
    chatterboxNano: dir('nano'),
    afzalV2: dir('v2'),
    kokoroOnnx: file('kokoro.onnx'),
    kokoroVoices: file('voices.bin'),
    piperDir: dir('piper'),
    whisperDir: path.join(root, 'missing-whisper'),
  };
}

it('assigns the 19 voices from the published Kokoro English inventory', () => {
  expect(AGENT_VOICES).toHaveLength(19);
  const report = assignmentReport();
  expect(report.filter((item) => item.commanderReference)).toEqual([{ agent: 'commander', voiceId: 'afzal-v2', knownKokoroVoice: false, commanderReference: true }]);
  expect(report.filter((item) => item.agent !== 'commander').every((item) => item.knownKokoroVoice)).toBe(true);
  for (const item of report) {
    if (item.agent === 'commander') continue;
    expect(KOKORO_V1_ENGLISH).toContain(item.voiceId);
  }
});

it('drops breath markup and does not speak Urdu or Sindhi on an English voice', () => {
  const plan = planDelivery('I checked the host [breath] today. یہ اردو ہے۔ ٻ سنڌي. Kya haal hai?', { speed: 1, pauseMs: 200, breathEvery: 2 }, 'professional', { breathTokens: false, emotionIntensity: false });
  const spoken = plan.pieces.filter((piece) => piece.speakable).map((piece) => piece.text).join(' ');
  expect(spoken).toContain('I checked the host');
  expect(spoken).not.toContain('breath');
  expect(spoken).not.toContain('اردو');
  expect(spoken).not.toContain('ٻ');
  expect(spoken).not.toContain('Kya haal');
  expect(plan.stripped.some((token) => token.includes('breath'))).toBe(true);
  expect(plan.withheld).toEqual(expect.arrayContaining(['ur', 'sd', 'ur-roman']));
  const urduSetting = planDelivery('Check the host.', { speed: 1, pauseMs: 200, breathEvery: 0 }, 'professional', { breathTokens: false, emotionIntensity: false }, 'ur');
  expect(urduSetting.pieces.some((piece) => piece.speakable && piece.text.includes('Check the host'))).toBe(true);
  const gaps = (text: string, breathEvery: number) => planDelivery(text, { speed: 1, pauseMs: 200, breathEvery }, 'professional', { breathTokens: false, emotionIntensity: false }).pieces.filter((piece) => piece.kind === 'silence').length;
  expect(gaps('One. Two. یہ اردو ہے۔ ٻ سنڌي. Three.', 2) - gaps('One. Two. یہ اردو ہے۔ ٻ سنڌي. Three.', 0)).toBe(1);
  expect(gaps('Alpha ہے beta. Gamma.', 2) - gaps('Alpha ہے beta. Gamma.', 0)).toBe(0);
});

it('uses one Kokoro engine, keeps owner priority, and cancels the active job', async () => {
  resetVoiceRuntime();
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started = 0;
  const voice = createVoiceService({
    paths: readyPaths(),
    maxConcurrent: 1,
    synth: async (request) => {
      started += 1;
      if (request.voiceId === 'bm_daniel') await gate;
      if (request.signal.aborted) throw new Error('aborted');
      expect(request.text).not.toMatch(/\[breath\]/);
      if (request.text.includes('INDUS')) expect(request.text).toContain('Indus');
      return wav();
    },
  });
  const first = voice.speak({ agent: 'monitor', text: 'Check INDUS now.' });
  while (started < 1) await new Promise((resolve) => setImmediate(resolve));
  const seo = voice.speak({ agent: 'seo', text: 'Review the page.' });
  const commander = voice.speak({ agent: 'commander', text: 'Hold INDUS.' });
  while (voice.health().queueDepth < 2) await new Promise((resolve) => setImmediate(resolve));
  expect(kokoroLoadCount()).toBe(1);
  expect(voice.health().kokoroLoads).toBe(1);
  expect(voice.cancel()).toBe(true);
  release();
  const monitor = await first;
  expect(monitor.cancelled).toBe(true);
  const next = await commander;
  const last = await seo;
  expect(next.agent).toBe('commander');
  expect(next.spoken).toBe(true);
  expect(last.agent).toBe('seo');
  expect(kokoroLoadCount()).toBe(1);
});

it('reports missing engines instead of inventing speech', async () => {
  const missing = probeVoiceAssets({
    chatterboxNano: '/no/such/nano',
    afzalV2: '/no/such/v2',
    kokoroOnnx: '/no/such/kokoro.onnx',
    kokoroVoices: '/no/such/voices.bin',
    piperDir: '/no/such/piper',
    whisperDir: '/no/such/whisper',
  });
  expect(missing.kokoroReady).toBe(false);
  expect(missing.commanderReferenceReady).toBe(false);
  expect(missing.expressiveTokens.breathTokens).toBe(false);
  expect(missing.expressiveTokens.emotionIntensity).toBe(false);
  const voice = createVoiceService({
    paths: {
      chatterboxNano: '/no/such/nano',
      afzalV2: '/no/such/v2',
      kokoroOnnx: '/no/such/kokoro.onnx',
      kokoroVoices: '/no/such/voices.bin',
      piperDir: '/no/such/piper',
      whisperDir: '/no/such/whisper',
    },
    synth: async () => wav(),
  });
  const result = await voice.speak({ agent: 'commander', text: 'Good morning, Afzal.' });
  expect(result.spoken).toBe(false);
  expect(result.chunks.some((chunk) => chunk.kind === 'speech')).toBe(false);
  expect(result.reason).toContain('AFZAL V2');
  let calls = 0;
  const cached = createVoiceService({
    paths: readyPaths(),
    synth: async () => { calls += 1; return wav(); },
  });
  const first = await cached.speak({ agent: 'monitor', text: 'Check the host.' });
  const second = await cached.speak({ agent: 'monitor', text: 'Check the host.' });
  expect(first.spoken).toBe(true);
  expect(second.spoken).toBe(true);
  expect(calls).toBe(1);
  expect(cached.health().cacheHits).toBeGreaterThan(0);
  cached.updateSettings({ voices: { monitor: 'bm_fable' } });
  expect(cached.agents().find((item) => item.agent === 'monitor')?.voiceId).toBe('bm_fable');
  cached.updateSettings({ voices: { monitor: 'not-a-voice' }, commanderVoice: 'bm_daniel' });
  expect(cached.agents().find((item) => item.agent === 'monitor')?.voiceId).toBe('bm_fable');
  expect(cached.agents().find((item) => item.agent === 'commander')?.voiceId).toBe('afzal-v2');
  const seen: string[] = [];
  await cached.speak({ agent: 'seo', text: 'Review the page.', onChunk: (chunk) => seen.push(chunk.kind) });
  expect(seen).toContain('speech');
  const mixed = await voice.speak({ agent: 'commander', text: 'Good morning. یہ اردو ہے۔' });
  expect(mixed.reason).toContain('AFZAL V2');
  const installed = createVoiceService({ paths: readyPaths() });
  const noSynth = await installed.speak({ agent: 'commander', text: 'Good morning. یہ اردو ہے۔' });
  expect(noSynth.spoken).toBe(false);
  expect(noSynth.reason).toContain('no synthesizer is configured');
});

it('keeps a way back to the hub on a bot page', () => {
  const html = renderBotPage({ id: 'monitor', name: 'Monitor', description: 'Watches the host.', accent: '#8fbf98', fields: [], settings: {}, secretsSet: {} });
  expect(html).toContain('href="/"');
  expect(html).toContain('Back to INDUS Ops');
});
