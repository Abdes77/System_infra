// A second calculation of what `harm`, `harmOfTenants` and `splitByChance` answer. It imports nothing of
// `src` and works in another way: unit by unit instead of from totals, by a numeric integral instead of
// the incomplete beta function, with exact fractions instead of logarithms.

/** The finished units of one stage, each with its own result. */
export interface UnitStage {
  share: number;
  new: number[];
  old: number[];
}

/** `H`, `s` and `L` from the two lines of h, one unit after the other; `root` is what `s` is multiplied by. */
export function harmByUnits(
  stages: readonly UnitStage[],
  mean: number,
  better: 'more' | 'less',
): { H: number; s: number; L: number; root: number } {
  const hs: number[] = [];
  for (const { share: p, ...units } of stages) {
    const w = 4 * p * (1 - p);
    for (const y of units.new) hs.push((w * (mean - y)) / p);
    for (const y of units.old) hs.push((w * (y - mean)) / (1 - p));
  }
  if (better === 'less')
    hs.forEach((h, i) => {
      hs[i] = -h;
    });
  const t = hs.length;
  let H = 0;
  for (const h of hs) H += h / t;
  let variance = 0;
  for (const h of hs) variance += (h - H) ** 2 / t;
  const s = Math.sqrt(variance);
  const a = 0.05 / 4;
  const r = Math.sqrt((-2 * Math.log(2 * a) + Math.log(1 - 2 * Math.log(2 * a))) / 500);
  const root = Math.sqrt(
    ((2 * (t * r ** 2 + 1)) / (t ** 2 * r ** 2)) *
      Math.log(1 + Math.sqrt(t * r ** 2 + 1) / (2 * a)),
  );
  return { H, s, L: H - s * root, root };
}

/** Simpson's rule. */
function integral(f: (x: number) => number, from: number, to: number, steps: number): number {
  const width = (to - from) / steps;
  let sum = f(from) + f(to);
  for (let i = 1; i < steps; i++) sum += f(from + i * width) * (i % 2 === 1 ? 4 : 2);
  return (sum * width) / 3;
}

/** The probability that Student's t is above `t`. With t = sqrt(freedom) · tan(x) the density is a power of
 * the cosine, and the part of its area above `t` is the answer: no gamma function is needed. */
export function studentAboveByArea(t: number, freedom: number): number {
  const density = (x: number) => Math.max(0, Math.cos(x)) ** (freedom - 1);
  const end = Math.PI / 2;
  // The curve is narrow with many degrees of freedom: its width is one through their root.
  const steps = 2000 * Math.ceil(Math.sqrt(freedom) / 5);
  return (
    integral(density, Math.atan(t / Math.sqrt(freedom)), end, steps) /
    integral(density, -end, end, 2 * steps)
  );
}

/** Welch's test as a textbook writes it: the probability of so bad a difference by chance. */
export function welchByArea(bad: readonly number[], good: readonly number[]): number {
  const [x, y] = [bad, good].map((values) => {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1);
    return { n: values.length, mean, variance };
  }) as [Side, Side];
  const vx = x.variance / x.n;
  const vy = y.variance / y.n;
  const freedom = (vx + vy) ** 2 / (vx ** 2 / (x.n - 1) + vy ** 2 / (y.n - 1));
  return studentAboveByArea((y.mean - x.mean) / Math.sqrt(vx + vy), freedom);
}
interface Side {
  n: number;
  mean: number;
  variance: number;
}

const BITS = 200n;
/** `above / below` with 200 binary digits behind the point, so tiny ones keep their digits. */
const toNumber = (above: bigint, below: bigint): number =>
  Number((above << BITS) / below) / 2 ** Number(BITS);

/** For all counts of `units` at once: the probability that at least so many of them fall on a side with
 * `hundredths` hundredths of the draw. Index: 0 to `units`. */
export function chancesOf(units: number, hundredths: number): number[] {
  const { terms, whole } = termsOf(units, hundredths);
  const answers: number[] = new Array(units + 1);
  let above = 0n;
  for (let i = units; i >= 0; i--) {
    above += terms[i] as bigint;
    answers[i] = toNumber(above, whole);
  }
  return answers;
}

/** The same for a single count, without keeping the fractions. */
export function chanceOf(least: number, units: number, hundredths: number): number {
  const { above, whole } = termsOf(units, hundredths, least);
  return toNumber(above, whole);
}

/** Every term units-over-i · c^i · (100 − c)^(units − i), whole numbers in parts of 100^units. */
function termsOf(units: number, hundredths: number, least?: number) {
  const c = BigInt(hundredths);
  const d = 100n - c;
  const terms: bigint[] = [];
  let term = d ** BigInt(units);
  let above = 0n;
  for (let i = 0; i <= units; i++) {
    if (least === undefined) terms.push(term);
    else if (i >= least) above += term;
    term = (term * BigInt(units - i) * c) / (BigInt(i + 1) * d);
  }
  return { terms, above, whole: 100n ** BigInt(units) };
}

/** For 0 to `oldMost` old ones the least number of new ones, from three on, whose probability is at most
 * 1 / 1,000. It walks along the edge of the table; each step changes the exact fraction by one term. */
export function leastByFractions(hundredths: number, oldMost: number): number[] {
  const c = BigInt(hundredths);
  const d = 100n - c;
  const table: number[] = [];
  let units = 0;
  // All in parts of `whole` = 100^(units + old). `exact`: exactly `units` new and `old` old ones.
  // `chance`: at least `units` new ones, that is, at most `old` old ones.
  let exact = 1n;
  let chance = 1n;
  let whole = 1n;
  for (let old = 0; old <= oldMost; old++) {
    while (chance * 1000n > whole) {
      // One more draw, one more new one asked for: lost is what had `old` old ones and draws another.
      chance = chance * 100n - exact * d;
      exact = (exact * BigInt(units + old + 1) * c) / BigInt(units + 1);
      whole *= 100n;
      units++;
    }
    table.push(Math.max(3, units));
    // One more draw, one more old one allowed.
    const next = (exact * BigInt(units + old + 1) * d) / BigInt(old + 1);
    chance = chance * 100n - exact * d + next;
    exact = next;
    whole *= 100n;
  }
  return table;
}
