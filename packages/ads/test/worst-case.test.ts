// @vitest-environment node
// `worstCase` (Q41.114): every fixed case in all three figures, 2,340 generated accounts against the
// reference, why an account has no figures, and every kind of malformed data of Q41.116.
// The cost of an item in `src/spend.ts` against the same reference: 3,120 generated accounts, 520 of each platform.
// And the reference itself (`test/reference/spend.ts`, a second reading of the spec) against the fixed cases of
// Q41.115, which were worked out by hand first, so two readings agree before `src` computes anything.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/calendar.ts';
import type { ChangeAction } from '../src/change.ts';
import {
  accountCosts,
  fundsNeeded,
  hasRate,
  inTotalCurrency,
  monthTotal,
  worstCase,
} from '../src/funds.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { accountCost } from '../src/spend.ts';
import { referenceItemAfter, referenceWorstCase } from './reference/spend.ts';
import {
  itemCases,
  NEEDS_END_RANGE,
  runItemAfter,
  runMonths,
  runWorstCase,
  type SpendInput,
  spendCases,
} from './run/spend.ts';
import { expectEqual } from './same.ts';
import { costsOf, flying, madeAccount, PLATFORMS, plain, rowsOf, withItem } from './spend-items.ts';

runWorstCase(worstCase);

/** The rest of the input, which the figures of an account do not depend on. */
const whole = (input: Pick<SpendInput, 'now' | 'accounts' | 'inFlight'>): SpendInput => ({
  ...input,
  stopped: false,
  total: { limitMinor: null, currency: 'USD', rates: {} },
  funds: null,
});
const COSTLESS = {
  status: 'active',
  dailyMinor: 0,
  lifetimeLeftMinor: 0,
  endDay: null,
} as const;

/** An account of the generator, also managed, with a costless item, or with an end day far ahead. */
function made(platform: AdsPlatform, farEnd: fc.Arbitrary<number | null>) {
  const twist = fc.record({
    origin: fc.constantFrom('managed' as const, 'connected' as const),
    costless: fc.constantFrom(false, false, true),
    farEnd,
    farRow: fc.option(fc.integer({ min: 2, max: 90 }), { freq: 1 }),
  });
  return fc.tuple(madeAccount(platform), twist).map(([{ input, account, today }, t]) => {
    const [first, second] = account.items as [GuardItem, GuardItem?];
    const item = { ...first };
    if (t.farEnd !== null) {
      item.endDay = addDays(today, t.farEnd);
      if (t.farRow !== null) {
        item.days = [...item.days, { day: addDays(today, t.farRow), maxMinor: 1500 }];
      }
    }
    const items = [item];
    if (t.costless) items.push({ ...first, ...COSTLESS, id: 'd', days: [], since: null });
    else if (second !== undefined) items.push(second);
    return whole({ ...input, accounts: [{ ...account, origin: t.origin, items }] });
  });
}

describe('worstCase, against the reference', () => {
  it.each(PLATFORMS)('%s: 350 accounts, managed and connected', async (platform) => {
    const seen = { managed: 0, connected: 0, none: 0 };
    await fc.assert(
      fc.property(made(platform, fc.constant(null)), (input) => {
        const got = worstCase(input);
        expectEqual(got, referenceWorstCase(input));
        seen[got.acc ? (input.accounts[0] as GuardAccount).origin : 'none'] += 1;
      }),
      { numRuns: 350, seed: 21 },
    );
    expect(Math.min(seen.managed, seen.connected, seen.none)).toBeGreaterThan(30);
  });

  it.each(PLATFORMS)('%s: 40 accounts with an end day up to 14 months ahead', async (platform) => {
    await fc.assert(
      fc.property(made(platform, fc.integer({ min: 46, max: 430 })), (input) => {
        expectEqual(worstCase(input), referenceWorstCase(input));
      }),
      { numRuns: 40, seed: 22 },
    );
  });
});

