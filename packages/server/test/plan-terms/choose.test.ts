// The choice among the price lines of a plan, and of an offer's own price (TWS15S01), as a table: the
// answers of `plan_prices_in_use` and `offer_price` are written out, so every state is one line to read.
// That the database gives these answers is proven in test/billing/prices.test.ts.
import type { PlanPrice } from '@erp/db';
import { describe, expect, it, vi } from 'vitest';
import {
  choiceAmong,
  choiceOf,
  lineOfOffer,
  offerPrice,
  planPrice,
  priceOfLine,
} from '../../src/plan-terms/index.ts';
import { line, PLAN, platform } from './support.ts';

const at = (day: string) => new Date(`2026-${day}T00:00:00Z`);

const month = line();
const year = line({ interval: 'year', amountMinor: 9_000 });
const dollars = line({ currency: 'USD', amountMinor: 1_100, usedFrom: at('05-01') });
const dollarsYear = line({ currency: 'USD', interval: 'year', usedFrom: at('05-02') });
const kronor = line({ currency: 'SEK', amountMinor: 9_900, usedFrom: at('02-01') });
const kronorYear = line({ currency: 'SEK', interval: 'year', usedFrom: at('01-01') });
/** In use since the same moment; the id of the first is the smaller one. */
const sameA = line({ currency: 'GBP', usedFrom: at('04-01') });
const sameB = line({ currency: 'NOK', usedFrom: at('04-01') });

interface Case {
  name: string;
  everInUse?: boolean;
  saleCurrency: string | null;
  prices: PlanPrice[];
  /** The line; `lookup`; null: not sold. */
  gets: PlanPrice | 'lookup' | null;
}

const CASES: Case[] = [
  { name: 'one line', saleCurrency: 'EUR', prices: [month], gets: month },
  { name: 'one line, by the year', saleCurrency: 'EUR', prices: [year], gets: year },
  { name: 'monthly and yearly', saleCurrency: 'EUR', prices: [month, year], gets: month },
  { name: 'yearly and monthly', saleCurrency: 'EUR', prices: [year, month], gets: month },
  {
    name: 'two currencies, the sale currency is the later one',
    saleCurrency: 'USD',
    prices: [month, dollars],
    gets: dollars,
  },
  {
    name: 'two currencies, the sale currency has a yearly line only',
    saleCurrency: 'USD',
    prices: [month, dollarsYear],
    gets: dollarsYear,
  },
  {
    name: 'two currencies, no sale currency: the one put in use first',
    saleCurrency: null,
    prices: [dollars, month],
    gets: month,
  },
  {
    name: 'a sale currency whose line is no longer in use: the one put in use first',
    saleCurrency: 'GBP',
    prices: [dollars, month],
    gets: month,
  },
  {
    name: 'several lines put in use at different times',
    saleCurrency: null,
    prices: [month, dollars, kronor],
    gets: kronor,
  },
  {
    name: 'the yearly line was first: its currency holds, and in it the monthly line',
    saleCurrency: null,
    prices: [month, kronor, kronorYear],
    gets: kronor,
  },
  { name: 'the same moment: by the id', saleCurrency: null, prices: [sameB, sameA], gets: sameA },
  { name: 'lines once in use and none now', saleCurrency: 'EUR', prices: [], gets: null },
  {
    name: 'never a line',
    everInUse: false,
    saleCurrency: null,
    prices: [],
    gets: 'lookup',
  },
];

const expected = (gets: Case['gets']) => {
  if (gets === null) return null;
  if (gets === 'lookup') return { by: 'lookup', planKey: PLAN, held: false };
  return { by: 'line', line: gets, held: false };
};

describe('the line a new customer gets', () => {
  it.each(CASES)('$name', async ({ everInUse = true, saleCurrency, prices, gets }) => {
    const inUse = { everInUse, saleCurrency, prices };
    const before = [...prices];
    expect(choiceAmong(PLAN, inUse)).toEqual(expected(gets));
    expect(prices).toEqual(before);
    // The functions that ask the platform decide the same.
    const ask = vi.fn(async () => inUse);
    const api = platform({ plan_prices_in_use: ask });
    expect(await planPrice(api, PLAN, false)).toEqual(expected(gets));
    // Strict: `of` must not name an offer at all, not even as undefined.
    const choice = await choiceOf(api, PLAN, undefined, false);
    expect(choice).toStrictEqual({ choice: expected(gets), of: {} });
    expect(ask.mock.calls).toEqual([
      [PLAN, false],
      [PLAN, false],
    ]);
  });

  it('asks for the lines of the mode it is given, and for none without a mode', async () => {
    const ask = vi.fn(async () => ({ everInUse: true, saleCurrency: 'EUR', prices: [month] }));
    const api = platform({ plan_prices_in_use: ask });
    await planPrice(api, PLAN, true);
    expect(ask.mock.calls).toEqual([[PLAN, true]]);
    expect(await planPrice(api, PLAN, null)).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("an offer's own line", () => {
  const own = line({ amountMinor: 500, inUse: false });
  /** Made and finished, and never in use: an offer may name it (only a line in use must have the time). */
  const neverUsed = line({ inUse: false, usedFrom: null });
  const ofOther = line({ planKey: 'other' });
  const live = line({ livemode: true });
  const sold = (of: PlanPrice) => ({ by: 'line', line: of, held: false });
  const OWN_CASES: {
    name: string;
    offers: PlanPrice | null;
    livemode: boolean | null;
    gets: unknown;
  }[] = [
    { name: 'of this plan and mode, in use or not', offers: own, livemode: false, gets: sold(own) },
    { name: 'that never was in use', offers: neverUsed, livemode: false, gets: sold(neverUsed) },
    { name: 'of live mode, in live mode', offers: live, livemode: true, gets: sold(live) },
    { name: 'of another plan', offers: ofOther, livemode: false, gets: null },
    { name: 'of live mode, in test mode', offers: live, livemode: false, gets: null },
    { name: 'of test mode, in live mode', offers: own, livemode: true, gets: null },
    { name: 'without a mode', offers: own, livemode: null, gets: null },
    { name: 'none named', offers: null, livemode: false, gets: undefined },
  ];

  it.each(OWN_CASES)('$name', async ({ offers, livemode, gets }) => {
    expect(lineOfOffer(offers, PLAN, livemode)).toEqual(gets);
    const plans = vi.fn(async () => ({ everInUse: true, saleCurrency: 'EUR', prices: [month] }));
    const api = platform({ offer_price: async () => offers, plan_prices_in_use: plans });
    expect(await offerPrice(api, PLAN, 'offer-1', livemode)).toEqual(gets);

    // First the offer's own price; the plan's only when the offer names none, never in place of it.
    const choice = await choiceOf(api, PLAN, 'offer-1', livemode);
    if (gets === undefined) {
      expect(choice).toStrictEqual({ choice: sold(month), of: {} });
    } else {
      expect(choice).toStrictEqual({ choice: gets, of: { ofOffer: 'offer-1' } });
      expect(plans).not.toHaveBeenCalled();
    }
  });
});

describe('priceOfLine', () => {
  it('says the amount, the currency in small letters, the interval and the tax', () => {
    expect(priceOfLine(line({ currency: 'SEK', amountMinor: 9_900, tax: 'inclusive' }))).toEqual({
      amount: 9_900,
      currency: 'sek',
      interval: 'month',
      tax: 'inclusive',
    });
  });
});
