// Money back and losses of a TikTok account without deposits of its own (Q41.1243, Q41.1202, TADM
// contract section 7). Pure: the caller reads the rows and the balance, and writes what follows. A loss is
// ours; how much may be written off is said by deposit-gap.ts alone. Here a loss is taken back as far as the
// money is seen again. Sums run in BigInt, as in deposit-amount.ts.
import { type AccountMoney, big, max, min, num, putIn } from './deposit-amount.ts';
import { millis, millisOrNaN } from './look-times.ts';

const atLeast0 = (amount: bigint) => max(0n, amount);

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
  if (ask.how === 'lower') wanted = -min(big(ask.monthMinor), big(ask.freeMinor));
  let amount = atLeast0(min(wanted, balance));
  if (input.maxBackMinor !== null) amount = min(amount, atLeast0(big(input.maxBackMinor)));
  return num(-amount);
}

/**
 * The limit for reversing: how much of the losses may still stand now, by the rows as in `putIn`, the known
 * spending and the balance. Money in counts only when it is done: one in doubt may not have arrived, and would
 * hide that the money of a loss lies there again. It never says what may be written off: late figures look like
 * a loss in it (400.00 in, 40.00 a day, one day late: 40.00). `balanceMinor` is what lies there now, with every
 * deposit of the rows in it, and 0 when it cannot be read.
 */
export function lossRoom(a: AccountMoney, balanceMinor: number): number {
  // Without spending and without what is seen, `putIn` is our rows alone.
  const certain = a.rows.filter((row) => row.deltaMinor < 0 || row.state === 'done');
  const rows = putIn({ rows: certain, spentMinor: 0, seenMinor: null }, { losses: 'added_back' });
  const balance = atLeast0(big(balanceMinor));
  return num(atLeast0(big(rows) - big(a.spentMinor) - balance));
}

/**
 * What must be reversed now, 0 or above: the standing losses above `lossRoom`. `unreadSince`: this is the first
 * reading that succeeds since the balance could not be read (a suspended account, a closed one), from that
 * instant on. What was written off since then was written off blind, with a balance taken as 0, so all of it is
 * taken back (Q41.1243, "a reading that succeeds afterwards ... reverses the loss"): what TikTok really kept is
 * proven anew by a dated reading (deposit-gap.ts). By the limit alone, spending that no figure shows yet would
 * look like a loss that stands, and its money would be sent once more.
 */
export function lossToReverse(
  a: AccountMoney,
  balanceMinor: number,
  unreadSince: string | null = null,
): number {
  const since = unreadSince === null ? null : millis(unreadSince);
  let standing = 0n;
  let blind = 0n;
  for (const row of a.rows) {
    if (row.cause !== 'loss' || row.state !== 'done') continue;
    standing -= big(row.deltaMinor);
    // A loss of which nobody knows when it was booked counts as blind: an instant that cannot be read is no proof.
    const before = row.endedAt !== null && since !== null && millisOrNaN(row.endedAt) < since;
    if (since !== null && !before) blind -= big(row.deltaMinor);
  }
  const aboveLimit = standing - big(lossRoom(a, balanceMinor));
  return num(atLeast0(max(aboveLimit, min(standing, blind))));
}

/**
 * Q41.1202: what may still lie there when nobody looks any more. A balance that was read after the last
 * deposit ended and after the last pause, while no deposit in is in doubt, proves it: exactly that much, and
 * 0 when it was 0. Else "at most": what was put in, the losses added back, above known spending; tax that
 * TikTok took is still in that.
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
  const atMost = num(atLeast0(put - big(a.spentMinor)));
  const { balance } = facts;
  // A deposit is done and nobody says when: that the reading came after it is not known.
  const unknownEnd =
    facts.lastDepositEndedAt === null &&
    a.rows.some((row) => row.cause !== 'loss' && row.state === 'done');
  // A balance below 0 counts as 0. An instant that cannot be read compares as false, so it proves nothing.
  if (balance === null || unknownEnd) return atMost;
  const readAt = millisOrNaN(balance.readAt);
  const readAfter = (at: string | null) =>
    at === null ? !Number.isNaN(readAt) : readAt > millisOrNaN(at);
  const inDoubt = a.rows.some(
    (row) =>
      row.deltaMinor > 0 &&
      row.cause !== 'loss' &&
      (row.state === 'sending' ||
        row.state === 'unknown' ||
        (row.state === 'failed' && row.failedHow === 'silence')),
  );
  const proven = readAfter(facts.lastDepositEndedAt) && readAfter(facts.lastPauseAt) && !inDoubt;
  return proven ? num(atLeast0(big(balance.minor))) : atMost;
}
