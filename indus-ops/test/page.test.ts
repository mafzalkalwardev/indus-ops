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

it('keeps workspace records separate from voice and exposes unavailable recognition', () => {
  const html = hubPage();
  const script = html.split('<script>')[1].split('</script>')[0];
  expect(() => new Function(script)).not.toThrow();
  expect(script).toContain("tab('memory','Memory')");
  expect(script.split('async function voice()')[1]).not.toContain('/api/owner/memory');
  expect(html).toContain('disabled id="talk"');
  expect(html).toContain('Microphone check only');
  expect(html).not.toContain('MediaRecorder');
});
