import type { PlanAction } from './protocol';

export type TaskRisk = 'read' | 'draft' | 'public';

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
    { task: 'digest', risk: 'read', summary: 'Write the fleet report. Email only if that setting is already on.' },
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
  return FLEET_CATALOG[botId] || [];
}

export function allowedFromCatalog(botIds: string[]): Record<string, string[]> {
  const allowed: Record<string, string[]> = {};
  for (const botId of botIds) {
    const tasks = catalogFor(botId).filter((item) => item.risk !== 'public').map((item) => item.task);
    if (tasks.length) allowed[botId] = [...tasks, 'instruct'];
  }
  return allowed;
}

export function catalogMenu(botIds: string[]): string {
  return botIds.flatMap((botId) => catalogFor(botId)
    .filter((item) => item.risk !== 'public')
    .map((item) => `${botId}: ${item.task} (${item.risk}) — ${item.summary}`)).join('\n');
}

const REACTIONS: Record<string, { workflow: string; steps: PlanAction[] }> = {
  'disk.high': {
    workflow: 'disk-pressure',
    steps: [
      { botId: 'security', task: 'audit', reason: 'Disk is high. Read the box before anything is changed.' },
      { botId: 'backup', task: 'drill', reason: 'Confirm a copy can be read before the disk fills.' },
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
  const steps = found.steps.filter((step) => catalogFor(step.botId).some((item) => item.task === step.task && item.risk !== 'public'));
  return { workflow: found.workflow, steps };
}

export async function emitEvent(
  env: NodeJS.ProcessEnv,
  botId: string,
  name: string,
  payload: Record<string, unknown> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const hub = env.HUB_URL;
  const token = env.INDUS_BOT_TOKEN;
  if (!hub || !token) return;
  await fetchImpl(new URL('/api/internal/events', hub), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ botId, name, payload }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined);
}
