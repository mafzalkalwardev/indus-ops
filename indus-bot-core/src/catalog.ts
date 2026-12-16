import { createHash } from 'node:crypto';
import type { PlanAction } from './protocol';

export type TaskRisk = 'read' | 'draft' | 'public' | 'external';

export type TaskSpec = {
  task: string;
  risk: TaskRisk;
  summary: string;
};

export const FLEET_CATALOG: Record<string, TaskSpec[]> = {
  monitor: [
    { task: 'check', risk: 'read', summary: 'Check site uptime, TLS expiry, disk, and memory.' },
  ],
  seo: [
    { task: 'check', risk: 'draft', summary: 'Audit a homepage and leave an article draft for approval.' },
  ],
  mailforge: [
    { task: 'check', risk: 'draft', summary: 'Read MailForge stats and leave a campaign draft.' },
  ],
  inquiries: [
    { task: 'check', risk: 'draft', summary: 'Draft replies. Nothing is sent.' },
  ],
  leads: [
    { task: 'check', risk: 'draft', summary: 'Score public job listings and draft at most two proposals.' },
  ],
  reports: [
    { task: 'digest', risk: 'external', summary: 'Write the fleet report. This can email when the digest switch is on, so it is not a read-only check.' },
  ],
  marketing: [
    { task: 'draft', risk: 'draft', summary: 'Draft a social post. Publishing waits for approval.' },
    { task: 'render', risk: 'read', summary: 'Render a local video file. Posting it waits for approval.' },
  ],
  security: [
    { task: 'audit', risk: 'read', summary: 'Read SSH, firewall, and listeners. Fixes wait for approval.' },
  ],
  backup: [
    { task: 'backup', risk: 'read', summary: 'Copy the configured paths and write checksums.' },
    { task: 'drill', risk: 'read', summary: 'Test that a copy can be read. A live restore waits for approval.' },
  ],
  devops: [
    { task: 'triage', risk: 'read', summary: 'List GitHub repositories. A redeploy waits for approval.' },
  ],
  content: [
    { task: 'draft', risk: 'draft', summary: 'Draft an article. It is not published.' },
  ],
  translator: [
    { task: 'translate', risk: 'draft', summary: 'Draft a localized page. The file is written only after approval.' },
  ],
  crm: [
    { task: 'sync', risk: 'draft', summary: 'Refresh the pipeline and draft a quote. The quote is not sent.' },
  ],
  invoice: [
    { task: 'report', risk: 'read', summary: 'Report open and paid totals. No payment is taken.' },
  ],
  support: [
    { task: 'refresh-docs', risk: 'read', summary: 'Refresh the product notes used by the widget.' },
  ],
  competitor: [
    { task: 'scan', risk: 'read', summary: 'Re-read the public pages you listed, skipping anything robots.txt disallows.' },
  ],
  analytics: [
    { task: 'rollup', risk: 'read', summary: 'Count today’s page views. Raw IP addresses are not stored.' },
  ],
  scheduler: [
    { task: 'tick', risk: 'read', summary: 'Run jobs that are due. Pause-all still stops them.' },
  ],
  commander: [
    { task: 'plan', risk: 'read', summary: 'Queue safe work for the other bots.' },
    { task: 'summary', risk: 'read', summary: 'Write the report of what was queued.' },
  ],
};

export function catalogFor(botId: string): TaskSpec[] {
  return Object.hasOwn(FLEET_CATALOG, botId) ? FLEET_CATALOG[botId] : [];
}

export function delegableTasks(botId: string): TaskSpec[] {
  return catalogFor(botId).filter(item =>
    (item.risk === 'read' || item.risk === 'draft') &&
    !(botId === 'commander' && item.task === 'plan') &&
    !(botId === 'scheduler' && item.task === 'tick'));
}

export function allowedFromCatalog(botIds: string[]): Record<string, string[]> {
  const allowed: Record<string, string[]> = {};
  for (const botId of botIds) {
    const tasks = delegableTasks(botId).map((item) => item.task);
    if (tasks.length) allowed[botId] = [...tasks, 'instruct'];
  }
  return allowed;
}

export function catalogMenu(botIds: string[]): string {
  return botIds.flatMap((botId) => delegableTasks(botId)
    .map((item) => `${botId}: ${item.task} (${item.risk}) — ${item.summary}`)).join('\n');
}

const REACTIONS: Record<string, { workflow: string; steps: PlanAction[] }> = {
  'disk.high': {
    workflow: 'disk-pressure',
    steps: [
      { botId: 'security', task: 'audit', reason: 'Disk is high. Read the box before anything is changed.' },
      { botId: 'backup', task: 'drill', reason: 'Confirm a copy can be read before the disk fills.', dependsOn: [0] },
    ],
  },
  'sites.down': {
    workflow: 'site-down',
    steps: [
      { botId: 'security', task: 'audit', reason: 'A site failed its check. Read the host before restarting anything.' },
    ],
  },
  'inquiry.received': {
    workflow: 'inquiry-followup',
    steps: [
      { botId: 'crm', task: 'sync', reason: 'A new inquiry should become a pipeline row. The reply stays a draft.' },
    ],
  },
  'lead.found': {
    workflow: 'lead-followup',
    steps: [
      { botId: 'crm', task: 'sync', reason: 'A scored lead should become a pipeline row. The proposal stays a draft.' },
    ],
  },
};

export function reactionsFor(name: string): { workflow: string; steps: PlanAction[] } | null {
  const found = REACTIONS[name];
  if (!found) return null;
  const steps = found.steps.filter((step) => catalogFor(step.botId).some((item) => item.task === step.task && (item.risk === 'read' || item.risk === 'draft')));
  return { workflow: found.workflow, steps };
}

