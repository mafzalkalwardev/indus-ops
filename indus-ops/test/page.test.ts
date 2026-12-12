import { expect, it } from 'vitest';
import { hubPage } from '../src/page';

it('renders the owner board', () => {
  const html = hubPage();
  expect(html).toContain('INDUS Ops');
  expect(html).toContain('Nothing public leaves without an approval');
  expect(html).toContain('Missions');
  expect(html).toContain('Emergency stop');
  expect(html).toContain('Voice');
  expect(html).toContain('AFZAL V2');
  expect(html).toContain('Hold to talk');
  expect(html).toContain('Allow microphone');
  expect(html).toContain('Anonymized survey findings');
  expect(html).toContain('Stop speaking');
  expect(html).toContain('/api/voice/cancel');
  expect(html).toContain('Speed figures appear only after a recorded benchmark.');
});
