import { AFZAL_V2, AGENT_VOICES, KOKORO_V1_ENGLISH, assignmentReport, probeVoiceAssets, type VoicePaths } from '@indus/bot-core';
import path from 'node:path';

export const URDU_SINDHI_ASR = {
  status: 'experimental' as const,
  base: 'The owner reported that a Base model failed a valid mixed-language sample. This checkout did not rerun that sample.',
  turbo: 'Turbo benchmark is pending. The weights were not downloaded.',
};

export type VoiceAssignment = {
  agent: string;
  voiceId: string;
  engine: string;
  knownKokoroVoice: boolean;
  commanderReference: boolean;
};

export function voiceAssignments(): VoiceAssignment[] {
  return assignmentReport().map((item) => {
    const agent = AGENT_VOICES.find((entry) => entry.agent === item.agent);
    return { ...item, engine: agent?.engine || 'unknown' };
  });
}

export function commanderVoice(): string {
  return AFZAL_V2;
}

export function kokoroInventory(): readonly string[] {
  return KOKORO_V1_ENGLISH;
}

export function portableVoicePaths(modelRoot: string, env: NodeJS.ProcessEnv = process.env): VoicePaths {
  return {
    chatterboxNano: env.INDUS_CHATTERBOX_NANO || path.join(modelRoot, 'chatterbox-nano'),
    afzalV2: env.INDUS_AFZAL_V2 || path.join(modelRoot, 'afzal-v2'),
    kokoroOnnx: env.INDUS_KOKORO_ONNX || path.join(modelRoot, 'kokoro-v1.0.onnx'),
    kokoroVoices: env.INDUS_KOKORO_VOICES || path.join(modelRoot, 'voices-v1.0.bin'),
    piperDir: env.INDUS_PIPER_DIR || path.join(modelRoot, 'piper'),
    whisperDir: env.INDUS_WHISPER_DIR || path.join(modelRoot, 'whisper'),
  };
}

export function speechAdapters(modelRoot: string, env: NodeJS.ProcessEnv = process.env) {
  const assets = probeVoiceAssets(portableVoicePaths(modelRoot, env));
  return {
    englishTts: {
      id: 'kokoro-or-chatterbox',
      ready: assets.kokoroReady || assets.commanderReferenceReady,
      reason: assets.kokoroReady || assets.commanderReferenceReady
        ? 'At least one English speech file is present. A runtime is still required before audio is produced.'
        : 'Kokoro and the AFZAL V2 reference are not in the model root. No audio was invented.',
    },
    asr: {
      id: 'faster-whisper',
      ready: false,
      reason: assets.whisperReady
        ? 'A whisper directory is present, but it has not been accepted for Urdu or Sindhi. No transcript was invented.'
        : 'Speech recognition is not installed. No transcript was invented.',
      urduSindhi: URDU_SINDHI_ASR,
    },
  };
}
