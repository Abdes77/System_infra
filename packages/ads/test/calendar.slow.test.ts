// Every hour of 2026 to 2028 in the 12 zones of Q41.109, compared with `localDay` of `@erp/money`. A
// slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts), because `localDay` takes 0.1 ms
// a call. `calendar-zones.ts` compares the hours around each midnight and each change in every run.
import { localDay } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { localDayAt } from '../src/calendar.ts';
import { HOUR, ZONES } from './calendar-zones.ts';

const YEARS = [2026, 2027, 2028];

describe.each(ZONES)('localDayAt, every hour in %s', (zone) => {
  it.each(YEARS)('of %i', (year) => {
    const wrong: string[] = [];
    let hours = 0;
    for (let at = Date.UTC(year, 0, 1); at < Date.UTC(year + 1, 0, 1); at += HOUR) {
      hours += 1;
      const expected = localDay(new Date(at), zone);
      const got = localDayAt(at, zone);
      if (got !== expected) wrong.push(`${new Date(at).toISOString()}: ${got}, not ${expected}`);
    }
    expect(wrong).toEqual([]);
    expect(hours).toBe(year === 2028 ? 8784 : 8760);
  });
});
