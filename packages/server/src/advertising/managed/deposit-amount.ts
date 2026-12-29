// How much money may move to or from a TikTok account without deposits of its own (Q41.1240, TADM
// contract section 6, point 14). Pure: a platform reports spending up to a day late, so what may still
// be sent is counted from our own list of deposits, never from the balance. Whatever is late or unknown
// counts against us. A tax that TikTok's own entry proves is our cost, never the customer's (section 6,
// points 31 and 36). Sums run in BigInt; an amount beyond the safe integers, or a fraction, throws.

/** Amounts are whole minor units of one currency. */
export interface DepositFact {
  id: string;
  /** Never 0; below 0 is back. A loss is below 0, its reversal above. */
  deltaMinor: number;
  /** TikTok's own amount, tax included, with the sign of deltaMinor; null until found. */
  movedMinor: number | null;
  cause: 'top_up' | 'lower' | 'idle' | 'stopped' | 'leaving' | 'staff' | 'outside' | 'loss';
  state: 'ready' | 'sending' | 'unknown' | 'done' | 'failed';
  failedHow: 'answer' | 'silence' | 'staff' | null;
  sentAt: string | null;
  transactionId: string | null;
  /** is_transfer. False: below 0 it has not come back, above 0 it was put in (section 6, point 14). */
  transfer: boolean;
  /**
   * TikTok's amount without tax, sign as deltaMinor; null until its entry is found, and while that entry may
   * be another deposit's (`matchTransfers`). Where known, money in counts with it.
   */
  netMinor: number | null;
  /** When it became done or failed; null while open. For `outside`, sentAt is the time of its entry. */
  endedAt: string | null;
}

/** One TikTok account. seenMinor null: never read, or left out (Q41.1243). */
export interface AccountMoney {
  rows: readonly DepositFact[];
  spentMinor: number;
  seenMinor: number | null;
}

export interface MonthBase {
  month: string | null;
  baseMinor: number | null;
  outMinor: number | null;
}

export function big(amount: number): bigint {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('an amount must be a safe whole number of minor units');
  }
  return BigInt(amount);
}

export function num(amount: bigint): number {
  const result = Number(amount);
  if (!Number.isSafeInteger(result)) throw new RangeError('an amount is beyond the safe integers');
  return result;
}

export function max(first: bigint, ...others: bigint[]): bigint {
  let highest = first;
  for (const amount of others) if (amount > highest) highest = amount;
  return highest;
}

export function min(first: bigint, ...others: bigint[]): bigint {
  let lowest = first;
  for (const amount of others) if (amount < lowest) lowest = amount;
  return lowest;
}

export const abs = (amount: bigint) => (amount < 0n ? -amount : amount);
/** A balance below 0 counts as 0. */
const balanceOf = (balanceMinor: number) => max(0n, big(balanceMinor));

/**
 * What a row counts for, above 0. Money in: what TikTok says arrived without tax, once its entry is found;
 * until then, and for an entry that says that nothing arrived, the higher of what was asked for and what was
 * taken. Money back: the smallest of all that is known.
 */
export function sizeOf(row: DepositFact): bigint {
  const delta = big(row.deltaMinor);
  const moved = row.movedMinor === null ? delta : big(row.movedMinor);
  const net = row.netMinor === null ? null : big(row.netMinor);
  if (delta > 0n) return net !== null && net > 0n ? net : max(delta, abs(moved));
  const least = min(abs(delta), abs(moved));
  return net === null ? least : min(least, max(0n, -net));
}

/**
 * The first count, our own rows. `claimed`: money in that is in doubt counts as arrived and money
 * back in doubt as not returned. `arrived`, for a reading of the balance: the other way round.
 */
function ourRows(
  rows: readonly DepositFact[],
  doubt: 'claimed' | 'arrived',
  losses: 'stand' | 'added_back',
): bigint {
  let sum = 0n;
  for (const row of rows) {
    const delta = big(row.deltaMinor);
    if (row.cause === 'loss') {
      // Losses that stand, and their reversals, count with their exact amount.
      if (losses === 'stand' && row.state === 'done') sum += delta;
      continue;
    }
    const inDoubt = row.state === 'sending' || row.state === 'unknown';
    if (delta > 0n) {
      const silent = row.state === 'failed' && row.failedHow === 'silence';
      const counts = row.state === 'done' || (doubt === 'claimed' && (inDoubt || silent));
      if (counts) sum += sizeOf(row);
    } else {
      const returned = row.state === 'done' || (doubt === 'arrived' && inDoubt);
      // What TikTok does not call a transfer may be advertising: it has not come back.
      if (returned && row.transfer) sum -= sizeOf(row);
    }
  }
  return sum;
}

