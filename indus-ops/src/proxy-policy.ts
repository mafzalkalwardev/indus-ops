import type http from 'node:http';

// Headers a browser must never be able to hand a bot through the hub. The hub
// alone mints x-indus-sso for a signed-in owner; fleet bearer tokens and bot
// identities travel only between services; the hub session cookie stays here.
const HOP_STRIPPED = ['authorization', 'x-indus-sso', 'x-indus-bot', 'cookie', 'content-length'];

export function forwardHeaders(incoming: http.IncomingHttpHeaders, host: string): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = { ...incoming, host };
  for (const name of HOP_STRIPPED) delete headers[name];
  return headers;
}

// Registry IDs are short lowercase slugs. Anything else is refused before it
// reaches HTML, a RegExp or the registry lookup.
export function isBotId(name: string): boolean {
  return /^[a-z][a-z0-9-]{0,40}$/.test(name);
}

type PublicRule = { bot: string; method: string; path: string };

// The only unauthenticated paths the hub forwards. Each maps one exact public
// path to one exact bot path, so `..` segments, encoded dots and internal APIs
// can never be reached through the public prefixes.
const PUBLIC_ROUTES: Record<string, PublicRule[]> = {
  '/public/support': [
    { bot: 'support', method: 'GET', path: '/widget.js' },
    { bot: 'support', method: 'POST', path: '/chat' },
  ],
  '/public/analytics': [
    { bot: 'analytics', method: 'GET', path: '/pixel.gif' },
  ],
};

export type PublicTarget = { bot: string; path: string } | { preflight: true } | null;

export function publicTarget(prefix: string, method: string, originalUrl: string): PublicTarget {
  const rules = PUBLIC_ROUTES[prefix];
  if (!rules) return null;
  const rest = originalUrl.slice(prefix.length);
  const q = rest.indexOf('?');
  const path = q === -1 ? rest : rest.slice(0, q);
  const query = q === -1 ? '' : rest.slice(q);
  const verb = method.toUpperCase();
  const match = rules.filter((rule) => rule.path === path);
  if (!match.length) return null;
  if (verb === 'OPTIONS') return { preflight: true };
  const rule = match.find((candidate) => candidate.method === verb || (verb === 'HEAD' && candidate.method === 'GET'));
  return rule ? { bot: rule.bot, path: rule.path + query } : null;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
