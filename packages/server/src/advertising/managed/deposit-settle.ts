// What a reading of the balance, a complete list of TikTok, a word of staff and a loss change in our rows
// (Q41.1240, Q41.1242, Q41.1243; TADM contract sections 6, points 14, 31 and 36, and 7, `deposit-settle`).
// Everything works inside the caller's transaction with the rows of the account locked; the store writes
// (deposit-store.ts). Money that turns up takes a loss back in the same transaction.
//
// The caller owns the change: one audit row with ids, codes and states, never the note or an amount; tasks are
// put after the transaction. When money back was found, the balance is to be read again in the same run: until
// then `seen_minor` may still hold it.
import type { TenantWriteTx } from '@erp/db';
import { localDay } from '@erp/money';
import { abs, big, type DepositFact, max, num, sizeOf } from './deposit-amount.ts';
import { autoWriteOff, type DatedReading, gapMinor, gapReading } from './deposit-gap.ts';
import { lossToReverse } from './deposit-loss.ts';
import { matchTransfers, type TransferEntry } from './deposit-match.ts';
import {
  accountOf,
  type BalanceRow,
  balanceWithRows,
  blindSince,
  endRow,
  entryColumns,
  giveEntry,
  insertRow,
  lowerBase,
  noteReading,
  noteTransfersRead,
  type ReadingInput,
  readAccount,
  type StoredAccount,
} from './deposit-store.ts';
import { DAY_MS, instant, millis } from './look-times.ts';

/** The list holds an entry of another account: nothing of it may be written. */
export class ForeignEntry extends Error {}

/** Money moves at most this long after it was sent. */
const MOVES_MS = 5 * DAY_MS;
/** It is in TikTok's list at most this long after it moved. */
const LISTED_MS = 5 * DAY_MS;
/** An entry may carry a time this long before the one its row was sent at, as in deposit-match.ts. */
const EARLY_MS = 10 * 60_000;
/** A deposit that ended sooner after it was sent ended by the answer of its call: the first look comes later. */
const ANSWER_MS = 5 * 60_000;

/** A deposit of ours: no loss, and none that only the list told us of. */
const isOwn = (row: DepositFact) => row.cause !== 'loss' && row.cause !== 'outside';
const movedAt = (at: string, timeZone: string) => ({
  month: localDay(new Date(millis(at)), timeZone).slice(0, 7),
  at,
});

// ---------- losses ----------

/** A movement that is found in this transaction, and when the money moved. */
interface Found {
  depositId: string;
  at: string;
}

/**
 * The last balance as `lossToReverse` wants it: with every deposit in of `rows`, 0 when nobody can read it. Money
 * back that is found now and moved since was still in it.
 */
function lastBalance(
  balance: BalanceRow | null,
  rows: readonly DepositFact[],
  found: readonly Found[],
): number {
  const { balanceMinor = null, balanceReadAt: askedAt = null } = balance ?? {};
  // The zone only names the day of the blindness, which nobody asks for here.
  if (balanceMinor === null || askedAt === null || blindSince(balance, 'UTC') !== null) return 0;
  let minor = big(balanceWithRows(rows, { askedAt, balanceMinor }));
  const read = millis(askedAt);
  for (const { depositId, at } of found) {
    const row = rows.find((one) => one.id === depositId);
    if (row === undefined || row.deltaMinor > 0 || row.state !== 'done' || !row.transfer) continue;
    if (millis(at) >= read) minor -= sizeOf(row);
  }
  return num(minor);
}

/**
 * Reverses the losses above their limit, and answers how much, 0 or above. `balanceMinor` holds every row of
 * the account. `unreadSince`: only by `applyReading`, else null.
 */
