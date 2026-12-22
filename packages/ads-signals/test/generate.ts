// Generated inputs of all nine functions for the golden file, the repeats and the reference (spec
// Q41.210): always valid, with every state, verdict and branch among them. They must be the same on
// every machine, so whole-number steps and the operations of `random.ts` only: no `Date`, no root, no
// power. A change here changes `golden.json`.
import type { DayPoint, Metric, Totals, Trial } from '../src/types.ts';
import { type Random, seeded } from './random.ts';
import { splitCase, withPart } from './split-generate.ts';

export const SEED = 4106;
export const COUNT = 10000;
export const PER_BLOCK = 1000;
export const BLOCKS = COUNT / PER_BLOCK;

/** The order is part of the seeds. */
export const FUNCTIONS = [
  'totals',
  'rates',
  'smoothedRate',
  'pacing',
  'waste',
  'anomaly',
  'fatigue',
  'compareRates',
  'splitBudget',
] as const;
export type FunctionName = (typeof FUNCTIONS)[number];

const LIMIT = 1_000_000_000_000;

/** `level`, up to `percent` of it more or less. */
function around(random: Random, level: number, percent: number): number {
  const most = Math.floor((level * percent) / 100);
  if (most === 0) return level;
  return level - most + random.below(2 * most + 1);
}

// ---------- series ----------

const isLeap = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const twoDigits = (x: number): string => String(x).padStart(2, '0');

/** `count` days in a row. The first is in one of the years around now, or far away. */
function daysInRow(random: Random, count: number): string[] {
  let year = random.chance(80) ? random.between(2024, 2028) : random.between(1970, 2105);
  let month = random.between(1, 12);
  let day = random.between(1, 28);
  const days: string[] = [];
  while (days.length < count) {
    days.push(`${year}-${twoDigits(month)}-${twoDigits(day)}`);
    day += 1;
    if (day <= (month === 2 && isLeap(year) ? 29 : (MONTH_DAYS[month - 1] as number))) continue;
    day = 1;
    month += 1;
    if (month <= 12) continue;
    month = 1;
    year += 1;
  }
  return days;
}

type Level = Pick<DayPoint, 'spendMinor' | 'impressions' | 'clicks' | 'leads'>;

/** The figures of an ordinary day of a campaign. */
function levelOf(random: Random): Level {
  const impressions = random.size(random.between(3, 9));
  const clicks = Math.floor(impressions / random.pick([10, 50, 200]));
  return {
    impressions,
    clicks,
    spendMinor: random.chance(85) ? clicks * random.between(5, 300) : random.size(11),
    leads: random.pick([0, 1, random.between(2, 50), Math.floor(clicks / 20)]),
  };
}

function dayPoint(random: Random, day: string, level: Level, wobble: number): DayPoint {
  const leads = withPart(random, around(random, level.leads, wobble));
  const customers = random.chance(50) ? 0 : withPart(random, random.below(Math.floor(leads) + 1));
  return {
    day,
    spendMinor: around(random, level.spendMinor, wobble),
    impressions: around(random, level.impressions, wobble),
    clicks: around(random, level.clicks, wobble),
    leads,
    customers,
    valueMinor: Math.floor(customers) * random.below(100_000),
  };
}

/** The rows in no order: a caller may hand them over as it finds them. */
const seriesOf = (random: Random, rows: readonly DayPoint[]) => ({
  id: `camp-${random.size(4)}`,
  days: random.shuffle(rows),
});

function totalsCase(random: Random): unknown[] {
  const days = daysInRow(random, random.between(1, 16));
  const present = random.pick([100, 70, 30]);
  const level = random.chance(5)
    ? { spendMinor: LIMIT, impressions: LIMIT, clicks: LIMIT, leads: 9 }
    : levelOf(random);
  const wobble = level.spendMinor === LIMIT ? 0 : 40;
  const rows = days
    .filter(() => random.chance(present))
    .map((day) => dayPoint(random, day, level, wobble));
  const a = random.below(days.length);
  const b = random.chance(10) ? a : random.below(days.length);
  const isAll = random.chance(15);
  const from = isAll ? 0 : Math.min(a, b);
  const to = isAll ? days.length - 1 : Math.max(a, b);
  return [seriesOf(random, rows), days[from], days[to]];
}

// ---------- rates ----------

function ratesCase(random: Random): unknown[] {
  const isAny = random.chance(20);
  const some = (most: number): number => {
    if (random.chance(10)) return 0;
    return isAny ? random.size(15) : random.below(most + 1);
  };
  const impressions = some(random.size(12));
  const clicks = some(Math.floor(impressions / 10) + 9);
  const leads = withPart(random, some(Math.floor(clicks / 5) + 3));
  const customers = withPart(random, some(Math.floor(leads)));
  const t: Totals = {
    spendMinor: some(random.size(12)),
    impressions,
    clicks,
    // The smallest part of a lead there is: the costs by it pass the finite numbers.
    leads: random.chance(2) ? 5e-324 : leads,
    customers,
    valueMinor: some(random.size(12)),
    days: random.below(400),
  };
  if (!random.chance(4)) return [t];
  const none = { spendMinor: 0, impressions: 0, clicks: 0, leads: 0, customers: 0, valueMinor: 0 };
  return [{ ...none, days: 0 }];
}

