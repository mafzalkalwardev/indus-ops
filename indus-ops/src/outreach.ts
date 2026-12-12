export type OutreachRequest = {
  workspace: 'carrier-directory' | 'agency' | 'transports';
  leadId: string;
  channel: 'email' | 'call';
  consent: boolean;
  suppressed: boolean;
  accountId: string;
};

export function prepareOutreach(input: OutreachRequest): { ok: true; sent: false; note: string } | { ok: false; error: string } {
  if (!/^[a-z0-9-]{1,40}$/.test(input.accountId)) return { ok: false, error: 'The sending account id is not valid.' };
  if (!input.consent) return { ok: false, error: 'This lead has no recorded consent.' };
  if (input.suppressed) return { ok: false, error: 'This lead is on the suppression list.' };
  if (!input.leadId.trim()) return { ok: false, error: 'A lead id is required.' };
  return { ok: true, sent: false, note: 'Prepared only. No email was sent and no call was placed.' };
}

export function registerSocialAccount(input: { platform: string; handle: string; responsibility: string; impersonation: boolean }) {
  if (input.impersonation) return { ok: false as const, error: 'An account cannot impersonate another person.' };
  if (!/^[a-z][a-z0-9-]{1,20}$/.test(input.platform) || !input.handle.trim()) return { ok: false as const, error: 'Platform and handle are required.' };
  return { ok: true as const, sent: false, account: { platform: input.platform, handle: input.handle.trim().slice(0, 80), responsibility: input.responsibility.slice(0, 160) } };
}
