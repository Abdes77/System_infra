// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import {
  COUNTRY_IS_SERVED,
  type MetaCountrySpend,
  markKnown,
  readSpendByCountry,
  splitByCountry,
} from '../src/by-country.ts';
import type { WireContext } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { seeded } from './broken.ts';
import { defaultContext as ctx } from './conformance/context.ts';

const DAY = '2026-12-01';
const input = (more: object = {}) => ({ from: DAY, to: '2026-12-07', cursor: null, ...more });
const row = (more: object = {}) => ({
  account_id: '1001',
  country: 'US',
  date_start: DAY,
  date_stop: DAY,
  spend: '12.34',
  ...more,
});
const parse = (rows: unknown[], context: WireContext = ctx) =>
  readSpendByCountry.parse(context, input(), respond({ data: rows }));
const items = (rows: unknown[]) => goodOf(parse(rows)).items;

const spent = (
  country: string | null,
  spendMinor: number,
  known = country !== null,
  day = DAY,
): MetaCountrySpend => ({ country, day, spendMinor, known });
const figure = (spendMinor: number, day = DAY) => ({ day, spendMinor });
const oneDay = (rows: MetaCountrySpend[], account: number) => {
  const [day, ...others] = splitByCountry(rows, [figure(account)]);
  expect(others).toEqual([]);
  if (!day) throw new Error('no day');
  return day;
};

describe('the request', () => {
  it('by-country: asks for the account by day and country, and for nothing else', () => {
    const request = readSpendByCountry.build(ctx, input());
    expect(new URL(request.url).pathname).toBe('/v27.0/act_1001/insights');
    const { appsecret_proof, time_range, ...query } = queryOf(request.url);
    expect(JSON.parse(time_range ?? '')).toEqual({ since: DAY, until: '2026-12-07' });
    expect(query).toEqual({
      level: 'account',
      time_increment: '1',
      breakdowns: 'country',
      fields: 'account_id,spend',
      limit: '250',
    });
    expect(accountOf(request)).toBe('1001');
  });

  it('by-country: the cursor goes as after; an empty one throws', () => {
    expect(queryOf(readSpendByCountry.build(ctx, input({ cursor: 'Qg' })).url).after).toBe('Qg');
    expect(() => readSpendByCountry.build(ctx, input({ cursor: '' }))).toThrow(TypeError);
    const body = { data: [row()], paging: { cursors: { after: 'Qg' }, next: 'x' } };
    const answer = readSpendByCountry.parse(ctx, input(), respond(body));
    expect(goodOf(answer).nextCursor).toBe('Qg');
    const again = readSpendByCountry.parse(ctx, input({ cursor: 'Qg' }), respond(body));
    expect(errorOf(again)).toMatchObject(unreadable);
  });

  it('by-country: days that are none or in the wrong order throw', () => {
    for (const days of [{ from: '2026-12-08' }, { from: '2026-02-30' }, { to: 'today' }]) {
      expect(() => readSpendByCountry.build(ctx, input(days))).toThrow(TypeError);
    }
  });

  it('by-country: a wrong pair and an unknown currency are never an amount', () => {
    for (const odd of [
      { ...ctx, currencyDigits: 0 },
      { ...ctx, currency: 'QQQ' },
    ]) {
      expect(() => readSpendByCountry.build(odd, input())).toThrow(TypeError);
      for (const rows of [[row()], []]) {
        expect(errorOf(parse(rows, odd))).toMatchObject({ class: 'invalid', code: 'bad_currency' });
      }
    }
  });
});

describe('the rows', () => {
  it('by-country: spending is rounded up, in JPY to a whole yen', () => {
    expect(items([row({ spend: '0.001' })])[0]?.spendMinor).toBe(1);
    const jpy = { ...ctx, currency: 'JPY', currencyDigits: 0 };
    expect(goodOf(parse([row({ spend: '1500.2' })], jpy)).items[0]?.spendMinor).toBe(1501);
  });

  it.each([
    ['another account', { account_id: '1002' }],
    ['no account', { account_id: undefined }],
    ['spending that cannot be read', { spend: '1,5' }],
    ['no spending', { spend: undefined }],
    ['more than one day', { date_stop: '2026-12-02' }],
    ['no day', { date_start: undefined }],
  ])('by-country: a row with %s beside good rows makes the whole answer an error', (_w, bad) => {
    const rows = [row(), row({ country: 'AT', ...bad }), row({ country: 'DE' })];
    expect(errorOf(parse(rows))).toMatchObject(unreadable);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', ''],
    ['small', 'us'],
    ['long', 'USA'],
    ['unknown', 'unknown'],
    ['a number', 7],
    ['a list', ['US']],
  ])('by-country: a country that is %s is null, and its money counts', (_what, country) => {
    const read = items([row({ country }), row({ country })]);
    expect(read).toEqual([spent(null, 1234, false), spent(null, 1234, false)]);
  });

  it('by-country: a country twice on one day is an error, on two days it is not', () => {
    for (const country of ['US', 'ZZ']) {
      const twice = [row({ country }), row({ country })];
      expect(errorOf(parse(twice))).toMatchObject(unreadable);
    }
    const next = { date_start: '2026-12-02', date_stop: '2026-12-02' };
    expect(items([row(), row(next)])).toHaveLength(2);
  });

  it('by-country: 5,000 broken answers never make parse throw', () => {
    const body = {
      data: [row(), row({ country: 'AT' })],
      paging: { cursors: { after: 'Qg' }, next: 'x' },
    };
    expectSturdy(readSpendByCountry, input(), [body]);
  });
});

