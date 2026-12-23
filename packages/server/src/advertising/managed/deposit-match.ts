// TikTok's list of transfers against our deposits (Q41.1242), and what silence means. An entry is given
// to exactly one row or to none, a row to at most one entry, and a lost transfer is never sent again.
// Pure: the answer does not depend on the order of the input.
import type { DepositFact } from './deposit-amount.ts';
import { allowedMs, DAY_MS, millis } from './look-times.ts';

/** One line of TikTok's list. deltaMinor without tax, outOfCenterMinor with it, both with the sign of the movement. */
export interface TransferEntry {
  id: string;
  accountId: string;
  deltaMinor: number;
  outOfCenterMinor: number;
  at: string;
  /** False: TikTok does not say that this type is a transfer. Never matched by amount. */
  transfer: boolean;
}

/** An entry may carry a time this long before the one we sent its row at. */
const EARLY_MS = 10 * 60_000;
/** A row called failed may still be found by an entry this long after it was sent. */
const LATE_MS = 35 * DAY_MS;
const LONG_BACK_MS = 35 * DAY_MS;
const SHORT_BACK_MS = 2 * DAY_MS;
const LONG_EVERY_MS = 7 * DAY_MS;
const MIN_READS = 3;

const compare = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);

function byTime(a: TransferEntry, b: TransferEntry): number {
  return (
    compare(millis(a.at), millis(b.at)) ||
    compare(a.id, b.id) ||
    compare(Number(a.transfer), Number(b.transfer)) ||
    compare(a.deltaMinor, b.deltaMinor) ||
    compare(a.outOfCenterMinor, b.outOfCenterMinor)
  );
}

/** Lower is preferred: an open or done row before a failed one; null: not this entry's row. */
function rank(row: DepositFact, entry: TransferEntry): number | null {
  if (row.transactionId !== null || row.sentAt === null) return null;
  if (row.cause === 'loss' || row.cause === 'outside') return null;
  if (row.deltaMinor !== entry.deltaMinor && row.deltaMinor !== entry.outOfCenterMinor) return null;
  const before = millis(entry.at) - millis(row.sentAt);
  if (before < -EARLY_MS) return null;
  if (row.state === 'done' || row.state === 'sending' || row.state === 'unknown') {
    // Money back: a done row counts as returned already, so it takes the entry first. Else an entry
    // could confirm a second transfer that never happened, and both would count as returned.
    return row.deltaMinor < 0 && row.state !== 'done' ? 1 : 0;
  }
  const lost = row.state === 'failed' && (row.failedHow === 'silence' || row.failedHow === 'staff');
  return lost && before <= LATE_MS ? 2 : null;
}

/** The row an amount speaks for: by rank, then the nearest in time, the older, the lower id. */
function nearest(rows: readonly DepositFact[], entry: TransferEntry): DepositFact | undefined {
  const at = millis(entry.at);
  const candidates = rows.flatMap((row) => {
    const group = rank(row, entry);
    if (group === null || row.sentAt === null) return [];
    const sent = millis(row.sentAt);
    return [{ row, group, distance: Math.abs(at - sent), sent }];
  });
  candidates.sort(
    (a, b) =>
      compare(a.group, b.group) ||
      compare(a.distance, b.distance) ||
      compare(a.sent, b.sent) ||
      compare(a.row.id, b.row.id),
  );
  return candidates[0]?.row;
}

/**
 * accountId: the platform's id that was asked for; an entry of another account throws. `rows` are the
 * deposits of that account. A pair found by the transaction id is in `matched` too, so that an entry
 * stored before is not inserted twice. An entry the list repeats is taken once.
 */
export function matchTransfers(
  accountId: string,
  rows: readonly DepositFact[],
  entries: readonly TransferEntry[],
): {
  matched: { depositId: string; entry: TransferEntry }[];
  outside: TransferEntry[];
} {
  if (entries.some((entry) => entry.accountId !== accountId)) {
    throw new Error('the list holds an entry of another account');
  }
  const matched: { depositId: string; entry: TransferEntry }[] = [];
  const outside: TransferEntry[] = [];
  const open = [...rows].sort((a, b) => compare(a.id, b.id));
  const seen = new Set<string>();

  for (const entry of [...entries].sort(byTime)) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const row =
      open.find((candidate) => candidate.transactionId === entry.id) ??
      (entry.transfer ? nearest(open, entry) : undefined);
    if (row) {
      open.splice(open.indexOf(row), 1);
      matched.push({ depositId: row.id, entry });
    } else {
      outside.push(entry);
    }
  }
  return { matched, outside };
}

/**
 * What a transfer without an answer means while the list does not have it. `silence` only when the
 * reads, the time and the balance all speak for it; staff are asked also when 24 allowed hours brought
 * fewer than three complete reads.
 */
export function judgeDoubt(input: {
  deltaMinor: number;
  sentAt: string;
  balanceBeforeMinor: number;
  /** Highest (money in) or lowest (money back) reading since sentAt; null: none. */
  balanceSinceMinor: number | null;
  completeReads: number;
  lastCompleteAt: string | null;
  now: string;
  pausedSeconds: number;
}): 'wait' | 'silence' | 'ask_staff' {
  const { sentAt, pausedSeconds, deltaMinor, balanceSinceMinor: since } = input;
  const dayAfter = (at: string) => allowedMs({ sentAt, at, pausedSeconds }) >= DAY_MS;

  if (input.completeReads < MIN_READS) return dayAfter(input.now) ? 'ask_staff' : 'wait';
  if (input.lastCompleteAt === null || !dayAfter(input.lastCompleteAt)) return 'wait';
  const arrived =
    since !== null &&
    (deltaMinor > 0
      ? since > input.balanceBeforeMinor
      : since <= input.balanceBeforeMinor + deltaMinor);
  return arrived ? 'ask_staff' : 'silence';
}

/** From when the list is read: the daily look, the weekly long one, a closed account. */
export function readListFrom(input: {
  lastCompleteAt: string | null;
  lastLongAt: string | null;
  now: string;
}): string {
  const now = millis(input.now);
  const longBack = now - LONG_BACK_MS;
  if (input.lastCompleteAt === null) return new Date(longBack).toISOString();
  const short = millis(input.lastCompleteAt) - SHORT_BACK_MS;
  const long = input.lastLongAt === null || now - millis(input.lastLongAt) >= LONG_EVERY_MS;
  // The long look never starts later than the short one: a long gap in reading is not skipped.
  return new Date(long ? Math.min(longBack, short) : short).toISOString();
}
