import { expect, it } from 'vitest';
import { fleetIdentity } from '../src/fleet-auth';

const fleet = 'fleet-token';
const commander = 'commander-token';

it('does not let the fleet token act as commander or invent a reader', () => {
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'commander', fleetToken: fleet, commanderToken: '' })).toEqual({ ok: true, botId: 'commander' });
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'commander', fleetToken: fleet, commanderToken: commander }).ok).toBe(false);
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'hub', fleetToken: fleet, commanderToken: commander }).ok).toBe(false);
  expect(fleetIdentity({ authorization: `Bearer ${commander}`, botHeader: 'commander', fleetToken: fleet, commanderToken: commander })).toEqual({ ok: true, botId: 'commander' });
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'monitor', fleetToken: fleet, commanderToken: commander })).toEqual({ ok: true, botId: 'monitor' });
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'monitor', fleetToken: fleet, commanderToken: fleet }).ok).toBe(true);
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: 'commander', fleetToken: fleet, commanderToken: fleet })).toEqual({ ok: true, botId: 'commander' });
  expect(fleetIdentity({ authorization: `Bearer ${fleet}`, botHeader: '', fleetToken: fleet, commanderToken: commander }).ok).toBe(false);
});
