// The seeded chance of the simulations of `automations-kernel.mjs`: `mulberry32` as in
// packages/ads-signals/test/random.ts, and the exact distributions drawn from it (no approximation
// by the normal one). The same seed gives the same numbers on every run and in every worker.

/** The state is kept in a typed array: a number in a closure would be allocated at every draw. */
export function mulberry32(seed) {
  const state = new Uint32Array(1);
  state[0] = seed;
  /** A number in (0, 1), never 0 or 1: its logarithm is always finite. */
  const next = () => {
    state[0] += 0x6d2b79f5;
    let t = state[0];
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return next;
}

/** One seed from several whole numbers: which simulation, which cell, which trial. */
export function seedOf(...parts) {
  let h = 0x9e3779b9;
  for (const part of parts) {
    h = Math.imul(h ^ part, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

export const below = (next, count) => Math.floor(next() * count);

/** ln(n!) for n up to 2^18, more units than any hour of a simulation has. */
const LN_FACT = new Float64Array((1 << 18) + 1);
for (let n = 2; n < LN_FACT.length; n++) LN_FACT[n] = LN_FACT[n - 1] + Math.log(n);

/** Binomial counts at a fixed chance `p`: `(next, n) => count`. Counting up from zero for few
 * expected, else the transformed rejection of Hörmann (1993), both exact. */
export function binomialAt(p) {
  if (!(p >= 0 && p <= 1)) throw new RangeError(`a chance is between 0 and 1, not ${p}`);
  if (p > 0.5) {
    const rest = binomialAt(1 - p);
    return (next, n) => n - rest(next, n);
  }
  const lnNot = Math.log1p(-p);
  const odds = p / (1 - p);
  const lnOdds = Math.log(odds);
  return (next, n) => {
    if (n === 0 || p === 0) return 0;
    const expected = n * p;
    if (expected < 10) {
      let left = next();
      let chance = Math.exp(n * lnNot);
      let count = 0;
      while (left > chance && count < n) {
        left -= chance;
        count++;
        chance *= ((n - count + 1) / count) * odds;
      }
      return count;
    }
    const spread = Math.sqrt(expected * (1 - p));
    const b = 1.15 + 2.53 * spread;
    const a = -0.0873 + 0.0248 * b + 0.01 * p;
    const c = expected + 0.5;
    const fast = 0.92 - 4.2 / b;
    for (;;) {
      const v = next();
      const u = next() - 0.5;
      const us = 0.5 - Math.abs(u);
      const count = Math.floor(((2 * a) / us + b) * u + c);
      if (us >= 0.07 && v <= fast) return count;
      if (count < 0 || count > n) continue;
      const most = Math.floor((n + 1) * p);
      const scaled = (v * (2.83 + 5.1 / b) * spread) / (a / (us * us) + b);
      const lnRatio =
        LN_FACT[most] +
        LN_FACT[n - most] -
        LN_FACT[count] -
        LN_FACT[n - count] +
        (count - most) * lnOdds;
      if (Math.log(scaled) <= lnRatio) return count;
    }
  };
}

/** A Poisson count: as above, counting up or the transformed rejection of Hörmann. */
export function poisson(next, mean) {
  if (mean < 10) {
    let left = next();
    let chance = Math.exp(-mean);
    let count = 0;
    while (left > chance && chance > 0) {
      left -= chance;
      count++;
      chance *= mean / count;
    }
    return count;
  }
  const b = 0.931 + 2.53 * Math.sqrt(mean);
  const a = -0.059 + 0.02483 * b;
  const fast = 0.9277 - 3.6224 / (b - 2);
  const lnMean = Math.log(mean);
  for (;;) {
    const v = next();
    const u = next() - 0.5;
    const us = 0.5 - Math.abs(u);
    const count = Math.floor(((2 * a) / us + b) * u + mean + 0.43);
    if (us >= 0.07 && v <= fast) return count;
    if (count < 0 || (us < 0.013 && v > us)) continue;
    const scaled = (v * (1.1239 + 1.1328 / (b - 3.4))) / (a / (us * us) + b);
    if (Math.log(scaled) <= count * lnMean - mean - LN_FACT[count]) return count;
  }
}

/** A guide into a table of cumulated chances, so that a draw needs about one comparison. */
function drawer(cumulated) {
  const size = cumulated.length;
  const guide = new Uint16Array(size + 1);
  for (let at = 0, i = 0; i <= size; i++) {
    while (at < size - 1 && cumulated[at] < i / size) at++;
    guide[i] = at;
  }
  return (next) => {
    const u = next();
    let at = guide[Math.floor(u * size)];
    while (cumulated[at] < u && at < size - 1) at++;
    return at;
  };
}

/** `(next) => index`, each index as often as its weight says. */
export function pickBy(weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const cumulated = new Float64Array(weights.length);
  let sum = 0;
  for (const [i, weight] of weights.entries()) {
    sum += weight;
    cumulated[i] = sum / total;
  }
  return drawer(cumulated);
}

/** Poisson counts of one mean, many of them: `(next) => count` from a table. */
export function poissonAt(mean) {
  if (mean === 0) return () => 0;
  // Beyond these ends lies less than one part in 10^11.
  const from = Math.max(0, Math.floor(mean - 7 * Math.sqrt(mean)));
  const to = Math.ceil(mean + 7 * Math.sqrt(mean) + 12);
  let chance = Math.exp(from * Math.log(mean) - mean - LN_FACT[from]);
  const cumulated = new Float64Array(to - from + 1);
  let sum = 0;
  for (let count = from; count <= to; count++) {
    sum += chance;
    cumulated[count - from] = sum;
    chance *= mean / (count + 1);
  }
  const draw = drawer(cumulated);
  return (next) => from + draw(next);
}

/** How many of one kind come before the next of the other: `chance` is that of the one kind. */
export function runsAt(chance) {
  const scale = 1 / Math.log(chance);
  return (next) => Math.floor(Math.log(next()) * scale);
}

export function normal(next) {
  return Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** The sum of the squares of `freedom` normal numbers (Marsaglia and Tsang 2000). */
export function chiSquare(next, freedom) {
  if (freedom === 0) return 0;
  if (freedom === 1) return normal(next) ** 2;
  const d = freedom / 2 - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(next);
    const v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(next()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return 2 * d * v;
  }
}
