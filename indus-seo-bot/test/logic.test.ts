import { expect, it } from 'vitest';
import { auditHtml, indexNowBody, parseSitemap } from '../src/logic';

it('flags a bare homepage and builds an IndexNow body', () => {
  expect(auditHtml('<html><head></head><body></body></html>')).toContain('Missing title');
  expect(auditHtml('<html><head><title>MailForge</title><meta name="description" content="Drafts"><link rel="canonical" href="https://example.com/"><meta property="og:title" content="MailForge"><meta property="og:image" content="https://example.com/a.png"><script type="application/ld+json">{}</script></head></html>')).toEqual([]);
  const entries = parseSitemap('<urlset><url><loc>https://example.com/a</loc><lastmod>2026-01-01</lastmod></url></urlset>');
  expect(entries).toEqual([{ loc: 'https://example.com/a', lastmod: '2026-01-01' }]);
  expect(indexNowBody('https://mailforge.induswebagency.com/', 'abc', ['https://mailforge.induswebagency.com/']).keyLocation).toBe('https://mailforge.induswebagency.com/abc.txt');
});