function smoothedRateCase(random: Random): unknown[] {
  const tries = random.chance(15) ? 0 : withPart(random, random.size(11));
  const hits = random.chance(15) ? 0 : withPart(random, random.below(Math.floor(tries) + 9));
  const priorRate = random.pick([0, random.below(10_001) / 10_000, random.size(6) / 1000]);
  const weight = random.pick([0, 50, 0.5, random.size(6)]);
  return [hits, tries, priorRate, weight];
}

// ---------- pacing and waste ----------

function pacingCase(random: Random, hasOwn: boolean): unknown[] {
  const daysInMonth = random.between(28, 31);
  const dayOfMonth = random.chance(10) ? daysInMonth : random.between(1, daysInMonth);
  // A limit that the days divide, so that a ratio can be exactly at a threshold.
  const limitMinor = random.pick([
    random.chance(50) ? 0 : 1,
    random.size(12),
    random.size(8),
    daysInMonth * 100 * random.size(5),
    daysInMonth * 100 * random.size(5),
  ]);
  const under = random.pick([0, 0.5, 0.9, 1]);
  const over = random.pick([1, 1.05, 1.5, 100]);
  const percent = random.pick([
    ...[0, 50, 84, 85, 86, 100, 109, 110, 111, 400],
    ...(hasOwn ? [90, 105, 150, 100] : []),
  ]);
  const spentMinor =
    limitMinor === 0
      ? random.pick([0, random.size(6)])
      : Math.min(LIMIT, Math.floor((limitMinor * dayOfMonth * percent) / (daysInMonth * 100)));
  const currentDailyMinor = random.pick([
    0,
    Math.floor(limitMinor / daysInMonth),
    random.size(8),
    random.size(12),
  ]);
  const input = { limitMinor, spentMinor, dayOfMonth, daysInMonth, currentDailyMinor };
  return hasOwn ? [input, { under, over }] : [input];
}

/** About the square root of 10^(magnitude − 2). */
const ROOTS = [1, 1, 1, 3, 10, 30, 100, 300];

