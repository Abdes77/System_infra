// @vitest-environment node
// What one item can cost this month and next month (Q41.110, Q41.111, Q41.113): every fixed case, the
// jumps the spec wants, the places where TADKS10 is stricter than its text, and malformed data. The
// comparison with the reference is in worst-case.test.ts. At the end, over generated accounts, what must hold for
// the cost of every item (Q41.111, Q41.113).
// And `itemAfter` (Q41.112): every fixed case, what a moved end day does where, changes over midnight into a
// new week or month, and that it agrees with the reference.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, daysInMonth, localDayAt, monthOf, weekStart } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { ChangeAction } from '../src/change.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import {
  accountCost,
  highestBudget,
  itemCost,
  readAccount,
  roundUp,
  type SpendInput,
} from '../src/spend.ts';
import { referenceItemAfter } from './reference/spend.ts';
import { runItemAfter, runMonths } from './run/spend.ts';
import { expectStrictEqual } from './same.ts';
import {
  budget,
  changeInFlight,
  costOf,
  costsOf,
  DAY_MS,
  flying,
  isAtLeast,
  iso,
  later,
  madeAccount,
  PLATFORMS,
  plain,
  rowsOf,
  withItem,
} from './spend-items.ts';

runMonths((input) =>
  Object.fromEntries(
    [...input.accounts]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((account) => [account.id, accountCost(input, account).figures]),
  ),
);

const read = (to: string) => ({ from: '2027-01-01', to, minor: 1000 });

describe('a budget equal to the one before (Q41.111, 4d and 5d)', () => {
  const since = { day: '2027-01-20', previousMaxMinor: 1000 };
  const days = rowsOf('2027-01-01', '2027-01-20', 1000);

  it.each([
    [999, 33_988],
    [1000, 44_000],
    [1001, 34_014],
  ])('Google, 1,000 a day to the 18th, on the 20th a budget of %i: %i', (dailyMinor, cost) => {
    // 18,000 + 2,000 for the 19th + 2 x the higher of 1,000 and b + 12 x b; with b = p min(12 x 2,000,
    // 2,000 + 31,000)
    const item = { dailyMinor, since, days };
    const input = plain('google', '2027-01-20T12:00:00Z', item, read('2027-01-18'));
    expect(costOf(input, 'this')).toBe(BigInt(cost));
  });

  it.each([
    // 18,000 + 1,750 for the 19th, then 1.75 x the higher of 1,000 and b + 4.25 x b; the week from the 24th
    // 7.25 x b; the 31st 1.75 x b
    [999, 34_737],
    // from the 20th min(4 x 1,750, 1,750 + 7,250)
    [1000, 35_750],
    [1001, 34_765],
  ])('Meta, 1,000 a day to the 18th, on the 20th a budget of %i: %i', (dailyMinor, cost) => {
    const item = { dailyMinor, since, days };
    const input = plain('meta', '2027-01-21T12:00:00Z', item, read('2027-01-18'));
    expect(costOf(input, 'this')).toBe(BigInt(cost));
  });
});

