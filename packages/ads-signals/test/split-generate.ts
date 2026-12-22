// Generated inputs of `splitBudget`: always valid, with every branch of spec Q41.209 among them. Whole
// numbers and the operations of `random.ts` only, so that they are the same on every machine.
import type { SplitItem } from '../src/types.ts';
import type { Random } from './random.ts';

export interface SplitCase {
  items: SplitItem[];
  totalMinor: number;
  p?: { maxShift: number; customerWeight: number; weight: number; floor: number };
}

const LIMIT = 1_000_000_000_000;
const MANY = 200;
/** One case in this many has `MANY` items; odd, so that some of them have their own parameters. */
const MANY_EVERY = 101;
/**
 * Ids end in a number of their own; the letters mix up the order. The last two lie the other way round
 * by code units than by code points.
 */
const LETTERS = ['a', 'B', 'z', 'Å', 'å', 'camp-', '_', '日', '\u{ff5a}', '\u{1d4b3}'];

type Figures = Pick<SplitItem, 'clicks' | 'leads' | 'customers' | 'spendMinor'>;
const NO_FIGURES: Figures = { clicks: 0, leads: 0, customers: 0, spendMinor: 0 };

/** A whole number of up to `digits` digits; 13 stands for the limit itself. */
const amount = (random: Random, digits: number): number =>
  digits > 12 ? LIMIT : random.size(digits);

/** Whole, or with one or two digits after the point: platforms report parts of a lead. */
export const withPart = (random: Random, whole: number): number =>
  random.chance(30) ? whole + random.pick([0.5, 0.25, 0.1, 0.07]) : whole;

function figures(random: Random): Figures {
  if (random.chance(15)) return { ...NO_FIGURES };
  const spendMinor = amount(random, random.chance(3) ? 13 : random.between(3, 11));
  // Leads without a click come from calls and forms on the platform itself.
  const clicks = random.chance(12) ? 0 : amount(random, random.between(1, 9));
  const leads = random.chance(25) ? 0 : withPart(random, random.below(Math.min(clicks, 5000) + 9));
  const customers = random.chance(50) ? 0 : withPart(random, random.below(Math.floor(leads) + 1));
  // Now and then a total of clicks that was never paid for: no figures, whatever else is there.
  return { clicks, leads, customers, spendMinor: random.chance(4) ? 0 : spendMinor };
}

/** From `base` to half as much again. */
const near = (random: Random, base: number): number =>
  Math.min(LIMIT, base + random.below(Math.floor(base / 2) + 1));

/** Figures of campaigns that did about equally well, whose shares are of like size. */
function likeFigures(random: Random, clicks: number, spendMinor: number): Figures {
  const mine = near(random, clicks);
  const leads = withPart(random, Math.floor(mine / 20) + random.below(9));
  const customers = withPart(random, random.below(Math.floor(leads / 4) + 1));
  return { clicks: mine, leads, customers, spendMinor: near(random, spendMinor) };
}

type Amounts = Pick<SplitItem, 'dailyMinor' | 'minMinor' | 'maxMinor'>;

/** Amounts of like size with much room, so that the shares decide and not the bounds. */
function likeAmounts(random: Random, base: number): Amounts {
  const dailyMinor = near(random, base);
  return { dailyMinor, minMinor: Math.floor(dailyMinor / random.pick([10, 20])), maxMinor: LIMIT };
}

function amounts(random: Random, digits: number): Amounts {
  const dailyMinor = random.chance(10) ? 0 : amount(random, digits);
  const minMinor = random.pick([
    0,
    Math.min(1, dailyMinor),
    Math.floor(dailyMinor / 10),
    random.below(dailyMinor + 1),
    amount(random, Math.min(digits, 12)),
  ]);
  const room = random.pick([0, random.below(9), dailyMinor, amount(random, digits), LIMIT]);
  return { dailyMinor, minMinor, maxMinor: Math.min(LIMIT, minMinor + room) };
}

function itemsOf(random: Random, count: number): SplitItem[] {
  // All amounts of a case are of like size; of 200 items at most 9 digits, so that totals reach them.
  const digits = random.between(1, count > 12 ? 9 : 13);
  const isSame = random.chance(12); // equal scores
  // Half of the cases hold items that are like each other, the others anything.
  const like = random.chance(50)
    ? { daily: amount(random, digits), clicks: random.size(5), spend: random.size(8) }
    : null;
  const hasNoFigures = random.chance(8);
  const hasNoHits = random.chance(8);
  const lockedPercent = random.pick([0, 0, 20, 50, 100]);
  const items: SplitItem[] = [];
  let locked = 0;
  for (let i = 0; i < count; i += 1) {
    const before = items[i - 1];
    const isLike = like !== null && random.chance(90);
    const own = isLike ? likeAmounts(random, like.daily) : amounts(random, digits);
    let mine = isLike ? likeFigures(random, like.clicks, like.spend) : figures(random);
    if (before && (isSame || random.chance(10))) {
      const { clicks, leads, customers, spendMinor } = before;
      mine = { clicks, leads, customers, spendMinor };
    }
    if (hasNoHits) mine = { ...mine, leads: 0, customers: 0 };
    if (hasNoFigures) mine = { ...NO_FIGURES };
    // Locked items above the largest total have no valid total.
    const isLocked = random.chance(lockedPercent) && locked + own.dailyMinor <= LIMIT;
    if (isLocked) locked += own.dailyMinor;
    items.push({ id: `${random.pick(LETTERS)}${i}`, ...own, locked: isLocked, ...mine });
  }
  return random.shuffle(items);
}

const PARAMS = {
  maxShift: [0, 1, 0.2, 0.5, 0.35],
  customerWeight: [0, 5, 2.5, 1000],
  weight: [0, 50, 0.5, 100000],
  floor: [0, 1, 0.05, 0.3, 0.001],
};

/** A total on every side of the bounds. The bounds are those of the default shift of a fifth. */
function totalOf(random: Random, items: readonly SplitItem[]): number {
  let locked = 0;
  let least = 0;
  let low = 0;
  let high = 0;
  for (const { dailyMinor, minMinor, maxMinor, locked: isLocked } of items) {
    if (isLocked) {
      locked += dailyMinor;
      continue;
    }
    const down = dailyMinor - Math.floor(dailyMinor / 5);
    const up = dailyMinor + Math.floor(dailyMinor / 5);
    least += minMinor;
    low += Math.min(Math.max(down, minMinor), maxMinor);
    high += Math.min(Math.max(up, minMinor), maxMinor);
  }
  const pool = random.pick([
    0,
    random.below(least + 1),
    random.between(least, low),
    Math.max(0, low - 1),
    low,
    random.between(low, high),
    random.between(low, high),
    random.between(low, high),
    high,
    high + random.size(12),
  ]);
  return Math.min(LIMIT, locked + pool);
}

/** The case at `index`: each fourth one with parameters of its own, now and then 200 items. */
export function splitCase(random: Random, index: number): SplitCase {
  const count =
    index % MANY_EVERY === MANY_EVERY - 1 ? MANY : random.between(0, random.pick([4, 12]));
  const items = itemsOf(random, count);
  const totalMinor = totalOf(random, items);
  if (index % 4 !== 1) return { items, totalMinor };
  const p = {
    maxShift: random.pick(PARAMS.maxShift),
    customerWeight: random.pick(PARAMS.customerWeight),
    weight: random.pick(PARAMS.weight),
    floor: random.pick(PARAMS.floor),
  };
  return { items, totalMinor, p };
}
