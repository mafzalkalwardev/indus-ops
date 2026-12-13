import { planDelivery } from './delivery';
import { silenceFor } from './delivery';
import { createVoiceService, resetVoiceRuntime } from './service';
import { pcmToWav } from './wav';
import { probeVoiceAssets } from './assets';

export async function benchmarkVoiceControl(): Promise<Record<string, number>> {
  const text = 'I checked the host today. The queue is calm. یہ اردو ہے۔ Three words follow.';
  const planStarted = process.hrtime.bigint();
  for (let i = 0; i < 200; i += 1) planDelivery(text, { speed: 1, pauseMs: 200, breathEvery: 2 }, 'professional', { breathTokens: false, emotionIntensity: false });
  const planUs = Number(process.hrtime.bigint() - planStarted) / 200 / 1000;
  const silenceStarted = process.hrtime.bigint();
  for (let i = 0; i < 100; i += 1) silenceFor(220);
  const silenceUs = Number(process.hrtime.bigint() - silenceStarted) / 100 / 1000;
  const probeStarted = process.hrtime.bigint();
  const assets = probeVoiceAssets();
  const probeUs = Number(process.hrtime.bigint() - probeStarted) / 1000;
  resetVoiceRuntime();
  const rssBefore = process.memoryUsage().rss;
  let synthCalls = 0;
  const voice = createVoiceService({
    synth: async () => {
      synthCalls += 1;
      return pcmToWav(Buffer.alloc(240), 24000);
    },
    paths: {
      chatterboxNano: '/no/such/nano',
      afzalV2: '/no/such/v2',
      kokoroOnnx: '/tmp/indus-bench-kokoro.onnx',
      kokoroVoices: '/tmp/indus-bench-voices.bin',
      piperDir: '/no/such/piper',
      whisperDir: '/no/such/whisper',
    },
  });
  const { writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync('/tmp', { recursive: true });
  writeFileSync('/tmp/indus-bench-kokoro.onnx', 'x');
  writeFileSync('/tmp/indus-bench-voices.bin', 'x');
  const missStarted = process.hrtime.bigint();
  await voice.speak({ agent: 'monitor', text: 'Check the host.' });
  const missUs = Number(process.hrtime.bigint() - missStarted) / 1000;
  const hitStarted = process.hrtime.bigint();
  await voice.speak({ agent: 'monitor', text: 'Check the host.' });
  const hitUs = Number(process.hrtime.bigint() - hitStarted) / 1000;
  const rssAfter = process.memoryUsage().rss;
  const { unlinkSync } = await import('node:fs');
  try { unlinkSync('/tmp/indus-bench-kokoro.onnx'); } catch { /* already gone */ }
  try { unlinkSync('/tmp/indus-bench-voices.bin'); } catch { /* already gone */ }
  return {
    planMicroseconds: Math.round(planUs),
    silenceWavMicroseconds: Math.round(silenceUs),
    probeMicroseconds: Math.round(probeUs),
    synthMissMicroseconds: Math.round(missUs),
    cacheHitMicroseconds: Math.round(hitUs),
    synthCalls,
    cacheHits: voice.health().cacheHits,
    rssDeltaBytes: rssAfter - rssBefore,
    kokoroPresent: assets.kokoroReady ? 1 : 0,
    commanderPresent: assets.commanderReferenceReady ? 1 : 0,
    whisperPresent: assets.whisperReady ? 1 : 0,
  };
}