export async function correctLosses(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    spentMinor: number;
    balanceMinor: number;
    unreadSince: string | null;
    now: string;
  },
): Promise<number> {
  const { accountId, spentMinor, balanceMinor, unreadSince, now } = input;
  const { rows, currency } = await readAccount(tx, accountId, 'for update');
  const minor = lossToReverse({ rows, spentMinor, seenMinor: null }, balanceMinor, unreadSince);
  if (minor === 0 || currency === null) return 0;
  await bookLoss(tx, { accountId, currency, deltaMinor: minor, note: null, now });
  return minor;
}

/** A loss below 0, its reversal above; the figures of the month follow in the same transaction. */
async function bookLoss(
  tx: TenantWriteTx,
  loss: {
    accountId: string;
    currency: string;
    deltaMinor: number;
    note: string | null;
    now: string;
  },
): Promise<void> {
  await insertRow(tx, { ...loss, cause: 'loss', entry: null });
  await lowerBase(tx, { accountId: loss.accountId, byMinor: -loss.deltaMinor, moved: null });
}

// ---------- a reading of the balance ----------

/**
 * The one way a reading is stored. Older than the one that stands: nothing. The losses are corrected first,
 * because `out_minor` has to count the reversal and the mark of a suspension goes with the reading.
 */
export async function applyReading(
  tx: TenantWriteTx,
  input: ReadingInput,
): Promise<{ written: boolean; reversedMinor: number }> {
  const { accountId, balanceMinor, spentMinor, timeZone, now } = input;
  const askedAt = instant(input.askedAt);
  const { rows, balance } = await readAccount(tx, accountId, 'for update');
  const stands = balance?.balanceReadAt ?? null;
  if (stands !== null && askedAt < stands) return { written: false, reversedMinor: 0 };
  let reversedMinor = 0;
  if (!input.suspended) {
    reversedMinor = await correctLosses(tx, {
      accountId,
      spentMinor,
      balanceMinor: balanceWithRows(rows, { askedAt, balanceMinor }),
      unreadSince: blindSince(balance, timeZone)?.at ?? null,
      now,
    });
  }
  return { written: await noteReading(tx, input), reversedMinor };
}

// ---------- a list of TikTok that was read to its end ----------

/** A deposit in of ours that was sent and not refused for certain: an entry of the list may be its own. */
type SentIn = DepositFact & { sentAt: string };
const isSentIn = (row: DepositFact): row is SentIn =>
  isOwn(row) &&
  row.deltaMinor > 0 &&
  row.sentAt !== null &&
  row.state !== 'ready' &&
  row.failedHow !== 'answer';
const amountsOf = (row: DepositFact) =>
  [row.deltaMinor, row.movedMinor, row.netMinor].filter((amount) => amount !== null);
const lastSent = (deposits: readonly SentIn[]) =>
  Math.max(...deposits.map((row) => millis(row.sentAt)));

/**
 * This deposit in and, from one to the next, each one that may have taken the entry of a tied one: sent before
 * that money could no longer move, and with an amount in common, or with an entry of which nobody knows whose
 * it is. "The same amount" is not enough: the entry of 14.00 with 2.00 tax on top goes to a deposit of 16.00.
 */
function tiedTo(rows: readonly DepositFact[], depositId: string): SentIn[] {
  let open = rows.filter(isSentIn);
  const tied: SentIn[] = [];
  const amounts = new Set<number>();
  const isTied = (row: SentIn) =>
    millis(row.sentAt) <= lastSent(tied) + MOVES_MS + EARLY_MS &&
    ((row.transactionId !== null && row.netMinor === null) ||
      amountsOf(row).some((amount) => amounts.has(amount)));
  let next = open.find((row) => row.id === depositId);
  if (next === undefined) throw new Error('no deposit in that was sent');
  while (next !== undefined) {
    const row: SentIn = next;
    tied.push(row);
    for (const amount of amountsOf(row)) amounts.add(amount);
    open = open.filter((one) => one !== row);
    next = open.find(isTied);
  }
  return tied;
}

/**
 * From when on a read of the list 35 days back has shown the entry of this deposit in, if there is one, also
 * when entries went round between deposits: 10 days after the last deposit tied to it was sent.
 */
