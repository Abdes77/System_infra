// The arithmetic of economic nexus per state (Q15.151, track T15N): which date ranges a day needs,
// the figures per state from grouped totals, and whether to raise an alert. Pure functions: no
// database, no clock, no record store. The periods and thresholds are those of `@erp/tax`, the rules
// and regions those of the country pack. The caller groups invoices and credit notes by their own
// date and buyer region and hands the sums in; amounts are USD minor units.

import { type CountryPack, type NexusRule, nexusRule } from '@erp/country-packs';
import { type NexusRange, nexusPeriod, nexusStatus } from '@erp/tax';

/** A state with sales tax and a rule valid on the day, with the ranges that rule measures. */
export interface NexusPlanRegion {
  code: string;
  name: string;
  rule: NexusRule;
  ranges: NexusRange[];
}

export interface NexusPlan {
  /** In pack order. */
  regions: NexusPlanRegion[];
  /** The distinct ranges of all regions: the caller asks for the totals of each once. */
  ranges: NexusRange[];
}

export interface NexusRegionRow {
  region: string | null;
  invoices: { count: number; amount: number };
  /** Credit notes dated in the range, as positive amounts. */
  credits: { amount: number };
}

export interface NexusRangeTotals {
  range: NexusRange;
  rows: readonly NexusRegionRow[];
}

export interface NexusFigure {
  region: string;
  name: string;
  ranges: { from: string; to: string; sales: number; transactions: number }[];
  threshold: {
    sales: number | null;
    transactions: number | null;
    combine: NexusRule['combine'];
    period: NexusRule['period'];
  };
  reached: boolean;
  /** The first range, in the rule's order, that reaches it: the current year before the previous. */
  reachedRange: NexusRange | null;
  registered: boolean;
  /** `gross_approximation`: the rule counts retail or taxable sales, the figure holds all sales. */
  basis: 'gross' | 'gross_approximation';
}

const keyOf = (range: NexusRange): string => `${range.from}/${range.to}`;

/** What to ask for on `day`; `null` for a pack without nexus rules. */
export function nexusPlan(pack: CountryPack, day: string): NexusPlan | null {
  if (!pack.tax?.nexus?.length) return null;
  const regions: NexusPlanRegion[] = [];
  const ranges = new Map<string, NexusRange>();
  for (const { code, name, salesTax } of pack.tax.regions ?? []) {
    if (!salesTax) continue;
    const rule = nexusRule(pack, code, day);
    if (rule === null) continue;
    const own = nexusPeriod(rule, day);
    for (const range of own) ranges.set(keyOf(range), range);
    regions.push({ code, name, rule, ranges: own });
  }
  return { regions, ranges: [...ranges.values()] };
}

function safe(value: number, what: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`nexusAnswer: ${what} is not an integer`);
  return value;
}

type Sum = { sales: number; transactions: number };

/** The sums per range and region. Throws unless each range of the plan is there exactly once. */
function sumsOf(plan: NexusPlan, totals: readonly NexusRangeTotals[]) {
  const wanted = new Set(plan.ranges.map(keyOf));
  const sums = new Map<string, Map<string | null, Sum>>();
  for (const { range, rows } of totals) {
    const key = keyOf(range);
    if (!wanted.has(key)) throw new RangeError(`nexusAnswer: range ${key} was not asked for`);
    if (sums.has(key)) throw new RangeError(`nexusAnswer: range ${key} is given twice`);
    const perRegion = new Map<string | null, Sum>();
    for (const { region, invoices, credits } of rows) {
      const where = `region ${region} of ${key}`;
      if (perRegion.has(region)) throw new RangeError(`nexusAnswer: ${where} is given twice`);
      const amount = safe(invoices.amount, `the invoiced amount of ${where}`);
      const credited = safe(credits.amount, `the credited amount of ${where}`);
      perRegion.set(region, {
        sales: safe(amount - credited, `the sales of ${where}`),
        transactions: safe(invoices.count, `the invoice count of ${where}`),
      });
    }
    sums.set(key, perRegion);
  }
  for (const key of wanted) {
    if (!sums.has(key)) throw new RangeError(`nexusAnswer: range ${key} is missing`);
  }
  return sums;
}

/**
 * The figures of every region of the plan. A row of a region outside the plan is left out; a region
 * without a row has 0 and 0. `registeredRegions` is reported only and does not change `reached`.
 */
export function nexusAnswer(
  plan: NexusPlan,
  totals: readonly NexusRangeTotals[],
  registeredRegions: Iterable<string>,
): NexusFigure[] {
  const sums = sumsOf(plan, totals);
  const registered = new Set(registeredRegions);
  return plan.regions.map(({ code, name, rule, ranges }) => {
    const own = ranges.map((range) => ({
      range,
      ...(sums.get(keyOf(range))?.get(code) ?? { sales: 0, transactions: 0 }),
    }));
    const status = nexusStatus(rule, own);
    return {
      region: code,
      name,
      ranges: own.map(({ range, sales, transactions }) => ({ ...range, sales, transactions })),
      threshold: {
        sales: rule.salesThreshold,
        transactions: rule.transactionThreshold,
        combine: rule.combine,
        period: rule.period,
      },
      reached: status.reached,
      reachedRange: status.range === null ? null : { ...status.range },
      registered: registered.has(code),
      basis: rule.measure === 'gross' ? 'gross' : 'gross_approximation',
    };
  });
}

/**
 * Whether no earlier alert covers `range`. `lastPeriodTo` is the greatest `period_to` of the
 * region's earlier alerts. Only a range that starts after it is new: a rolling range starts on
 * another day every day, so the table's unique key alone would let an alert through each day.
 * The alert store asks this again under its lock.
 */
export function isUncovered(range: NexusRange, lastPeriodTo: string | null): boolean {
  return lastPeriodTo === null || range.from > lastPeriodTo;
}

/** The range to raise an alert for, or `null`; `lastPeriodTo` as in `isUncovered`. */
export function newAlertRange(
  figure: Pick<NexusFigure, 'reached' | 'reachedRange' | 'registered'>,
  lastPeriodTo: string | null,
): NexusRange | null {
  const { reached, reachedRange, registered } = figure;
  if (!reached || registered || reachedRange === null) return null;
  return isUncovered(reachedRange, lastPeriodTo) ? reachedRange : null;
}
