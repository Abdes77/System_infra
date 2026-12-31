// The second calculation behind the frozen cases. It imports nothing of `src` and goes another way than the
// formulas over totals: it walks through the single values, works out `g` for each unit, and takes mean and
// variance by Welford's method. The numbers of the rules are written here again on purpose, so that a wrong
// constant in `src` shows. `simple-statistics` has a chi-square table down to 0.005 only, so the chance is
// summed here from its series, with the `gamma` of `simple-statistics`.
import { gamma } from 'simple-statistics';

export type Version = 'a' | 'b' | 'c' | 'd';
/** The single values of a version, as `[value, how many]`. */
export type Values = readonly (readonly [number, number])[];
export type Shares = Partial<Record<Version, number>>;
/** The values of one stage. */
export type StageValues = Partial<Record<Version, Values>>;
export interface Goal {
  measure: 'share' | 'amount' | 'rate';
  better: 'more' | 'less';
  baseline: number;
  tolerance: number;
  uncutBaseline: number | null;
}

/** Calls `visit` once for every single value. */
function walk(values: Values, visit: (value: number) => void): void {
  for (const [value, times] of values) for (let i = 0; i < times; i += 1) visit(value);
}

/** The total of the values, counted one by one. */
export function totalOf(values: Values): { n: number; sum: number; squares: number; hits: number } {
  const total = { n: 0, sum: 0, squares: 0, hits: 0 };
  walk(values, (value) => {
    total.n += 1;
    total.sum += value;
    total.squares += value * value;
    if (value !== 0) total.hits += 1;
  });
  return total;
}

/** Mean and mean squared distance from it, one value at a time (Welford), each with a weight. */
function running() {
  let weights = 0;
  let mean = 0;
  let distance = 0;
  return {
    add(value: number, weight = 1): void {
      weights += weight;
      const before = value - mean;
      mean += (before * weight) / weights;
      distance += weight * before * (value - mean);
    },
    mean: () => mean,
    variance: () => (weights === 0 ? 0 : distance / weights),
  };
}

/** R of rules section 2 for `t` units with standard deviation `sd`, written in x = t · r². */
export function boundOf(t: number, sd: number, error: number): number {
  const depth = -2 * Math.log(2 * error);
  const x = (t * (depth + Math.log1p(depth))) / 500;
  const inside = 2 * (1 + 1 / x) * Math.log1p(Math.sqrt(1 + x) / (2 * error));
  return (sd / Math.sqrt(t)) * Math.sqrt(inside);
}

interface Drawn {
  units: { a: number; key: number };
  hits: { a: number; key: number };
  mean: number;
  sd: number;
  weight: number;
}

/** `g` of every unit of `a` and `key` in the stages where both have a share. */
function drawnUnits(
  stages: readonly { shares: Shares }[],
  values: readonly StageValues[],
  key: Version,
  baseline: number,
): Drawn {
  const g = running();
  const weight = running();
  const units = { a: 0, key: 0 };
  const hits = { a: 0, key: 0 };
  for (const [index, { shares }] of stages.entries()) {
    const own = shares[key] ?? 0;
    const other = shares.a ?? 0;
    if (own <= 0 || other <= 0) continue;
    const part = own / (own + other);
    const w = 4 * part * (1 - part);
    walk(values[index]?.a ?? [], (y) => {
      g.add((-w * (y - baseline)) / (1 - part));
      weight.add(w);
      units.a += 1;
      if (y !== 0) hits.a += 1;
    });
    walk(values[index]?.[key] ?? [], (y) => {
      g.add((w * (y - baseline)) / part);
      weight.add(w);
      units.key += 1;
      if (y !== 0) hits.key += 1;
    });
  }
  return { units, hits, mean: g.mean(), sd: Math.sqrt(g.variance()), weight: weight.mean() };
}

export interface LeadFigures {
  units: number;
  lead: number;
  low: number;
  high: number;
  enough: boolean;
  uncutLead: number | null;
}