describe('the cost of an item, against the reference', () => {
  it.each(PLATFORMS.flatMap((p) => [1, 2].map((seed) => [p, seed] as const)))(
    '%s, seed %i',
    async (platform, seed) => {
      let known = 0;
      await fc.assert(
        fc.property(madeAccount(platform), ({ input }) => {
          const cost = referenceWorstCase({
            ...input,
            stopped: false,
            total: { limitMinor: null, currency: 'USD', rates: {} },
            funds: null,
          }).acc;
          if (cost) known += 1;
          const own = costsOf(input);
          expectEqual(
            [own.this, own.next].map((c) => (c === null ? null : Number(c))),
            cost ? [cost.minor, cost.nextMinor] : [null, null],
          );
        }),
        { numRuns: 260, seed },
      );
      expect(known).toBeGreaterThan(200);
    },
  );
});

const NOON = '2027-01-16T12:00:00Z';

describe('up to the end day', () => {
  const endOf = (input: ReturnType<typeof plain>) => worstCase(whole(input)).acc?.untilEndMinor;

  it.each([
    // the 16th on 2 x, at most 31,000 in January, then every day of every month once: 2,912,047 days
    ['microsoft', 31_000 + 2_912_047_000],
    // the 16th, a Saturday, 1.25 x; then 416,009 weeks of 7 x, the last without its Saturday
    ['tiktok', 1250 + 7000 * 416_009],
  ] as const)('%s: the last day of the calendar', (platform, minor) => {
    expect(endOf(plain(platform, NOON, { endDay: '9999-12-31' }))).toBe(minor);
  });

  it('counts what is open since `from`, also before this month, and not what is settled', () => {
    // Google, 1 January at noon: 30 December is settled (700), the 31st open: 2 x 1,000 more than the 400
    // read; 1 and 2 January 2 x 1,000 each
    const input = plain(
      'google',
      '2027-01-01T12:00:00Z',
      { endDay: '2027-01-02', days: [{ day: '2026-12-31', maxMinor: 1000 }] },
      null,
      '2026-12-01',
    );
    const account = input.accounts[0] as GuardAccount;
    account.spend = [
      { itemId: 'c', day: '2026-12-30', minor: 700 },
      { itemId: 'c', day: '2026-12-31', minor: 400 },
    ];
    expect(accountCost(input, account)).toStrictEqual({
      figures: { minor: 4000, nextMinor: 30_400, untilEndMinor: 6000, spentMinor: 700 },
      missing: [],
    });
  });

  it.each(PLATFORMS)('%s: a `since` and a row far ahead, against the reference', (platform) => {
    // the months and weeks before `since` have the day rule only (4a, 5a), those after it a limit
    const input = whole(
      plain(platform, NOON, {
        endDay: '2027-10-20',
        since: { day: '2027-06-15', previousMaxMinor: 700 },
        days: [{ day: '2027-08-20', maxMinor: 1500 }],
      }),
    );
    expect(worstCase(input)).toEqual(referenceWorstCase(input));
  });

  it('throws at neither end of the calendar', () => {
    for (const platform of PLATFORMS) {
      const early = plain(platform, '1970-01-01T00:00:00Z', {}, null, '0001-01-01');
      expect(endOf(early)).toBeGreaterThan(0);
      (early.accounts[0] as GuardAccount).timeZone = 'America/New_York';
      expect(endOf(early)).toBeGreaterThan(0);
      expect(endOf(plain(platform, '9998-12-31T23:59:00Z', { endDay: null }))).toBeGreaterThan(0);
    }
  });
});

