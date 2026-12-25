// What the account spent by day and country (TADF2S04f; board orders 517 and 529). Meta adds a
// location fee by country outside budget and limit, and the core reckons it from these rows. Money
// that Meta gives no country we can use stays counted: it is "unassigned".
import { idOf, pageQuery, part, readPage } from './answers.ts';
import { readAnswer } from './errors.ts';
import { checkPeriod, readDay, readSpend } from './figures.ts';
import { checkDigits, unlessWrongCurrency } from './money.ts';
import { actPath, getRequest } from './request.ts';
import countries from './vendor/countries.json' with { type: 'json' };
import type { Page, Paged, WireContext, WireOperation } from './wire.ts';

const ROWS = 250;

/** ISO 3166-1 alpha-2 alone: UK, EU, AN, XK and ZZ stand in no table of rates and would seem free. */
const CODES: ReadonlySet<string> = new Set(countries.codes);

export interface MetaCountrySpend {
  /** Two capital letters as Meta sent them; null when its value has another form. */
  country: string | null;
  day: string;
  spendMinor: number;
  /** Whether a rate may be taken by `country`. False in every row while COUNTRY_IS_SERVED is false. */
  known: boolean;
}

/**
 * Not shown by any page: that Meta charges its location fee by the country that stands in these rows.
 * The fee goes by "where your audience is located and your ads are delivered (ad impressions)":
 * https://www.facebook.com/business/help/1238737454289085
 * The rows say where the people reached "are located", taken from their home town among others:
 * https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights
 * https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns
 * Until a person has compared a bill of Meta with these rows (TADF2-10 in docs/HUMAN_TODO.md), all
 * spending is unassigned and counts at the dearest rate.
 */
export const COUNTRY_IS_SERVED = false;

export interface MetaDaySpend {
  day: string;
  /** Of the rows that are known. */
  countries: { country: string; spendMinor: number }[];
  /** Never below 0. Whoever sets a price counts it at the dearest rate. */
  unassignedMinor: number;
  /** The rows together are more than the account's figure, by more than rounding explains. */
  differs: boolean;
}

function add(sum: number, amount: number): number {
  const result = sum + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(result)) {
    throw new TypeError('an amount must be a whole number of minor units, 0 or more');
  }
  return result;
}

/**
 * Pure. `rows`: those of ALL pages of `readSpendByCountry`. `accountSpend`: the account's own figure of
 * each day, from readFigures at the level account, read AFTER the rows: what was spent in between is
 * then unassigned, on the dear side. It stays what was spent; where `differs` is true, read the days
 * again. Throws for a country and day that stand there twice (pages that overlap: read again), for a
 * day twice in `accountSpend` and for an amount that is none.
 */
export function splitByCountry(
  rows: readonly MetaCountrySpend[],
  accountSpend: readonly { day: string; spendMinor: number }[],
): MetaDaySpend[] {
  const figures = new Map<string, number>();
  for (const { day, spendMinor } of accountSpend) {
    if (figures.has(day)) throw new TypeError(`${day} stands twice in the account's spending`);
    figures.set(day, add(0, spendMinor));
  }
  const days = new Map<
    string,
    { known: Map<string, number>; seen: Set<string>; total: number; other: number; rows: number }
  >();
  const dayOf = (day: string) => {
    const found = days.get(day) ?? {
      known: new Map(),
      seen: new Set(),
      total: 0,
      other: 0,
      rows: 0,
    };
    days.set(day, found);
    return found;
  };
  for (const day of figures.keys()) dayOf(day);
  for (const { country, day, spendMinor, known } of rows) {
    const sum = dayOf(day);
    if (country !== null) {
      if (sum.seen.has(country)) throw new TypeError(`a country stands twice on ${day}`);
      sum.seen.add(country);
    }
    sum.rows += 1;
    sum.total = add(sum.total, spendMinor);
    if (known && country !== null) sum.known.set(country, spendMinor);
    else sum.other = add(sum.other, spendMinor);
  }
  return [...days.keys()].sort().map((day) => {
    const { known, total, other, rows: count } = dayOf(day);
    const figure = figures.get(day) ?? 0;
    return {
      day,
      countries: [...known.keys()]
        .sort()
        .map((country) => ({ country, spendMinor: known.get(country) as number })),
      unassignedMinor: add(other, Math.max(0, figure - total)),
      // Each row is rounded up, so up to one minor unit a row is rounding.
      differs: total - figure > count,
    };
  });
}

/** The country never makes the answer an error: the money counts, whatever stands there. */
function readRow(ctx: WireContext, row: unknown): Omit<MetaCountrySpend, 'known'> {
  const spendMinor = readSpend(ctx, row);
  const day = readDay(row);
  // The row must prove whose money it is.
  if (idOf(part(row, 'account_id')) !== ctx.accountId) {
    throw new Error('account_id is not that of the account asked');
  }
  const value = part(row, 'country');
  const country = typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : null;
  return { country, day, spendMinor };
}

/**
 * Says of each row whether a rate may be taken by its country. `served` is an argument for the tests of
 * both values; the package does not export this function.
 */
export function markKnown(
  rows: readonly Omit<MetaCountrySpend, 'known'>[],
  served: boolean = COUNTRY_IS_SERVED,
): MetaCountrySpend[] {
  return rows.map((row) => ({
    ...row,
    known: served && row.country !== null && CODES.has(row.country),
  }));
}

export const readSpendByCountry: WireOperation<
  { from: string; to: string; cursor: Page['cursor'] },
  Paged<MetaCountrySpend>
> = {
  effect: 'read',
  build: (ctx, input) => {
    const { from, to } = input;
    checkDigits(ctx);
    checkPeriod(from, to);
    return getRequest(`${actPath(ctx.accountId)}/insights`, {
      level: 'account',
      time_range: { since: from, until: to },
      time_increment: 1,
      breakdowns: 'country',
      // `account_id` beside `spend`: the row must prove whose money it is.
      fields: 'account_id,spend',
      ...pageQuery(input, ROWS),
    });
  },
  parse: (ctx, { cursor }, response) =>
    unlessWrongCurrency(
      ctx,
      readAnswer(response, (json) => {
        checkDigits(ctx);
        const { items, nextCursor } = readPage(json, cursor);
        const rows = items.map((row) => readRow(ctx, row));
        const seen = new Set<string>();
        for (const { country, day } of rows) {
          if (country === null) continue;
          if (seen.has(`${day} ${country}`)) throw new Error('a country stands twice on one day');
          seen.add(`${day} ${country}`);
        }
        return { items: markKnown(rows), nextCursor };
      }),
    ),
};
