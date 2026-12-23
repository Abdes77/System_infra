// @vitest-environment node
// What must hold for the cost of every item (Q41.111, Q41.113), over generated accounts.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, daysInMonth, localDayAt, monthOf, weekStart } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import { highestBudget, readAccount, type SpendInput } from '../src/spend.ts';
import {
  budget,
  changeInFlight,
  costOf,
  costsOf,
  DAY_MS,
  isAtLeast,
  later,
  madeAccount,
  PLATFORMS,
  plain,
  rowsOf,
  withItem,
} from './spend-items.ts';

/** For both, a comparison comes before its `expect`, which takes longer than all the rest of it. */
const RANGES = ['this', 'next'] as const;
/** An item of the account, or the campaign in flight with this id; what only has figures is empty. */
function itemOf({ accounts, inFlight }: SpendInput, id: string): GuardItem {
  const listed = accounts[0]?.items.find((item) => item.id === id);
  if (listed !== undefined) return listed;
  const [create] = inFlight.flatMap(({ action }) =>
    action.kind === 'create_campaign' && `acc/${action.planKey}` === id ? [action] : [],
  );
  const { items } = (plain('google', '2027-01-01T00:00:00Z', {}).accounts as [GuardAccount])[0];
  const dailyMinor = create?.campaign.dailyMinor ?? 0;
  const endDay = create?.endDay ?? null;
  return { ...(items[0] as GuardItem), id, status: 'paused', dailyMinor, endDay };
}
const firstItem = (input: SpendInput) => input.accounts[0]?.items[0] as GuardItem;

describe.each(PLATFORMS)('%s', (platform) => {
  it('one more change in flight never lowers the cost', async () => {
    const made = madeAccount(platform).chain((m) =>
      fc.tuple(fc.constant(m), changeInFlight(platform, m.today)),
    );
    await fc.assert(
      fc.property(made, ([{ input }, more]) => {
        const after = { ...input, inFlight: [...input.inFlight, more] };
        const [higher, less] = [costsOf(after), costsOf(input)];
        for (const range of RANGES) {
          if (isAtLeast(higher[range], less[range])) continue;
          expect(isAtLeast(higher[range], less[range])).toBe(true);
        }
      }),
      { numRuns: 200, seed: 11 },
    );
  });

  it('the order of `inFlight`, `days` and `spend` does not matter', async () => {
    const shuffled = <T>(list: T[]) =>
      fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length });
    const made = madeAccount(platform).chain(({ input, account }) =>
      fc
        .record({
          inFlight: shuffled(input.inFlight),
          spend: shuffled(account.spend),
          days: shuffled(firstItem(input).days),
        })
        .map((other) => ({ input, account, other })),
    );
    await fc.assert(
      fc.property(made, ({ input, account, other }) => {
        const accounts = [{ ...account, spend: other.spend }];
        const turned = { ...input, inFlight: other.inFlight, accounts };
        const mixed = withItem(turned, { days: other.days });
        const [is, was] = [costsOf(mixed), costsOf(input)];
        for (const range of RANGES) {
          if (!Object.is(is[range], was[range])) expect(is[range]).toBe(was[range]);
        }
      }),
      { numRuns: 100, seed: 12 },
    );
  });

  it('a higher budget never lowers it, but for the jump at the budget before', async () => {
    const made = fc.tuple(madeAccount(platform), budget, budget);
    await fc.assert(
      fc.property(made, ([{ input }, a, b]) => {
        const { since } = firstItem(input);
        const p = since?.previousMaxMinor;
        fc.pre(since === null || (p !== 0 && p !== a && p !== b));
        const [low, high] = [Math.min(a, b), Math.max(a, b)];
        const lower = costsOf(withItem(input, { dailyMinor: low }));
        const higher = costsOf(withItem(input, { dailyMinor: high }));
        for (const range of RANGES) {
          if (isAtLeast(higher[range], lower[range])) continue;
          expect(isAtLeast(higher[range], lower[range])).toBe(true);
        }
      }),
      { numRuns: 200, seed: 13 },
    );
  });

  // `days` gets the highest budget that can have been in force, also by a change in flight (Q41.110).
  // Two things do fall as time passes, by the text: an item whose end day goes by costs nothing next
  // month (Q41.111, 2), and `f x b*` for a change that works in the next week (Q41.113) is gone once
  // that week has begun, where the day rule is lower.
  it('a later now without new figures never lowers it within a month', async () => {
    const { period, effectMinutes } = CAPABILITIES[platform].spend;
    const made = fc.tuple(madeAccount(platform), fc.integer({ min: 1, max: 30 * 1440 }));
    let compared = 0;
    await fc.assert(
      fc.property(made, ([{ input, account, today }, minutes]) => {
        const zone = account.timeZone;
        const now = later(input, minutes * 60_000);
        const then = localDayAt(Date.parse(now), zone);
        const readAt = account.figuresReadAt;
        fc.pre(monthOf(then) === monthOf(today) && (readAt === null || readAt <= input.now));
        const works = localDayAt(Date.parse(input.now) + effectMinutes * 60_000, zone);
        const start = (day: string) =>
          period.kind === 'week' ? weekStart(day, period.startsOn) : monthOf(day);
        fc.pre(period.kind === 'month' || start(works) === start(today));
        const book = readAccount(input, account);
        if (book === null) return;
        const items = book.items
          // a campaign that is still in flight the next day is listed by then, with its rows
          .map((ofBook): [GuardItem, typeof ofBook] => [itemOf(input, ofBook.id), ofBook])
          .map(([item, ofBook]) => {
            const days = new Map(item.days.map((row) => [row.day, row.maxMinor]));
            for (let n = book.today; (book.days[n] as string) <= then; n += 1) {
              days.set(book.days[n] as string, highestBudget(book, ofBook, n));
            }
            return { ...item, days: [...days].map(([day, maxMinor]) => ({ day, maxMinor })) };
          });
        const after = { ...input, now, accounts: [{ ...account, items }] };
        const [is, was] = [costsOf(after), costsOf(input)];
        expect(isAtLeast(is.this, was.this)).toBe(true);
        const ends = [
          ...items.map((item) => item.endDay),
          ...input.inFlight.map(({ action }) => {
            if (action.kind === 'set_end_day') return action.toDay;
            return action.kind === 'create_campaign' ? action.endDay : null;
          }),
        ];
        if (ends.every((day) => day === null || day < today || day >= then)) {
          compared += 1;
          expect(isAtLeast(is.next, was.next)).toBe(true);
        }
      }),
      { numRuns: 150, seed: 14 },
    );
    expect(compared).toBeGreaterThan(50);
  });

  it('`endDayMoved` never raises the cost and counts at Google only', async () => {
    const made = fc.tuple(madeAccount(platform), fc.integer({ min: -1, max: 20 }), budget);
    await fc.assert(
      fc.property(made, ([{ input, today }, ago, p]) => {
        const since = { day: addDays(today, -ago), previousMaxMinor: p };
        const without = withItem(input, { since });
        const moved = withItem(input, { since: { ...since, endDayMoved: true } });
        const [ofMoved, ofOther] = [costsOf(moved), costsOf(without)];
        for (const range of RANGES) {
          const [a, b] = [ofMoved[range], ofOther[range]];
          if (platform === 'google' && p !== 0) {
            if (!isAtLeast(b, a)) expect(isAtLeast(b, a)).toBe(true);
          } else if (!Object.is(a, b)) expect(a).toBe(b);
        }
      }),
      { numRuns: 100, seed: 15 },
    );
  });
});

