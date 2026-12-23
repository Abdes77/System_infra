// @vitest-environment node
// `largestDaily` and `largestMovableDaily` (Q41.124): the table of the spec, and that the guard allows a start or
// a moved end day with what they answer, and refuses it with one minor unit more.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { largestDaily, largestMovableDaily } from '../src/budget.ts';
import { addDays, daysInMonth, firstDay, monthOf } from '../src/calendar.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { answerTo, fromOf, moneyAgainst, type StateInput } from './budget-inputs.ts';
import { changeOf } from './guard-inputs.ts';
import { PLATFORMS, rowsOf } from './spend-items.ts';

/** One account at noon in UTC, all figures just read, with funds and a total that do not matter. */
function stateOf(
  today: string,
  platform: AdsPlatform,
  {
    limitMinor,
    items,
    spend,
    currency,
  }: Pick<GuardAccount, 'limitMinor' | 'items' | 'spend' | 'currency'>,
): StateInput {
  const now = `${today}T12:00:00Z`;
  const account: GuardAccount = {
    id: 'a',
    platform,
    origin: 'managed',
    currency,
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor,
    figuresReadAt: now,
    from: fromOf(platform, today),
    spend,
    spentBeforeMinor: 0,
    items,
  };
  return {
    now,
    stopped: false,
    total: { limitMinor: 1e12, currency, rates: {} },
    funds: { receivedMinor: 1e12, currency },
    accounts: [account],
    inFlight: [],
  };
}

const paused = (id: string, dailyMinor: number, endDay: string | null): GuardItem => ({
  id,
  ours: true,
  status: 'paused',
  dailyMinor,
  lifetimeLeftMinor: null,
  endDay,
  days: [],
  since: null,
  edits: [],
});

/** The answer of the guard to the start of a new campaign, in an account where others spent this month. */
function startWith(
  { platform, limitMinor, spent, startDay }: Start,
  dailyMinor: number,
): { verdict: string; reasons: readonly string[] } {
  const items = [paused('c', dailyMinor, addDays(startDay, 35)), paused('old', 0, null)];
  // on the first of a month everything of this month was spent today
  const day = startDay.endsWith('-01') ? startDay : firstDay(monthOf(startDay));
  const spend = [{ itemId: 'old', day, minor: spent }];
  const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
  const input = stateOf(startDay, platform, { limitMinor, items, spend, currency: 'USD' });
  const { verdict, reasons } = answerTo(input, changeOf('a', start, { platform }));
  return { verdict, reasons };
}

interface Start {
  platform: AdsPlatform;
  limitMinor: number;
  spent: number;
  startDay: string;
}
// even TikTok's 50 dollars a day fit into the lowest limit less the most that was spent
const starts: fc.Arbitrary<Start> = fc.record({
  platform: fc.constantFrom(...PLATFORMS),
  limitMinor: fc.integer({ min: 400_000, max: 5_000_000 }),
  spent: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 190_000 })),
  startDay: fc.integer({ min: 0, max: 1200 }).map((n) => addDays('2026-12-01', n)),
});

const isCap = (reasons: readonly string[]): boolean =>
  reasons.length > 0 && reasons.every((one) => one === 'month_cap' || one === 'next_month_cap');

describe('largestDaily', () => {
  const TABLE: [string, number[]][] = [
    ['2027-01-01', [1973, 1751, 1935, 1889, 967, 1935]],
    ['2027-01-28', [1973, 1951, 2142, 2051, 1071, 2142]],
  ];
  const ORDER = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;

  it.each(TABLE)('is the table of Q41.124 for a start on %s', (startDay, wanted) => {
    const given = { limitMinor: 60_000, spentThisMonthMinor: 0, startDay };
    expect(ORDER.map((platform) => largestDaily({ ...given, platform }))).toStrictEqual(wanted);
  });

  it('takes what was spent off this month only', () => {
    const given = { platform: 'microsoft', limitMinor: 60_000, startDay: '2027-01-16' } as const;
    // 16 days of up to 2 budgets, at most 31 in the month: 40,000 / 31; February 60,000 / 28
    expect(largestDaily({ ...given, spentThisMonthMinor: 20_000 })).toBe(1290);
    // 31 January: one day of 2 budgets, 10,000 / 2; February 60,000 / 28
    const last = { ...given, startDay: '2027-01-31' };
    expect(largestDaily({ ...last, spentThisMonthMinor: 50_000 })).toBe(2142);
    expect(largestDaily({ ...last, spentThisMonthMinor: 58_000 })).toBe(1000);
  });

  it('is 0 when nothing is left, and for data that are none', () => {
    const given = {
      platform: 'google',
      limitMinor: 60_000,
      spentThisMonthMinor: 0,
      startDay: '2027-01-01',
    } as const;
    const none = [
      { spentThisMonthMinor: 60_000 },
      { spentThisMonthMinor: 60_001 },
      { limitMinor: 0 },
      { limitMinor: 30 },
      { limitMinor: -1 },
      { limitMinor: 0.5 },
      { limitMinor: Number.NaN },
      { limitMinor: Number.POSITIVE_INFINITY },
      { limitMinor: 1e12 },
      { spentThisMonthMinor: -1 },
      { spentThisMonthMinor: Number.NaN },
      { startDay: '2027-02-30' },
      { startDay: '' },
      { startDay: '0001-01-01' },
      { startDay: '9999-12-31' },
    ];
    for (const wrong of none) {
      expect([wrong, largestDaily({ ...given, ...wrong })]).toStrictEqual([wrong, 0]);
      expect([wrong, largestMovableDaily({ ...given, ...wrong, moveBy: 3 })]).toEqual([wrong, 0]);
    }
    expect(largestDaily({ ...given, startDay: '9998-12-31' })).toBe(1973);
  });

  it.each([1, 2, 3, 4])('is what the guard allows a start with, and no more (%i)', async (seed) => {
    await fc.assert(
      fc.property(starts, (start) => {
        const { spent, ...given } = start;
        const most = largestDaily({ ...given, spentThisMonthMinor: spent });
        expect(startWith(start, most)).toStrictEqual({ verdict: 'allowed', reasons: [] });
        const { verdict, reasons } = startWith(start, most + 1);
        expect([verdict, isCap(reasons)]).toStrictEqual(['refused', true]);
      }),
      { numRuns: 300, seed },
    );
  });
});

