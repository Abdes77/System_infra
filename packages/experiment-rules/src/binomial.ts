// The tail of the binomial distribution, for the refusals that count as a touch (rules section 9). Not exported from
// the package. The first term is worked out as a logarithm, the others follow from it by their ratio.

/** ln(n!) − ((n + ½) · ln n − n + ½ · ln 2π), from 1 on: what the formula of Stirling leaves out. */
function stirlingRest(n: number): number {
  if (n >= 16) {
    const x = 1 / (n * n);
    return (1 / 12 - x * (1 / 360 - x * (1 / 1260 - x / 1680))) / n;
  }
  let factorial = 1;
  for (let i = 2; i <= n; i += 1) factorial *= i;
  return Math.log(factorial) - ((n + 0.5) * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI));
}

/**
 * ln P(X = k) for 1 ≤ k ≤ n. The three factorials are written with Stirling's formula, whose large parts (millions,
 * for n of a million) cancel on paper; their difference in floating point would keep only half of the digits.
 */
function logTerm(n: number, p: number, q: number, k: number): number {
  if (k === n) return n * Math.log(p);
  const rest = n - k;
  return (
    stirlingRest(n) -
    stirlingRest(k) -
    stirlingRest(rest) -
    k * Math.log(k / (n * p)) -
    rest * Math.log(rest / (n * q)) -
    0.5 * Math.log(2 * Math.PI * k * (rest / n))
  );
}

/** P(X ≥ k) for k above the mean n · p: from there on every term is smaller than the one before. */
function upperTail(n: number, p: number, q: number, k: number): number {
  let sum = 0;
  let term = 1;
  for (let i = k; i <= n && term > sum * 1e-18; i += 1) {
    sum += term;
    term *= ((n - i) / (i + 1)) * (p / q);
  }
  return Math.exp(logTerm(n, p, q, k) + Math.log(sum));
}

/**
 * P(X ≥ k) for `n` tries (a whole number from 0) with chance `p` (0 to 1) each. The relative error stays below 1e-9 for
 * n up to a million, also of a chance of 1e-300.
 */
export function binomialTail(n: number, p: number, k: number): number {
  if (k <= 0) return 1;
  if (k > n || p <= 0) return 0;
  if (p >= 1) return 1;
  const q = 1 - p;
  if (k > n * p) return Math.min(1, upperTail(n, p, q, k));
  // The other side is the smaller one: fewer than k hits are more than n − k misses.
  return 1 - upperTail(n, q, p, n - k + 1);
}
