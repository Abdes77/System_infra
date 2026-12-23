// Shares a budget among campaigns by what they brought in (spec Q41.209). When wishes collide the
// order is: the total, locked items, min and max, the largest shift, the shares. Items are sorted by
// `id` before anything is added up, so the order of the input cannot change a last digit.

import type { Params } from './check.ts';
import { fail, finiteAt, idAt, LIMIT, MAX_ITEMS, objectAt, paramsAt, wholeAt } from './check.ts';
import { compareText, LIFT, round6 } from './number.ts';
import type { SplitItem } from './types.ts';

type SplitParams = Readonly<Params['splitBudget']>;

/** An unlocked item on its way through steps 2 to 6. */
export interface Part {
  readonly id: string;
  readonly share: number;
  /** The bounds, whole units. */
  readonly lo: number;
  readonly hi: number;
  /** The amount before it is made whole; inside `lo` to `hi`. */
  readonly exact: number;
}
type Bounded = Omit<Part, 'exact'>;

const sum = (list: readonly number[]): number => list.reduce((total, x) => total + x, 0);
const inside = (x: number, low: number, high: number): number => Math.min(Math.max(x, low), high);

/** Checks the argument `items` and returns them as new objects, sorted by `id`. */
function itemsAt(fn: string, value: unknown): SplitItem[] {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) return fail(fn, 'items');
  const seen = new Set<string>();
  const items: SplitItem[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const at = `items[${i}]`;
    const given = objectAt(fn, at, value[i]);
    const id = idAt(fn, `${at}.id`, given.id);
    if (seen.has(id)) return fail(fn, `${at}.id`);
    seen.add(id);
    const dailyMinor = wholeAt(fn, `${at}.dailyMinor`, given.dailyMinor, 0, LIMIT);
    const minMinor = wholeAt(fn, `${at}.minMinor`, given.minMinor, 0, LIMIT);
    const maxMinor = wholeAt(fn, `${at}.maxMinor`, given.maxMinor, 0, LIMIT);
    if (minMinor > maxMinor) return fail(fn, `${at}.minMinor`);
    const locked = given.locked;
    if (typeof locked !== 'boolean') return fail(fn, `${at}.locked`);
    items.push({
      id,
      dailyMinor,
      minMinor,
      maxMinor,
      locked,
      clicks: wholeAt(fn, `${at}.clicks`, given.clicks, 0, LIMIT),
      leads: finiteAt(fn, `${at}.leads`, given.leads, 0, LIMIT),
      customers: finiteAt(fn, `${at}.customers`, given.customers, 0, LIMIT),
      spendMinor: wholeAt(fn, `${at}.spendMinor`, given.spendMinor, 0, LIMIT),
    });
  }
  return items.sort((a, b) => compareText(a.id, b.id));
}

/** Step 1: what is left of the total for the unlocked items; refused when it is below 0. */
function poolOf(fn: string, items: readonly SplitItem[], total: number): number {
  const locked = sum(items.filter((item) => item.locked).map((item) => item.dailyMinor));
  return locked > total ? fail(fn, 'totalMinor') : total - locked;
}

/** Step 2, lifted: what each item brought in for its money. An item without figures gets the mean. */
function scoresOf(items: readonly SplitItem[], p: SplitParams): number[] {
  const hitsOf = (item: SplitItem) => item.leads * LIFT + p.customerWeight * LIFT * item.customers;
  const known = items.filter((item) => item.spendMinor > 0);
  const clicks = sum(known.map((item) => item.clicks));
  const prior = clicks === 0 ? 0 : sum(known.map(hitsOf)) / clicks;
  const scoreOf = (item: SplitItem): number => {
    // Without clicks the score is 0 whatever the rate, so a divisor of 0 is never reached.
    if (item.clicks === 0) return 0;
    const rate = (hitsOf(item) + p.weight * prior) / (item.clicks + p.weight);
    return rate * (item.clicks / item.spendMinor);
  };
  const mean = known.length === 0 ? 0 : sum(known.map(scoreOf)) / known.length;
  return items.map((item) => (item.spendMinor > 0 ? scoreOf(item) : mean));
}

/** Step 3: the part of the pool each item should get, none below the floor; they add up to `LIFT`. */
function sharesOf(items: readonly SplitItem[], p: SplitParams): number[] {
  const scores = scoresOf(items, p);
  if (sum(scores) === 0) {
    // Nothing to learn from: the present proportions stay.
    const daily = sum(items.map((item) => item.dailyMinor));
    return items.map((item) =>
      daily === 0 ? LIFT / items.length : (item.dailyMinor * LIFT) / daily,
    );
  }
  // A floor of an even part or more makes all shares even. Worked out by the loop they would differ in
  // the last digit, and step 5 would then not see them as equal.
  const even = 1 / items.length;
  if (p.floor >= even) return items.map(() => even * LIFT);
  const least = p.floor * LIFT;
  const isFixed = items.map(() => false);
  for (;;) {
    const rest = 1 - p.floor * isFixed.filter(Boolean).length;
    const all = sum(scores.filter((_, i) => !isFixed[i]));
    const shares = scores.map((score, i) => (isFixed[i] ? least : ((score * LIFT) / all) * rest));
    const below = shares.map((share, i) => !isFixed[i] && share < least);
    if (!below.includes(true)) return shares;
    below.forEach((isBelow, i) => {
      if (isBelow) isFixed[i] = true;
    });
  }
}

