// The figures of all accounts together (Q41.114): `worstCase` per account, what the total of a month is in
// one currency, and what funds the managed accounts need. The guard, the watchdog and `fundedUntil` ask
// these; none of them adds or converts by itself.
//
// Whatever cannot be known is said, never left out of a sum: a sum that lacks an account is too low.
//
// A total belongs to a calendar month (design 4.1). At a month end the accounts of one input stand in two
// of them for up to 26 hours, from the first of their midnights to the last: `monthTurn` says so and
// `totalsFor` adds for each account the month that is meant.
import { isCurrency, isRate } from '@erp/money';
import { dayStart } from './calendar.ts';
import { convertUp } from './convert.ts';
import type { GuardAccount, GuardInput, GuardItem } from './guard.ts';
import { type AccountCost, accountCost, type SpendInput } from './spend.ts';

const DAY_MS = 86_400_000;

/** The figures per account id. */
export type AccountCosts = ReadonlyMap<string, AccountCost>;

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The figures of every account, in order of id, with everything in flight counted. */
export function accountCosts(input: SpendInput): AccountCosts {
  const inOrder = [...input.accounts].sort(byId);
  return new Map(inOrder.map((account) => [account.id, accountCost(input, account)]));
}

/** Per account id; null: cannot be computed. `untilEndMinor`: all open days up to the end days. */
export function worstCase(
  input: Omit<GuardInput, 'changes' | 'approved'>,
): Record<string, { minor: number; nextMinor: number; untilEndMinor: number } | null> {
  return Object.fromEntries(
    [...accountCosts(input)].map(([id, { figures }]) => {
      if (figures === null) return [id, null];
      const { minor, nextMinor, untilEndMinor } = figures;
      return [id, { minor, nextMinor, untilEndMinor }];
    }),
  );
}

// ---------- the total in one currency ----------

type Total = Pick<GuardInput, 'total'>;

/** True when amounts of `currency` can be told in the currency of the total. */
export function hasRate({ total }: Total, currency: string): boolean {
  if (currency === total.currency) return true;
  return isCurrency(currency) && isCurrency(total.currency) && isRate(total.rates[currency]);
}

/**
 * An amount of an account in the currency of the total, exact and rounded up. Nothing is nothing in every
 * currency. Null without a rate and for a result outside the safe integers.
 */
export function inTotalCurrency(
  { total }: Total,
  { currency }: Pick<GuardAccount, 'currency'>,
  minor: number,
): number | null {
  if (minor === 0 || currency === total.currency) return minor;
  return convertUp(minor, currency, total.currency, total.rates[currency]);
}

export interface MonthTotal {
  /**
   * What all accounts can cost, each converted and rounded up by itself. Null when that is not known: an
   * account has no figures, `noRate` names one, or `isTooLarge`.
   */
  minor: number | null;
  /** Ids, in order, of the accounts that can cost something and have no rate. */
  noRate: readonly string[];
  /** An amount or the sum is outside the safe integers, so over every limit. */
  isTooLarge: boolean;
}

/** Which figure of an account belongs to a total; null: none, the account is not part of it. */
type Part = 'minor' | 'nextMinor' | null;

/**
 * The most all accounts together can cost: each in its own present month (`minor`), each in its own next
 * month (`nextMinor`), or for each the part that `month` gives.
 */
export function monthTotal(
  input: Total & Pick<GuardInput, 'accounts'>,
  costs: AccountCosts,
  month: 'minor' | 'nextMinor' | ((accountId: string) => Part),
): MonthTotal {
  const noRate: string[] = [];
  let isKnown = true;
  let isTooLarge = false;
  let sum = 0n;
  for (const account of input.accounts) {
    const part = typeof month === 'string' ? month : month(account.id);
    if (part === null) continue;
    const figures = costs.get(account.id)?.figures;
    if (!figures) {
      isKnown = false;
      continue;
    }
    const minor = inTotalCurrency(input, account, figures[part]);
    if (minor !== null) sum += BigInt(minor);
    else if (hasRate(input, account.currency)) isTooLarge = true;
    else noRate.push(account.id);
  }
  if (sum > BigInt(Number.MAX_SAFE_INTEGER)) isTooLarge = true;
  const minor = isKnown && !isTooLarge && noRate.length === 0 ? Number(sum) : null;
  // by code unit, as `byId`
  return { minor, noRate: noRate.sort(), isTooLarge };
}

// ---------- a month end with accounts in two months ----------

/** The accounts stand in two months, the *older* and the *later*. */
export interface MonthTurn {
  /** Ids of the accounts that are still in the older month. */
  older: ReadonlySet<string>;
  /** Ids of those that have left it. One whose data cannot be read is in neither. */
  left: ReadonlySet<string>;
  /**
   * What the accounts that have left the older month spent there is known, because none of them ever spent
   * anything. Otherwise it is not in `GuardInput`, most of it being in `spentBeforeMinor`.
   */
  isOlderKnown: boolean;
}

/**
 * A campaign of a person that may have run on days for which nobody wrote a row, because it was not seen then:
 * its daily budget is over 0, or none of its budgets is known (stricter than the text, TADKS13C).
 */
const mayHaveRunUnseen = ({ ours, dailyMinor, lifetimeLeftMinor }: GuardItem): boolean =>
  !ours && (dailyMinor === null ? lifetimeLeftMinor === null : dailyMinor > 0);

