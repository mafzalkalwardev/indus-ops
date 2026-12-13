import { bearer, safeEqual } from '@indus/bot-core';

const PRIVILEGED = new Set(['commander', 'hub']);

export function fleetIdentity(input: {
  authorization: string | undefined;
  botHeader: string | undefined;
  fleetToken: string;
  commanderToken: string;
  schedulerToken: string;
}): { ok: true; botId: string } | { ok: false; status: number; error: string } {
  const botId = String(input.botHeader || '');
  if (!/^[a-z0-9-]{1,40}$/.test(botId)) return { ok: false, status: 401, error: 'Missing bot identity.' };
  const presented = bearer(input.authorization);
  if (PRIVILEGED.has(botId)) {
    if (!input.commanderToken || input.commanderToken === input.fleetToken || !presented || !safeEqual(presented, input.commanderToken)) {
      return { ok: false, status: 403, error: 'Commander was not authenticated.' };
    }
    return { ok: true, botId };
  }
  if (botId === 'scheduler') {
    if (!input.schedulerToken || input.schedulerToken === input.fleetToken || !presented || !safeEqual(presented, input.schedulerToken)) {
      return { ok: false, status: 403, error: 'Scheduler was not authenticated.' };
    }
    return { ok: true, botId };
  }
  if (!presented || !safeEqual(presented, input.fleetToken)) return { ok: false, status: 401, error: 'Missing bot token.' };
  return { ok: true, botId };
}
