// Rates: decimal strings with at most 12 digits on each side of the point (design part 14, 4.1).
// All arithmetic is on scaled integers in `BigInt`; no floating point is used.
/** A rate as text: `^\d{1,12}(\.\d{1,12})?$`, value above 0. */
export type Rate = string;

/** Fraction digits of a rate (`numeric(24,12)` in the database). */
export const RATE_DIGITS = 12;

const SCALE = 10n ** 12n;
const LIMIT = 10n ** 24n;
const RATE_PATTERN = /^\d{1,12}(\.\d{1,12})?$/;

export function isRate(text: unknown): text is Rate {
  if (typeof text !== 'string' || !RATE_PATTERN.test(text)) {
    return false;
  }
  return scaleRate(text) > 0n;
}

/** The rate times 10^12 as an integer; `text` must already match the pattern. */
function scaleRate(text: string): bigint {
  const point = text.indexOf('.');
  const whole = point < 0 ? text : text.slice(0, point);
  const fraction = point < 0 ? '' : text.slice(point + 1);
  return BigInt(whole + fraction.padEnd(RATE_DIGITS, '0'));
}

/** Scaled integer back to text without leading or trailing zeros. */
function formatScaled(scaled: bigint): Rate {
  if (scaled <= 0n || scaled >= LIMIT) {
    throw new RangeError('the result is not a rate');
  }
  const whole = (scaled / SCALE).toString();
  const fraction = (scaled % SCALE).toString().padStart(RATE_DIGITS, '0').replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

/** `n ÷ d` to the nearest integer; an exact half goes away from zero. Any signs. */
export function roundHalfAway(n: bigint, d: bigint): bigint {
  if (d === 0n) {
    throw new RangeError('division by zero');
  }
  const negative = n < 0n !== d < 0n;
  const top = n < 0n ? -n : n;
  const bottom = d < 0n ? -d : d;
  const quotient = top / bottom;
  const twice = (top % bottom) * 2n;
  const rounded = twice >= bottom ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function scaled(text: unknown): bigint {
  if (!isRate(text)) {
    throw new RangeError('not a rate');
  }
  return scaleRate(text);
}

export function normalizeRate(text: string): Rate {
  return formatScaled(scaled(text));
}

/** 1 ÷ rate, rounded half away from zero to 12 fraction digits. */
export function invertRate(rate: Rate): Rate {
  return formatScaled(roundHalfAway(SCALE * SCALE, scaled(rate)));
}

/** `basePerTo` ÷ `basePerFrom`, rounded half away from zero to 12 fraction digits. */
export function crossRate(basePerFrom: Rate, basePerTo: Rate): Rate {
  const from = scaled(basePerFrom);
  const to = scaled(basePerTo);
  return formatScaled(roundHalfAway(to * SCALE, from));
}

/** The scaled integer of a rate, for `convertAmount`; throws `RangeError` for a non-rate. */
export function rateToScaled(rate: Rate): bigint {
  return scaled(rate);
}
