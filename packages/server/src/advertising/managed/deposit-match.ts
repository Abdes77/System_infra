// TikTok's list of transfers against our deposits (Q41.1242), and what silence means. An entry is given
// to exactly one row or to none, a row to at most one entry, and a lost transfer is never sent again.
// Pure: the answer does not depend on the order of the input.
import type { DepositFact } from './deposit-amount.ts';
import { DAY_MS, isDayAfter, MIN_READS, millis } from './look-times.ts';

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
function nearest(
  rows: readonly DepositFact[],
  entry: TransferEntry,
  rankOf: typeof rank = rank,
): DepositFact | undefined {
  const at = millis(entry.at);
  const candidates = rows.flatMap((row) => {
    const group = rankOf(row, entry);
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
 * The amounts of the rows whose entry this one of money back may be although they do not fit it. Its own row
 * may have taken the entry of another one, which was alike and listed first; then that other row, or one
 * further on, stands without an entry although its own was read. Empty when no row that has an entry fits:
 * then its own row still waits for it, or it is none of ours. `found`: the entries given in this call.
 */
function amountsAstray(
  own: readonly DepositFact[],
  found: ReadonlyMap<string, TransferEntry>,
  entry: TransferEntry,
): ReadonlySet<number> {
  const taken = own.filter((row) => row.transactionId !== null || found.has(row.id));
  const amounts = new Set([entry.deltaMinor, entry.outOfCenterMinor]);
  const latest = millis(entry.at) + EARLY_MS;
  const fits = (row: DepositFact) =>
    amounts.has(row.deltaMinor) && row.sentAt !== null && millis(row.sentAt) <= latest;
  if (!taken.some(fits)) return new Set();
  // From row to row: the entry that took a place, with tax or without, may belong to a row of its amounts.
  for (let before = 0; before < amounts.size; ) {
    before = amounts.size;
    for (const row of taken) {
      if (!amounts.has(row.deltaMinor)) continue;
      const other = found.get(row.id);
      amounts.add(other?.deltaMinor ?? row.netMinor ?? row.deltaMinor);
      amounts.add(other?.outOfCenterMinor ?? row.movedMinor ?? row.deltaMinor);
    }
  }
  return amounts;
}

/**
 * The done row of ours that an entry of money back proves. Such a row counts as returned already, so the entry
 * may prove something else (`outside`, or a transfer that perhaps never happened) only when it is none of
 * theirs; else two movements count as three, and the third is sent again. When it is not certain, a done row
 * without an entry takes it, whenever that was sent: at worst too little counts as returned until the list has
 * the rest. The row of the amount without tax goes first, or another one hides the tax that the entry shows.
 * Never for money in: there a row too many only holds money, and a row too few would send it.
 */
function doneBack(
  rows: readonly DepositFact[],
  open: readonly DepositFact[],
  found: ReadonlyMap<string, TransferEntry>,
  entry: TransferEntry,
): DepositFact | undefined {
  const ours = (row: DepositFact) =>
    row.deltaMinor < 0 && row.cause !== 'loss' && row.cause !== 'outside';
  const astray = amountsAstray(rows.filter(ours), found, entry);
  return nearest(open, entry, (row) => {
    if (row.state !== 'done' || !ours(row) || row.transactionId !== null) return null;
    const fits = rank(row, entry) !== null;
    if (!fits && !astray.has(row.deltaMinor)) return null;
    return (row.deltaMinor === entry.deltaMinor ? 0 : 2) + (fits ? 0 : 1);
  });
}

/** A deposit in of ours that may have arrived: not refused for certain, and not called failed by staff. */
function mayHaveArrived(one: DepositFact): boolean {
  if (one.cause === 'loss' || one.cause === 'outside' || one.sentAt === null) return false;
  if (one.state === 'failed') return one.failedHow === 'silence';
  return one.state === 'done' || one.state === 'sending' || one.state === 'unknown';
}

/**
 * TikTok's amount without tax for the row an entry is given to; null when it proves no tax inside that deposit.
 * In 16 and in 18; 16 arrived and 18 were taken: that may be the first with tax on top, and then all of the
 * second is still on its way. So the entry proves tax inside its row only when it can be no deposit's that asked
 * for just what arrived. Either none of them was sent by then. Or each of them, whenever it was sent, holds an
 * entry that can only belong to one of them: just its amount without tax, or tax inside it that was proven the
 * same way; then they are as many as their entries, and this one is left over. An entry that shows tax on top of
 * such a deposit, or one that proved nothing, may be another deposit's: in 14, 16 and 18 with 2 on top of the
 * first two, the entry of the 14 can go to the 16 and the entry of the 16 to the 18, and 46 would count where 48
 * lie. Until then the row counts whole; the same entry proves the tax when it is read again.
 */
function provenNet(
  row: DepositFact,
  rows: readonly DepositFact[],
  given: ReadonlyMap<string, { entry: TransferEntry; netMinor: number | null }>,
  entry: TransferEntry,
): number | null {
  if (entry.deltaMinor <= 0 || entry.deltaMinor >= row.deltaMinor) return entry.deltaMinor;
  // Less arrived than was asked for, and what was taken is not what was asked for either: an entry known by its
  // id whose amounts are not this deposit's. What it means nobody knows.
  if (entry.outOfCenterMinor !== row.deltaMinor) return null;
  const asked = rows.filter(
    (one) => one.id !== row.id && one.deltaMinor === entry.deltaMinor && mayHaveArrived(one),
  );
  const latest = millis(entry.at) + EARLY_MS;
  if (!asked.some((one) => one.sentAt !== null && millis(one.sentAt) <= latest)) {
    return entry.deltaMinor;
  }
  const waits = asked.some((one) => {
    const now = given.get(one.id);
    const held = one.transactionId !== null;
    const moved = now ? now.entry.outOfCenterMinor : held ? one.movedMinor : null;
    const net = now ? now.netMinor : held ? one.netMinor : null;
    return !(moved === one.deltaMinor && net !== null && net > 0 && net <= one.deltaMinor);
  });
  return waits ? null : entry.deltaMinor;
}

/**
 * accountId: the platform's id that was asked for; an entry of another account throws. `rows` are the
 * deposits of that account. A pair found by the transaction id is in `matched` too, so that an entry
 * stored before is not inserted twice. An entry the list repeats is taken once. `netMinor` is what is stored of a
 * pair as TikTok's amount without tax.
 */
export function matchTransfers(
  accountId: string,
  rows: readonly DepositFact[],
  entries: readonly TransferEntry[],
): {
  matched: { depositId: string; entry: TransferEntry; netMinor: number | null }[];
  outside: TransferEntry[];
} {
  if (entries.some((entry) => entry.accountId !== accountId)) {
    throw new Error('the list holds an entry of another account');
  }
  const matched: ReturnType<typeof matchTransfers>['matched'] = [];
  const outside: TransferEntry[] = [];
  const open = [...rows].sort((a, b) => compare(a.id, b.id));
  const found = new Map<string, TransferEntry>();
  const given = new Map<string, { entry: TransferEntry; netMinor: number | null }>();
  const seen = new Set<string>();

  for (const entry of [...entries].sort(byTime)) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const row =
      open.find((candidate) => candidate.transactionId === entry.id) ??
      (entry.transfer && entry.deltaMinor < 0 ? doneBack(rows, open, found, entry) : undefined) ??
      (entry.transfer ? nearest(open, entry) : undefined);
    if (row) {
      found.set(row.id, entry);
      open.splice(open.indexOf(row), 1);
      const netMinor = row.netMinor ?? provenNet(row, rows, given, entry);
      given.set(row.id, { entry, netMinor });
      matched.push({ depositId: row.id, entry, netMinor });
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
  const dayAfter = (at: string) => isDayAfter({ sentAt, at, pausedSeconds });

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