export function listedFrom(rows: readonly DepositFact[], depositId: string): string {
  return new Date(lastSent(tiedTo(rows, depositId)) + MOVES_MS + LISTED_MS).toISOString();
}

/**
 * From when on nothing of this deposit in is on its way, nor of one that was ended by an entry which may be
 * this one's. One that TikTok's answer ended at once has arrived, whoever's entry it holds.
 */
function arrivedFrom(rows: readonly DepositFact[], depositId: string): string {
  const late = tiedTo(rows, depositId).filter(
    (row) =>
      row.id === depositId ||
      (row.transactionId !== null &&
        row.endedAt !== null &&
        millis(row.endedAt) - millis(row.sentAt) >= ANSWER_MS),
  );
  return new Date(lastSent(late) + MOVES_MS).toISOString();
}

/**
 * Money back of which the amount with tax does not say that anything came to us ends no deposit back, or it
 * would count as returned: it becomes an unclear row, which has not come back until staff say so.
 */
const believed = (entry: TransferEntry): TransferEntry =>
  entry.deltaMinor < 0 && entry.outOfCenterMinor >= 0 ? { ...entry, transfer: false } : entry;

/** A deposit of ours as the list finds it, with the entry and the `net_minor` that are to be written. */
interface Pair {
  row: DepositFact;
  entry: TransferEntry;
  netMinor: number | null;
}

/**
 * Pure: what a complete list writes. A row that is known by its id is among the pairs only when it is ours and
 * the entry brings its amount without tax at last. `long`: the read began 35 days back. Then, once every entry
 * that could be meant is known, less than was asked for is what arrived, whoever's entry it is: each entry
 * counts in its own row. Else such a deposit would hold the customer's money for ever.
 */
export function planTransfers(
  externalId: string,
  rows: readonly DepositFact[],
  list: { entries: readonly TransferEntry[]; askedAt: string; long: boolean },
): { pairs: Pair[]; outside: TransferEntry[] } {
  const { matched, outside } = matchTransfers(externalId, rows, list.entries.map(believed));
  const pairs: Pair[] = [];
  for (const { depositId, entry, netMinor } of matched) {
    const row = rows.find((one) => one.id === depositId);
    if (row === undefined || !isOwn(row)) continue;
    if (row.transactionId !== null && row.netMinor !== null) continue;
    const columns = entryColumns(entry, netMinor, row.deltaMinor);
    pairs.push({ row, entry, netMinor: columns?.netMinor ?? null });
  }
  if (list.long) {
    const written = new Map(pairs.map((pair) => [pair.row.id, pair]));
    const now = rows.map((row): DepositFact => {
      const pair = written.get(row.id);
      if (pair === undefined) return row;
      const { entry, netMinor } = pair;
      const movedMinor = entryColumns(entry, netMinor, row.deltaMinor)?.movedMinor ?? null;
      const known = { transactionId: entry.id, movedMinor, netMinor };
      return { ...row, state: 'done', failedHow: null, ...known };
    });
    const askedAt = millis(list.askedAt);
    for (const pair of pairs) {
      const { row, entry, netMinor } = pair;
      const lessArrived = entry.deltaMinor > 0 && entry.deltaMinor < row.deltaMinor;
      if (netMinor !== null || !lessArrived || entry.outOfCenterMinor !== row.deltaMinor) continue;
      if (millis(listedFrom(now, row.id)) <= askedAt) pair.netMinor = entry.deltaMinor;
    }
  }
  return {
    pairs: pairs.filter(({ row, netMinor }) => row.transactionId === null || netMinor !== null),
    // One that moved nothing makes no row.
    outside: outside.filter((entry) => entryColumns(entry, entry.deltaMinor, null) !== null),
  };
}

