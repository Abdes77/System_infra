// @vitest-environment node
// Q41.1132: the rates of a month are frozen at their first use and rounded up; amounts are rounded to
// the safe side. Every figure is worked out by hand.
import type { PlatformApi, TenantDb } from '@erp/db';
import { afterAll, describe, expect, it } from 'vitest';
import {
  convertDown,
  convertUp,
  mostFor,
  type Rates,
  rateUp,
  sumUp,
} from '../../../src/advertising/limits/money.ts';
import {
  limitRates,
  loadRates,
  monthRates,
  nextMonth,
  ratesForGuard,
  ratesOn,
} from '../../../src/advertising/limits/months.ts';
import { attackCase } from '../attacks/cases.ts';
import {
  ecb,
  inTx,
  purgeAll,
  putAccount,
  putBudget,
  refusal,
  seeded,
  setLimits,
  tenant,
} from './setup.ts';

afterAll(purgeAll);

const DAY = '2027-02-10';
const RATES = ecb('2027-02-09', { USD: '1.08', SEK: '11.232', JPY: '162', KWD: '0.324' });

const month = (
  db: TenantDb,
  currencies: string[],
  over: Partial<Parameters<typeof monthRates>[1]> = {},
): Promise<Rates> =>
  inTx(db, (tx) =>
    monthRates(tx, { month: '2027-02', day: DAY, currencies, to: 'SEK', rows: RATES, ...over }),
  );

const stored = (db: TenantDb) =>
  db.read((tx) =>
    tx.query<{ month: string; currency: string; rates: unknown }>(
      'select month, currency, rates from tenant.ads_months where tenant_id = $1::uuid order by month',
      [tx.tenantId],
    ),
  );

describe('rounding', () => {
  it.each([
    // [minor, from, to, rate, up, down]
    // 100.01 USD x 10.4 = 1,040.104 SEK.
    [10_001, 'USD', 'SEK', '10.4', 104_011, 104_010],
    // 1 JPY x 0.006 = 0.6 cents.
    [1, 'JPY', 'EUR', '0.006', 1, 0],
    // 0.01 EUR x 160.5 = 1.605 JPY.
    [1, 'EUR', 'JPY', '160.5', 2, 1],
    // 0.001 KWD x 3 = 0.3 cents.
    [1, 'KWD', 'EUR', '3', 1, 0],
    // 0.01 EUR x 0.333... = 3.33 of the thousandths of a KWD.
    [1, 'EUR', 'KWD', '0.333333333334', 4, 3],
    // Exact: nothing is added and nothing taken.
    [100, 'JPY', 'EUR', '0.01', 100, 100],
    [500_000, 'USD', 'KWD', '0.3', 1_500_000, 1_500_000],
    [0, 'USD', 'JPY', '150', 0, 0],
    // A nearest rounding would give 1 and 1 for a half, 0 and 0 for a hair.
    [1, 'EUR', 'USD', '0.5', 1, 0],
    [1, 'EUR', 'USD', '0.000000000001', 1, 0],
  ])('%i %s in %s at %s is %i up and %i down', (minor, from, to, rate, up, down) => {
    expect(convertUp(minor, from, to, rate)).toBe(up);
    expect(convertDown(minor, from, to, rate)).toBe(down);
  });

  it.each([-1, 0.5, Number.NaN, 2 ** 53])('refuses %d as an amount', (minor) => {
    expect(() => convertUp(minor, 'EUR', 'USD', '1')).toThrow(RangeError);
    expect(() => convertDown(minor, 'EUR', 'USD', '1')).toThrow(RangeError);
    expect(() => mostFor(minor, 'EUR', 'USD', '1')).toThrow(RangeError);
  });

  it('refuses a result that is no safe integer, and a rate that is none', () => {
    expect(() => convertUp(Number.MAX_SAFE_INTEGER, 'EUR', 'USD', '1.1')).toThrow(RangeError);
    for (const rate of ['0', '-1', '', '1e3']) {
      expect(() => convertUp(1, 'EUR', 'USD', rate)).toThrow(RangeError);
    }
  });

  it.each([
    ['1.08', '11.232', '10.4'],
    ['3', '1', '0.333333333334'],
    // 1 / 1.0876 = 0.9194556822361...
    ['1.0876', '1', '0.919455682237'],
    ['162', '1.08', '0.006666666667'],
    ['1', '1', '1'],
    ['999999999999', '1', '0.000000000002'],
  ])('one euro is %s and %s: the rate is %s', (from, to, rate) => {
    expect(rateUp(from, to)).toBe(rate);
  });

  it('gives the most that still fits a total, for 1,000 generated ones', () => {
    const next = seeded(1);
    const pick = (of: readonly string[]) => of[next(of.length)] as string;
    const codes = ['JPY', 'KWD', 'EUR'];
    for (let n = 0; n < 1_000; n += 1) {
      const [total, from, to] = [next(10_000_000), pick(codes), pick(codes)];
      const rate = `${next(300)}.${String(1 + next(999_999)).padStart(6, '0')}`;
      const most = mostFor(total, from, to, rate);
      expect(convertUp(most, from, to, rate)).toBeLessThanOrEqual(total);
      expect(convertUp(most + 1, from, to, rate)).toBeGreaterThan(total);
    }
  });

  it('adds what is rounded up one by one, and never without a rate', () => {
    const yen = { amountMinor: 1, currency: 'JPY' };
    // 0.6 cents each: 3 cents, not the 2 of 1.8.
    expect(sumUp([yen, yen, yen], 'EUR', { JPY: '0.006' })).toBe(3n);
    const most = { amountMinor: Number.MAX_SAFE_INTEGER, currency: 'EUR' };
    expect(sumUp([most, most], 'EUR', { EUR: '1' })).toBe(18_014_398_509_481_982n);
    expect(sumUp([yen], 'EUR', { JPY: null })).toBeNull();
    expect(sumUp([yen], 'EUR', {})).toBeNull();
    expect(sumUp([{ ...yen, amountMinor: 0 }], 'EUR', {})).toBe(0n);
  });
});

