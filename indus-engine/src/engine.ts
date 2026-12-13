import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commanderVoice, speechAdapters, voiceAssignments } from './adapters';
import { readEngineHardware, type EngineHardware, type HardwareProbe } from './hardware';
import { resolveRoots, type EngineRoots } from './home';
import { openIntelligence } from './intelligence';
import { registry } from './personality';
import { reportModels } from './models';

const contractPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'contract', 'indus-ai-os.json');

export type EngineContract = {
  engine: string;
  repository: string;
  commit: string;
  tested: string;
  sharedFields: string[];
  rules: string[];
};

export function loadContract(): EngineContract {
  return JSON.parse(readFileSync(contractPath, 'utf8')) as EngineContract;
}

export function sourceCommit(cwd = process.cwd()): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export function createEngine(env: NodeJS.ProcessEnv = process.env, probe: HardwareProbe = {}) {
  const roots: EngineRoots = resolveRoots(env);
  const hardware: EngineHardware = readEngineHardware(probe);
  return {
    roots,
    personalities: registry(),
    intelligence: (workspace: string, key: Buffer) => openIntelligence(roots.dataRoot, workspace, key),
    hardware,
    contract: loadContract(),
    voices: voiceAssignments(),
    commander: commanderVoice(),
    adapters: speechAdapters(roots.modelRoot, env),
    async models() { return reportModels(roots.modelRoot); },
    describe() {
      return {
        platformId: hardware.platformId,
        acceleration: hardware.acceleration,
        commander: commanderVoice(),
        voices: voiceAssignments().length,
        indusAiOsCommit: loadContract().commit,
        productionUntouched: true,
      };
    },
  };
}
