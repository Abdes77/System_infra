// `money.rates.table` (docs/design/part-14.md 4.3 and 4.4, step T14ES08): a day's rates of the
// tenant's usable currencies against one base, the data a form needs to show a converted amount.
// Every rate comes from `rateSourceFor` (T14ES07): `rateOn({ from: <currency>, to: base })`, so one
// unit of the currency is `rate` units of `base`. This module chooses and checks nothing about a
// rate itself and does no arithmetic; it only asks once per usable currency.

import { type PlatformApi, ValidationError, type ValidationIssue } from '@erp/db';
import { isCurrency } from '@erp/money';
import { defaultEntity } from '@erp/records/entities';
import { usableCurrencies } from './currencies.ts';
import type { MoneyCallContext } from './entities.ts';
import { DEFAULT_RATE_TYPE, isRateDay } from './manual-rates.ts';
import { rateSourceFor } from './rates.ts';

/** The base of a workspace without a default entity (design 4.3, `money.context`). */
const FALLBACK_BASE = 'USD';
const RATE_TYPE_FORM = /^[a-z][a-z0-9_]{0,19}$/;

export interface RatesTableInput {
  /** Default: the default entity's base currency, `USD` without one. */
  base?: string;
  /** `YYYY-MM-DD`; default today in UTC. */
  day?: string;
  /** Default `spot`. */
  rateType?: string;
}

export interface TableRate {
  rate: string;
  day: string;
  source: 'manual' | 'ecb';
  stale: boolean;
}

export interface RatesTable {
  base: string;
  day: string;
  rateType: string;
  /** By currency code; `base` itself is not in it. */
  rates: Record<string, TableRate>;
  /** The usable currencies (other than `base`) with no rate, sorted. */
  missing: string[];
}

export interface RatesTableDeps {
  platform?: PlatformApi;
  now?: () => Date;
}

export async function ratesTable(
  ctx: MoneyCallContext,
  input: RatesTableInput = {},
  deps: RatesTableDeps = {},
): Promise<RatesTable> {
  const query = input ?? {};
  const now = deps.now ?? (() => new Date());
  const issues: ValidationIssue[] = [];
  const entity = query.base === undefined ? await defaultEntity(ctx.db) : null;
  const base = query.base ?? entity?.baseCurrency ?? FALLBACK_BASE;
  if (typeof base !== 'string' || !isCurrency(base)) {
    issues.push({ path: 'base', code: 'unknown_currency' });
  }
  const day = query.day ?? now().toISOString().slice(0, 10);
  if (!isRateDay(day)) issues.push({ path: 'day', code: 'invalid_value' });
  const rateType = query.rateType ?? DEFAULT_RATE_TYPE;
  if (typeof rateType !== 'string' || !RATE_TYPE_FORM.test(rateType)) {
    issues.push({ path: 'rateType', code: 'invalid_rate_type' });
  }
  if (issues.length > 0) throw new ValidationError(issues);

  const source = rateSourceFor(ctx.tenant.id, { ...deps, db: ctx.db });
  const currencies = (await usableCurrencies(ctx.db)).filter((code) => code !== base);
  const rates: Record<string, TableRate> = {};
  const missing: string[] = [];
  // One after the other: the first call stores the day's reference rows in the source's cache, so
  // the platform is asked once for the whole table.
  for (const code of currencies) {
    const answer = await source.rateOn({ from: code, to: base, day, rateType });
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
  return { base, day, rateType, rates, missing: missing.sort() };
}