describe('a moved end day (Q41.111, 5c and 5d)', () => {
  const at = (day: string, platform: 'google' | 'microsoft' = 'google') => ({
    sentAt: `${day}T12:00:00Z`,
    confirmedAt: `${day}T12:00:00Z`,
    platform,
    timeZone: 'UTC',
  });
  const move = {
    kind: 'set_end_day',
    objectId: 'c',
    fromDay: '2027-02-10',
    toDay: '2027-02-08',
  } as const;
  const budget = (toMinor: number) =>
    ({ kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor }) as const;
  const costOn = (day: string, item: GuardItem, readTo: string) =>
    costOf(plain('google', `${day}T12:00:00Z`, item, read(readTo)), 'this');
  const itemWith = (changed: Partial<GuardItem>) =>
    plain('google', '2027-01-13T12:00:00Z', {
      days: rowsOf('2027-01-01', '2027-01-13', 1000),
      ...changed,
    }).accounts[0]?.items[0] as GuardItem;

  it('counts the days left with `endDayMoved` (E8) and the whole month without it', () => {
    const moved = itemAfter(itemWith({}), move, at('2027-01-13'));
    expect(costOn('2027-01-13', moved, '2027-01-11')).toBe(34_000n);
    const since = { day: '2027-01-13', previousMaxMinor: 1000 };
    expect(costOn('2027-01-13', { ...moved, since }, '2027-01-11')).toBe(46_000n);
  });

  it('falls back to the whole month for the same budget set after it (E12)', () => {
    const moved = itemAfter(itemWith({}), move, at('2027-01-13'));
    const days = rowsOf('2027-01-01', '2027-01-16', 1000);
    const set = itemAfter({ ...moved, days }, budget(1000), at('2027-01-16'));
    // nothing changed: 1,000 + (31 - 16) x 1,000 / 2 (decision 30), so all 16 days can cost 2,000
    expect(set.since).toStrictEqual({ day: '2027-01-16', previousMaxMinor: 8500 });
    expect(costOn('2027-01-16', set, '2027-01-14')).toBe(48_000n);
    const cut = itemAfter({ ...moved, days }, budget(900), at('2027-01-16'));
    expect(costOn('2027-01-16', cut, '2027-01-14')).toBe(32_400n);
  });

  it('falls back to the whole month for a budget set while nothing runs', () => {
    // paused since the 14th; on the 16th the budget is set, and the item started again
    const days = rowsOf('2027-01-01', '2027-01-13', 1000);
    const moved = itemAfter(itemWith({ days }), move, at('2027-01-13'));
    const set = itemAfter({ ...moved, status: 'paused' }, budget(2000), at('2027-01-16'));
    expect(set.since).toStrictEqual({ day: '2027-01-16', previousMaxMinor: 0 });
    const start = {
      kind: 'set_status',
      objectId: 'c',
      planKey: null,
      status: 'active',
    } as const;
    const runs = itemAfter(set, start, at('2027-01-16'));
    // 14,000 read; the 15th 0; min(16 x 4,000, 31 x 2,000) = 62,000
    expect(costOn('2027-01-16', runs, '2027-01-14')).toBe(76_000n);
  });
});

describe('a week over the edge of a month (Q41.111, 4)', () => {
  const at = '2027-03-03T12:00:00Z';
  const days = [...rowsOf('2027-02-01', '2027-03-02', 1000), { day: '2027-03-03', maxMinor: 900 }];
  const item = {
    dailyMinor: 900,
    endDay: '2027-04-30',
    since: { day: '2027-03-02', previousMaxMinor: 1000 },
    days,
  };

  it('Meta: a week that began in the month before that of `since`, and the weeks after it', () => {
    const input = plain('meta', at, item, null, '2027-02-01');
    (input.accounts[0] as GuardAccount).figuresReadAt = null;
    // 1 March 1,750 (4c, before the change); from Tuesday the 2nd 1,750 + 5.25 x 900 = 6,475; three weeks
    // of 7.25 x 900 (4b, `since` before them); 28 to 31 March 4 x 1,575
    expect(costOf(input, 'this')).toBe(BigInt(1750 + 6475 + 3 * 6525 + 6300));
    // April: the 1st to the 3rd 3 x 1,575, three weeks of 6,525, 25 to 30 April min(9,450, 6,525)
    expect(costOf(input, 'next')).toBe(BigInt(4725 + 4 * 6525));
  });

  it('Meta: `since` in the month before, in the week that goes on in this one', () => {
    const since = { day: '2027-02-28', previousMaxMinor: 1000 };
    const input = plain('meta', at, { ...item, since }, null, '2027-02-01');
    (input.accounts[0] as GuardAccount).figuresReadAt = null;
    // 1 to 6 March: min(1.75 x (1,000 + 1,000 + 4 x 900) = 9,800, 1,750 + 7.25 x 900 = 8,275) (4c)
    expect(costOf(input, 'this')).toBe(BigInt(8275 + 3 * 6525 + 6300));
  });

  it('Meta: a raise over midnight into a new week', () => {
    const before = plain('meta', '2027-01-16T23:50:00Z', {
      days: rowsOf('2027-01-01', '2027-01-16', 1000),
    });
    const raised = itemAfter(
      before.accounts[0]?.items[0] as GuardItem,
      { kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 2000 },
      { sentAt: before.now, confirmedAt: before.now, platform: 'meta', timeZone: 'UTC' },
    );
    expect(raised.since).toStrictEqual({ day: '2027-01-17', previousMaxMinor: 1000 });
    const input = withItem(before, raised);
    // settled to the 13th, nothing read; 14 to 16: 2 x 1,750 + 3,500 (4a); from the 17th 3,500 + 14,500
    // (4c); from the 24th 14,500; the 31st 3,500
    expect(costOf(input, 'this')).toBe(BigInt(7000 + 18_000 + 14_500 + 3500));
  });
});