/** What the account has been given: the highest of our rows, the known spending and what is seen. */
export function putIn(a: AccountMoney, how?: { losses: 'stand' | 'added_back' }): number {
  return num(
    max(
      0n,
      ourRows(a.rows, 'claimed', how?.losses ?? 'stand'),
      big(a.spentMinor),
      big(a.seenMinor ?? 0),
    ),
  );
}

/** What lies there by the third count and no row explains; 0 when nothing. */
export function unexplained(a: AccountMoney): number {
  const explained = max(0n, ourRows(a.rows, 'claimed', 'stand'), big(a.spentMinor));
  return num(max(0n, big(a.seenMinor ?? 0) - explained));
}

/** `seen_minor` as a reading of the balance sets it. */
export function seenAtReading(input: { spentMinor: number; balanceMinor: number }): number {
  return num(big(input.spentMinor) + balanceOf(input.balanceMinor));
}

/**
 * `out_minor` of a reading: what was put in less the balance, where money in doubt has not arrived
 * (or has returned), so that the base of a month is never too high. The third count is the one of
 * this reading, the spending plus the balance: the kept `seenMinor` still holds claims in doubt.
 * Less the balance it is the spending, so it adds nothing to the second count.
 */
export function outAtReading(a: AccountMoney, balanceMinor: number): number {
  const rows = ourRows(a.rows, 'arrived', 'stand');
  return num(max(rows - balanceOf(balanceMinor), big(a.spentMinor)));
}

/** The first reading of a month copies the old outMinor to baseMinor. */
export function nextBase(old: MonthBase, reading: { month: string; outMinor: number }): MonthBase {
  // Months are `YYYY-MM`; one that is not later than the kept one never moves the base.
  const sameMonth = old.month !== null && reading.month <= old.month;
  return {
    month: sameMonth ? old.month : reading.month,
    baseMinor: sameMonth ? old.baseMinor : old.outMinor,
    outMinor: num(big(reading.outMinor)),
  };
}

/** What the tenant has left. One unknown figure makes it 0; below 0 only when all are known. */
export function freeMinor(input: {
  receivedMinor: number | null;
  costs: readonly (number | null)[];
  putIns: readonly (number | null)[];
}): number {
  if (input.receivedMinor === null) return 0;
  let free = big(input.receivedMinor);
  for (const amount of [...input.costs, ...input.putIns]) {
    if (amount === null) return 0;
    free -= big(amount);
  }
  return num(free);
}

/** What the account's limit still allows to lie in it; can be below 0. */
export function monthMinor(input: {
  limitMinor: number;
  /** Set when the 7 days reach into the next month. */
  nextLimitMinor: number | null;
  figuresMonthMinor: number;
  putInMinor: number;
  balanceMinor: number;
  baseMinor: number | null;
  spentBeforeMonthMinor: number;
}): number {
  const balance = balanceOf(input.balanceMinor);
  const base = big(input.baseMinor ?? input.spentBeforeMonthMinor);
  const spent = max(big(input.figuresMonthMinor), big(input.putInMinor) - balance - base);
  const limit = big(input.limitMinor) + big(input.nextLimitMinor ?? 0);
  return num(limit - spent - balance);
}

/** small: something is wanted, but not the platform's smallest amount. */
export function amountIn(input: {
  needMinor: number | null;
  balanceMinor: number;
  monthMinor: number;
  freeMinor: number;
  minInMinor: number | null;
}): { deltaMinor: number; small: boolean } {
  const month = big(input.monthMinor);
  const free = big(input.freeMinor);
  const smallest = max(1n, big(input.minInMinor ?? 1));
  const balance = balanceOf(input.balanceMinor);
  if (input.needMinor === null) return { deltaMinor: 0, small: false };
  const wanted = min(big(input.needMinor) - balance, month, free);
  if (wanted < 1n) return { deltaMinor: 0, small: false };
  if (wanted >= smallest) return { deltaMinor: num(wanted), small: false };
  if (month >= smallest && free >= smallest) return { deltaMinor: num(smallest), small: false };
  return { deltaMinor: 0, small: true };
}

/** For the guard's input. untilEndMinor null: figures unknown. */
export function heldMinor(input: {
  putInMinor: number;
  spentMinor: number;
  untilEndMinor: number | null;
}): number {
  const cost = big(input.spentMinor) + big(input.untilEndMinor ?? 0);
  return num(max(0n, big(input.putInMinor) - cost));
}