/** What the account cost us: tax that entries proved, and the losses that stand. */
function ourCost(rows: readonly DepositFact[]): number {
  let cost = 0n;
  let losses = 0n;
  for (const row of rows) {
    if (row.state !== 'done') continue;
    if (row.cause === 'loss') losses -= big(row.deltaMinor);
    else if (row.transfer && row.movedMinor !== null && row.netMinor !== null) {
      cost += abs(big(row.movedMinor)) - abs(big(row.netMinor));
    }
  }
  return num(cost + max(0n, losses));
}

/**
 * A list of transfers that was read to its end; `askedAt`: when the read began. Every pair and every new entry
 * is written, or nothing: an entry of another account throws `ForeignEntry` before anything is touched. The
 * same list again changes nothing. `done`: the deposits of ours that ended or got their entry or its proof;
 * `outside`: the new rows; `ourCostMinor`: of the whole account, afterwards.
 */
export async function applyTransfers(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    /** TikTok's id of the account that was asked for. */
    externalId: string;
    currency: string;
    timeZone: string;
    entries: readonly TransferEntry[];
    spentMinor: number;
    askedAt: string;
    long: boolean;
    now: string;
  },
): Promise<{ done: string[]; outside: string[]; ourCostMinor: number; reversedMinor: number }> {
  const { accountId, externalId, currency, timeZone, spentMinor, long, now } = input;
  if (input.entries.some((entry) => entry.accountId !== externalId)) {
    throw new ForeignEntry('the list holds an entry of another account');
  }
  const { rows, balance } = await readAccount(tx, accountId, 'for update');
  const plan = planTransfers(externalId, rows, input);
  const readAt = balance?.balanceReadAt ?? null;
  const found: Found[] = [];
  let provenMinor = 0n;
  for (const { row, entry, netMinor } of plan.pairs) {
    const ended = await endRow(tx, {
      depositId: row.id,
      from: row.state,
      sentAt: row.sentAt,
      to: 'done',
      failedHow: null,
      entry,
      netMinor,
      note: null,
      nextAt: null,
      now,
    });
    if (ended === null) throw new Error('a locked deposit was changed');
    if (row.transactionId === null) found.push({ depositId: row.id, at: entry.at });
    if (row.deltaMinor > 0) {
      if (row.state === 'done') provenMinor += max(0n, sizeOf(row) - sizeOf(ended));
    } else if (row.state === 'failed' && row.endedAt !== null) {
      // One that was in doubt at the last reading counts as returned in `out_minor` already.
      const counted = readAt === null || row.endedAt < readAt;
      const byMinor = num(sizeOf(ended));
      if (counted) await lowerBase(tx, { accountId, byMinor, moved: movedAt(entry.at, timeZone) });
    }
  }
  const outside: string[] = [];
  for (const entry of plan.outside) {
    const { deltaMinor } = entry;
    const row = { accountId, deltaMinor, currency, cause: 'outside', entry, note: null } as const;
    const made = await insertRow(tx, { ...row, now });
    outside.push(made.id);
    found.push({ depositId: made.id, at: entry.at });
    if (made.deltaMinor < 0 && made.transfer) {
      const moved = movedAt(entry.at, timeZone);
      await lowerBase(tx, { accountId, byMinor: num(sizeOf(made)), moved });
    }
  }
  if (provenMinor > 0n) {
    await lowerBase(tx, { accountId, byMinor: num(provenMinor), moved: null });
  }
  await noteTransfersRead(tx, { accountId, readAt: input.askedAt, long, now });
  const done = plan.pairs.map((pair) => pair.row.id);
  const reversedMinor =
    done.length + outside.length > 0
      ? await correctAfter(tx, { accountId, spentMinor, found, now })
      : 0;
  const { rows: written } = await readAccount(tx, accountId);
  return { done, outside, ourCostMinor: ourCost(written), reversedMinor };
}