type EventRule = {
  sources: string[];
  cooldownMs: number;
  payload: (input: Record<string, unknown>) => Record<string, unknown> | null;
};

function wholeNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

export const EVENT_TYPES: Record<string, EventRule> = {
  'disk.high': {
    sources: ['monitor'],
    cooldownMs: 30 * 60_000,
    payload: (input) => {
      const disk = input.disk;
      if (typeof disk !== 'number' || !Number.isFinite(disk) || disk < 80 || disk > 100) return null;
      return { disk: Math.round(disk * 10) / 10 };
    },
  },
  'sites.down': {
    sources: ['monitor'],
    cooldownMs: 30 * 60_000,
    payload: (input) => {
      const down = wholeNumber(input.down, 1, 1000);
      const total = wholeNumber(input.total, 1, 1000);
      if (down === null || total === null || down > total) return null;
      return { down, total };
    },
  },
  'inquiry.received': {
    sources: ['inquiries'],
    cooldownMs: 10 * 60_000,
    payload: (input) => {
      const count = wholeNumber(input.count, 1, 100);
      return count === null ? null : { count };
    },
  },
  'analytics.rollup': {
    sources: ['analytics'],
    cooldownMs: 60 * 60_000,
    payload: (input) => {
      const count = wholeNumber(input.count, 1, 1_000_000_000);
      const utcDay = input.utcDay;
      if (count === null || typeof utcDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(utcDay) ||
          !Number.isFinite(Date.parse(utcDay))) return null;
      return { count, utcDay };
    },
  },
  'lead.found': {
    sources: ['leads'],
    cooldownMs: 10 * 60_000,
    payload: (input) => {
      const count = wholeNumber(input.count, 1, 20);
      return count === null ? null : { count };
    },
  },
};

const RETRY_SPAN_MS = 30_000 + 120_000 + 600_000 + 1_800_000;

export function eventIdFor(botId: string, name: string, payload: Record<string, unknown>, now: Date, bucketShift = 0): string {
  const rule = EVENT_TYPES[name];
  const bucket = Math.floor(now.getTime() / (rule?.cooldownMs || 60_000)) - bucketShift;
  return createHash('sha256').update(`${botId}|${name}|${JSON.stringify(payload)}|${bucket}`).digest('hex').slice(0, 32);
}

function sameEvent(botId: string, name: string, payload: Record<string, unknown>, now: Date, offered: string): string {
  const cooldown = EVENT_TYPES[name]?.cooldownMs || 60_000;
  const shifts = Math.ceil(RETRY_SPAN_MS / cooldown) + 1;
  const current = eventIdFor(botId, name, payload, now, 0);
  for (let shift = 0; shift <= shifts; shift += 1) {
    if (offered === eventIdFor(botId, name, payload, now, shift)) return offered;
  }
  return current;
}

export type ScreenedEvent = {
  ok: true;
  status: number;
  dryRun: boolean;
  eventId: string;
  name: string;
  botId: string;
  payload: Record<string, unknown>;
  steps: PlanAction[];
} | {
  ok: false;
  status: number;
  error: string;
};

export function screenEvent(input: {
  name: string;
  botId: string;
  payload?: unknown;
  dryRun?: boolean;
  eventId?: unknown;
  now?: Date;
}): ScreenedEvent {
  const name = String(input.name || '');
  const botId = String(input.botId || '');
  const rule = EVENT_TYPES[name];
  if (!rule) return { ok: false, status: 400, error: 'That event is not on the allowlist.' };
  if (!rule.sources.includes(botId)) return { ok: false, status: 403, error: `${botId} cannot announce ${name}.` };
  const raw = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload) ? input.payload as Record<string, unknown> : {};
  const payload = rule.payload(raw);
  if (!payload) return { ok: false, status: 400, error: `${name} needs its usual fields and nothing else is kept.` };
  const now = input.now || new Date();
  const offered = typeof input.eventId === 'string' ? input.eventId : '';
  const eventId = sameEvent(botId, name, payload, now, offered);
  const dryRun = input.dryRun === true;
  const plan = reactionsFor(name);
  return {
    ok: true,
    status: dryRun ? 200 : 202,
    dryRun,
    eventId: dryRun ? `dry-${eventId}` : eventId,
    name,
    botId,
    payload,
    steps: dryRun ? [] : (plan?.steps || []),
  };
}

export type EventPostResult = {
  ok: boolean;
  status: number;
  duplicate?: boolean;
  error?: string;
};

export async function emitEvent(
  env: NodeJS.ProcessEnv,
  botId: string,
  name: string,
  payload: Record<string, unknown> = {},
  fetchImpl: typeof fetch = fetch,
  eventId?: string,
): Promise<EventPostResult> {
  const hub = env.HUB_URL;
  const token = (botId === 'commander' || botId === 'hub') && env.INDUS_COMMANDER_TOKEN ? env.INDUS_COMMANDER_TOKEN : env.INDUS_BOT_TOKEN;
  if (!hub || !token) return { ok: false, status: 0, error: 'Hub is not configured.' };
  try {
    const response = await fetchImpl(new URL('/api/internal/events', hub), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-indus-bot': botId },
      body: JSON.stringify({ botId, name, payload, eventId, dryRun: false }),
      signal: AbortSignal.timeout(3000),
    });
    const body = await response.json().catch(() => ({})) as { error?: string; duplicate?: boolean };
    if (response.status === 400 || response.status === 403) return { ok: false, status: response.status, error: body.error || `HTTP ${response.status}` };
    if (!response.ok && response.status !== 202) return { ok: false, status: response.status, error: body.error || `HTTP ${response.status}` };
    const pending = response.status === 202;
    return { ok: true, status: response.status, duplicate: Boolean(body.duplicate), error: pending ? 'Hub stored the event. Dispatch is still pending.' : undefined };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  }
}