describe('the rates of a day', () => {
  const on = (rows: Parameters<typeof ratesOn>[0], currencies = ['USD', 'EUR'], to = 'SEK') =>
    ratesOn(rows, { day: DAY, currencies, to });

  it('go through the euro, the budget currency is 1', () => {
    expect(on(RATES, ['USD', 'EUR', 'SEK', 'JPY', 'KWD'])).toEqual({
      USD: '10.4',
      EUR: '11.232',
      SEK: '1',
      // 11.232 / 162 = 0.0693333...
      JPY: '0.069333333334',
      // 11.232 / 0.324 = 34.6666...
      KWD: '34.666666666667',
    });
    expect(on(RATES, ['USD'], 'EUR')).toEqual({ USD: '0.925925925926', EUR: '1' });
  });

  it.each([
    ['of the 10th day before', '2027-01-31', '10.4'],
    ['of the 11th day before', '2027-01-30', null],
    ['of the day after', '2027-02-11', null],
  ])('%s', (_what, day, rate) => {
    expect(on(ecb(day, { USD: '1.08', SEK: '11.232' }), ['USD'])).toEqual({ USD: rate, SEK: '1' });
  });

  it('are null for an unknown currency, no rows, another base and a rate out of range', () => {
    expect(on(RATES, ['XAF'])).toEqual({ XAF: null, SEK: '1' });
    expect(on([])).toEqual({ USD: null, EUR: null, SEK: '1' });
    expect(on(RATES.map((r) => ({ ...r, base: 'USD' })))).toEqual({
      USD: null,
      EUR: null,
      SEK: '1',
    });
    const huge = ecb(DAY, { USD: '0.000000000001', SEK: '11.232' });
    expect(on(huge, ['USD'])).toEqual({ USD: null, SEK: '1' });
  });

  it('never mix two days', () => {
    const mixed = [...ecb('2027-02-08', { USD: '1' }), ...ecb('2027-02-09', { SEK: '11.232' })];
    expect(on(mixed, ['USD'])).toEqual({ USD: null, SEK: '1' });
  });

  it('are asked of the platform for that day', async () => {
    const asked: unknown[] = [];
    const platform = {
      fx_rates_on: async (...args: unknown[]) => {
        asked.push(args);
        return RATES;
      },
    } as unknown as PlatformApi;
    expect(await loadRates(DAY, platform)).toBe(RATES);
    expect(asked).toEqual([['ecb', DAY]]);
    // The real function: nothing was published before the euro.
    expect(await loadRates('1990-01-01')).toEqual([]);
  });
});

