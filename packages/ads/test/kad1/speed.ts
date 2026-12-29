// How long `guardChanges` takes for 6 accounts of 20 items, 35 days and 10 changes (Q41.132): in the middle of a
// month, and at a month end while the accounts stand in two months. `tools/kpi/ads-kernel.mjs` measures it.
import { addDays, localDayAt } from '../../src/calendar.ts';
import type { Change, GuardAccount, GuardInput } from '../../src/index.ts';
import { guardChanges } from '../../src/index.ts';

const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;
const ITEMS = 20;
const DAYS = 35;
const CHANGES = 10;
const WARM_UP = 30;
const SERIES = 5;
const CALLS = 101;

/** For the evening of 31 January: only New York is still in January. */
export const TURN_ZONES = ['Europe/Amsterdam', 'America/New_York', 'Asia/Tokyo'] as const;

/** Six accounts, one of each platform, in these zones in turn; every change is a raise within all limits. */
export function largeInput(now: string, timeZones: readonly string[]): GuardInput {
  const accounts = PLATFORMS.map((platform, a): GuardAccount => {
    const timeZone = timeZones[a % timeZones.length] as string;
    const today = localDayAt(Date.parse(now), timeZone);
    const from = addDays(today, 1 - DAYS);
    const days = Array.from({ length: DAYS }, (_, n) => addDays(from, n));
    const ids = Array.from({ length: ITEMS }, (_, n) => `i${a}-${n}`);
    return {
      id: `a${a}`,
      platform,
      origin: 'connected',
      currency: 'EUR',
      timeZone,
      mode: 'automatic',
      stopped: false,
      limitMinor: 1_000_000_000,
      figuresReadAt: now,
      from,
      spend: ids.flatMap((itemId, n) =>
        days.slice(0, -1).map((day) => ({ itemId, day, minor: 900 + n })),
      ),
      spentBeforeMinor: 0,
      items: ids.map((id, n) => ({
        id,
        ours: true,
        status: 'active',
        dailyMinor: 1000 + n,
        lifetimeLeftMinor: null,
        endDay: addDays(today, 25),
        days: days.map((day) => ({ day, maxMinor: 1000 + n })),
        since: null,
        edits: [],
      })),
    };
  });
  const changes = Array.from({ length: CHANGES }, (_, n): Change => {
    const a = n % PLATFORMS.length;
    return {
      key: `k${n}`,
      accountId: `a${a}`,
      platform: PLATFORMS[a] as Change['platform'],
      action: {
        kind: 'set_budget',
        objectId: `i${a}-${n}`,
        fromMinor: 1000 + n,
        toMinor: 1500 + n,
      },
      basis: { kind: 'runner', day: localDayAt(Date.parse(now), 'UTC') },
      reason: { code: 'speed', figures: {} },
    };
  });
  return {
    now,
    stopped: false,
    total: { limitMinor: 10_000_000_000, currency: 'EUR', rates: {} },
    funds: null,
    accounts,
    inFlight: [],
    changes,
    approved: [],
  };
}

/**
 * The best median of five series, in ms. `allowed`: so many of the raises pass. Input that cannot be read is refused
 * sooner than it is judged, so another number is an error.
 */
function medianOf(input: GuardInput, allowed: number): number {
  const passed = guardChanges(input).filter(({ verdict }) => verdict === 'allowed').length;
  if (passed !== allowed) throw new Error(`${passed} raises were allowed in place of ${allowed}`);
  for (let n = 0; n < WARM_UP; n += 1) guardChanges(input);
  const medians = Array.from({ length: SERIES }, () => {
    const times = Array.from({ length: CALLS }, () => {
      const from = process.hrtime.bigint();
      guardChanges(input);
      return Number(process.hrtime.bigint() - from) / 1e6;
    });
    return times.sort((a, b) => a - b)[(CALLS - 1) / 2] as number;
  });
  return Math.min(...medians);
}

export function guardMedians(): { oneMonth: number; twoMonths: number } {
  return {
    oneMonth: medianOf(largeInput('2027-01-20T12:00:00Z', ['UTC']), CHANGES),
    // the three in New York are held back: the total of January is not known any more
    twoMonths: medianOf(largeInput('2027-01-31T23:30:00Z', TURN_ZONES), CHANGES - 3),
  };
}