describe('why an account has no figures', () => {
  const managed = (item: Partial<GuardItem>, action?: ChangeAction) => {
    const input = plain('google', NOON, item);
    (input.accounts[0] as GuardAccount).origin = 'managed';
    return { ...input, inFlight: action ? [flying('google', action)] : [] };
  };
  const missing = (input: ReturnType<typeof plain>) =>
    accountCost(input, input.accounts[0] as GuardAccount).missing;
  const budget = { kind: 'set_budget', objectId: 'c', fromMinor: 0, toMinor: 1000 } as const;
  const start = {
    kind: 'set_status',
    objectId: 'c',
    planKey: null,
    status: 'active',
  } as const;
  const endDay = {
    kind: 'set_end_day',
    objectId: 'c',
    fromDay: null,
    toDay: '2027-02-10',
  } as const;

  it.each<[string, ReturnType<typeof plain>, string[]]>([
    ['a sound account', managed({}), []],
    ['no end day', managed({ endDay: null }), ['no_end_day']],
    [
      'no end day, one in flight (Q41.113: null is latest)',
      managed({ endDay: null }, endDay),
      ['no_end_day'],
    ],
    ['no end day, paused', managed({ endDay: null, status: 'paused' }), []],
    [
      'no end day, a start in flight',
      managed({ endDay: null, status: 'paused' }, start),
      ['no_end_day'],
    ],
    ['a costless item', managed(COSTLESS), []],
    ['a costless item, a budget in flight', managed(COSTLESS, budget), ['no_end_day']],
    ['a costless item, a budget of 0 in flight', managed(COSTLESS, { ...budget, toMinor: 0 }), []],
    [
      'a budget of 0 alone does not make an item costless',
      managed({ dailyMinor: 0, endDay: null }),
      ['no_end_day'],
    ],
    ['a budget that is not known', managed({ dailyMinor: null }), ['unknown_budget']],
    ['neither', managed({ dailyMinor: null, endDay: null }), ['unknown_budget', 'no_end_day']],
    ['broken data go first', managed({ dailyMinor: null, endDay: '2027-02-30' }), ['malformed']],
    ['a connected account needs no end day', plain('google', NOON, { endDay: null }), []],
  ])('%s', (_name, input, expected) => {
    expect(missing(input)).toStrictEqual(expected);
    expect(worstCase(whole(input)).acc === null).toBe(expected.length > 0);
  });
});

