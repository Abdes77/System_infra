// @vitest-environment node
// What one item can cost this month and next month (Q41.110, Q41.111, Q41.113): every fixed case, the
// jumps the spec wants, the places where TADKS10 is stricter than its text, and malformed data. The
// comparison with the reference is in spend-same.test.ts, the properties in spend-properties.test.ts.
import { describe, expect, it } from 'vitest';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import { accountRange, itemCost, readAccount, roundUp, type SpendInput } from '../src/spend.ts';
import { runMonths } from './run/spend.ts';
import { costOf, flying, PLATFORMS, plain, rowsOf, withItem } from './spend-items.ts';

runMonths((input) =>
  Object.fromEntries(
    [...input.accounts]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((account) => {
        const [minor, nextMinor] = (['this', 'next'] as const).map((range) =>
          accountRange(input, account, range),
        );
        const known = typeof minor === 'bigint' && typeof nextMinor === 'bigint';
        return [account.id, known ? { minor: Number(minor), nextMinor: Number(nextMinor) } : null];
      }),
  ),
);

const read = (to: string) => ({ from: '2027-01-01', to, minor: 1000 });

describe('a budget equal to the one before (Q41.111, 4d and 5d)', () => {
  const since = { day: '2027-01-20', previousMaxMinor: 1000 };
  const days = rowsOf('2027-01-01', '2027-01-20', 1000);

  it.each([
    [999, 33_988],
    [1000, 44_000],
    [1001, 34_012],
  ])('Google, 1,000 a day to the 18th, on the 20th a budget of %i: %i', (dailyMinor, cost) => {
    // 18,000 + 2,000 for the 19th + 2 x 1,000 + 12 x b; with b = p min(12 x 2,000, 2,000 + 31,000)
    const item = { dailyMinor, since, days };
    const input = plain('google', '2027-01-20T12:00:00Z', item, read('2027-01-18'));
    expect(costOf(input, 'this')).toBe(BigInt(cost));
  });

  it.each([
    // 18,000 + 1,750 for the 19th, then 1,750 + 4.25 x b; the week from the 24th 7.25 x b; the 31st 1.75 x b
    [999, 34_737],
    // from the 20th min(4 x 1,750, 1,750 + 7,250)
    [1000, 35_750],
    [1001, 34_764],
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
    expect(set.since).toStrictEqual({ day: '2027-01-16', previousMaxMinor: 1000 });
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
    // settled to the 13th, nothing read; 14 to 16: 2 x 1,750 + 3,500 (4a); from the 17th 1,750 + 14,500
    // (4c); from the 24th 14,500; the 31st 3,500
    expect(costOf(input, 'this')).toBe(BigInt(7000 + 16_250 + 14_500 + 3500));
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
    // half an hour earlier it works on the 1st: 2,000 + 31 x 1,000
    expect(costOf({ ...flight, now: '2027-01-01T23:15:00Z' }, 'this')).toBe(33_000n);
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