/**
 * It spent nothing before the day `later`, and nothing in flight can have made it spend. An account that was
 * never read shows nothing of the kind. A campaign with only a lifetime budget has no rows in `days`
 * (`itemAfter` writes the daily budget in force), so while something is left of it nothing shows that it did
 * not spend on the last evening, before the figures came.
 */
function neverSpent(
  { inFlight }: Pick<GuardInput, 'inFlight'>,
  { id, spentBeforeMinor, figuresReadAt, spend, items }: GuardAccount,
  later: string,
): boolean {
  return (
    figuresReadAt !== null &&
    spentBeforeMinor === 0 &&
    spend.every(({ minor }) => minor === 0) &&
    items.every(({ days }) => days.every(({ day, maxMinor }) => day >= later || maxMinor === 0)) &&
    !items.some((item) => item.dailyMinor === null && (item.lifetimeLeftMinor ?? 0) > 0) &&
    !items.some(mayHaveRunUnseen) &&
    inFlight.every(({ accountId }) => accountId !== id)
  );
}

/**
 * The two months of an input; null when all accounts are in one. `firstDays`: per account id the first day
 * of its present month, without the accounts that cannot be read. There are never three months, because
 * no two zones are more than 26 hours apart.
 */
export function monthTurn(
  input: Pick<GuardInput, 'accounts' | 'inFlight'>,
  firstDays: ReadonlyMap<string, string>,
): MonthTurn | null {
  let later = '';
  for (const day of firstDays.values()) if (day > later) later = day;
  const ids = [...firstDays.keys()];
  const older = new Set(ids.filter((id) => firstDays.get(id) !== later));
  if (older.size === 0) return null;
  const left = new Set(ids.filter((id) => !older.has(id)));
  const isOlderKnown = input.accounts.every(
    (account) => !left.has(account.id) || neverSpent(input, account, later),
  );
  return { older, left, isOlderKnown };
}

/** The totals that an account is judged by. */
export interface Totals {
  /**
   * The total of the month the account is in, and of the one after it; null when it is not known. For an account
   * that is still in the older of two months `next` is the higher of the two months after it.
   */
  month: number | null;
  next: number | null;
  /** `month` is not known because accounts that spent in it have left it. */
  isLeft: boolean;
  /** An account that can cost something, this month or next, has no rate; it need not be in a total here. */
  lacksRate: boolean;
  /** An amount or a sum is outside the safe integers, so over every limit. */
  isTooLarge: boolean;
}

/** The higher of two totals, one that is not known being the highest. */
function dearer(a: MonthTotal, b: MonthTotal): MonthTotal {
  if (a.minor === null || b.minor === null) return a.minor === null ? a : b;
  return b.minor > a.minor ? b : a;
}

/**
 * The totals of an account's own month and of its next one, by calendar month (Q41.114). While the
 * accounts stand in two months, the later one is the present month of those that are in it and the next
 * month of the others, and the older one has only the accounts still in it.
 *
 * The accounts that are in the later month can cost more in the one after it: a person's campaign 28 budgets in
 * February and 31 in March. No later month may be dearer than what was judged (Q41.119), so a change in the older
 * month is judged by that one too (stricter, TADKS17).
 */
export function totalsFor(
  input: Total & Pick<GuardInput, 'accounts'>,
  costs: AccountCosts,
  turn: MonthTurn | null,
  accountId: string,
): Totals {
  const present = monthTotal(input, costs, 'minor');
  const following = monthTotal(input, costs, 'nextMinor');
  let [month, next]: [MonthTotal | null, MonthTotal] = [present, following];
  if (turn !== null) {
    const { older, left, isOlderKnown } = turn;
    const later = monthTotal(input, costs, (id) => (left.has(id) ? 'minor' : 'nextMinor'));
    if (!older.has(accountId)) month = later;
    else {
      month = isOlderKnown
        ? monthTotal(input, costs, (id) => (left.has(id) ? null : 'minor'))
        : null;
      next = dearer(later, following);
    }
  }
  return {
    month: month?.minor ?? null,
    next: next.minor,
    isLeft: month === null,
    lacksRate: present.noRate.length + following.noRate.length > 0,
    isTooLarge: [present, following, month, next].some((total) => total?.isTooLarge === true),
  };
}

/** The day begins in the zone more than 24 hours after it began in the other one. */
export function beginsOverADayAfter(day: string, zone: string, other: string): boolean {
  return dayStart(day, zone) - dayStart(day, other) > DAY_MS;
}

// ---------- the funds ----------

/**
 * All advertising money the managed accounts have spent and can still spend up to their end days, in minor
 * units of the funds. `none`: there is no managed account, so no funds are needed. `unknown`: there are no
 * funds, a managed account has no figures or another currency than the funds, or the sum is outside the
 * safe integers.
 */
export function fundsNeeded(
  { accounts, funds }: Pick<GuardInput, 'accounts' | 'funds'>,
  costs: AccountCosts,
): number | 'none' | 'unknown' {
  const managed = accounts.filter(({ origin }) => origin === 'managed');
  if (managed.length === 0) return 'none';
  let sum = 0n;
  for (const { id, currency } of managed) {
    const figures = costs.get(id)?.figures;
    if (!figures || currency !== funds?.currency) return 'unknown';
    sum += BigInt(figures.spentMinor) + BigInt(figures.untilEndMinor);
  }
  return sum <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(sum) : 'unknown';
}