describe('malformed data give null for their account only, and never throw (Q41.116)', () => {
  const sound = plain('google', NOON, {});
  const good = { ...(sound.accounts[0] as GuardAccount), id: 'good' };
  const goodCost = { minor: 30_400, nextMinor: 30_400, untilEndMinor: 50_400 };
  const beside = (input: ReturnType<typeof plain>): SpendInput =>
    whole({ ...input, accounts: [...input.accounts, good] });
  const account = (changed: Partial<GuardAccount>) => ({
    ...sound,
    accounts: [{ ...(sound.accounts[0] as GuardAccount), ...changed }],
  });
  const item = (changed: Partial<GuardItem>) => withItem(sound, changed);
  const sent = (action: ChangeAction) => ({ ...sound, inFlight: [flying('google', action)] });
  const day = '2027-01-10';
  const objectId = 'c';
  const create = (dailyMinor: number, endDay: string) =>
    sent({
      kind: 'create_campaign',
      planKey: 'k',
      marker: 'abcdefghijkl',
      endDay,
      campaign: { dailyMinor } as Extract<ChangeAction, { kind: 'create_campaign' }>['campaign'],
    });

  /** Everything in an input that is an amount, a day or an instant. */
  const amounts: Record<string, (minor: number) => typeof sound> = {
    limitMinor: (limitMinor) => account({ limitMinor }),
    'spend.minor': (minor) => account({ spend: [{ itemId: 'c', day, minor }] }),
    'spend.minor before `from`': (minor) =>
      account({ spend: [{ itemId: 'c', day: '2026-12-01', minor }] }),
    dailyMinor: (dailyMinor) => item({ dailyMinor }),
    lifetimeLeftMinor: (lifetimeLeftMinor) => item({ lifetimeLeftMinor }),
    'days.maxMinor': (maxMinor) => item({ days: [{ day, maxMinor }] }),
    'since.previousMaxMinor': (previousMaxMinor) => item({ since: { day, previousMaxMinor } }),
    'set_budget to': (toMinor) => sent({ kind: 'set_budget', objectId, fromMinor: 1, toMinor }),
    'set_budget from': (fromMinor) => sent({ kind: 'set_budget', objectId, fromMinor, toMinor: 1 }),
    create_campaign: (minor) => create(minor, '2027-02-10'),
  };
  const days: Record<string, (day: string) => typeof sound> = {
    from: (from) => account({ from }),
    'spend.day': (d) => account({ spend: [{ itemId: 'c', day: d, minor: 1 }] }),
    endDay: (endDay) => item({ endDay }),
    'days.day': (d) => item({ days: [{ day: d, maxMinor: 1 }] }),
    'since.day': (d) => item({ since: { day: d, previousMaxMinor: 1 } }),
    'set_end_day to': (toDay) => sent({ kind: 'set_end_day', objectId, fromDay: null, toDay }),
    'set_end_day from': (fromDay) =>
      sent({ kind: 'set_end_day', objectId, fromDay, toDay: '2027-02-10' }),
    create_campaign: (endDay) => create(1, endDay),
  };
  const instants: Record<string, (at: string) => typeof sound> = {
    figuresReadAt: (figuresReadAt) => account({ figuresReadAt }),
    edits: (edit) => item({ edits: [edit] }),
  };
  const isNull = (input: typeof sound) => {
    expect(worstCase(beside(input))).toStrictEqual({ acc: null, good: goodCost });
    expect(accountCost(input, input.accounts[0] as GuardAccount).missing).toEqual(['malformed']);
  };

  it.each(Object.entries(amounts))('the amount %s', (_name, inputWith) => {
    for (const bad of [-1, 0.5, 100_000_000_001, Number.NaN, Number.POSITIVE_INFINITY]) {
      isNull(inputWith(bad));
    }
    for (const fine of [0, 100_000_000_000]) {
      expect(worstCase(beside(inputWith(fine))).acc).not.toBeNull();
    }
  });

  it('the amount spentBeforeMinor, which may be ten times higher', () => {
    for (const spentBeforeMinor of [-1, 0.5, 1_000_000_000_001, Number.NaN]) {
      isNull(account({ spentBeforeMinor }));
    }
    const most = account({ spentBeforeMinor: 1_000_000_000_000 });
    expect(worstCase(beside(most))).toStrictEqual({ acc: goodCost, good: goodCost });
  });

  it.each(Object.entries(days))('the day %s', (_name, inputWith) => {
    for (const bad of ['2027-02-29', '2027-13-01', '2027-1-1', '', '0000-01-01']) {
      isNull(inputWith(bad));
    }
  });

  it.each(Object.entries(instants))('the instant %s', (_name, inputWith) => {
    for (const bad of ['', 'now', '2027-01-16', '2027-02-30T00:00:00Z', '2027-01-16T25:00:00Z']) {
      isNull(inputWith(bad));
    }
  });

  it('two items with one id, two rows of one item and day, an unknown zone', () => {
    const [first] = (sound.accounts[0] as GuardAccount).items as [GuardItem];
    isNull(account({ items: [first, { ...first }] }));
    isNull(
      item({
        days: [
          { day, maxMinor: 1 },
          { day, maxMinor: 2 },
        ],
      }),
    );
    const many = Array.from({ length: 9 }, (_, n) => ({ ...first, id: `c${n}` }));
    expect(worstCase(beside(account({ items: many }))).acc).not.toBeNull();
    isNull(account({ items: [...many.slice(1), { ...first, id: 'c8' }] }));
    const row = { itemId: 'c', day, minor: 1 };
    isNull(account({ spend: [row, { ...row }] }));
    for (const timeZone of ['', 'Mars/Base', '+01:00']) isNull(account({ timeZone }));
  });

  it('a sum outside the safe integers', () => {
    // 100,000,000,000 on every day up to the year 2300: 99,700 days are 9.97 x 10^15
    const most = { dailyMinor: 100_000_000_000 };
    isNull(item({ ...most, endDay: '2300-01-01' }));
    expect(worstCase(beside(item({ ...most, endDay: '2100-01-01' }))).acc).not.toBeNull();
  });

  it('two accounts with one id, or a bad `now`, for every account', () => {
    const twice = beside(sound);
    twice.accounts.push({ ...good, platform: 'meta' });
    expect(worstCase(twice)).toStrictEqual({ acc: null, good: null });
    for (const now of ['', 'now', '2027-02-30T00:00:00Z', '2027-01-16T12:00:00']) {
      expect(worstCase({ ...beside(sound), now })).toStrictEqual({ acc: null, good: null });
    }
  });
});

