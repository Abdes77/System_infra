// The slow reference for `convertAmount` (design part 14, D10): the same arithmetic done on decimal
// strings, digit by digit, the way it is done on paper. It uses no big-integer type and imports
// nothing, so it cannot share a mistake with the code under test.

const MAX_SAFE_TEXT = '9007199254740991';
const RATE_PATTERN = /^\d{1,12}(\.\d{1,12})?$/;
const AMOUNT_PATTERN = /^(-?)(\d+)$/;

/** Digits without leading zeros; `'0'` for nothing or only zeros. */
function stripZeros(digits: string): string {
  const s = digits.replace(/^0+/, '');
  return s === '' ? '0' : s;
}

/** True when the digit string `a` is at most `b` (both without leading zeros). */
function atMost(a: string, b: string): boolean {
  return a.length !== b.length ? a.length < b.length : a <= b;
}

/** Schoolbook multiplication of two digit strings. */
function multiplyDigits(a: string, b: string): string {
  const out: number[] = new Array(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    const x = a.charCodeAt(i) - 48;
    for (let j = b.length - 1; j >= 0; j--) {
      const pos = i + j + 1;
      const sum = (out[pos] as number) + x * (b.charCodeAt(j) - 48);
      out[pos] = sum % 10;
      out[pos - 1] = (out[pos - 1] as number) + Math.floor(sum / 10);
    }
  }
  return stripZeros(out.join(''));
}

/** Adds one to a digit string. */
function addOne(digits: string): string {
  const out = digits.split('');
  let i = out.length - 1;
  while (i >= 0 && out[i] === '9') {
    out[i] = '0';
    i--;
  }
  if (i < 0) return `1${out.join('')}`;
  out[i] = String.fromCharCode((out[i] as string).charCodeAt(0) + 1);
  return out.join('');
}

/**
 * `amount × rate × 10^(toDigits − fromDigits)` rounded half away from zero, as a decimal integer
 * string (`'-12'`, `'0'`), or `'RangeError'` when the amount is not a safe integer, the rate is not
 * a rate (`^\d{1,12}(\.\d{1,12})?$` and above 0) or the result is not a safe integer.
 */
export function refConvert(
  amount: number,
  fromDigits: number,
  toDigits: number,
  rate: string,
): string {
  if (typeof amount !== 'number' || typeof rate !== 'string') return 'RangeError';
  // An integer number up to 10^21 prints as plain digits with an optional sign; anything else
  // (a fraction, NaN, Infinity, an exponent) does not match.
  const parts = AMOUNT_PATTERN.exec(String(amount));
  if (parts === null) return 'RangeError';
  const negative = parts[1] === '-';
  const magnitude = stripZeros(parts[2] as string);
  if (!atMost(magnitude, MAX_SAFE_TEXT)) return 'RangeError';

  if (!RATE_PATTERN.test(rate) || !/[1-9]/.test(rate)) return 'RangeError';
  const point = rate.indexOf('.');
  const rateInteger = point < 0 ? rate : rate.slice(0, point);
  const rateFraction = point < 0 ? '' : rate.slice(point + 1);

  // product × 10^(−rateFraction.length) is amount × rate; the currency digits move the point.
  const product = multiplyDigits(magnitude, rateInteger + rateFraction);
  const dropped = rateFraction.length - (toDigits - fromDigits);
  let result: string;
  if (dropped <= 0) {
    result = stripZeros(product + '0'.repeat(-dropped));
  } else {
    const padded = product.padStart(dropped + 1, '0');
    const kept = padded.slice(0, padded.length - dropped);
    const firstDropped = padded.charAt(padded.length - dropped);
    // The magnitude is rounded, so "half up" on it is "half away from zero" on the signed value.
    result = stripZeros(firstDropped >= '5' ? addOne(kept) : kept);
  }
  if (!atMost(result, MAX_SAFE_TEXT)) return 'RangeError';
  return negative && result !== '0' ? `-${result}` : result;
}