/** The losses after rows were written without a reading, by the last balance. */
async function correctAfter(
  tx: TenantWriteTx,
  input: { accountId: string; spentMinor: number; found: readonly Found[]; now: string },
): Promise<number> {
  const { accountId, spentMinor, found, now } = input;
  const { rows, balance } = await readAccount(tx, accountId, 'for update');
  const balanceMinor = lastBalance(balance, rows, found);
  return correctLosses(tx, { accountId, spentMinor, balanceMinor, unreadSince: null, now });
}

// ---------- a word of staff ----------

export type SettleRefusal = 'not_found' | 'not_open' | 'twin_open' | 'no_entry';
export interface Word {
  depositId: string;
  was: 'done' | 'failed';
  /** The `outside` row whose entry is this deposit's. */
  entryOf: string | null;
}
export type Refused = {
  ok: false;
  why: SettleRefusal;
  /** When `twin_open` can end; else null. */
  from: string | null;
};
export type Settled<T> = T | Refused;

const refuse = (why: SettleRefusal, from: string | null = null): Refused => ({
  ok: false,
  why,
  from,
});
const ALLOWED = { ok: true } as const;

/** What the rule needs of a stored account. */
type Settleable = Pick<StoredAccount, 'rows'> & {
  balance: Pick<BalanceRow, 'transfersLongReadAt'> | null;
};

/** The entry of this row may be the deposit's: a transfer of its amount and direction, not before it. */
function mayBeGiven(from: DepositFact, to: DepositFact & { sentAt: string }): boolean {
  return (
    from.cause === 'outside' &&
    from.state === 'done' &&
    from.transfer &&
    from.sentAt !== null &&
    Math.sign(from.deltaMinor) === Math.sign(to.deltaMinor) &&
    (from.deltaMinor === to.deltaMinor || from.movedMinor === to.deltaMinor) &&
    millis(from.sentAt) >= millis(to.sentAt) - EARLY_MS
  );
}

/**
 * Pure: the whole rule of `settleDeposit`, for the staff's list and the model too. Staff see the entry of a
 * deposit on TikTok's page, or none; they do not see whether another row of ours holds it. So money in is
 * called failed only when every entry that may have gone round is known, and money back is called done only
 * by an entry that no deposit of ours has. A deposit in that never arrived and whose twins go on for ever is
 * called done: the gap of a dated reading then shows what is missing.
 */
export function maySettle(
  account: Settleable,
  word: Word & { now: string },
): Settled<{ ok: true }> {
  const { rows, balance } = account;
  const { was, entryOf } = word;
  const row = rows.find((one) => one.id === word.depositId);
  if (row === undefined) return refuse('not_found');
  if (row.cause === 'outside') {
    if (row.state !== 'done' || row.transfer) return refuse('not_open');
    return entryOf === null ? ALLOWED : refuse('no_entry');
  }
  const { sentAt } = row;
  const doubtful = row.state === 'unknown' || row.failedHow === 'silence';
  const takes = doubtful || (row.state === 'done' && was === 'done' && entryOf !== null);
  if (row.cause === 'loss' || row.transactionId !== null || sentAt === null || !takes) {
    return refuse('not_open');
  }
  if (entryOf !== null) {
    const from = was === 'done' ? rows.find((one) => one.id === entryOf) : undefined;
    if (from === undefined || !mayBeGiven(from, { ...row, sentAt })) return refuse('no_entry');
  }
  if (row.deltaMinor < 0) {
    return was === 'failed' || entryOf !== null ? ALLOWED : refuse('no_entry');
  }
  if (was === 'done' && entryOf === null) {
    // `ended_at` has to mean that nothing is on its way any more.
    const from = arrivedFrom(rows, row.id);
    return millis(word.now) >= millis(from) ? ALLOWED : refuse('twin_open', from);
  }
  const from = listedFrom(rows, row.id);
  const readAt = balance?.transfersLongReadAt ?? null;
  return readAt !== null && millis(readAt) >= millis(from) ? ALLOWED : refuse('twin_open', from);
}

