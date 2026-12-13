import { allowedFromCatalog, FLEET_CATALOG, sanitizePlan, scrubClaims, type PlanAction } from '@indus/bot-core';

export const ALLOWED = allowedFromCatalog(Object.keys(FLEET_CATALOG));

export function fallbackPlan(known: string[]): PlanAction[] {
  return [
    { botId: 'monitor', task: 'check', reason: 'Confirm the sites before asking anyone to write.' },
    { botId: 'security', task: 'audit', reason: 'Read the box before changing it.' },
    { botId: 'inquiries', task: 'check', reason: 'Draft replies. Nothing sends.' },
  ].filter((action) => known.includes(action.botId));
}

export function preparePlan(raw: unknown, known: string[], allowed: Record<string, string[]> = ALLOWED): { accepted: PlanAction[]; rejected: { action: PlanAction; reason: string }[]; reasoning: string } {
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const reasoning = scrubClaims(String(record.reasoning || 'The model did not explain itself, so the safe fallback is in charge.')).text;
  const actions = Array.isArray(record.actions) ? record.actions as PlanAction[] : [];
  const knownAllowed = Object.fromEntries(Object.entries(allowed).filter(([bot]) => known.includes(bot) || bot === 'commander'));
  const filtered = sanitizePlan(actions, knownAllowed);
  if (!filtered.accepted.length) {
    return { accepted: fallbackPlan(known), rejected: filtered.rejected, reasoning: `${reasoning} No safe model actions survived, so the standing morning checks are proposed.` };
  }
  return { ...filtered, reasoning };
}

// The scheduler does not re-check the catalog or the emergency stop.
// A timeout, a transport error, or any hub refusal must not create live jobs.
export function queueWithoutMission(status: number | null): boolean {
  void status;
  return false;
}

export function summarizeReports(input: unknown): string {
  const unavailable = 'Mission results unavailable. No execution confirmed.';
  if (!Array.isArray(input) || input.length > 20) return unavailable;
  if (!input.length) return 'No Commander missions recorded.';
  const counts = new Map<string, number>();
  for (const row of input) {
    if (!row || !['planned', 'queued', 'dispatching', 'completed', 'failed', 'unverified', 'cancelled'].includes(row.state)) {
      return unavailable;
    }
    const state = row.state === 'completed' &&
      (!Number.isSafeInteger(row.total) || row.total < 1 || row.verified !== row.total) ? 'unverified' : row.state;
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  return `Latest ${input.length} Commander missions — ${[...counts].map(([state, n]) => n + ' ' + state).join(', ')}.`;
}