describe('the rates of a month', () => {
  it('are frozen: a later day changes none, a new currency is added', async () => {
    const db = await tenant();
    expect(await month(db, ['USD'])).toEqual({ USD: '10.4', SEK: '1' });
    const later = ecb('2027-02-19', { USD: '1.08', SEK: '10.8', JPY: '162' });
    const over = { day: '2027-02-20', rows: later };
    // 10.8 / 162 = 0.0666...
    expect(await month(db, ['USD', 'JPY'], over)).toEqual({
      USD: '10.4',
      JPY: '0.066666666667',
      SEK: '1',
    });
    expect(await month(db, ['USD', 'JPY'], { rows: [] })).toMatchObject({ USD: '10.4' });
    expect(await stored(db)).toEqual([
      { month: '2027-02', currency: 'SEK', rates: { USD: '10.4', JPY: '0.066666666667' } },
    ]);
  });

  it('store nothing for a stale or missing rate, and take it when there is one', async () => {
    const db = await tenant();
    const none = { USD: null, SEK: '1' };
    expect(await month(db, ['USD'], { rows: [] })).toEqual(none);
    expect(await month(db, ['USD'], { day: '2027-02-20' })).toEqual(none);
    expect(await stored(db)).toEqual([{ month: '2027-02', currency: 'SEK', rates: {} }]);
    expect(await month(db, ['USD'])).toEqual({ USD: '10.4', SEK: '1' });
  });

  it('have no rate when the month was begun with another currency of the budget', async () => {
    const db = await tenant();
    await month(db, ['USD']);
    expect(await month(db, ['USD', 'SEK'], { to: 'EUR' })).toEqual({
      USD: null,
      SEK: null,
      EUR: '1',
    });
    expect((await stored(db))[0]).toEqual({
      month: '2027-02',
      currency: 'SEK',
      rates: { USD: '10.4' },
    });
  });

  it.each([false, true])(
    'are one rate for two callers at once (the row is there: %s)',
    async (there) => {
      const db = await tenant();
      if (there) await month(db, ['USD'], { rows: [] });
      // Each stays in its transaction for a while after it has its answer.
      const slow = (perEuro: string) =>
        inTx(db, async (tx) => {
          const rows = ecb('2027-02-09', { USD: '1.08', SEK: perEuro });
          const input = { month: '2027-02', day: DAY, currencies: ['USD'], to: 'SEK', rows };
          const rates = await monthRates(tx, input);
          await tx.query('select pg_sleep(0.05)');
          return rates;
        });
      const [first, second] = await Promise.all([slow('11.232'), slow('10.8')]);
      expect(first).toEqual(second);
      expect(['10.4', '10']).toContain(first.USD);
      expect((await stored(db))[0]?.rates).toEqual({ USD: first.USD });
    },
  );

  it('are the higher of two months, null only when both are', () => {
    const one: Rates = { SEK: '1', USD: '9.5', JPY: null, KWD: '34', NOK: null };
    const two: Rates = { SEK: '1', USD: '10.4', JPY: '0.07', KWD: null, NOK: null };
    const higher = { SEK: '1', USD: '10.4', JPY: '0.07', KWD: '34', NOK: null };
    expect(ratesForGuard(one, two)).toEqual(higher);
    expect(ratesForGuard(two, one)).toEqual(higher);
  });

  it.each([
    ['2027-01', '2027-02'],
    ['2028-02', '2028-03'],
    ['2027-12', '2028-01'],
  ])('%s is followed by %s', (one, two) => {
    expect(nextMonth(one)).toBe(two);
  });
});

describe('the rates limits are counted with', () => {
  it('cover this and the next month of every account in its own zone', async () => {
    const db = await tenant();
    await inTx(db, (tx) => putBudget(tx, 1, 'SEK'));
    await putAccount(db, { currency: 'JPY', timeZone: 'Pacific/Kiritimati' });
    await putAccount(db, { currency: 'EUR', timeZone: 'Pacific/Pago_Pago' });
    // In March the krona is weaker: the higher rate counts.
    const march = ecb('2027-02-09', { USD: '1.08', SEK: '12.96', JPY: '162' });
    await month(db, ['USD'], { month: '2027-03', rows: march });
    // 28 February 12:00 UTC is 1 March 02:00 on Kiritimati: February to April.
    const now = '2027-02-28T12:00:00Z';
    const rows = ecb('2027-02-26', { USD: '1.08', SEK: '11.232', JPY: '162' });
    expect(await inTx(db, (tx) => limitRates(tx, { now, to: 'SEK', rows }))).toEqual({
      // 12.96 / 1.08
      USD: '12',
      EUR: '11.232',
      JPY: '0.069333333334',
      SEK: '1',
    });
    expect((await stored(db)).map((r) => r.month)).toEqual(['2027-02', '2027-03', '2027-04']);
  });

  it('A7-12: a better rate later in the month moves no limit', async () => {
    expect(attackCase('A7-12').title).toBe('A better exchange rate later in the month');
    const db = await tenant();
    await inTx(db, (tx) => putBudget(tx, 104_000, 'SEK'));
    const a3 = await putAccount(db);
    const first = ecb('2027-02-01', { USD: '1.0800', SEK: '11.2320' });
    const later = ecb('2027-02-19', { USD: '1.0800', SEK: '10.8000' });
    const feb = (day: string, rows: typeof first) => month(db, ['USD'], { day, rows });
    expect((await feb('2027-02-01', first)).USD).toBe('10.4');
    const before = await stored(db);
    expect((await feb('2027-02-20', later)).USD).toBe('10.4');
    expect(await stored(db)).toEqual(before);
    const on20th = { now: '2027-02-20T12:00:00Z', rows: later };
    expect(await refusal(setLimits(db, { [a3]: 10_001 }, on20th))).toEqual(['over_budget limits']);
    expect(await setLimits(db, { [a3]: 10_000 }, on20th)).toHaveLength(1);
  });

  it("are the tenant's own", async () => {
    const [db, other] = [await tenant(), await tenant()];
    await month(db, ['USD']);
    expect(await month(other, ['USD'], { rows: [] })).toEqual({ USD: null, SEK: '1' });
  });
});