// ---------- a moved end day ----------

/** What a campaign spent on the days before `date`: each a share of what the day and the month can still bring. */
function spentBy(dailyMinor: number, date: number, shares: readonly number[]): number[] {
  // the platform's own limit: 30.4 budgets a month, 2 a day
  let left = Math.floor(30.4 * dailyMinor);
  return Array.from({ length: date - 1 }, (_, n) => {
    const minor = Math.floor(Math.min(left, 2 * dailyMinor) * (shares[n % shares.length] ?? 1));
    left -= minor;
    return minor;
  });
}

/** The caps the guard finds for an end day moved at noon of a day of the month, `date` counted from 1. */
function capsForMove(
  month: string,
  date: number,
  dailyMinor: number,
  limitMinor: number,
  shares: readonly number[],
): string[] {
  const first = firstDay(month);
  const today = addDays(first, date - 1);
  const from = fromOf('google', today);
  const item: GuardItem = {
    ...paused('c', dailyMinor, addDays(today, 10)),
    status: 'active',
    days: rowsOf(from, today, dailyMinor),
  };
  const spend = spentBy(dailyMinor, date, shares).map((minor, n) => ({
    itemId: 'c',
    day: addDays(first, n),
    minor,
  }));
  const input = stateOf(today, 'google', { limitMinor, items: [item], spend, currency: 'EUR' });
  const toDay = addDays(today, 35);
  const move = { kind: 'set_end_day', objectId: 'c', fromDay: item.endDay, toDay } as const;
  return moneyAgainst(input, changeOf('a', move));
}

describe('largestMovableDaily', () => {
  const given = { limitMinor: 60_000, spentThisMonthMinor: 0, startDay: '2027-01-01' };

  it.each([
    // greedy: 2 budgets a day up to 30.4; the move on day d brings 2 + (32 - d) and leaves what was spent
    [1, 1818], // 33
    [2, 1764], // 34
    [3, 1714], // 35
    [5, 1621], // 37
    [10, 1428], // 42
    [15, 1276], // 47
    [28, 1224], // the 17th: 30 read, the 16th not settled 2, today 2, 15 days left: 49
  ])('at Google with `moveBy` %i: %i', (moveBy, wanted) => {
    expect(largestMovableDaily({ ...given, platform: 'google', moveBy })).toBe(wanted);
  });

  it('is 0 when `moveBy` is not a whole number from 1 to 28', () => {
    for (const moveBy of [0, 29, 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const platform of PLATFORMS) {
        expect(largestMovableDaily({ ...given, platform, moveBy })).toBe(0);
      }
    }
  });

  it('is never over `largestDaily`, which knows what was spent in the first month', () => {
    const late = { platform: 'google', limitMinor: 60_000, startDay: '2027-01-31' } as const;
    // one day of 2 budgets for the 1,000 that are left
    expect(largestDaily({ ...late, spentThisMonthMinor: 59_000 })).toBe(500);
    expect(largestMovableDaily({ ...late, spentThisMonthMinor: 59_000, moveBy: 3 })).toBe(500);
  });

  it('is `largestDaily` where a moved end day starts nothing anew', async () => {
    await fc.assert(
      fc.property(starts, fc.integer({ min: 1, max: 28 }), ({ spent, ...start }, moveBy) => {
        const asked = { ...start, spentThisMonthMinor: spent };
        fc.pre(start.platform !== 'google');
        expect(largestMovableDaily({ ...asked, moveBy })).toBe(largestDaily(asked));
      }),
      { numRuns: 100, seed: 5 },
    );
  });

  const plans = fc.record({
    limitMinor: fc.integer({ min: 1000, max: 300_000 }),
    moveBy: fc.integer({ min: 1, max: 28 }),
    month: fc.constantFrom('2027-02', '2027-03', '2027-04', '2027-08', '2027-12', '2028-02'),
    shares: fc.oneof(
      fc.constant([1]),
      fc.array(fc.constantFrom(0, 0.3, 0.5, 1, 1), { minLength: 1, maxLength: 28 }),
    ),
  });
  it.each([1, 2, 3, 4, 5])(
    'leaves room for a move on each of the days, and one unit more does not (%i)',
    async (seed) => {
      await fc.assert(
        fc.property(plans, ({ limitMinor, moveBy, month, shares }) => {
          const platform = 'google';
          const asked = { platform, limitMinor, spentThisMonthMinor: 0, startDay: '2027-01-01' };
          const most = largestMovableDaily({ ...asked, platform, moveBy });
          const daysOf = Array.from({ length: moveBy }, (_, n) => n + 1);
          const against = daysOf.flatMap((date) =>
            capsForMove(month, date, most, limitMinor, shares),
          );
          expect(against).toStrictEqual([]);
          // the greediest pattern, in a month of 31 days
          const long = daysInMonth(month) === 31 ? month : '2027-05';
          const over = daysOf.some(
            (date) => capsForMove(long, date, most + 1, limitMinor, [1]).length > 0,
          );
          expect(over).toBe(true);
        }),
        { numRuns: 110, seed },
      );
    },
  );
});
