// The total of a calendar month, written a second time straight from autobuild/SPEC.md (Q41.114, "The total
// is a sum by calendar month"), and what the guard counts for next month (Q41.119, "A later month is never
// dearer than what was judged"). It judges `src/funds.ts` and `src/guard.ts`, so it takes nothing from
// them: what each account costs is given to it, the month an account is in it finds by itself.
import { convertUp } from '../../src/convert.ts';
import type { AdsPlatform } from '../../src/model.ts';
import type { Cost, SpendInput } from './spend.ts';

type Account = SpendInput['accounts'][number];
type Item = Account['items'][number];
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

function clockOf(zone: string): Intl.DateTimeFormat {
  let clock = clocks.get(zone);
  if (clock === undefined) {
    // Sweden writes a day as 2027-01-31
    clock = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
    clocks.set(zone, clock);
  }
  return clock;
}

/** The month the clock of a zone shows; null when the zone or the instant is none. */
function monthAt(instant: number, zone: string): string | null {
  if (instant !== shown.instant) {
    shown.instant = instant;
    shown.months.clear();
  }
  const known = shown.months.get(zone);
  if (known !== undefined) return known;
  try {
    const month = clockOf(zone).format(instant).slice(0, 7);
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
 * whole life of a campaign without a daily one leaves no row of `days` and can be spent, not yet read. An
 * account that was never read shows nothing; and for a person's campaign with a daily budget, or with none that
 * is known (stricter than the text, TADKS13C), nobody wrote rows for the days before it was first seen.
 */
function neverSpent({ inFlight }: SpendInput, account: Account, later: string): boolean {
  const budgets = account.items.flatMap((item) => item.days);
  const theirs = account.items.filter((one) => !one.ours);
  return (
    account.figuresReadAt !== null &&
    !theirs.some((one) => Number(one.dailyMinor) > 0) &&
    !theirs.some((one) => one.dailyMinor === null && one.lifetimeLeftMinor === null) &&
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

/**
 * The totals an account is judged by: that of its month and that of its next one. In the older of two months the
 * one after the later month counts as well, the higher of both, because no later month may be dearer than what was
 * judged (Q41.119; stricter than the text of Q41.114, TADKS17).
 */
export function totalsOf(
  { monthOf, totals }: ReferenceTotals,
  accountId: string,
): { month: number | null; next: number | null } {
  const month = monthOf.get(accountId);
  if (month === undefined) return { month: null, next: null };
  const next = totals.get(monthAfter(month)) ?? null;
  const third = totals.get(monthAfter(monthAfter(month)));
  const isHigher = third !== undefined && next !== null && (third === null || third > next);
  return { month: totals.get(month) ?? null, next: isHigher ? third : next };
}

// ---------- next month as the dearest there can be (Q41.119) ----------

/** The table of Q41.119, in thousandths of the daily budget: without an end day, and with one. */
const DEAREST: Readonly<Record<AdsPlatform, readonly [endless: number, ending: number]>> = {
  google: [30_400, 30_400],
  microsoft: [31_000, 31_000],
  amazon: [31_000, 31_000],
  meta: [35_000, 36_250],
  tiktok: [33_500, 33_500],
  linkedin: [35_000, 62_000],
};

type WorstCase<C> = (input: SpendInput) => Record<string, C | null>;

/** What an item counts at least; null when the rule does not touch it. A create in flight is an item too. */
function leastNext(account: Account, item: Item, inFlight: SpendInput['inFlight'], now: string) {
  const actions = inFlight.map((change) => change.action);
  const starts = actions.some((one) => one.kind === 'set_status' && one.status === 'active');
  if (item.status !== 'active' && !starts) return null;
  const endDays = actions.flatMap((one) => (one.kind === 'set_end_day' ? [one.toDay] : []));
  const budgets = actions.flatMap((one) => (one.kind === 'set_budget' ? [one.toMinor] : []));
  if (item.dailyMinor !== null) budgets.push(item.dailyMinor);
  if (budgets.length === 0) return null;
  // the latest end day counts, none being the latest of all
  const endDay = item.endDay && ([item.endDay, ...endDays].sort().at(-1) as string);
  if (endDay !== null) {
    const today = clockOf(account.timeZone).format(Date.parse(now));
    if ((Date.parse(endDay) - Date.parse(today)) / 86_400_000 <= 35) return null;
  }
  const isEnding = item.endDay !== null || endDays.length > 0;
  const least = BigInt(DEAREST[account.platform][isEnding ? 1 : 0]) * BigInt(Math.max(...budgets));
  const minor = Number((least + 999n) / 1000n);
  return item.lifetimeLeftMinor === null ? minor : Math.min(minor, item.lifetimeLeftMinor);
}

/** What the guard counts: the costs that `worstCase` gives, next month with the dearest month in it. */
export function judgedCosts<C extends { nextMinor: number }>(
  input: SpendInput,
  worstCase: WorstCase<C>,
): Record<string, C | null> {
  const costs = { ...worstCase(input) };
  for (const account of input.accounts) {
    const cost = costs[account.id];
    if (!cost) continue;
    const { id, items } = account;
    const own = input.inFlight.filter((change) => change.accountId === id);
    const made = own.flatMap(({ action }): Item[] => {
      if (
        action.kind !== 'create_campaign' ||
        items.some((one) => one.id === `${id}/${action.planKey}`)
      )
        return [];
      const { dailyMinor } = action.campaign;
      const { endDay, planKey } = action;
      const rest = { ours: true, lifetimeLeftMinor: null, days: [], since: null, edits: [] };
      return [{ ...rest, id: `${id}/${planKey}`, status: 'paused', dailyMinor, endDay }];
    });
    let nextMinor = cost.nextMinor;
    for (const item of [...items, ...made]) {
      const inFlight = own.filter(({ action }) => {
        if (!('objectId' in action)) return false;
        const planKey = action.kind === 'set_status' ? action.planKey : null;
        return (action.objectId ?? `${id}/${planKey}`) === item.id;
      });
      const least = leastNext(account, item, inFlight, input.now);
      if (least === null) continue;
      const spend = account.spend.filter((row) => row.itemId === item.id);
      const alone = { ...account, items: [item], spend, spentBeforeMinor: 0 };
      const real = worstCase({ ...input, accounts: [alone], inFlight })[id]?.nextMinor ?? 0;
      nextMinor += Math.max(0, least - real);
    }
    costs[id] = { ...cost, nextMinor };
  }
  return costs;
}