// ---------- the total of a month and the funds (Q41.114), every amount worked out by hand from the spec ----------

const inputOf = (accounts: GuardAccount[], changed: Partial<SpendInput> = {}): SpendInput => ({
  now: NOON,
  stopped: false,
  total: { limitMinor: null, currency: 'USD', rates: {} },
  funds: { receivedMinor: 100_000, currency: 'USD' },
  accounts,
  inFlight: [],
  ...changed,
});
/** An account in which nothing runs: it costs this month what was read on the 10th. */
const spent = (id: string, currency: string, minor: number): GuardAccount => ({
  ...(plain('google', NOON, {}).accounts[0] as GuardAccount),
  id,
  currency,
  items: [],
  spend: [{ itemId: 'gone', day: '2027-01-10', minor }],
});

it.each([1, 8, 9, 20])('the figures of %i listed items count once', (length) => {
  const [paused] = plain('google', NOON, { status: 'paused' }).accounts as [GuardAccount];
  const ids = Array.from({ length }, (_, n) => `c${n}`);
  const listed: GuardAccount = {
    ...paused,
    items: ids.map((id) => ({ ...(paused.items[0] as GuardItem), id })),
    // and one that is not listed
    spend: [...ids, 'gone'].map((itemId) => ({ itemId, day: '2027-01-10', minor: 100 })),
  };
  expect(worstCase(inputOf([listed]))).toMatchObject({ acc: { minor: 100 * length + 100 } });
});