/** Staff settle a deposit, `failed_how` `staff`, or an entry whose type is unclear. The rule is `maySettle`. */
export async function settleDeposit(
  tx: TenantWriteTx,
  input: { word: Word; spentMinor: number; timeZone: string; note: string; now: string },
): Promise<Settled<{ ok: true; reversedMinor: number }>> {
  const { word, spentMinor, timeZone, note, now } = input;
  const accountId = await accountOf(tx, word.depositId);
  if (accountId === null) return refuse('not_found');
  const account = await readAccount(tx, accountId, 'for update');
  const may = maySettle(account, { ...word, now });
  if (!may.ok) return may;
  const rowOf = (id: string | null) => account.rows.find((one) => one.id === id);
  const row = rowOf(word.depositId);
  if (row === undefined) return refuse('not_found');
  const given = rowOf(word.entryOf);
  const found =
    given === undefined
      ? await endByWord(tx, { accountId, row, was: word.was, timeZone, note, now })
      : await giveByWord(tx, { accountId, from: given, to: row, note, now });
  const reversedMinor = await correctAfter(tx, { accountId, spentMinor, found, now });
  return { ok: true, reversedMinor };
}

/** The word alone, without an entry. Answers the movement that is known since. */
async function endByWord(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    row: DepositFact;
    was: Word['was'];
    timeZone: string;
    note: string;
    now: string;
  },
): Promise<Found[]> {
  const { accountId, row, was, timeZone, note, now } = input;
  const ended = await endRow(tx, {
    depositId: row.id,
    from: row.state,
    sentAt: row.sentAt,
    to: was,
    failedHow: was === 'failed' ? 'staff' : null,
    entry: null,
    netMinor: null,
    ...(was === 'done' && row.cause === 'outside' ? { isTransfer: true as const } : {}),
    note,
    nextAt: null,
    now,
  });
  if (ended === null) throw new Error('a locked deposit was changed');
  if (row.cause !== 'outside' || row.sentAt === null) return [];
  // It counted as put in until now, or as not returned: so it did in the two figures of the month.
  const countsLess = was === (row.deltaMinor < 0 ? 'done' : 'failed');
  if (countsLess) {
    const moved = movedAt(row.sentAt, timeZone);
    await lowerBase(tx, { accountId, byMinor: num(sizeOf(ended)), moved });
  }
  return [{ depositId: row.id, at: row.sentAt }];
}

/** The deposit gets the entry of the `outside` row, and the two count as one. */
async function giveByWord(
  tx: TenantWriteTx,
  input: { accountId: string; from: DepositFact; to: DepositFact; note: string; now: string },
): Promise<Found[]> {
  const { accountId, from, to, note, now } = input;
  // Less than was asked for may be another deposit's entry: the next list says it.
  const less = to.deltaMinor > 0 && from.netMinor !== null && from.netMinor < to.deltaMinor;
  const netMinor = less ? null : from.netMinor;
  await giveEntry(tx, { from: from.id, to: to.id, netMinor, note, now });
  const { rows } = await readAccount(tx, accountId);
  const got = rows.find((one) => one.id === to.id);
  if (got === undefined) throw new Error('the locked deposit is gone');
  if (to.state === 'done' && to.deltaMinor > 0) {
    const byMinor = num(sizeOf(from) + sizeOf(to) - sizeOf(got));
    if (byMinor > 0) await lowerBase(tx, { accountId, byMinor, moved: null });
  }
  return from.sentAt === null ? [] : [{ depositId: to.id, at: from.sentAt }];
}

// ---------- a write-off ----------

/** `blind`: the day the balance could no longer be read, with a balance of 0. */
export type WriteOffReading = DatedReading & { blind: boolean };

/**
 * Pure: `gapReading` with its inputs from the stored row, which stand here and nowhere else. The list must
 * have been read from 35 days back; the daily look misses what is listed late. The job never gets the blind
 * day. Who writes off or shows it asks this first, for the day through which the spending is wanted.
 */