function wasteCase(random: Random, hasOwn: boolean): unknown[] {
  const p = {
    alpha: random.pick([0.01, 0.2, 0.5, 0.95]),
    tolerance: random.pick([0.5, 1, 1.5, 3.7, 100]),
    minSpendMinor: random.pick([0, 1, 2000, 1_000_000]),
  };
  const tolerance = hasOwn ? p.tolerance : 1.5;
  // The expected leads in thousandths, from 0.001 up to just below 10^5. The largest
  // magnitude comes less often, because its sums are the longest.
  const isMost = random.chance(1);
  const magnitude = isMost ? 7 : random.pick([0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
  let low = 1;
  for (let i = 0; i < magnitude; i += 1) low *= 10;
  const thousandths = isMost
    ? random.between(99_000_000, 99_999_999)
    : random.between(low, low * 10 - 1);
  const targetCostMinor = random.size(isMost ? 4 : 6);
  const spendMinor = random.chance(2)
    ? 0
    : Math.min(LIMIT, Math.floor((thousandths * targetCostMinor * tolerance) / 1000));
  const expected = Math.floor(spendMinor / (targetCostMinor * tolerance));
  const root = 3 * (ROOTS[magnitude] as number);
  const leads = withPart(
    random,
    random.pick([
      0,
      random.below(expected + 1),
      Math.max(0, random.between(expected - root, expected + root)),
      Math.max(0, random.between(expected - root, expected)),
      expected * 2 + 3,
    ]),
  );
  const input = { spendMinor, leads, targetCostMinor };
  return hasOwn ? [input, p] : [input];
}

// ---------- anomaly and fatigue ----------

const METRICS: readonly Metric[] = ['spend', 'clicks', 'leads', 'costPerClick', 'clickRate'];
/** The figure that makes the metric larger or smaller. */
const FIGURE_OF = {
  spend: 'spendMinor',
  clicks: 'clicks',
  leads: 'leads',
  costPerClick: 'spendMinor',
  clickRate: 'clicks',
} as const;

function anomalyCase(random: Random, hasOwn: boolean): unknown[] {
  const window = hasOwn ? random.pick([1, 2, random.between(3, 20), 40]) : 28;
  // Two days before the window, the window, the day itself and one later.
  const days = daysInRow(random, window + 4);
  const at = window + 2;
  const metric = random.pick(METRICS);
  const level = levelOf(random);
  const wobble = random.pick([0, 0, 2, 10, 50]);
  const present = random.pick([100, 70, 60, 40]);
  const blank = random.pick([0, 0, 10, 40]);
  const rows: DayPoint[] = [];
  days.forEach((day, i) => {
    if (!random.chance(i === at ? 95 : present)) return;
    const row = dayPoint(random, day, level, wobble);
    if (i === at) {
      const figure = FIGURE_OF[metric];
      const halves = random.pick([2, 2, 3, 4, 8, 1, 0]);
      row[figure] = Math.floor((row[figure] * halves) / 2) + random.below(2);
    }
    rows.push(random.chance(blank) ? { ...row, impressions: 0, clicks: 0 } : row);
  });
  const args = [seriesOf(random, rows), metric, days[at]];
  if (!hasOwn) return args;
  const minPoints = random.pick([1, Math.floor((window + 1) / 2), window]);
  return [...args, { window, minPoints, threshold: random.pick([0.1, 1, 2.5, 10]) }];
}

function fatigueCase(random: Random, hasOwn: boolean): unknown[] {
  const recent = hasOwn ? random.between(1, 10) : 7;
  const before = hasOwn ? random.between(1, 20) : 21;
  // One day before both windows, the windows, today and one later.
  const days = daysInRow(random, recent + before + 3);
  const firstRecent = before + 1;
  const today = firstRecent + recent;
  const shown = random.pick([50, 280, 300, 1000, 10_000, random.size(6)]);
  const present = random.pick([100, 50, 30, 10]);
  const wobble = random.pick([0, 0, 10, 30]);
  // Clicks in 10,000 impressions; more than all of them when late clicks are reported.
  const share = random.chance(8) ? random.between(9000, 14_000) : 10 * random.between(2, 80);
  const kept = random.pick([130, 100, 90, 71, 70, 69, 50, 20, 0]);
  const rows = days
    .filter(() => random.chance(present))
    .map((day): DayPoint => {
      const isLate = day >= (days[firstRecent] as string);
      const clicks = Math.floor((shown * share * (isLate ? kept : 100)) / 1_000_000);
      const level = { spendMinor: clicks * 40, impressions: shown, clicks, leads: 0 };
      return dayPoint(random, day, level, wobble);
    });
  const args = [seriesOf(random, rows), days[today]];
  if (!hasOwn) return args;
  const drop = random.pick([0, 0.1, 0.5, 1]);
  const minImpressions = random.pick([1, 500, 100_000]);
  return [...args, { recent, before, drop, minImpressions, z: random.pick([0.1, 1.5, 3, 10]) }];
}

// ---------- compareRates ----------

function compareRatesCase(random: Random, hasOwn: boolean): unknown[] {
  const triesOf = () =>
    random.pick([random.between(0, 400), random.between(200, 9000), random.size(11)]);
  const triesA = triesOf();
  const triesB = random.chance(75) ? around(random, triesA, 30) : triesOf();
  // Hits in 10,000 tries; more than all of them when late ones are reported.
  const share = random.pick([
    0,
    random.between(1, 300),
    random.between(300, 6000),
    random.between(300, 6000),
    random.between(10_000, 13_000),
  ]);
  const kept = random.pick([100, 100, 101, 105, 120, 150, 80, 50]);
  const trial = (tries: number, percent: number): Trial => {
    const hits = Math.floor((tries * share * percent) / 1_000_000);
    return { tries, hits: withPart(random, hits) };
  };
  const a = trial(triesA, 100);
  const b = trial(triesB, kept);
  const minDays = hasOwn ? random.between(0, 10) : 7;
  const maxDays = hasOwn ? minDays + random.between(0, 30) : 28;
  const days = random.pick([
    random.below(minDays + 1),
    minDays,
    random.between(minDays, maxDays),
    maxDays,
    maxDays + random.below(90),
  ]);
  if (!hasOwn) return [a, b, days];
  const p = {
    minTries: random.pick([1, 50, 1000]),
    minHits: random.pick([0, 5, 100]),
    minDays,
    maxDays,
    z: random.pick([0.1, 1, 1.96, 4]),
    sameWithin: random.pick([0, 0.05, 0.25, 1]),
  };
  return [a, b, days, p];
}

// ---------- all of them ----------

const MAKERS: Record<FunctionName, (random: Random, hasOwn: boolean, index: number) => unknown[]> =
  {
    totals: totalsCase,
    rates: ratesCase,
    smoothedRate: smoothedRateCase,
    pacing: pacingCase,
    waste: wasteCase,
    anomaly: anomalyCase,
    fatigue: fatigueCase,
    compareRates: compareRatesCase,
    splitBudget: (random, _, index) => {
      const { items, totalMinor, p } = splitCase(random, index);
      return p === undefined ? [items, totalMinor] : [items, totalMinor, p];
    },
  };

/**
 * The 1,000 argument lists of `fn` in `block`, 0 to 9, as new objects. Every function and block has a
 * stream of its own, so a block can be made alone. Each fourth list has parameters of its own.
 */
export function generateBlock(fn: FunctionName, block: number): unknown[][] {
  const random = seeded(SEED + 100 * FUNCTIONS.indexOf(fn) + block);
  const make = MAKERS[fn];
  return Array.from({ length: PER_BLOCK }, (_, i) =>
    make(random, i % 4 === 1, block * PER_BLOCK + i),
  );
}
