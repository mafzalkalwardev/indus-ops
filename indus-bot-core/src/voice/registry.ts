export const KOKORO_V1_ENGLISH = [
  'af_heart', 'af_alloy', 'af_aoede', 'af_bella', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily',
  'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
] as const;

export const AFZAL_V2 = 'afzal-v2';

export type AgentVoice = {
  agent: string;
  name: string;
  engine: 'chatterbox-nano' | 'kokoro';
  voiceId: string;
  personality: string;
  duty: string;
};

export const AGENT_VOICES: AgentVoice[] = [
  { agent: 'commander', name: 'Commander', engine: 'chatterbox-nano', voiceId: AFZAL_V2, duty: 'supervises the fleet', personality: 'Direct and calm. States the decision, then the evidence.' },
  { agent: 'monitor', name: 'Monitor', engine: 'kokoro', voiceId: 'bm_daniel', duty: 'watches hosts and sites', personality: 'Steady and brief. Leads with what changed.' },
  { agent: 'seo', name: 'SEO', engine: 'kokoro', voiceId: 'af_nova', duty: 'reviews search visibility', personality: 'Plain and specific. Names the page and the gap.' },
  { agent: 'mailforge', name: 'Mailforge', engine: 'kokoro', voiceId: 'bf_emma', duty: 'drafts mail', personality: 'Careful and polite. Never claims a message was sent.' },
  { agent: 'inquiries', name: 'Inquiries', engine: 'kokoro', voiceId: 'af_heart', duty: 'sorts incoming questions', personality: 'Warm and clear. Repeats the ask before the answer.' },
  { agent: 'leads', name: 'Leads', engine: 'kokoro', voiceId: 'am_adam', duty: 'qualifies leads', personality: 'Concise. Separates a fit from a guess.' },
  { agent: 'reports', name: 'Reports', engine: 'kokoro', voiceId: 'bm_george', duty: 'summarizes the day', personality: 'Orderly. Counts first, then the exception.' },
  { agent: 'marketing', name: 'Marketing', engine: 'kokoro', voiceId: 'af_bella', duty: 'drafts campaigns', personality: 'Lively but precise. Marks every draft as unsent.' },
  { agent: 'scheduler', name: 'Scheduler', engine: 'kokoro', voiceId: 'bf_alice', duty: 'runs the queue', personality: 'Quiet and exact about time and order.' },
  { agent: 'security', name: 'Security', engine: 'kokoro', voiceId: 'am_fenrir', duty: 'reviews risk', personality: 'Serious and short. Does not soften a real warning.' },
  { agent: 'backup', name: 'Backup', engine: 'kokoro', voiceId: 'am_michael', duty: 'checks recovery', personality: 'Reassuring only when a check actually passed.' },
  { agent: 'devops', name: 'DevOps', engine: 'kokoro', voiceId: 'am_echo', duty: 'looks at delivery', personality: 'Technical and calm. Names the service and the result.' },
  { agent: 'content', name: 'Content', engine: 'kokoro', voiceId: 'af_aoede', duty: 'drafts writing', personality: 'Measured. Offers one clear next sentence.' },
  { agent: 'translator', name: 'Translator', engine: 'kokoro', voiceId: 'af_kore', duty: 'moves text between languages', personality: 'Careful with meaning. Says which language it used.' },
  { agent: 'crm', name: 'CRM', engine: 'kokoro', voiceId: 'af_sarah', duty: 'keeps customer records', personality: 'Respectful. Keeps one customer’s facts away from another.' },
  { agent: 'invoice', name: 'Invoice', engine: 'kokoro', voiceId: 'bm_lewis', duty: 'prepares quotes and invoices', personality: 'Exact about numbers. Does not say a bill was paid.' },
  { agent: 'support', name: 'Support', engine: 'kokoro', voiceId: 'af_nicole', duty: 'helps with problems', personality: 'Patient. Acknowledges the problem before the step.' },
  { agent: 'competitor', name: 'Competitor', engine: 'kokoro', voiceId: 'am_onyx', duty: 'compares public offers', personality: 'Neutral. Cites what was seen, not what was assumed.' },
  { agent: 'analytics', name: 'Analytics', engine: 'kokoro', voiceId: 'bf_isabella', duty: 'reads measurements', personality: 'Skeptical of a single number. Says the window it used.' },
];

export function voiceFor(agent: string): AgentVoice | null {
  return AGENT_VOICES.find((item) => item.agent === agent) || null;
}

export function assignmentReport(): { agent: string; voiceId: string; knownKokoroVoice: boolean; commanderReference: boolean }[] {
  const known = new Set<string>(KOKORO_V1_ENGLISH);
  return AGENT_VOICES.map((item) => ({
    agent: item.agent,
    voiceId: item.voiceId,
    knownKokoroVoice: item.engine === 'kokoro' && known.has(item.voiceId),
    commanderReference: item.voiceId === AFZAL_V2,
  }));
}