export function writeOffReading(
  account: StoredAccount,
  how: { by: 'staff' | 'job'; timeZone: string; now: string },
): WriteOffReading | null {
  const { rows, balance } = account;
  if (balance === null) return null;
  const reading = gapReading({
    rows,
    readings: balance.readings,
    listReadAt: balance.transfersLongReadAt,
    closedUnreadSince: how.by === 'staff' ? blindSince(balance, how.timeZone) : null,
    now: how.now,
  });
  return reading && { ...reading, blind: !balance.readings.includes(reading) };
}

/**
 * Pure: what may be written off by that reading: its gap, less what `lossToReverse` would take back at once
 * with the loss added and the last balance. So money that lies there again is never written off.
 */
export function writeOffRoom(
  account: StoredAccount,
  by: { reading: WriteOffReading; spentThroughMinor: number | null; spentMinor: number },
): number {
  const { rows, balance } = account;
  const { reading, spentThroughMinor, spentMinor } = by;
  const gap = gapMinor({ rows, reading, spentThroughMinor });
  if (gap === 0) return 0;
  const loss: DepositFact = {
    id: '',
    deltaMinor: -gap,
    movedMinor: null,
    cause: 'loss',
    state: 'done',
    failedHow: null,
    sentAt: null,
    transactionId: null,
    transfer: true,
    netMinor: null,
    endedAt: null,
  };
  const booked = { rows: [...rows, loss], spentMinor, seenMinor: null };
  return Math.max(0, gap - lossToReverse(booked, lastBalance(balance, rows, [])));
}

/**
 * Writes off what left the balance and is in no figure. `spentThrough`: the spending through the day of
 * `writeOffReading`, for the blind one through the last settled day, that one or later; another day than the
 * one it finds under the lock: `too_early`. `amountMinor` null: all that is allowed, which may be nothing. The
 * job gets only what `autoWriteOff` says of the room.
 */
export async function writeOff(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    amountMinor: number | null;
    spentThrough: { day: string; minor: number } | null;
    spentMinor: number;
    by: 'staff' | 'job';
    timeZone: string;
    note: string | null;
    now: string;
  },
): Promise<
  | { ok: true; writtenMinor: number }
  | { ok: false; why: 'too_much' | 'too_early'; allowedMinor: number }
> {
  const { accountId, amountMinor, spentThrough, spentMinor, by, note, now } = input;
  if (amountMinor !== null && big(amountMinor) <= 0n) {
    throw new RangeError('a write-off is above 0');
  }
  const tooEarly = { ok: false, why: 'too_early', allowedMinor: 0 } as const;
  // Looked up before the lock, which would make a balance row for an account of nobody.
  if ((await readAccount(tx, accountId)).balance === null) return tooEarly;
  const account = await readAccount(tx, accountId, 'for update');
  const reading = writeOffReading(account, input);
  if (reading === null || spentThrough === null || account.currency === null) return tooEarly;
  const sameDay = reading.blind
    ? spentThrough.day >= reading.day
    : spentThrough.day === reading.day;
  if (!sameDay) return tooEarly;
  const spentThroughMinor = spentThrough.minor;
  const room = writeOffRoom(account, { reading, spentThroughMinor, spentMinor });
  const standing = account.rows.reduce(
    (sum, row) => (row.cause === 'loss' ? sum - big(row.deltaMinor) : sum),
    0n,
  );
  const allowedMinor =
    by === 'staff'
      ? room
      : autoWriteOff({ gapMinor: room, spentThroughMinor, standingMinor: num(standing) });
  const minor = amountMinor ?? allowedMinor;
  if (minor > allowedMinor) return { ok: false, why: 'too_much', allowedMinor };
  if (minor > 0) {
    await bookLoss(tx, { accountId, currency: account.currency, deltaMinor: -minor, note, now });
  }
  return { ok: true, writtenMinor: minor };
}
