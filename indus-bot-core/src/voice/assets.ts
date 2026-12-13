import { existsSync, statSync } from 'node:fs';

export type VoicePaths = {
  chatterboxNano: string;
  afzalV2: string;
  kokoroOnnx: string;
  kokoroVoices: string;
  piperDir: string;
  whisperDir: string;
};

export function defaultVoicePaths(env: NodeJS.ProcessEnv = process.env): VoicePaths {
  return {
    chatterboxNano: env.INDUS_CHATTERBOX_NANO || '/home/ubuntu/indus-voice-lab/chatterbox-lab/models/nano',
    afzalV2: env.INDUS_AFZAL_V2 || '/home/ubuntu/indus-voice-lab/private/generated/v2',
    kokoroOnnx: env.INDUS_KOKORO_ONNX || '/home/ubuntu/indus-voice-lab/kokoro-v1.0.onnx',
    kokoroVoices: env.INDUS_KOKORO_VOICES || '/home/ubuntu/indus-voice-lab/voices-v1.0.bin',
    piperDir: env.INDUS_PIPER_DIR || '/opt/voxyrn/models/piper',
    whisperDir: env.INDUS_WHISPER_DIR || '/opt/voxyrn/models/stt',
  };
}

export type AssetProbe = {
  id: string;
  path: string;
  present: boolean;
  bytes: number;
  kind: 'file' | 'directory' | 'missing';
};

function probe(id: string, target: string): AssetProbe {
  if (!target || !existsSync(target)) return { id, path: target, present: false, bytes: 0, kind: 'missing' };
  const info = statSync(target);
  if (info.isDirectory()) return { id, path: target, present: true, bytes: 0, kind: 'directory' };
  return { id, path: target, present: true, bytes: info.size, kind: 'file' };
}

export function probeVoiceAssets(paths: VoicePaths = defaultVoicePaths()): {
  assets: AssetProbe[];
  kokoroReady: boolean;
  commanderReferenceReady: boolean;
  piperReady: boolean;
  whisperReady: boolean;
  chatterboxReady: boolean;
  expressiveTokens: { breathTokens: false; emotionIntensity: false; reason: string };
} {
  const assets = [
    probe('chatterbox-nano', paths.chatterboxNano),
    probe('afzal-v2', paths.afzalV2),
    probe('kokoro-onnx', paths.kokoroOnnx),
    probe('kokoro-voices', paths.kokoroVoices),
    probe('piper', paths.piperDir),
    probe('whisper', paths.whisperDir),
  ];
  const present = (id: string) => assets.find((item) => item.id === id)?.present === true;
  return {
    assets,
    kokoroReady: present('kokoro-onnx') && present('kokoro-voices'),
    commanderReferenceReady: present('afzal-v2') && present('chatterbox-nano'),
    piperReady: present('piper'),
    whisperReady: present('whisper'),
    chatterboxReady: present('chatterbox-nano'),
    expressiveTokens: {
      breathTokens: false,
      emotionIntensity: false,
      reason: 'Breath and emotion markup are not sent. Chatterbox intensity parameters are not used. Pauses are silence.',
    },
  };
}