it('Google: `endDayMoved` never costs less than the days left (5c)', async () => {
  const day = (n: number) => addDays('2027-01-01', n - 1);
  const made = fc
    .record({
      today: fc.integer({ min: 3, max: 31 }),
      on: fc.integer({ min: 1, max: 31 }),
      b: fc.integer({ min: 1, max: 3000 }),
      minor: fc.integer({ min: 0, max: 3000 }),
      same: fc.boolean(),
      p: fc.integer({ min: 0, max: 3000 }),
    })
    .filter(({ today, on }) => on <= today);
  await fc.assert(
    fc.property(made, ({ today, on, b, minor, same, p: other }) => {
      const p = same ? b : other;
      const read = { from: day(1), to: day(today - 2), minor };
      const since = { day: day(on), previousMaxMinor: p, endDayMoved: true as const };
      const days = rowsOf(day(1), day(today), Math.max(b, p));
      const input = plain(
        'google',
        `${day(today)}T12:00:00Z`,
        { dailyMinor: b, since, days },
        read,
      );
      const cost = costOf(input, 'this');
      // worked out from the text: two days before today are open, today - 1 and today
      const open = today - 1;
      const by = (from: number) => {
        let sum = 0;
        for (let d = Math.max(from, open); d <= 31; d += 1) sum += d <= today ? Math.max(b, p) : b;
        return 2 * sum;
      };
      const settledSince = minor * Math.max(0, open - on);
      const left = 2 * p + daysInMonth('2027-01') * b - (on - 1) * b - settledSince;
      const least = minor * (open - 1) + by(1) - by(on) + Math.min(by(on), Math.max(0, left));
      if (p === 0) expect(cost).toBeGreaterThanOrEqual(BigInt(least));
      else expect(cost).toBe(BigInt(least));
    }),
    { numRuns: 300, seed: 16 },
  );
});

it('a day is a day of the zone', () => {
  // 20 January 23:30 in New York is the 21st in UTC
  const input = plain('google', '2027-01-21T04:30:00Z', {});
  const account = { ...(input.accounts[0] as GuardAccount), timeZone: 'America/New_York' };
  const book = readAccount(input, account);
  expect(book?.days[book.today]).toBe('2027-01-20');
  expect(Date.parse(input.now) % DAY_MS).toBe(4.5 * 3_600_000);
});
