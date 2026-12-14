import { catalogFor } from './catalog';

type Turn = {
  id: string;
  lease: string;
  workspace: string;
  purpose: string;
  observation: string | null;
  instruction: string | null;
  priority: number;
  evidence: { source: string; classification: 'observed' | 'synthetic' }[];
};

const guidance: Record<string, Record<string, string>> = {
  devops: {
    'monitor:sites.down': 'Confirm the affected endpoints, compare failure timestamps with the latest authorized deployment records, and check whether the failure persists before proposing changes.',
  },
  backup: {
    'monitor:disk.high': 'Check the latest recorded recovery verification and available space before starting another backup.',
  },
  crm: {
    'leads:lead.found': 'Validate the candidate against an authorized CRM record and check for an existing contact before preparing an outreach draft.',
    'inquiries:inquiry.received': 'Review the scoped intake record and assign the inquiry after confirming its workspace.',
  },
  mailforge: {
    'leads:lead.found': 'Internal draft for owner review: Please verify the prospect, consent and contact details before preparing outreach. Recipient and provider are unverified.',
  },
  marketing: {
    'analytics:analytics.rollup': 'Compare the measurement window with the preceding interval and verify attribution before making a campaign recommendation.',
  },
  commander: {
    'monitor:sites.down': 'Ask the owner to prioritize an availability review. A service recovery has not been verified.',
    'monitor:disk.high': 'Review the recovery evidence before approving any system changes.',
    'inquiries:inquiry.received': 'Review the assigned intake record with the owner. No outreach was verified.',
    'analytics:analytics.rollup': 'Review the measurement window and uncertainty before authorizing changes to the campaign.',
  },
};

export function reviewFleetTurn(agent: string, turn: Turn) {
  const tasks = catalogFor(agent);
  if (turn.instruction && /^(?:list (?:your )?capabilities|what can you review)\??[.!]?$/i.test(turn.instruction.trim())) {
    return { kind: 'suggestion', text: 'Registered capabilities for ' + agent + ': ' +
      tasks.map(task => task.task + ' (' + task.risk + ')').join(', ') +
      '. This channel can review scoped evidence and describe these capabilities.' };
  }
  const source = turn.evidence[0]?.source;
  const suggestion = source && guidance[agent]?.[source];
  const synthetic = turn.evidence.some(e => e.classification === 'synthetic');
  if (suggestion) return {
    kind: agent === 'mailforge' ? 'draft' : 'suggestion',
    text: (synthetic ? 'Synthetic fixture. ' : '') + suggestion,
  };
  const capabilities = tasks.map(task => task.task).join(', ');
  return { kind: 'unavailable', text: 'Review received by ' + agent + '. ' +
    'No scoped evidence reader was available for this turn. Registered capabilities: ' + capabilities + '.' };
}

export function fleetReviewWorker(env: NodeJS.ProcessEnv, agent: string, fetchImpl: typeof fetch) {
  const key = env.INDUS_FLEET_AGENT_KEY;
  if (!key || key.length < 32 || !env.HUB_URL || !catalogFor(agent).length) return null;
  const hub = new URL(env.HUB_URL);
  if (hub.protocol !== 'https:' && !(hub.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(hub.hostname))) {
    throw Error('Fleet review requires a loopback or HTTPS hub.');
  }
  const base = '/api/internal/fleet/' + agent + '/';
  const send = (action: string, body: unknown) => fetchImpl(new URL(base + action, hub), {
    method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
  });
  let busy = false;
  return async () => {
    if (busy) return;
    busy = true;
    try {
      const response = await send('claim', {});
      if (!response.ok) return;
      const { turn } = await response.json() as { turn: Turn | null };
      if (!turn) return;
      await send('reply', { workspace: turn.workspace, messageId: turn.id, lease: turn.lease, ...reviewFleetTurn(agent, turn) });
    } catch { /* The hub lease owns retries and dead letters. */ }
    finally { busy = false; }
  };
}