describe('known', () => {
  const codes = ['US', 'AT', 'UK', 'EU', 'AN', 'XK', 'ZZ'];
  const rows = [...codes.map((country) => row({ country })), row({ country: undefined })];
  const account = figure(8 * 1234);

  it('by-country: with the constant as it is, every row is unknown and all is unassigned', () => {
    expect(COUNTRY_IS_SERVED).toBe(false);
    const read = items(rows);
    expect(read.map((one) => one.known)).toEqual(rows.map(() => false));
    expect(splitByCountry(read, [account])).toEqual([
      { day: DAY, countries: [], unassignedMinor: 8 * 1234, differs: false },
    ]);
  });

  it('by-country: told true, only codes of ISO 3166-1 are known', () => {
    const marked = markKnown(items(rows), true);
    expect(marked.filter((one) => one.known).map((one) => one.country)).toEqual(['US', 'AT']);
    expect(splitByCountry(marked, [account])).toEqual([
      {
        day: DAY,
        countries: [
          { country: 'AT', spendMinor: 1234 },
          { country: 'US', spendMinor: 1234 },
        ],
        unassignedMinor: 6 * 1234,
        differs: false,
      },
    ]);
  });
});

describe('splitByCountry', () => {
  it('by-country: what the account has more than the rows is unassigned', () => {
    const day = oneDay([spent('US', 100), spent('ZZ', 20, false), spent(null, 5)], 200);
    expect(day).toEqual({
      day: DAY,
      countries: [{ country: 'US', spendMinor: 100 }],
      unassignedMinor: 100,
      differs: false,
    });
  });

  it.each([
    ['below', 99, false],
    ['at', 100, false],
    ['at', 97, false],
    ['above', 96, true],
  ])('by-country: a surplus %s the rounding, figure %i', (_where, account, differs) => {
    const rows = [spent('US', 60), spent('AT', 30), spent(null, 10)];
    expect(oneDay(rows, account)).toEqual({
      day: DAY,
      countries: [
        { country: 'AT', spendMinor: 30 },
        { country: 'US', spendMinor: 60 },
      ],
      unassignedMinor: 10,
      differs,
    });
  });

  it('by-country: every day of either list, in order; a day without a figure counts as 0', () => {
    const rows = [spent('US', 5, true, '2026-12-03'), spent(null, 1, false, '2026-12-01')];
    const account = [figure(7, '2026-12-02'), figure(0, '2026-12-04')];
    expect(splitByCountry(rows, account)).toEqual([
      { day: '2026-12-01', countries: [], unassignedMinor: 1, differs: false },
      { day: '2026-12-02', countries: [], unassignedMinor: 7, differs: false },
      {
        day: '2026-12-03',
        countries: [{ country: 'US', spendMinor: 5 }],
        unassignedMinor: 0,
        differs: true,
      },
      { day: '2026-12-04', countries: [], unassignedMinor: 0, differs: false },
    ]);
  });

  it('by-country: what stands twice and what is no amount throws', () => {
    for (const known of [true, false]) {
      const twice = [spent('US', 1, known), spent('US', 1, known)];
      expect(() => splitByCountry(twice, [])).toThrow(TypeError);
    }
    expect(() => splitByCountry([], [figure(1), figure(1)])).toThrow(TypeError);
    for (const bad of [-1, 0.5, Number.NaN, 2 ** 53, '1' as unknown as number]) {
      expect(() => splitByCountry([spent('US', bad)], [])).toThrow(TypeError);
      expect(() => splitByCountry([], [figure(bad)])).toThrow(TypeError);
    }
    const huge = [spent('US', Number.MAX_SAFE_INTEGER), spent('AT', 1)];
    expect(() => splitByCountry(huge, [])).toThrow(TypeError);
  });

  it('by-country: in 1,000 accounts no spending of a day vanishes', () => {
    const pick = seeded(11);
    const codes = ['US', 'AT', 'FR', 'UK', 'ZZ', null];
    for (let n = 0; n < 1_000; n += 1) {
      const days = [DAY, '2026-12-02', '2026-12-03'];
      const rows = days.flatMap((day) =>
        codes
          .filter(() => pick(2) === 0)
          .map((country) => spent(country, pick(1_000), country !== null && pick(3) > 0, day)),
      );
      const account = days.filter(() => pick(4) > 0).map((day) => figure(pick(5_000), day));
      for (const { day, countries, unassignedMinor } of splitByCountry(rows, account)) {
        const known = countries.reduce((sum, one) => sum + one.spendMinor, 0);
        const all = rows.filter((one) => one.day === day).reduce((s, o) => s + o.spendMinor, 0);
        const want = account.find((one) => one.day === day)?.spendMinor ?? 0;
        expect(unassignedMinor).toBeGreaterThanOrEqual(0);
        expect(known + unassignedMinor).toBe(Math.max(all, want));
      }
    }
  });
});
