// `records.totals` with `convert` (docs/design/part-14.md D9, D10, D14 and 4.2 "Conversion in
// totals", step T14ES10): a money total over several currencies answered as one amount in one
// currency. The record store sums per currency as it always does, through the caller's own store,
// so the caller's policy has shaped the result (rows, hidden fields, refusals) before anything here
// runs; this module only asks for the counts an exact average needs (`moneyCounts`, server code
// only), asks the rate source once per currency of the answer and rewrites each money measure with
// `convertEntries` of `@erp/money`. No rate enters SQL, no field is read that the store did not
// answer, and there is no arithmetic here: `@erp/money` converts in `BigInt`.

import { type PlatformApi, type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { convertEntries, isCurrency, type MoneyEntry, type Rate } from '@erp/money';
import type {
  MeasureValue,
  RecordStore,
  TotalsOptions,
  TotalsQuery,
  TotalsResult,
} from '@erp/records';
import { defaultEntity } from '@erp/records/entities';
import { DEFAULT_RATE_TYPE, isRateDay } from './manual-rates.ts';
import { type RateAnswer, rateSourceFor } from './rates.ts';

/** The feature that offers converted totals (design 4.3, D14). */
export const CONVERT_FEATURE = 'money.currencies';
/** The target of a workspace without a default entity (design 4.2). */
const FALLBACK_CURRENCY = 'USD';
/** The column check of `tenant.exchange_rates.rate_type`. */
const RATE_TYPE_FORM = /^[a-z][a-z0-9_]{0,19}$/;

/** What a converted total needs of the procedure context. */
export interface ConvertTotalsContext {
  tenant: { id: string };
  db: TenantDb;
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
  /** The caller's own record store: bound to the caller's schema, policy and actor. */
  store: Pick<RecordStore, 'totals'>;
}

/** What `convert` asks; every member has a default. */
export interface ConvertRequest {
  currency?: string | undefined;
  day?: string | undefined;
  rateType?: string | undefined;
}

/** The query of `records.totals` with `convert`; `fresh` is no part of the query. */
export type ConvertTotalsInput = Omit<TotalsQuery, 'moneyCounts'> & {
  convert: ConvertRequest;
  fresh?: boolean | undefined;
};

export interface ConversionRate {
  rate: Rate;
  day: string;
  source: 'manual' | 'ecb';
  stale: boolean;
}

export interface Conversion {
  currency: string;
  day: string;
  rateType: string;
  /** By currency code: each converted currency other than `currency`. */
  rates: Record<string, ConversionRate>;
  /** The currencies of the answer without a rate, sorted; their entries stay unconverted. */
  missing: string[];
}

export type ConvertedTotals = TotalsResult & { conversion: Conversion };

export interface ConvertTotalsDeps {
  platform?: PlatformApi;
  now?: () => Date;
}

/** `convert` with its defaults, or `VALIDATION` naming each refused member. */
async function checkedConvert(
  ctx: ConvertTotalsContext,
  convert: ConvertRequest,
  now: () => Date,
): Promise<{ currency: string; day: string; rateType: string }> {
  if (!ctx.features.includes(CONVERT_FEATURE)) {
    throw new ValidationError([{ path: 'convert', code: 'not_available' }]);
  }
  const asked = convert ?? {};
  const issues: ValidationIssue[] = [];
  const currency =
    asked.currency ?? (await defaultEntity(ctx.db))?.baseCurrency ?? FALLBACK_CURRENCY;
  if (typeof currency !== 'string' || !isCurrency(currency)) {
    issues.push({ path: 'convert.currency', code: 'unknown_currency' });
  }
  const day = asked.day ?? now().toISOString().slice(0, 10);
  if (!isRateDay(day)) issues.push({ path: 'convert.day', code: 'invalid_value' });
  const rateType = asked.rateType ?? DEFAULT_RATE_TYPE;
  if (typeof rateType !== 'string' || !RATE_TYPE_FORM.test(rateType)) {
    issues.push({ path: 'convert.rateType', code: 'invalid_rate_type' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return { currency, day, rateType };
}

/** The currencies of every money entry of the result, sorted. */
function currenciesOf(result: TotalsResult): string[] {
  const codes = new Set<string>();
  for (const group of result.groups) {
    for (const value of group.values) {
      if (Array.isArray(value)) for (const entry of value) codes.add(entry.currency);
    }
  }
  return [...codes].sort();
}

/** An entry as the API answers it: the currency and the amount, never `count` or `sum`. */
const plain = (entry: MoneyEntry): { currency: string; amount: number } => ({
  currency: entry.currency,
  amount: entry.amount,
});

/**
 * `convertEntries` with the entries as the API answers them. A converted amount that is not a safe
 * integer (`@erp/money` throws `RangeError`) is refused as `VALIDATION`
 * (`convert`, `out_of_range`) rather than failing the call.
 */
function convertedEntries(
  fn: 'sum' | 'avg',
  value: readonly MoneyEntry[],
  currency: string,
  rateOf: (code: string) => Rate | null,
): { currency: string; amount: number }[] {
  try {
    return convertEntries(fn, value, currency, rateOf).entries.map(plain);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new ValidationError([{ path: 'convert', code: 'out_of_range' }]);
    }
    throw error;
  }
}

/**
 * The total of `input` (without `convert`) as the caller's store answers it, with each money
 * measure converted into one currency. Refusals: the feature `money.currencies` off
 * (`convert`, `not_available`); an unknown currency (`convert.currency`, `unknown_currency`); a day
 * that is not a real day (`convert.day`, `invalid_value`); a rate type outside the column check
 * (`convert.rateType`, `invalid_rate_type`); a converted amount beyond a safe integer (`convert`,
 * `out_of_range`); otherwise whatever the store refuses, unchanged.
 */
export async function convertedTotals(
  ctx: ConvertTotalsContext,
  input: ConvertTotalsInput,
  deps: ConvertTotalsDeps = {},
): Promise<ConvertedTotals> {
  const { convert, fresh, ...query } = input as ConvertTotalsInput & { moneyCounts?: unknown };
  const now = deps.now ?? (() => new Date());
  const { currency, day, rateType } = await checkedConvert(ctx, convert, now);

  // `moneyCounts` is set here and only here: whatever the input held is replaced.
  const options: TotalsOptions = fresh === undefined ? {} : { fresh };
  const result = await ctx.store.totals({ ...query, moneyCounts: true }, options);

  const source = rateSourceFor(ctx.tenant.id, { ...deps, db: ctx.db });
  const answers = new Map<string, RateAnswer | null>();
  // One after the other: the first call keeps the day's reference rows in the source's cache.
  for (const code of currenciesOf(result)) {
    if (code === currency) continue;
    answers.set(code, await source.rateOn({ from: code, to: currency, day, rateType }));
  }
  const rateOf = (code: string): Rate | null => answers.get(code)?.rate ?? null;

  const measures = query.measures;
  const groups = result.groups.map((group) => ({
    ...group,
    values: group.values.map((value, i): MeasureValue => {
      if (!Array.isArray(value)) return value;
      const fn = measures[i]?.fn;
      if (fn !== 'sum' && fn !== 'avg') return value.map(plain);
      return convertedEntries(fn, value, currency, rateOf);
    }),
  }));

  const rates: Record<string, ConversionRate> = {};
  const missing: string[] = [];
  for (const [code, answer] of answers) {
    if (answer === null || answer.source === 'same') missing.push(code);
    else {
      rates[code] = {
        rate: answer.rate,
        day: answer.day,
        source: answer.source,
        stale: answer.stale,
      };
    }
  }
  return {
    ...result,
    groups,
    conversion: { currency, day, rateType, rates, missing: missing.sort() },
  };
}