describe('stricter than the text of Q41.113 (docs/DECISIONS.md, TADKS10)', () => {
  const days = rowsOf('2027-01-01', '2027-01-01', 1000);
  const raise = {
    kind: 'set_budget',
    objectId: 'c',
    fromMinor: 1000,
    toMinor: 1500,
  } as const;
  const move = {
    kind: 'set_end_day',
    objectId: 'c',
    fromDay: '2027-02-10',
    toDay: '2027-02-12',
  } as const;

  it('Amazon: only the day rule in the month in which a budget in flight may work', () => {
    const input = plain('amazon', '2027-01-01T12:00:00Z', { days });
    const flight = { ...input, inFlight: [flying('amazon', raise)] };
    // as once it is confirmed (5e): 31 x 3,000, not 3,000 + 31 x 1,500
    expect(costOf(flight, 'this')).toBe(93_000n);
    const after = itemAfter(input.accounts[0]?.items[0] as GuardItem, raise, {
      sentAt: input.now,
      confirmedAt: input.now,
      platform: 'amazon',
      timeZone: 'UTC',
    });
    expect(costOf(withItem(input, after), 'this')).toBe(93_000n);
    expect(costOf(flight, 'next')).toBe(42_000n);
  });

  it('Google: a change that may work on the first of a month of 31 days', () => {
    const input = plain('google', '2027-02-28T23:45:00Z', { endDay: '2027-04-10' });
    const flight = { ...input, inFlight: [flying('google', move)] };
    // 2,000 before the change + 31 x 1,000, not 30.4 x
    expect(costOf(flight, 'next')).toBe(33_000n);
  });

  it('Google: a change that may work after the midnight of the first', () => {
    const input = plain('google', '2027-01-01T23:45:00Z', { days });
    const flight = { ...input, inFlight: [flying('google', move)] };
    // the 1st 2,000, the 2nd 2,000 before the change + 30 x 1,000
    expect(costOf(flight, 'this')).toBe(34_000n);
    // at 23:15 as well, because it can be 60 minutes on its way; an hour earlier it works on the 1st: 2,000 + 31 x 1,000
    expect(costOf({ ...flight, now: '2027-01-01T23:15:00Z' }, 'this')).toBe(34_000n);
    expect(costOf({ ...flight, now: '2027-01-01T22:15:00Z' }, 'this')).toBe(33_000n);
  });

  it('Meta: a change that may work after the midnight of a Sunday', () => {
    const cut = { ...raise, toMinor: 990 };
    const sunday = { from: '2027-01-01', to: '2027-01-14', minor: 0 };
    const input = plain('meta', '2027-01-17T23:45:00Z', { endDay: '2027-01-23' }, sunday);
    const flight = { ...input, inFlight: [flying('meta', cut)] };
    // 1,750 + 1,750 before the change on Monday + 6.25 x 1,000 = 9,750, not 1,750 + 7.25 x 1,000
    expect(costOf(flight, 'this')).toBe(9750n);
  });

  // 9,000 is cut to 500 in the last minutes of a day, which is confirmed and works after midnight; then
  // a raise to 1,000 is sent. The day after midnight can still have 9,000 before either works, so its
  // own highest budget counts, not `b*`.
  it.each([
    // February: 2 x 9,000 on the 1st, then 28 x 1,000; not 2 x 1,000 + 28 x 1,000
    ['microsoft', '2027-01-31', '2027-02-10', 'next', 46_000],
    // 18,000 on the 10th, 18,000 on the 11th and 21 x 1,000; not 18,000 + 31 x 1,000
    ['google', '2027-01-10', '2027-02-10', 'this', 57_000],
    // Sunday 15,750, Monday 15,750 and 6.25 x 1,000; not 15,750 + 7.25 x 1,000 or 8 x
    ['meta', '2027-01-17', '2027-01-23', 'this', 37_750],
  ] as const)('%s: a raise in flight after a cut that works at midnight', (...given) => {
    const [platform, day, endDay, range, cost] = given;
    const cutAt = `${day}T23:40:00Z`;
    const before = plain(platform, cutAt, {
      dailyMinor: 9000,
      endDay,
      days: rowsOf(day, day, 9000),
    });
    const cut = itemAfter(
      before.accounts[0]?.items[0] as GuardItem,
      { ...raise, fromMinor: 9000, toMinor: 500 },
      { sentAt: cutAt, confirmedAt: cutAt, platform, timeZone: 'UTC' },
    );
    const input = { ...withItem(before, cut), now: `${day}T23:45:00Z` };
    const flight = {
      ...input,
      inFlight: [flying(platform, { ...raise, fromMinor: 500, toMinor: 1000 })],
    };
    expect(costOf(flight, range)).toBe(BigInt(cost));
  });
});

