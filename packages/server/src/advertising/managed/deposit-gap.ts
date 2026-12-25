// What may be written off, and nothing else says it (Q41.1243, TADM contract sections 6, point 31, and 7).
// TikTok takes tax out of the balance and it stands in no figure, so a low balance alone proves nothing: it may
// be spending that no figure shows yet. Only a reading that is a week old does, held against what was in the
// account when it was made and against the settled figures through its day. Pure; sums run in BigInt, as in
// deposit-amount.ts, and an instant that cannot be read throws.
import { abs, big, type DepositFact, max, num } from './deposit-amount.ts';
import { DAY_MS, millis } from './look-times.ts';

/** The last reading of one day of the account's zone. `askedAt`: when the balance was asked for. */
export interface DatedReading {
  day: string;
  askedAt: string;
  balanceMinor: number;
}

/** A reading proves something only when it is this old. */
const OLD_MS = 7 * DAY_MS;
/** A transfer is in TikTok's list this long after the money moved, at the latest. */
const LISTED_MS = 5 * DAY_MS;
/** What the job bears without a person: at most this many percent of what was spent. */
const JOB_PERCENT = 12n;

const sentBefore = (row: DepositFact, at: number) => row.sentAt !== null && millis(row.sentAt) < at;

/**
 * The newest reading that may prove a gap; null: none yet. All of: it was asked for 7 days ago or earlier; a
 * complete read of TikTok's list (`listReadAt`) began 5 days after it or later, so that late entries are known.
 * That is a read which goes back beyond the reading, as the long one does; the daily look 48 hours back never
 * sees an entry that was listed later than that. And every deposit in that was sent before it had ended before
 * it. `closedUnreadSince`: since when the balance of a closed account cannot be read, or staff closed it by hand;
 * that day counts as a reading of 0, and a deposit in that was sent before it has only to have ended by now.
 */
export function gapReading(input: {
  rows: readonly DepositFact[];
  readings: readonly DatedReading[];
  listReadAt: string | null;
  closedUnreadSince: { day: string; at: string } | null;
  now: string;
}): DatedReading | null {
  const { rows, listReadAt, closedUnreadSince: closed } = input;
  if (listReadAt === null) return null;
  const now = millis(input.now);
  const listed = millis(listReadAt);
  const deposits = rows.filter((row) => row.cause !== 'loss' && row.deltaMinor > 0);
  // A balance that was read holds a deposit for certain only when that had ended before. The 0 of an account
  // nobody can read holds nothing whatever arrived: there a deposit has only to have ended, or one that was on
  // its way when the account closed would keep what TikTok holds from ever being written off.
  const proves = (askedAt: number, unread = false) =>
    askedAt <= now - OLD_MS &&
    listed >= askedAt + LISTED_MS &&
    deposits.every(
      (row) =>
        !sentBefore(row, askedAt) ||
        (row.endedAt !== null && (unread || millis(row.endedAt) < askedAt)),
    );
  let newest: DatedReading | null = null;
  for (const reading of input.readings) {
    const askedAt = millis(reading.askedAt);
    if (!proves(askedAt)) continue;
    if (newest === null || askedAt > millis(newest.askedAt)) newest = reading;
  }
  if (closed && proves(millis(closed.at), true)) {
    if (newest === null || millis(closed.at) > millis(newest.askedAt)) {
      newest = { day: closed.day, askedAt: closed.at, balanceMinor: 0 };
    }
  }
  return newest;
}

/**
 * What left the balance by that reading and is neither spending, nor money back, nor a loss that stands. All
 * that is late, unknown or unclear makes it smaller. `spentThroughMinor`: the spending through the reading's
 * day; null unless the figures of every day up to and with it are settled, and then the gap is 0.
 */
export function gapMinor(input: {
  rows: readonly DepositFact[];
  reading: DatedReading;
  spentThroughMinor: number | null;
}): number {
  const { rows, reading, spentThroughMinor } = input;
  if (spentThroughMinor === null) return 0;
  const askedAt = millis(reading.askedAt);
  let gap = -big(spentThroughMinor) - max(0n, big(reading.balanceMinor));
  let losses = 0n;
  for (const row of rows) {
    const delta = big(row.deltaMinor);
    if (row.cause === 'loss') {
      if (row.state === 'done') losses -= delta;
    } else if (delta > 0n) {
      if (row.state !== 'done' || !row.transfer || !sentBefore(row, askedAt)) continue;
      // It has an entry that may be another deposit's: how much of it arrived is not known.
      if (row.transactionId !== null && row.netMinor === null) continue;
      gap += row.netMinor === null ? delta : max(0n, big(row.netMinor));
    } else {
      // Money back that may have left the account by then, also while nobody knows or says what it was. One of
      // the reading's own instant may be missing in its balance already.
      const never = row.state === 'failed' && row.failedHow !== 'silence';
      if (never || (row.sentAt !== null && millis(row.sentAt) > askedAt)) continue;
      gap -= max(abs(delta), row.movedMinor === null ? 0n : abs(big(row.movedMinor)));
    }
  }
  return num(max(0n, gap - max(0n, losses)));
}

/**
 * What the job may write off by itself: the whole gap, while it and the losses that stand are together no more
 * than tax can be. A larger one waits for a person, and nothing is written off in part.
 */
export function autoWriteOff(input: {
  gapMinor: number;
  spentThroughMinor: number;
  standingMinor: number;
}): number {
  const gap = max(0n, big(input.gapMinor));
  // Whole units: the division rounds down.
  const most =
    (big(input.spentThroughMinor) * JOB_PERCENT) / 100n - max(0n, big(input.standingMinor));
  return gap <= most ? num(gap) : 0;
}