describe('the funds needed', () => {
  // Google, 1,000 a day up to 20 January. Before 30 December 5,000; 30 and 31 December 50 a day and 1 to
  // 14 January 100 a day, all settled: 100 + 1,400. Open: 300 read on the 15th, and 16 to 20 January
  // 5 x 2,000 = 10,000, which is the higher. 16,500.
  const running: GuardAccount = {
    ...(plain('google', NOON, { endDay: '2027-01-20' }).accounts[0] as GuardAccount),
    id: 'running',
    origin: 'managed',
    from: '2026-12-30',
    spentBeforeMinor: 5000,
    spend: [
      ...rowsOf('2026-12-30', '2026-12-31', 50),
      ...rowsOf('2027-01-01', '2027-01-14', 100),
      { day: '2027-01-15', maxMinor: 300 },
    ].map(({ day, maxMinor }) => ({ itemId: 'c', day, minor: maxMinor })),
  };
  // Meta, closed: 7,000 before this month, 500 settled, and 200 read on the 15th, which is still open
  // (48 hours). 7,700.
  const closed: GuardAccount = {
    ...spent('closed', 'USD', 500),
    platform: 'meta',
    origin: 'managed',
    spentBeforeMinor: 7000,
    spend: [
      { itemId: 'x', day: '2027-01-10', minor: 500 },
      { itemId: 'y', day: '2027-01-15', minor: 200 },
    ],
  };
  const connected: GuardAccount = {
    ...spent('connected', 'EUR', 9000),
    spentBeforeMinor: 1_000_000,
  };
  const needOf = (input: SpendInput) => fundsNeeded(input, accountCosts(input));

  it('count what was spent before `from`, what is settled since, and what can still be spent', () => {
    expect(needOf(inputOf([running]))).toBe(16_500);
    const costs = accountCosts(inputOf([running]));
    expect(costs.get('running')?.figures).toStrictEqual({
      minor: 11_400,
      nextMinor: 30_400,
      untilEndMinor: 10_000,
      spentMinor: 6500,
    });
  });

  it('count a closed account with spending', () => {
    expect(needOf(inputOf([closed]))).toBe(7700);
    expect(needOf(inputOf([{ ...closed, spend: [] }]))).toBe(7000);
  });

  it('are the sum of all managed accounts, whatever a connected one spends', () => {
    expect(needOf(inputOf([running, closed]))).toBe(24_200);
    expect(needOf(inputOf([connected, closed, running]))).toBe(24_200);
    const broken = { ...connected, timeZone: 'nowhere' };
    expect(needOf(inputOf([running, closed, broken]))).toBe(24_200);
  });

  it('are none without a managed account, with and without funds', () => {
    expect(needOf(inputOf([connected]))).toBe('none');
    expect(needOf(inputOf([connected], { funds: null }))).toBe('none');
    expect(needOf(inputOf([]))).toBe('none');
  });

  it('are unknown when the sum is outside the safe integers, though no account is by itself', () => {
    // Microsoft, 10^11 a day up to 31 December 2099: 16 January 2 x, at most the 31 days of January, and
    // from February 2027 to the end 26,632 days: 26,663 x 10^11 = 2.6663 x 10^15 an account. Three are
    // 7.9989 x 10^15, four 1.06652 x 10^16, and 2^53 - 1 is 9.007 x 10^15.
    const large = (id: string): GuardAccount => ({
      ...(plain('microsoft', NOON, { dailyMinor: 100_000_000_000, endDay: '2099-12-31' })
        .accounts[0] as GuardAccount),
      id,
      origin: 'managed',
    });
    expect(needOf(inputOf(['a', 'b', 'c'].map(large)))).toBe(7_998_900_000_000_000);
    expect(needOf(inputOf(['a', 'b', 'c', 'd'].map(large)))).toBe('unknown');
  });

  it.each<[string, SpendInput]>([
    ['there are no funds', inputOf([running], { funds: null })],
    ['the account has another currency', inputOf([running, { ...closed, currency: 'EUR' }])],
    [
      'the funds have another currency, a rate or not',
      inputOf([running], {
        funds: { receivedMinor: 100_000, currency: 'EUR' },
        total: { limitMinor: null, currency: 'EUR', rates: { USD: '0.92' } },
      }),
    ],
    ['one account is malformed', inputOf([running, { ...closed, spentBeforeMinor: -1 }])],
    [
      'an item has no end day',
      inputOf([
        closed,
        { ...running, items: running.items.map((item) => ({ ...item, endDay: null })) },
      ]),
    ],
  ])('are unknown when %s', (_name, input) => {
    expect(needOf(input)).toBe('unknown');
  });
});