describe('an ended item with a lifetime budget only (Q41.111, 2 with 6)', () => {
  it.each([
    // a change that works over the edge of the month left a row for the 1st: at most what is left
    [[{ day: '2027-02-01', maxMinor: 1000 }], 1500],
    [[{ day: '2027-02-01', maxMinor: 500 }], 1000],
    [[], 0],
  ])('costs next month what its rows say: %j: %i', (days, cost) => {
    const item = { dailyMinor: null, lifetimeLeftMinor: 1500, endDay: '2027-01-30', days };
    expect(costOf(plain('google', '2027-01-31T23:45:00Z', item), 'next')).toBe(BigInt(cost));
  });
});

describe('an account that cannot be computed (Q41.116)', () => {
  const good = plain('google', '2027-01-16T12:00:00Z', {});
  const account = good.accounts[0] as GuardAccount;
  const withAccount = (changed: Partial<GuardAccount>): SpendInput => ({
    ...good,
    accounts: [{ ...account, ...changed }],
  });
  const since = { day: '2027-01-10', previousMaxMinor: 1 };

  it('has a cost while its data are sound', () => {
    expect(costOf(good, 'this')).toBe(30_400n);
    expect(costOf(withItem(good, { since }), 'this')).not.toBeNull();
  });

  it.each<[string, SpendInput]>([
    ['figures of this month missing before `from`', withAccount({ from: '2027-01-02' })],
    ['a `from` that is no day', withAccount({ from: '2027-1-1' })],
    ['an offset for a zone', withAccount({ timeZone: '+01:00' })],
    [
      'figures read on a day that does not exist',
      withAccount({ figuresReadAt: '2027-02-30T00:00:00Z' }),
    ],
    ['now without a zone', { ...good, now: '2027-01-16T12:00:00' }],
    ['now at the end of the calendar', { ...good, now: '9999-12-31T12:00:00Z' }],
    ['a budget over the highest amount', withItem(good, { dailyMinor: 100_000_000_001 })],
    ['a lifetime budget below 0', withItem(good, { lifetimeLeftMinor: -1 })],
    ['a `since` with half a unit', withItem(good, { since: { ...since, previousMaxMinor: 0.5 } })],
    [
      'a row without an amount',
      withItem(good, { days: [{ day: '2027-01-01', maxMinor: Number.NaN }] }),
    ],
    ['an active item without a known budget', withItem(good, { dailyMinor: null })],
  ])('%s', (_name, input) => {
    expect(costOf(input, 'this')).toBeNull();
    expect(costOf(input, 'next')).toBeNull();
  });

  it('is not hindered by a bad change in flight of another account', () => {
    const bad = flying('google', {
      kind: 'set_budget',
      objectId: 'c',
      fromMinor: 1000,
      toMinor: 1.5,
    });
    expect(costOf({ ...good, inFlight: [bad] }, 'this')).toBeNull();
    expect(costOf({ ...good, inFlight: [{ ...bad, accountId: 'other' }] }, 'this')).toBe(30_400n);
  });
});

describe('the parts of a cost', () => {
  it.each(PLATFORMS)('%s: settled figures and the open part apart', (platform) => {
    const input = plain(platform, '2027-01-20T12:00:00Z', { status: 'paused' }, read('2027-01-20'));
    const book = readAccount(input, input.accounts[0] as GuardAccount);
    if (book === null) throw new Error('the account is sound');
    const cost = itemCost(book, book.items[0] as (typeof book.items)[0], 'this');
    // nothing runs, so the open days cost what was read on them; settled after 24, 48 or 72 hours
    const settled = { google: 18, microsoft: 18, amazon: 16 }[platform as string] ?? 17;
    expect(cost).toStrictEqual({
      settled: BigInt(settled) * 1_000_000n,
      open: BigInt(20 - settled) * 1_000_000n,
    });
  });

  it('is rounded up', () => {
    expect([0n, 1n, 1000n, 1001n].map(roundUp)).toStrictEqual([0n, 1n, 1n, 2n]);
  });
});

// ---------- what must hold for every item ----------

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
        const works = localDayAt(Date.parse(input.now) + (60 + effectMinutes) * 60_000, zone);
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
      const left = 2 * Math.max(b, p) + daysInMonth('2027-01') * b - (on - 1) * b - settledSince;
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

