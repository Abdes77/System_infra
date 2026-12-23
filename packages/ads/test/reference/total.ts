// The total of a calendar month, written a second time straight from autobuild/SPEC.md (Q41.114, "The total
// is a sum by calendar month"). It judges `src/funds.ts` and `src/guard.ts`, so it takes nothing from
// them: what each account costs is given to it, the month an account is in it finds by itself.
import { convertUp } from '../../src/convert.ts';
import type { Cost, SpendInput } from './spend.ts';

type Account = SpendInput['accounts'][number];
export type Figures = Readonly<
  Record<string, Pick<Cost, 'minor' | 'nextMinor'> | null | undefined>
>;

export interface ReferenceTotals {
  /** Per account id the month (`YYYY-MM`) it is in; none without a clock that can be read. */
  monthOf: ReadonlyMap<string, string>;
  /** Per month what all accounts together can cost in it; null when that is not known. */
  totals: ReadonlyMap<string, number | null>;
  /** The older of two months has no total because accounts that spent in it have left it. */
  isLeft: boolean;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The answers so far for the instant asked last: the tests ask for many states of one input. */
const shown = { instant: Number.NaN, months: new Map<string, string>() };

/** The month the clock of a zone shows; null when the zone or the instant is none. */
function monthAt(instant: number, zone: string): string | null {
  if (instant !== shown.instant) {
    shown.instant = instant;
    shown.months.clear();
  }
  const known = shown.months.get(zone);
  if (known !== undefined) return known;
  try {
    let clock = clocks.get(zone);
    if (clock === undefined) {
      // Sweden writes a day as 2027-01-31
      clock = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
      clocks.set(zone, clock);
    }
    const month = clock.format(instant).slice(0, 7);
    shown.months.set(zone, month);
    return month;
  } catch {
    return null;
  }
}

const after = new Map<string, string>();
export function monthAfter(month: string): string {
  const known = after.get(month);
  if (known !== undefined) return known;
  const [year, number] = month.split('-').map(Number) as [number, number];
  const next = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
  after.set(month, next);
  return next;
}

/**
 * Nothing was ever spent before the first of `later`, and nothing is in flight. What is left of a budget for the
 * whole life of a campaign without a daily one leaves no row of `days` and can be spent, not yet read.
 */
function neverSpent({ inFlight }: SpendInput, account: Account, later: string): boolean {
  const budgets = account.items.flatMap((item) => item.days);
  return (
    account.spentBeforeMinor === 0 &&
    !account.spend.some((row) => row.minor !== 0) &&
    !budgets.some((row) => row.day < `${later}-01` && row.maxMinor !== 0) &&
    !account.items.some((one) => one.dailyMinor === null && Number(one.lifetimeLeftMinor) > 0) &&
    !inFlight.some((change) => change.accountId === account.id)
  );
}

export function referenceTotals(input: SpendInput, costs: Figures): ReferenceTotals {
  const { currency, rates } = input.total;
  const inTotal = (account: Account, minor: number | undefined): number | null => {
    if (minor === undefined) return null;
    if (minor === 0 || account.currency === currency) return minor;
    return convertUp(minor, account.currency, currency, rates[account.currency]);
  };
  const add = (amounts: (number | null)[]): number | null => {
    let sum = 0;
    for (const amount of amounts) {
      if (amount === null) return null;
      sum += amount;
    }
    return Number.isSafeInteger(sum) ? sum : null;
  };

  const monthOf = new Map<string, string>();
  for (const { id, timeZone } of input.accounts) {
    const month = monthAt(Date.parse(input.now), timeZone);
    if (month !== null) monthOf.set(id, month);
  }
  const totals = new Map<string, number | null>();
  const months = [...new Set(monthOf.values())].sort();
  const later = months.at(-1);
  if (later === undefined) return { monthOf, totals, isLeft: false };

  const isLater = (account: Account) => monthOf.get(account.id) === later;
  const minorOf = (account: Account) => inTotal(account, costs[account.id]?.minor);
  const nextOf = (account: Account) => inTotal(account, costs[account.id]?.nextMinor);
  const { accounts } = input;
  // an account in the later month gives its minor, one still in the older month its nextMinor
  totals.set(later, add(accounts.map((a) => (isLater(a) ? minorOf(a) : nextOf(a)))));
  // the month after the later one: as before, the sum of all nextMinor
  totals.set(monthAfter(later), add(accounts.map(nextOf)));
  let isLeft = false;
  if (months.length > 1) {
    isLeft = !accounts.filter(isLater).every((a) => neverSpent(input, a, later));
    const inOlder = accounts.filter((a) => !isLater(a));
    totals.set(months[0] as string, isLeft ? null : add(inOlder.map(minorOf)));
  }
  return { monthOf, totals, isLeft };
}

/** The totals an account is judged by: that of its month and that of its next one. */
export function totalsOf(
  { monthOf, totals }: ReferenceTotals,
  accountId: string,
): { month: number | null; next: number | null } {
  const month = monthOf.get(accountId);
  if (month === undefined) return { month: null, next: null };
  return { month: totals.get(month) ?? null, next: totals.get(monthAfter(month)) ?? null };
}