describe('the total of a month', () => {
  const rates = { JPY: '0.0066503', KWD: '3.256', EUR: '1.000000000001', GBP: '0.4' };
  const total = { limitMinor: null, currency: 'USD', rates };
  const totalOf = (accounts: GuardAccount[], month: 'minor' | 'nextMinor' = 'minor') => {
    const input = inputOf(accounts, { total });
    return monthTotal(input, accountCosts(input), month);
  };
  const known = (minor: number) => ({ minor, noRate: [], isTooLarge: false });

  it.each([
    // 0 digits: 151 yen x 0.0066503 = 1.0041953 dollars
    ['JPY', 151, 101],
    // 3 digits: 0.308 dinar x 3.256 = 1.002848 dollars
    ['KWD', 308, 101],
    // 2 digits and a rate of 12: 1.00 euro x 1.000000000001 is more than 1.00 dollar
    ['EUR', 100, 101],
    ['USD', 50, 50],
  ])('%s %i is %i', (currency, minor, expected) => {
    expect(totalOf([spent('a', currency, minor)])).toStrictEqual(known(expected));
  });

  it('adds the converted amounts', () => {
    const all = [
      spent('d', 'JPY', 151),
      spent('c', 'KWD', 308),
      spent('b', 'EUR', 100),
      spent('a', 'USD', 50),
    ];
    expect(totalOf(all)).toStrictEqual(known(353));
    expect(totalOf([...all].reverse())).toStrictEqual(known(353));
  });

  it('rounds each account up, not the sum', () => {
    // 0.01 pound x 0.4 = 0.4 cents, three times: 3 cents; the sum rounded once would be 2
    const all = ['a', 'b', 'c'].map((id) => spent(id, 'GBP', 1));
    expect(totalOf(all)).toStrictEqual(known(3));
  });

  it('names the accounts without a rate, in order, but none that costs nothing', () => {
    const all = [spent('z', 'CHF', 1), spent('b', 'USD', 5), spent('a', 'SEK', 1)];
    expect(totalOf(all)).toStrictEqual({ minor: null, noRate: ['a', 'z'], isTooLarge: false });
    expect(totalOf(all, 'nextMinor')).toStrictEqual(known(0));
    expect(totalOf([spent('a', 'CHF', 0)])).toStrictEqual(known(0));
  });

  it('is not known when an account has no figures; a missing rate is named all the same', () => {
    const broken = { ...spent('b', 'USD', 5), timeZone: 'nowhere' };
    const unknown = { minor: null, noRate: [], isTooLarge: false };
    expect(totalOf([spent('a', 'USD', 5), broken])).toStrictEqual(unknown);
    expect(totalOf([spent('a', 'CHF', 5), broken])).toStrictEqual({ ...unknown, noRate: ['a'] });
  });

  it('says when an amount or the sum is outside the safe integers', () => {
    const tooLarge = { minor: null, noRate: [], isTooLarge: true };
    const at = (rate: string, minor: number, ids: string[]) => {
      const input = inputOf(
        ids.map((id) => spent(id, 'EUR', minor)),
        { total: { ...total, rates: { EUR: rate } } },
      );
      return monthTotal(input, accountCosts(input), 'minor');
    };
    // 10^11 x 10^5 = 10^16 is over 2^53 - 1; 6 x 10^15 is not, but twice as much is
    expect(at('100000', 100_000_000_000, ['a'])).toStrictEqual(tooLarge);
    expect(at('60000', 100_000_000_000, ['a'])).toStrictEqual(known(6_000_000_000_000_000));
    expect(at('60000', 100_000_000_000, ['a', 'b'])).toStrictEqual(tooLarge);
  });

  it('needs no rate for its own currency and takes no invalid one', () => {
    const input = inputOf([], { total: { ...total, rates: { EUR: '0', CHF: '-1', JPY: 'x' } } });
    expect(hasRate(input, 'USD')).toBe(true);
    expect(inTotalCurrency(input, { currency: 'USD' }, 7)).toBe(7);
    for (const currency of ['EUR', 'CHF', 'JPY', 'SEK', 'constructor', '']) {
      expect(hasRate(input, currency)).toBe(false);
      expect(inTotalCurrency(input, { currency }, 7)).toBeNull();
      expect(inTotalCurrency(input, { currency }, 0)).toBe(0);
    }
    expect(hasRate(inputOf([], { total }), 'EUR')).toBe(true);
  });
});

it('worstCase holds its three figures only, in order of id whatever the order given', () => {
  const accounts = ['c', 'a', 'b'].map((id) => spent(id, 'USD', 7));
  const got = worstCase(inputOf(accounts));
  const cost = { minor: 7, nextMinor: 0, untilEndMinor: 0 };
  expect(Object.entries(got)).toStrictEqual([
    ['a', cost],
    ['b', cost],
    ['c', cost],
  ]);
});

// ---------- the reference itself ----------

describe('the reference', () => {
  runMonths(referenceWorstCase);
  runWorstCase(referenceWorstCase);
  runItemAfter(referenceItemAfter);
});

describe('the cases themselves', () => {
  it('have names of their own', () => {
    for (const cases of [spendCases, itemCases]) {
      expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
    }
  });

  it('are kept from the runner of the two months only when an end day is missing', () => {
    const left = spendCases.filter((c) => c.tags.includes(NEEDS_END_RANGE));
    expect(left.length).toBeGreaterThan(0);
    for (const { input, expected } of left) {
      expect(Object.values(expected)).toContain(null);
      expect(input.accounts.some((a) => a.items.some((i) => i.endDay === null))).toBe(true);
    }
  });
});
