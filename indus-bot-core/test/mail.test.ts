import { expect, it } from 'vitest';
import { assertPlainRecipient, sendMail } from '../src/http';

const smtp = { host: '127.0.0.1', port: 2525, secure: false, user: '', pass: '', from: 'ops@example.com' };

it('rejects recipient tricks before any SMTP connection', async () => {
  for (const to of ['a@b.com (note)', 'Name <a@b.com>', 'a@b.com, c@d.com', '"a"@b.com', 'a@b.com; c@d.com']) {
    await expect(sendMail(smtp, { to, subject: 'Hi', text: 'Draft' })).rejects.toThrow(/plain address/);
  }
  expect(assertPlainRecipient('Owner@Example.com')).toBe('Owner@Example.com');
});