/** Rules section 2, from the single values. */
export function leadFigures(
  stages: readonly { shares: Shares }[],
  values: readonly StageValues[],
  goal: Goal,
  key: Version,
  error: number,
  uncut?: { stages: readonly { shares: Shares }[]; values: readonly StageValues[] },
): LeadFigures {
  const drawn = drawnUnits(stages, values, key, goal.baseline);
  const units = drawn.units.a + drawn.units.key;
  if (units === 0) return { units: 0, lead: 0, low: 0, high: 0, enough: false, uncutLead: null };
  const sign = goal.better === 'less' ? -1 : 1;
  const lead = (sign * drawn.mean) / drawn.weight;
  const reach = boundOf(units, drawn.sd, error) / drawn.weight;
  const fewest = Math.min(drawn.units.a, drawn.units.key);
  const rarer = Math.min(goal.baseline, 1 - goal.baseline);
  const enough =
    fewest >= 50 &&
    (goal.measure === 'share'
      ? fewest * rarer >= 15
      : Math.min(drawn.hits.a, drawn.hits.key) >= 100);
  let uncutLead: number | null = null;
  if (goal.measure === 'amount' && uncut && goal.uncutBaseline !== null) {
    const second = drawnUnits(uncut.stages, uncut.values, key, goal.uncutBaseline);
    if (second.units.a === drawn.units.a && second.units.key === drawn.units.key) {
      uncutLead = (sign * second.mean) / second.weight;
    }
  }
  return { units, lead, low: lead - reach, high: lead + reach, enough, uncutLead };
}

/** The error for the winner goal and for each guard goal, rules section 3 line 2 with [S4]. */
export function errorsOf(
  stages: readonly { shares: Shares }[],
  challengers: readonly Version[],
  guards: number,
  watching: boolean,
): { winner: number; guard: number } {
  const seen = (['b', 'c', 'd'] as const).filter((key) =>
    stages.some(({ shares }) => (shares[key] ?? 0) > 0),
  );
  const atStart = Math.max(challengers.length, seen.length);
  return {
    winner: (watching ? 0.0125 : 0.025) / atStart,
    guard: 0.0125 / (atStart * guards),
  };
}

/** The z of two shares and their difference in parts of the pooled share, from the table of four counts. */
export function rateFigures(
  a: { n: number; hits: number },
  b: { n: number; hits: number },
): { z: number; difference: number } {
  const hits = a.hits + b.hits;
  const misses = a.n + b.n - hits;
  const cross = b.hits * (a.n - a.hits) - a.hits * (b.n - b.hits);
  if (hits === 0 || misses === 0) return { z: 0, difference: 0 };
  return {
    z: cross * Math.sqrt((a.n + b.n) / (a.n * b.n * hits * misses)),
    difference: (cross * (a.n + b.n)) / (a.n * b.n * hits),
  };
}

/** P(X ≥ x) of the chi-square distribution: 1 less the series of the lower incomplete gamma function. */
export function chiSquareChance(x: number, df: number): number {
  const half = df / 2;
  let term = (x / 2) ** half / (Math.exp(x / 2) * gamma(half + 1));
  let below = 0;
  // The terms grow until i is about x / 2 and shrink from there on.
  for (let i = 1; i <= half + x / 2 || term > 1e-18; i += 1) {
    below += term;
    term *= x / 2 / (half + i);
  }
  return Math.max(0, 1 - below);
}

/** Rules section 5. Null where there is nothing to compare. */
export function splitFigures(
  shares: Shares,
  counts: Partial<Record<Version, number>>,
): { x: number; df: number; chance: number } | null {
  const versions = (['a', 'b', 'c', 'd'] as const).filter((key) => (shares[key] ?? 0) > 0);
  let units = 0;
  let weights = 0;
  for (const key of versions) {
    units += counts[key] ?? 0;
    weights += shares[key] ?? 0;
  }
  if (versions.length < 2 || units === 0) return null;
  // Σ (count − expected)² / expected = Σ count² / expected − units.
  let x = -units;
  for (const key of versions)
    x += ((counts[key] ?? 0) ** 2 * weights) / (units * (shares[key] ?? 0));
  const df = versions.length - 1;
  return { x, df, chance: chiSquareChance(x, df) };
}

