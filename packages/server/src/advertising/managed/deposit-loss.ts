// Money back and losses of a TikTok account without deposits of its own (Q41.1243, Q41.1202, TADM
// contract section 7). Pure: the caller reads the rows and the balance, and writes what follows. A loss is
// ours, so it is never more than what is missing for certain by our own count, and it is taken back as far
// as the money is seen again. Sums run in BigInt, as in deposit-amount.ts.
import { type AccountMoney, big, num, putIn } from './deposit-amount.ts';

const atLeast0 = (amount: bigint) => (amount < 0n ? 0n : amount);
const lower = (first: bigint, second: bigint) => (first < second ? first : second);

/**
 * How much to ask back: 0 or below, at most the balance and what the platform gives back in one go. When
 * it may be asked at all is not decided here.
 */
export function amountBack(input: {
  ask:
    | { how: 'all' }
    | { how: 'amount'; minor: number }
    | { how: 'lower'; monthMinor: number; freeMinor: number };
  balanceMinor: number;
  maxBackMinor: number | null;
}): number {
  const { ask } = input;
  const balance = atLeast0(big(input.balanceMinor));
  let wanted = balance;
  if (ask.how === 'amount') wanted = big(ask.minor);
  if (ask.how === 'lower') wanted = -lower(big(ask.monthMinor), big(ask.freeMinor));
  let amount = atLeast0(lower(wanted, balance));
  if (input.maxBackMinor !== null) amount = lower(amount, atLeast0(big(input.maxBackMinor)));
  return num(-amount);
}

/**
 * The most that may be written off in all: deposits in less deposits back, known spending and balance. The
 * rows count as in `putIn`, so that a loss never exceeds what that count holds; losses are no part of it.
 * `balanceMinor` is what lies there now, with every deposit of the rows in it, and 0 when it cannot be read.
 */
export function lossRoom(a: AccountMoney, balanceMinor: number): number {
  // Without spending and without what is seen, `putIn` is our rows alone.
  const rows = putIn({ rows: a.rows, spentMinor: 0, seenMinor: null }, { losses: 'added_back' });
  const balance = atLeast0(big(balanceMinor));
  return num(atLeast0(big(rows) - big(a.spentMinor) - balance));
}

/** What must be reversed now, 0 or above: the standing losses above `lossRoom`. */
export function lossToReverse(a: AccountMoney, balanceMinor: number): number {
  let standing = 0n;
  for (const row of a.rows) {
    if (row.cause === 'loss' && row.state === 'done') standing -= big(row.deltaMinor);
  }
  return num(atLeast0(standing - big(lossRoom(a, balanceMinor))));
}

/**
 * Q41.1202: what may still lie there when nobody looks any more. 0 when a later reading of 0 proves that
 * nothing does; else what was put in, the losses added back, above known spending.
 */
export function leftMinor(
  a: AccountMoney,
  facts: {
    balance: { minor: number; readAt: string } | null;
    lastDepositEndedAt: string | null;
    lastPauseAt: string | null;
  },
): number {
  const put = big(putIn(a, { losses: 'added_back' }));
  const left = num(atLeast0(put - big(a.spentMinor)));
  const { balance } = facts;
  // A deposit is done and nobody says when: that the reading came after it is not known.
  const unknownEnd =
    facts.lastDepositEndedAt === null &&
    a.rows.some((row) => row.cause !== 'loss' && row.state === 'done');
  // A balance below 0 counts as 0. An instant that cannot be read compares as false, so it proves nothing.
  if (balance === null || big(balance.minor) > 0n || unknownEnd) return left;
  const readAt = Date.parse(balance.readAt);
  const readAfter = (at: string | null) =>
    at === null ? !Number.isNaN(readAt) : readAt > Date.parse(at);
  const inDoubt = a.rows.some(
    (row) =>
      row.deltaMinor > 0 &&
      row.cause !== 'loss' &&
      (row.state === 'sending' ||
        row.state === 'unknown' ||
        (row.state === 'failed' && row.failedHow === 'silence')),
  );
  const empty = readAfter(facts.lastDepositEndedAt) && readAfter(facts.lastPauseAt) && !inDoubt;
  return empty ? 0 : left;
}
