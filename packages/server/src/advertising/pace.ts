/** Advertising: limits of pace. Never parameters of a rule set, a plan or a setting. */
export const PACE = Object.freeze({
  slowStartDays: 7,
  slowStartPerMille: 500,
  raiseGapHours: 48,
  raisePerMille: 200,
});
export interface PaceItem {
  id: string;
  /** Counts as running (Q41.1306). */
  active: boolean;
  dailyMinor: number;
  /** When a raise of this campaign was last sent; null: not in the last 48 hours. */
  lastRaiseAt: string | null;
}
export interface PaceInput {
  now: string;
  /** `fullDaily` of the account. */
  fullDailyMinor: number;
  /** When a campaign of ours first went active in this account; null: never. */
  firstActiveAt: string | null;
  /** Every campaign of ours in the account; what is in flight counts at the higher amount. */
  items: readonly PaceItem[];
  /** The sum of the daily budgets that ran in this account 48 hours ago (Q41.1306). */
  sumAgoMinor: number;
  /** Nothing of ours ran 48 hours ago (Q41.1306). */
  idle: boolean;
}
// TADPS05b adds `fullDaily` with the kernel.
/** The instant the slow start ends; null when it is over. Never active: 7 days after `now`. */
export function slowStartUntil(input: PaceInput): string | null {
  const { now, firstActiveAt } = read(input);
  const end = (firstActiveAt ?? now) + PACE.slowStartDays * 24 * HOUR;
  return end > now ? new Date(end).toISOString() : null;
}
/** The highest sum of the daily budgets of all our campaigns the account may reach now. */
export function mostAccount(input: PaceInput): number {
  const half = scale(input.fullDailyMinor, PACE.slowStartPerMille);
  if (slowStartUntil(input) !== null) return half;
  const grown = scale(input.sumAgoMinor, 1000 + PACE.raisePerMille);
  if (!input.idle) return grown;
  return input.sumAgoMinor === 0 ? half : Math.min(grown, half);
}
/** The highest daily budget this campaign may get now; never below what it has. */
export function mostDaily(input: PaceInput, id: string): number {
  const most = mostAccount(input);
  const item = input.items.find((each) => each.id === id);
  if (!item) throw wrong('id');
  const present = item.dailyMinor;
  const gap = PACE.raiseGapHours * HOUR;
  if (item.lastRaiseAt !== null && instant(input.now, 'now') - instant(item.lastRaiseAt) < gap) {
    return present;
  }
  const room = BigInt(most) - othersRunning(input.items, id);
  const step = scale(present, 1000 + PACE.raisePerMille);
  return Math.max(present, room < BigInt(step) ? Number(room) : step);
}
/** May this campaign be active now with this budget? */
export function mayRun(input: PaceInput, item: { id: string; dailyMinor: number }): boolean {
  const most = mostAccount(input);
  amount(item.dailyMinor, 'dailyMinor');
  // An id that is not among the items is a campaign still to be created.
  const present = input.items.find((each) => each.id === item.id);
  if (present?.active && item.dailyMinor <= present.dailyMinor) return true;
  return othersRunning(input.items, item.id) + BigInt(item.dailyMinor) <= BigInt(most);
}
/** Splits a budget over accounts, all in the budget's currency; Q41.1303. */
export function splitLimits(input: {
  totalMinor: number;
  accounts: readonly {
    id: string;
    share: number;
    floorMinor: number;
    lockedMinor: number | null;
  }[];
}): Record<string, number> | null {
  amount(input.totalMinor, 'totalMinor');
  unique(input.accounts);
  const shares = wholeShares(input.accounts.map((account) => account.share));
  const limits: [string, number][] = [];
  let rest = BigInt(input.totalMinor);
  let floors = 0n;
  let open: { id: string; share: bigint; floor: bigint }[] = [];
  for (const [index, account] of input.accounts.entries()) {
    amount(account.floorMinor, 'floorMinor');
    if (account.lockedMinor === null) {
      const floor = BigInt(account.floorMinor);
      floors += floor;
      open.push({ id: account.id, share: shares[index] as bigint, floor });
    } else {
      amount(account.lockedMinor, 'lockedMinor');
      rest -= BigInt(account.lockedMinor);
      limits.push([account.id, account.lockedMinor]);
    }
  }
  if (floors > rest) return null;

  // An account whose part is below its floor gets the floor. That leaves less for the others,
  // which can push more of them below theirs, so repeat until none is.
  let sum = 0n;
  for (;;) {
    sum = open.reduce((total, account) => total + account.share, 0n);
    const low = new Set(
      open.filter((a) => (sum === 0n ? a.floor > 0n : rest * a.share < a.floor * sum)),
    );
    if (low.size === 0) break;
    for (const account of low) {
      rest -= account.floor;
      limits.push([account.id, Number(account.floor)]);
    }
    open = open.filter((account) => !low.has(account));
  }

  // Every share left is 0: nobody takes the rest.
  if (sum === 0n) {
    for (const account of open) limits.push([account.id, 0]);
    return Object.fromEntries(limits);
  }
  const parts = open.map(({ id, share }) => ({
    id,
    units: (rest * share) / sum,
    remainder: (rest * share) % sum,
  }));
  let left = rest - parts.reduce((total, part) => total + part.units, 0n);
  parts.sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
  for (const part of parts) {
    const extra = left > 0n ? 1n : 0n;
    left -= extra;
    limits.push([part.id, Number(part.units + extra)]);
  }
  return Object.fromEntries(limits);
}

