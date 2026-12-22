// The figures of all accounts together (Q41.114): `worstCase` per account, what the total of a month is in
// one currency, and what funds the managed accounts need. The guard, the watchdog and `fundedUntil` ask
// these; none of them adds or converts by itself.
//
// Whatever cannot be known is said, never left out of a sum: a sum that lacks an account is too low.
import { isCurrency, isRate } from '@erp/money';
import { convertUp } from './convert.ts';
import type { GuardAccount, GuardInput } from './guard.ts';
import { type AccountCost, accountCost, type SpendInput } from './spend.ts';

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

/** The most all accounts together can cost this month (`minor`) or next month (`nextMinor`). */
export function monthTotal(
  input: Total & Pick<GuardInput, 'accounts'>,
  costs: AccountCosts,
  month: 'minor' | 'nextMinor',
): MonthTotal {
  const noRate: string[] = [];
  let isKnown = true;
  let isTooLarge = false;
  let sum = 0n;
  for (const account of [...input.accounts].sort(byId)) {
    const figures = costs.get(account.id)?.figures;
    if (!figures) {
      isKnown = false;
      continue;
    }
    const minor = inTotalCurrency(input, account, figures[month]);
    if (minor !== null) sum += BigInt(minor);
    else if (hasRate(input, account.currency)) isTooLarge = true;
    else noRate.push(account.id);
  }
  if (sum > BigInt(Number.MAX_SAFE_INTEGER)) isTooLarge = true;
  const minor = isKnown && !isTooLarge && noRate.length === 0 ? Number(sum) : null;
  return { minor, noRate, isTooLarge };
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
