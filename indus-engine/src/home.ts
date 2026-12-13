import path from 'node:path';

export type EngineRoots = {
  home: string;
  dataRoot: string;
  modelRoot: string;
};

export function resolveRoots(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): EngineRoots {
  const home = path.resolve(env.INDUS_HOME || path.join(cwd, 'indus-home'));
  return {
    home,
    dataRoot: path.resolve(env.INDUS_DATA_ROOT || path.join(home, 'data')),
    modelRoot: path.resolve(env.INDUS_MODEL_ROOT || path.join(home, 'models')),
  };
}
