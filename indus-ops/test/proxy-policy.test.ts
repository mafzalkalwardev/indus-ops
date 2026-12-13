import { describe, expect, it } from 'vitest';
import { escapeHtml, forwardHeaders, isBotId, publicTarget } from '../src/proxy-policy';

describe('public proxy allowlist', () => {
  it('forwards only the documented widget, chat and pixel paths', () => {
    expect(publicTarget('/public/support', 'GET', '/public/support/widget.js')).toEqual({ bot: 'support', path: '/widget.js' });
    expect(publicTarget('/public/support', 'POST', '/public/support/chat')).toEqual({ bot: 'support', path: '/chat' });
    expect(publicTarget('/public/support', 'OPTIONS', '/public/support/chat')).toEqual({ preflight: true });
    expect(publicTarget('/public/analytics', 'GET', '/public/analytics/pixel.gif?s=mailforge&p=/'))
      .toEqual({ bot: 'analytics', path: '/pixel.gif?s=mailforge&p=/' });
    expect(publicTarget('/public/analytics', 'HEAD', '/public/analytics/pixel.gif')).toEqual({ bot: 'analytics', path: '/pixel.gif' });
  });

  it('refuses traversal, encoded dots, internal APIs and wrong methods', () => {
    for (const url of [
      '/public/support/../api/internal/state',
      '/public/support/%2e%2e/api/internal/state',
      '/public/support/%2E%2E%2Fapi/status',
      '/public/support/api/internal/approvals',
      '/public/support/',
      '/public/support',
      '/public/support/widget.js/../../api/status',
      '/public/support//chat',
    ]) expect(publicTarget('/public/support', 'GET', url), url).toBeNull();
    expect(publicTarget('/public/analytics', 'GET', '/public/analytics/../api/internal/approvals')).toBeNull();
    expect(publicTarget('/public/support', 'DELETE', '/public/support/chat')).toBeNull();
    expect(publicTarget('/public/support', 'GET', '/public/support/chat')).toBeNull();
    expect(publicTarget('/public/analytics', 'POST', '/public/analytics/pixel.gif')).toBeNull();
    expect(publicTarget('/public/other', 'GET', '/public/other/x')).toBeNull();
  });
});

describe('forwarded headers', () => {
  it('drops credentials a browser could forge and keeps ordinary headers', () => {
    const out = forwardHeaders({
      authorization: 'Bearer dev-bot-token',
      'x-indus-sso': 'forged',
      'x-indus-bot': 'commander',
      cookie: 'indus.sid=secret',
      'content-length': '9',
      'content-type': 'application/json',
      'x-csrf-token': 'abc',
      host: 'ops.example',
    }, '127.0.0.1:41758');
    expect(out).toEqual({ 'content-type': 'application/json', 'x-csrf-token': 'abc', host: '127.0.0.1:41758' });
  });
});

describe('bot route names', () => {
  it('accepts registry slugs and rejects markup or patterns', () => {
    for (const id of ['crm', 'support', 'commander', 'scheduler', 'a1-b2']) expect(isBotId(id)).toBe(true);
    for (const id of ['<img src=x onerror=alert(1)>', 'CRM', 'crm.*', '../x', '', 'a'.repeat(42), '1crm']) expect(isBotId(id)).toBe(false);
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  });
});
