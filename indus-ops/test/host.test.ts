import { expect, it } from 'vitest';
import { diskUsage, parseMeminfo } from '../src/host';

it('reads memory and disk figures from the host', () => {
  expect(parseMeminfo('MemTotal: 1048576 kB\nMemAvailable: 262144 kB\n')).toEqual({ totalMb: 1024, availableMb: 256 });
  expect(diskUsage(100, 25, 1_000_000_000)).toEqual({ totalGb: 100, freeGb: 25, usedPercent: 75 });
});