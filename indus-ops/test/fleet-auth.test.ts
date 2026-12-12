import { expect, it } from 'vitest';
import { fleetIdentity } from '../src/fleet-auth';

const fleet = 'fleet-token';
const commander = 'commander-token';
const scheduler = 'scheduler-token';

it('does not let the fleet token act as commander or the scheduler', () => {
  const base = { fleetToken: fleet, commanderToken: commander, schedulerToken: scheduler };
  expect(fleetIdentity({ ...base, authorization: `Bearer ${fleet}`, botHeader: 'commander' }).ok).toBe(false);
  expect(fleetIdentity({ ...base, authorization: `Bearer ${fleet}`, botHeader: 'hub' }).ok).toBe(false);
  expect(fleetIdentity({ ...base, authorization: `Bearer ${fleet}`, botHeader: 'scheduler' }).ok).toBe(false);
  expect(fleetIdentity({ ...base, authorization: `Bearer ${commander}`, botHeader: 'commander' })).toEqual({ ok: true, botId: 'commander' });
  expect(fleetIdentity({ ...base, authorization: `Bearer ${scheduler}`, botHeader: 'scheduler' })).toEqual({ ok: true, botId: 'scheduler' });
  expect(fleetIdentity({ ...base, authorization: `Bearer ${fleet}`, botHeader: 'monitor' })).toEqual({ ok: true, botId: 'monitor' });
  expect(fleetIdentity({ ...base, authorization: `Bearer ${fleet}`, botHeader: '' }).ok).toBe(false);
  expect(fleetIdentity({ ...base, commanderToken: '', authorization: `Bearer ${fleet}`, botHeader: 'commander' }).ok).toBe(false);
});