runItemAfter(itemAfter);

const NOON = '2027-01-13T12:00:00Z';
const at = (platform: AdsPlatform, sentAt = NOON, confirmedAt = sentAt) => ({
  sentAt,
  confirmedAt,
  platform,
  timeZone: 'UTC',
});
const itemWith = (changed: Partial<GuardItem>): GuardItem => {
  const [account] = plain('google', NOON, changed).accounts as [GuardAccount];
  return account.items[0] as GuardItem;
};
const move: ChangeAction = {
  kind: 'set_end_day',
  objectId: 'c',
  fromDay: '2027-02-10',
  toDay: '2027-02-12',
};
const budgetTo = (toMinor: number): ChangeAction => ({
  kind: 'set_budget',
  objectId: 'c',
  fromMinor: 1000,
  toMinor,
});

describe('a moved end day', () => {
  const since = { day: '2027-01-05', previousMaxMinor: 700 };
  const days = rowsOf('2027-01-12', '2027-01-13', 1000);
  const edits = ['2027-01-13T09:00:00Z'];

  it('writes `since` with `endDayMoved` at Google, and no edit', () => {
    const before = itemWith({ since, days, edits });
    expect(itemAfter(before, move, at('google'))).toStrictEqual({
      ...before,
      endDay: '2027-02-12',
      since: { day: '2027-01-13', previousMaxMinor: 1000, endDayMoved: true },
    });
  });

  it.each(PLATFORMS.filter((p) => p !== 'google'))('changes only the end day at %s', (platform) => {
    const before = itemWith({ since, days, edits });
    expect(itemAfter(before, move, at(platform))).toStrictEqual({
      ...before,
      endDay: '2027-02-12',
    });
  });

  it.each(PLATFORMS)('a budget change after it leaves no `endDayMoved` at %s', (platform) => {
    const before = itemWith({ since: { ...since, day: '2027-01-13', endDayMoved: true }, days });
    // the row of the day is higher than the 700 of the `since` that was there
    expect(itemAfter(before, budgetTo(900), at(platform)).since).toStrictEqual({
      day: '2027-01-13',
      previousMaxMinor: 1000,
    });
  });
});

describe('a change that works on another day', () => {
  // [platform, sent, confirmed, day, previousMaxMinor]; 1,000 raised to 2,000
  it.each<[AdsPlatform, string, string, string, number]>([
    // Sunday the 17th begins a week at Meta and TikTok: all 7 days are left, so nothing is added
    ['meta', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 1000],
    ['tiktok', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 1000],
    // LinkedIn's week goes on until Monday: x = 1,000, 2,000 x 1 / 2 more
    ['linkedin', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 2000],
    ['linkedin', '2027-01-17T23:50:00Z', '2027-01-17T23:50:00Z', '2027-01-18', 1000],
    // from Friday to Tuesday: two days of the new week are over, 2,000 x 2 / 1.75 = 2,285.7 more
    ['meta', '2027-01-15T12:00:00Z', '2027-01-19T12:00:00Z', '2027-01-19', 3286],
    // three days within a month
    ['microsoft', '2027-01-12T12:00:00Z', '2027-01-15T12:00:00Z', '2027-01-15', 4000],
    // February has 28 days, Google counts 30.4: from the 2nd 27 are left, 2,000 x 3.4 / 2 more
    ['google', '2027-01-31T12:00:00Z', '2027-02-02T12:00:00Z', '2027-02-02', 4400],
  ])('%s, sent %s, confirmed %s', (platform, sent, confirmed, day, previousMaxMinor) => {
    const after = itemAfter(itemWith({}), budgetTo(2000), at(platform, sent, confirmed));
    expect(after.since).toStrictEqual({ day, previousMaxMinor });
    expect(after.days).toStrictEqual(rowsOf(sent.slice(0, 10), day, 2000));
  });

  it('Google: may have worked on the first of a month of 31 days (stricter than the text)', () => {
    const before = itemWith({ dailyMinor: 100, endDay: '2027-04-10' });
    const sent = '2027-02-28T12:00:00Z';
    const now = '2027-03-02T12:00:00Z';
    const after = itemAfter(before, budgetTo(1000), at('google', sent, now));
    // x = 31,000 - 30,000 = 1,000, not 30,400 - 30,000 = 400: 100 + 1,000 x 1 / 2
    expect(after.since).toStrictEqual({ day: '2027-03-02', previousMaxMinor: 600 });
    // Nothing was spent on 1 March. Had the change worked then, 31,000 could still come in the 30 days from
    // the 2nd. It may also have worked late on the 2nd: 2 x 1,000 and 30 days (Q41.111, 5c).
    const input = plain('google', '2027-03-03T12:00:00Z', after, {
      from: '2027-03-01',
      to: '2027-03-01',
      minor: 0,
    });
    expect(costOf(input, 'this')).toBe(32_000n);
  });

  it('never works before it was sent', () => {
    const after = itemAfter(
      itemWith({}),
      budgetTo(2000),
      at('google', '2027-01-15T12:00:00Z', '2027-01-13T12:00:00Z'),
    );
    expect(after.since?.day).toBe('2027-01-15');
    expect(after.days).toStrictEqual(rowsOf('2027-01-15', '2027-01-15', 2000));
  });
});

