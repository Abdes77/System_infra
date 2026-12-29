// Money between our minor units and Google's millionths (Q41.609). Whole-number arithmetic with
// `BigInt`; no amount passes through a float step. Rounding is half up on amounts that are not
// negative.

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
/** A text of millionths: longer ones could never give a safe amount. */
const MICROS = /^\d{1,30}$/;
/** The shortest text of a finite number that is not negative, as `String` writes it. */
const DECIMAL = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

function checkDigits(digits: number): number {
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new TypeError('digits is not a whole number from 0 to 6');
  }
  return digits;
}

function checkMinor(minor: number): bigint {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new TypeError('minor is not a safe whole number of 0 or more');
  }
  return BigInt(minor);
}

/** `value / divisor`, half up; both are not negative and the divisor is a power of ten. */
function halfUp(value: bigint, divisor: bigint): bigint {
  const whole = value / divisor;
  return (value % divisor) * 2n >= divisor ? whole + 1n : whole;
}

function safeNumber(value: bigint, what: string): number {
  if (value > SAFE) throw new TypeError(`${what} gives an amount past the safe whole numbers`);
  return Number(value);
}

export function toMicros(minor: number, digits: number): string {
  return (checkMinor(minor) * 10n ** BigInt(6 - checkDigits(digits))).toString();
}

export function toMinor(micros: string | number, digits: number): number {
  const fits =
    typeof micros === 'number'
      ? Number.isSafeInteger(micros) && micros >= 0
      : typeof micros === 'string' && MICROS.test(micros);
  if (!fits) throw new TypeError('micros is not a whole number of 0 or more');
  const divisor = 10n ** BigInt(6 - checkDigits(digits));
  return safeNumber(halfUp(BigInt(micros), divisor), 'micros');
}

/** The amount in whole units, such as 12.34, read from its decimal text. */
export function toUnits(minor: number, digits: number): number {
  const text = checkMinor(minor)
    .toString()
    .padStart(checkDigits(digits) + 1, '0');
  if (digits === 0) return Number(text);
  return Number(`${text.slice(0, -digits)}.${text.slice(-digits)}`);
}

/**
 * Google gives a conversion value as a decimal number. Its shortest text is what was meant, so
 * 1.005 with two digits is 101 although the float behind it is a little less.
 */
export function unitsToMinor(units: number, digits: number): number {
  const match =
    typeof units === 'number' && Number.isFinite(units) && units >= 0
      ? DECIMAL.exec(String(units))
      : null;
  if (match === null) throw new TypeError('units is not a finite number of 0 or more');
  const [, whole, fraction = '', exponent = '0'] = match;
  const value = BigInt(`${whole}${fraction}`);
  const shift = Number(exponent) - fraction.length + checkDigits(digits);
  const minor = shift >= 0 ? value * 10n ** BigInt(shift) : halfUp(value, 10n ** BigInt(-shift));
  return safeNumber(minor, 'units');
}
