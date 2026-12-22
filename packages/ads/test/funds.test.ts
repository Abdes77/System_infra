// @vitest-environment node
// The total of a month in one currency and the funds the managed accounts need (Q41.114). Every expected
// amount is worked out by hand from the text of the spec.
import { describe, expect, it } from 'vitest';
import {
  accountCosts,
  fundsNeeded,
  hasRate,
  inTotalCurrency,
  monthTotal,
  worstCase,
} from '../src/funds.ts';
import type { GuardAccount, GuardInput } from '../src/guard.ts';
import { plain, rowsOf } from './spend-items.ts';

type Input = Omit<GuardInput, 'changes' | 'approved'>;
const NOW = '2027-01-16T12:00:00Z';

const inputOf = (accounts: GuardAccount[], changed: Partial<Input> = {}): Input => ({
  now: NOW,
  stopped: false,
  total: { limitMinor: null, currency: 'USD', rates: {} },
  funds: { receivedMinor: 100_000, currency: 'USD' },
  accounts,
  inFlight: [],
  ...changed,
});
/** An account in which nothing runs: it costs this month what was read on the 10th. */
const spent = (id: string, currency: string, minor: number): GuardAccount => ({
  ...(plain('google', NOW, {}).accounts[0] as GuardAccount),
  id,
  currency,
  items: [],
  spend: [{ itemId: 'gone', day: '2027-01-10', minor }],
});

describe('the funds needed', () => {
  // Google, 1,000 a day up to 20 January. Before 30 December 5,000; 30 and 31 December 50 a day and 1 to
  // 14 January 100 a day, all settled: 100 + 1,400. Open: 300 read on the 15th, and 16 to 20 January
  // 5 x 2,000 = 10,000, which is the higher. 16,500.
  const running: GuardAccount = {
    ...(plain('google', NOW, { endDay: '2027-01-20' }).accounts[0] as GuardAccount),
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
  const needOf = (input: Input) => fundsNeeded(input, accountCosts(input));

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
      ...(plain('microsoft', NOW, { dailyMinor: 100_000_000_000, endDay: '2099-12-31' })
        .accounts[0] as GuardAccount),
      id,
      origin: 'managed',
    });
    expect(needOf(inputOf(['a', 'b', 'c'].map(large)))).toBe(7_998_900_000_000_000);
    expect(needOf(inputOf(['a', 'b', 'c', 'd'].map(large)))).toBe('unknown');
  });

  it.each<[string, Input]>([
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
