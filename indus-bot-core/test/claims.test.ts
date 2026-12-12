import { expect, it } from 'vitest';
import { scrubClaims, verifyEvidence } from '../src/claims';
import { acceptanceGate, OPERATOR_VPS_RUNS } from '../src/reported-runs';

it('rejects claims that mail was sent or logs were reviewed', () => {
  const scrubbed = scrubClaims('I sent the emails. I am reviewing the server logs. A check is still only a proposal.');
  expect(scrubbed.rejected).toHaveLength(2);
  expect(scrubbed.text).toContain('Execution claims were rejected');
  expect(scrubbed.text).not.toContain('I sent the emails');
  expect(verifyEvidence('None were sent.').ok).toBe(true);
  expect(verifyEvidence('I sent the emails.').ok).toBe(false);
  expect(verifyEvidence('').ok).toBe(false);
  expect(verifyEvidence('I did not send the email.').ok).toBe(true);
  expect(verifyEvidence('I reviewed the logs and no mail was sent.').ok).toBe(false);
  expect(verifyEvidence('I sent the email without waiting.').ok).toBe(false);
  expect(verifyEvidence('The emails, sent this morning, left the outbox.').ok).toBe(false);
  expect(verifyEvidence('No mail was sent, I deployed the site.').ok).toBe(false);
  expect(verifyEvidence('The logs look normal, and nothing was sent.').ok).toBe(true);
  expect(verifyEvidence('I sent, the customer emails.').ok).toBe(false);
  expect(verifyEvidence('Checked uptime, and the logs were quiet.').ok).toBe(true);
  const kept = scrubClaims('I sent the emails, delivered the report.');
  expect(kept.text).toContain('delivered the report');
  expect(kept.text).not.toContain('I sent the emails');
  const scrubbedSplit = scrubClaims('I sent the note and the customer emails.');
  expect(scrubbedSplit.text).not.toContain('customer emails');
  expect(scrubbedSplit.text).toContain('Execution claims were rejected');
});

it('does not treat the reported VPS runs as an acceptance pass', () => {
  const gate = acceptanceGate(OPERATOR_VPS_RUNS);
  expect(gate.passed).toBe(false);
  expect(gate.reason).toContain('7B');
  const seven = OPERATOR_VPS_RUNS.find((run) => run.model === 'qwen2.5:7b');
  expect(seven?.tokensPerSecond).toBe(6.18);
  expect(seven?.loadMs).toBe(8600);
  expect(seven?.peakRamMb).toBeNull();
  expect(OPERATOR_VPS_RUNS.find((run) => run.model === 'qwen2.5:3b')?.phase).toBe('unseparated');
});