const HOUR = 3_600_000;

/** Names the member that is wrong, never its value. */
function wrong(member: string): RangeError {
  return new RangeError(`pace: wrong ${member}`);
}

function amount(value: number, member: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw wrong(member);
}

/** An ISO text in UTC as milliseconds; a day or hour that does not exist is refused. */
function instant(text: string, member = 'lastRaiseAt'): number {
  const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 19) !== text.slice(0, 19)) {
    throw wrong(member);
  }
  return at;
}

/** Two entries of one id would both be left out of "the others" and open room twice. */
function unique(list: readonly { id: string }[]): void {
  if (new Set(list.map((each) => each.id)).size !== list.length) throw wrong('id');
}

/** Checks every member of the input and returns its two instants. */
function read(input: PaceInput): { now: number; firstActiveAt: number | null } {
  amount(input.fullDailyMinor, 'fullDailyMinor');
  amount(input.sumAgoMinor, 'sumAgoMinor');
  unique(input.items);
  for (const item of input.items) {
    amount(item.dailyMinor, 'dailyMinor');
    if (item.lastRaiseAt !== null) instant(item.lastRaiseAt);
  }
  const { firstActiveAt } = input;
  return {
    now: instant(input.now, 'now'),
    firstActiveAt: firstActiveAt === null ? null : instant(firstActiveAt, 'firstActiveAt'),
  };
}

/** `floor(minor × perMille / 1000)` without losing a unit, at most the largest safe integer. */
function scale(minor: number, perMille: number): number {
  const scaled = (BigInt(minor) * BigInt(perMille)) / 1000n;
  return scaled > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(scaled);
}

/** What the other running campaigns take of the account's sum. */
function othersRunning(items: readonly PaceItem[], id: string): bigint {
  return items.reduce(
    (sum, item) => (item.active && item.id !== id ? sum + BigInt(item.dailyMinor) : sum),
    0n,
  );
}

/**
 * The shares as whole numbers in the same proportion, read from their decimal text, so that 0.1
 * is one tenth and two equal remainders are a tie.
 */
function wholeShares(shares: readonly number[]): bigint[] {
  const decimals = shares.map((share) => {
    if (!Number.isFinite(share) || share < 0) throw wrong('share');
    const [mantissa = '', exponent = '0'] = String(share).split('e');
    const [whole = '', fraction = ''] = mantissa.split('.');
    return { digits: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
  });
  const lowest = Math.min(0, ...decimals.map((decimal) => decimal.power));
  return decimals.map(({ digits, power }) => digits * 10n ** BigInt(power - lowest));
}