export interface ForecastFigures {
  /** The smallest whole number of units that is enough; null when it is beyond the search. */
  units: number | null;
  days: number | null;
  /** False when one unit more or less gives another number of days: then the case hangs on rounding. */
  steady: boolean;
}

/** Rules section 6, for a lead of `part` of the baseline. */
export function forecastFigures(
  input: {
    goal: Goal;
    spread: number;
    share: number;
    unitsPerDay: number;
    afterHours: number;
    hitShare?: number;
    challengers?: number;
  },
  part: number,
): ForecastFigures {
  const { goal, spread, share, unitsPerDay, afterHours } = input;
  const nothing = { units: null, days: null, steady: true };
  if (unitsPerDay === 0 || goal.baseline === 0) return nothing;
  const lead = part * goal.baseline;
  const w = 4 * share * (1 - share);
  // Four kinds of units with the mean and the spread asked for: each version one spread above and below its mean.
  const g = running();
  for (const side of [-spread, spread]) {
    g.add((-w * side) / (1 - share), (1 - share) / 2);
    g.add((w * (lead + side)) / share, share / 2);
  }
  const rarer = Math.min(share, 1 - share);
  const needed = [50 / rarer];
  if (goal.measure === 'share') {
    needed.push(15 / (rarer * Math.min(goal.baseline, 1 - goal.baseline)));
  } else {
    const hit = input.hitShare ?? 1 / (1 + (spread / goal.baseline) ** 2);
    needed.push(100 / (rarer * hit));
  }
  const daysOf = (t: number) => Math.ceil(t / unitsPerDay + afterHours / 24);
  const sd = Math.sqrt(g.variance());
  const error = 0.025 / (input.challengers ?? 1);
  // The first whole number that fits, one step after the other; a millionth part is rounding of the division.
  let t = Math.ceil(Math.max(...needed) - 1e-6);
  while (boundOf(t, sd, error) > g.mean()) {
    t += 1;
    if (daysOf(t - 1) > 3650) return nothing;
  }
  const days = daysOf(t);
  return {
    units: t,
    days: days > 3650 ? null : days,
    steady: daysOf(t - 1) === daysOf(t + 1) || daysOf(t - 1) > 3650,
  };
}

export interface RefusalRow {
  code: string;
  key: Version;
  refused: number;
  acts: number;
}
export interface RefusalFigure {
  code: string;
  key: Version;
  /** P(Binomial(N, p) ≥ refused) of rules section 9. */
  chance: number;
  /** All three conditions of a touch hold. */
  touch: boolean;
}

/**
 * P(X ≥ k) for `n` tries with chance `p`, summed from the term of n downwards. `binomialDistribution` of
 * `simple-statistics` leaves out the last ten-thousandth of the tail, which is more than the 0.001 asked for.
 */
export function binomialTail(n: number, p: number, k: number): number {
  if (k <= 0) return 1;
  let term = p ** n;
  let sum = 0;
  for (let i = n; i >= k; i -= 1) {
    sum += term;
    term *= (i * (1 - p)) / ((n - i + 1) * p);
  }
  return sum;
}

/** Rules section 9, "Refusals that count as a touch": one entry for each row of a version other than `a`. */
export function refusalFigures(rows: readonly RefusalRow[]): RefusalFigure[] {
  return rows
    .filter(({ key }) => key !== 'a')
    .map(({ code, key, refused, acts }) => {
      const base = rows.find((row) => row.key === 'a' && row.code === code);
      if (!base) throw new Error(`no row of a for ${code}`);
      const own = Math.max(acts, refused);
      const other = Math.max(base.acts, base.refused);
      const chance = binomialTail(refused + base.refused, own / (own + other), refused);
      const often = refused >= 3 && refused * other >= 3 * base.refused * own;
      return { code, key, chance, touch: often && chance <= 0.001 };
    });
}
