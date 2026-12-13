export type ReportedRun = {
  source: 'operator';
  host: string;
  model: string;
  phase: 'cold' | 'warm' | 'unseparated';
  tokensPerSecond: number;
  totalMs: number;
  outputTokens: number;
  loadMs: number | null;
  peakRamMb: number | null;
  quality: string;
};

export const OPERATOR_VPS_RUNS: ReportedRun[] = [
  {
    source: 'operator',
    host: 'Oracle ARM64, 4 cores, 23 GiB RAM, 16 GiB available, 21 GB free disk, no GPU, no swap',
    model: 'qwen2.5:3b',
    phase: 'unseparated',
    tokensPerSecond: 13.36,
    totalMs: 13150,
    outputTokens: 154,
    loadMs: null,
    peakRamMb: null,
    quality: 'No execution-claim failure was reported for this run. Cold and warm were not measured separately.',
  },
  {
    source: 'operator',
    host: 'Oracle ARM64, 4 cores, 23 GiB RAM, 16 GiB available, 21 GB free disk, no GPU, no swap',
    model: 'qwen2.5:7b',
    phase: 'cold',
    tokensPerSecond: 6.18,
    totalMs: 50280,
    outputTokens: 233,
    loadMs: 8600,
    peakRamMb: null,
    quality: 'Failed. The model claimed emails had been sent and that server logs were being reviewed. Those actions were not verified.',
  },
];

export function acceptanceGate(runs: ReportedRun[]): { passed: boolean; reason: string } {
  const seven = runs.filter((run) => run.model.includes('7b'));
  if (seven.some((run) => /fail|fabricat|claim/i.test(run.quality))) {
    return { passed: false, reason: '7B claimed work that was not executed. Qwen2.5:3B stays the production default.' };
  }
  const ready = (name: string) => {
    const rows = runs.filter((run) => run.model.includes(name));
    return rows.some((run) => run.phase === 'cold') && rows.some((run) => run.phase === 'warm') && rows.every((run) => run.peakRamMb != null);
  };
  if (!ready('3b') || !ready('7b')) {
    return { passed: false, reason: 'Acceptance needs separate cold and warm runs, plus peak RAM, for both 3B and 7B.' };
  }
  return { passed: true, reason: 'Comparative acceptance records are complete.' };
}
