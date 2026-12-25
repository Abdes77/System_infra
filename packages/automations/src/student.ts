// Student's t, and the logarithm of the gamma function it needs (`split.ts` needs it too).

const HALF_LN_2PI = 0.9189385332046727;

/** The natural logarithm of the gamma function for x > 0; `lnGamma(n + 1)` is ln(n!). */
export function lnGamma(x: number): number {
  // Stirling's series, right to the last digits from 15 on; below it gamma(x + 1) = x · gamma(x) leads there.
  let product = 1;
  let z = x;
  for (; z < 15; z++) product *= z;
  const r = 1 / (z * z);
  const series = (1 / 12 - r * (1 / 360 - r * (1 / 1260 - r / 1680))) / z;
  return (z - 0.5) * Math.log(z) - z + HALF_LN_2PI + series - Math.log(product);
}

/** A divisor of the continued fraction may not be zero. */
const notZero = (value: number): number => (Math.abs(value) < 1e-300 ? 1e-300 : value);

/** The continued fraction of the incomplete beta function, worked out from the front (Lentz). */
function fraction(x: number, a: number, b: number): number {
  let c = 1;
  let d = 1 / notZero(1 - ((a + b) * x) / (a + 1));
  let value = d;
  // It ends after about the square root of the larger of a and b; the limit only stops a NaN.
  for (let m = 1; m <= 100_000; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / notZero(1 + even * d);
    c = notZero(1 + even / c);
    value *= c * d;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / notZero(1 + odd * d);
    c = notZero(1 + odd / c);
    value *= c * d;
    if (Math.abs(c * d - 1) < 1e-15) break;
  }
  return value;
}

/** The regularised incomplete beta function at `x`; `rest` is 1 − x, handed in so that no digit is lost. */
function incompleteBeta(x: number, rest: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (rest <= 0) return 1;
  const front = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(rest),
  );
  // Each side of this point has the end from which the fraction ends quickly.
  return x < (a + 1) / (a + b + 2)
    ? (front * fraction(x, a, b)) / a
    : 1 - (front * fraction(rest, b, a)) / b;
}

/** The probability that Student's t with `freedom` degrees of freedom (above 0, whole or not) is above `t`. */
export function studentAbove(t: number, freedom: number): number {
  const whole = freedom + t * t;
  const half = incompleteBeta(freedom / whole, (t * t) / whole, freedom / 2, 0.5) / 2;
  return t >= 0 ? half : 1 - half;
}
