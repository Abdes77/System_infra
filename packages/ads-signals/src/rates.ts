// Totals of a series, rates and costs, and a rate smoothed towards a prior (spec Q41.204).
import { dayAt, fail, finiteAt, LIMIT, objectAt, seriesAt, wholeAt } from './check.ts';
import { addWhole, LIFT, round6 } from './number.ts';
import type { Rates, Series, Totals } from './types.ts';

/** The sums of the rows from `from` to `to`, both included; `days` counts the rows found. */
export function totals(series: Series, from: string, to: string): Totals {
  const fn = 'totals';
  const rows = seriesAt(fn, series);
  const first = dayAt(fn, 'from', from);
  const last = dayAt(fn, 'to', to);
  if (first > last) fail(fn, 'from');
  const sum: Totals = {
    days: 0,
    spendMinor: 0,
    impressions: 0,
    clicks: 0,
    leads: 0,
    customers: 0,
    valueMinor: 0,
  };
  const add = (a: number, b: number) => addWhole(fn, 'series.days', a, b);
  // The rows come sorted by day, so the order of the input cannot change a last digit.
  for (const row of rows) {
    if (row.day < first || row.day > last) continue;
    sum.days += 1;
    sum.spendMinor = add(sum.spendMinor, row.spendMinor);
    sum.impressions = add(sum.impressions, row.impressions);
    sum.clicks = add(sum.clicks, row.clicks);
    sum.leads += row.leads;
    sum.customers += row.customers;
    sum.valueMinor = add(sum.valueMinor, row.valueMinor);
  }
  sum.leads = round6(sum.leads);
  sum.customers = round6(sum.customers);
  return sum;
}

/** `null` for a divisor of 0, and for a quotient past the finite numbers. */
function quotient(dividend: number, divisor: number): number | null {
  if (divisor === 0) return null;
  const result = dividend / divisor;
  return Number.isFinite(result) ? round6(result) : null;
}

export function rates(t: Totals): Rates {
  const fn = 'rates';
  const given = objectAt(fn, 't', t);
  const most = Number.MAX_SAFE_INTEGER;
  const whole = (name: string) => wholeAt(fn, `t.${name}`, given[name], 0, most);
  const parts = (name: string) => finiteAt(fn, `t.${name}`, given[name], 0, most);
  // Checked in the order of the contract.
  const spend = whole('spendMinor');
  const impressions = whole('impressions');
  const clicks = whole('clicks');
  const leads = parts('leads');
  const customers = parts('customers');
  const value = whole('valueMinor');
  whole('days');
  return {
    clickRate: quotient(clicks, impressions),
    leadRate: quotient(leads, clicks),
    customerRate: quotient(customers, leads),
    costPerClick: quotient(spend, clicks),
    costPerLead: quotient(spend, leads),
    costPerCustomer: quotient(spend, customers),
    returnOnSpend: quotient(value, spend),
  };
}

/** (hits + weight × priorRate) / (tries + weight); `priorRate` when tries + weight is 0. */
export function smoothedRate(
  hits: number,
  tries: number,
  priorRate: number,
  weight: number,
): number {
  const fn = 'smoothedRate';
  const at = (path: string, value: unknown) => finiteAt(fn, path, value, 0, LIMIT);
  const h = at('hits', hits);
  const n = at('tries', tries);
  const prior = at('priorRate', priorRate);
  const w = at('weight', weight);
  if (n + w === 0) return round6(prior);
  // Lifted, or the smallest weights times the prior rate would be 0.
  const weighed = w * LIFT;
  const result = (h * LIFT + weighed * prior) / (n * LIFT + weighed);
  return Number.isFinite(result) ? round6(result) : fail(fn, 'tries');
}