describe('what does not hold', () => {
  it('a budget below 0 and a row without an amount count as nothing in `days`', () => {
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: 'c',
      planKey: null,
      status: 'active',
    };
    const nothing = [{ day: '2027-01-13', maxMinor: 0 }];
    const days = [{ day: '2027-01-13' }] as GuardItem['days'];
    const below = { status: 'active' as const, dailyMinor: -5 };
    expect(itemAfter(itemWith({ ...below, days: [] }), start, at('google')).days).toEqual(nothing);
    expect(itemAfter(itemWith({ ...below, days }), start, at('google')).days).toEqual(nothing);
  });

  it('rows in no order: a day keeps its one row, and a row without a day hides none', () => {
    const sent = '2027-01-12T12:00:00Z';
    const high = { day: '2027-01-14', maxMinor: 3000 };
    const low = { day: '2027-01-12', maxMinor: 700 };
    const over = (days: GuardItem['days']) =>
      itemAfter(itemWith({ days }), budgetTo(2000), at('microsoft', sent, '2027-01-14T12:00:00Z'));
    const sorted = [
      { day: '2027-01-12', maxMinor: 2000 },
      { day: '2027-01-13', maxMinor: 2000 },
      high,
    ];
    // two days of 2,000 may be left over: 3,000 + 2 x 2,000 x 1 / 2
    const since = { day: '2027-01-14', previousMaxMinor: 5000 };
    for (const days of [
      [high, low],
      [low, high],
      [low, { ...high, maxMinor: 9 }, high],
    ]) {
      expect(over(days)).toMatchObject({ days: sorted, since });
    }
    const noDay = { maxMinor: 1 } as GuardItem['days'][number];
    const broken = over([low, high, noDay]);
    expect(broken.since).toEqual(since);
    expect(broken.days).toHaveLength(4);
  });

  it.each([
    ['an instant', { ...at('google'), sentAt: 'noon' }, budgetTo(1)],
    ['a zone', { ...at('google'), timeZone: 'Europe/Nowhere' }, budgetTo(1)],
    ['an amount', at('google'), budgetTo(1.5)],
  ])('throws for what is no %s', (_name, when, action) => {
    expect(() => itemAfter(itemWith({}), action, when)).toThrow(RangeError);
  });
});

describe.each(PLATFORMS)('generated changes at %s', (platform) => {
  it('agree with the reference; `previousMaxMinor` never falls on one day', async () => {
    const made = madeAccount(platform).chain((m) =>
      fc.record({
        m: fc.constant(m),
        first: changeInFlight(platform, m.today),
        second: changeInFlight(platform, m.today),
        minutes: fc.constantFrom(0, 0, 5, 1440, 4320),
        status: fc.constantFrom('active' as const, 'paused' as const, 'removed' as const),
        now: budget,
      }),
    );
    await fc.assert(
      fc.property(made, ({ m, first, second, minutes, status, now }) => {
        let item: GuardItem = { ...(m.account.items[0] as GuardItem), status, dailyMinor: now };
        const when = {
          sentAt: iso(Date.parse(m.input.now) - minutes * 60_000),
          confirmedAt: m.input.now,
          platform,
          timeZone: m.account.timeZone,
        };
        for (const { action } of [first, second]) {
          const after = itemAfter(item, action, when);
          expectStrictEqual(after, referenceItemAfter(item, action, when));
          if (after.since !== null && after.since.day === item.since?.day) {
            const { previousMaxMinor } = after.since;
            expect(previousMaxMinor).toBeGreaterThanOrEqual(item.since.previousMaxMinor);
          }
          item = after;
        }
      }),
      { numRuns: 120, seed: 21 },
    );
  });
});