/** Step 4: how far each item may move now. Its min and max go before the largest shift. */
function boundsOf(item: SplitItem, p: SplitParams): { lo: number; hi: number } {
  const { dailyMinor, minMinor, maxMinor } = item;
  const lo = Math.ceil(round6(dailyMinor * (1 - p.maxShift)));
  const hi = Math.floor(round6(dailyMinor * (1 + p.maxShift)));
  return { lo: inside(lo, minMinor, maxMinor), hi: inside(hi, minMinor, maxMinor) };
}

/**
 * Step 5: when the pool is too small for the lower bounds, every item may fall to its minimum. When
 * that is still too much, items leave until the rest fits, the smallest share first.
 */
function fitted(items: readonly SplitItem[], parts: readonly Bounded[], pool: number): Bounded[] {
  if (sum(parts.map(({ lo }) => lo)) <= pool) return [...parts];
  const lowered = parts.map((part, i) => ({ ...part, lo: (items[i] as SplitItem).minMinor }));
  let needed = sum(lowered.map(({ lo }) => lo));
  const out = new Set<string>();
  const weakest = lowered
    .filter(({ lo }) => lo > 0)
    .sort((a, b) => a.share - b.share || compareText(b.id, a.id));
  for (const { id, lo } of weakest) {
    if (needed <= pool) break;
    needed -= lo;
    out.add(id);
  }
  return lowered.filter(({ id }) => !out.has(id));
}

/** Step 6: amounts in proportion to the shares, inside the bounds, that use up the pool. */
function divided(parts: readonly Bounded[], pool: number): Part[] {
  const amounts = new Map<string, number>();
  let free = [...parts];
  let rest = pool;
  while (free.length > 0) {
    const all = sum(free.map(({ share }) => share));
    const tries = free.map((part) => {
      const wanted = all === 0 ? rest / free.length : (rest * part.share) / all;
      const exact = inside(wanted, part.lo, part.hi);
      return { part, exact, moved: exact - wanted };
    });
    const moved = round6(sum(tries.map((one) => one.moved)));
    // Too much given out: those raised to their lower bound stay there. Too little: those held at
    // their upper one. The others share what is left in the next round.
    const isDone = (by: number) => moved === 0 || (moved > 0 ? by > 0 : by < 0);
    const fixed = tries.filter((one) => isDone(one.moved));
    for (const { part, exact } of fixed) amounts.set(part.id, exact);
    rest = Math.max(0, rest - sum(fixed.map(({ exact }) => exact)));
    free = free.filter(({ id }) => !amounts.has(id));
  }
  return parts.map((part) => ({ ...part, exact: amounts.get(part.id) as number }));
}

/**
 * Steps 2 to 6 for the unlocked items, sorted by `id`. An item there is no room for is not among the
 * parts. Exported for `test/split-run.ts` only, not from the package.
 */
export function partsOf(items: readonly SplitItem[], pool: number, p: SplitParams): Part[] {
  const shares = sharesOf(items, p);
  const bounded = items.map((item, i) => ({
    id: item.id,
    share: shares[i] as number,
    ...boundsOf(item, p),
  }));
  // Out of the lift again, as parts of 1.
  const parts = divided(fitted(items, bounded, pool), pool);
  return parts.map((part) => ({ ...part, share: part.share / LIFT }));
}

/** Step 7: whole units. Those left over go one each to the largest rests, never above `hi`. */
function wholeUnits(parts: readonly Part[], pool: number): Map<string, number> {
  const amounts = new Map(parts.map(({ id, exact }) => [id, Math.floor(round6(exact))]));
  const amountOf = (id: string) => amounts.get(id) as number;
  const restOf = ({ id, exact }: Part) => round6(round6(exact) - amountOf(id));
  const order = parts
    .map((part) => ({ part, rest: restOf(part) }))
    .sort((a, b) => b.rest - a.rest || compareText(a.part.id, b.part.id));
  const most = Math.min(pool, sum(parts.map(({ hi }) => hi)));
  let left = most - sum([...amounts.values()]);
  while (left > 0) {
    for (const { part } of order) {
      if (left <= 0) break;
      if (amountOf(part.id) >= part.hi) continue;
      amounts.set(part.id, amountOf(part.id) + 1);
      left -= 1;
    }
  }
  return amounts;
}

export function splitBudget(
  items: SplitItem[],
  totalMinor: number,
  p?: { maxShift: number; customerWeight: number; weight: number; floor: number },
): { id: string; dailyMinor: number }[] {
  const fn = 'splitBudget';
  const sorted = itemsAt(fn, items);
  const total = wholeAt(fn, 'totalMinor', totalMinor, 0, LIMIT);
  const params = paramsAt(fn, p);
  const pool = poolOf(fn, sorted, total);
  const parts = partsOf(
    sorted.filter((item) => !item.locked),
    pool,
    params,
  );
  const amounts = wholeUnits(parts, pool);
  return sorted.map(({ id, dailyMinor, locked }) => ({
    id,
    dailyMinor: locked ? dailyMinor : (amounts.get(id) ?? 0),
  }));
}
