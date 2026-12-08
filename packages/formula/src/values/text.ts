// Text forms of every value (docs/FORMULAS.md "Values and text forms"): what `&`, `CONCAT`,
// `TEXT` and `PAD` write. A producer of text checks `checkTextSize` before it builds a longer
// string (docs/FORMULAS.md "Size").
import { type Decimal, FORMULA_LIMITS, type FType, type FValue } from '../types.ts';
import { maxInt } from './convert.ts';
import {
  abs,
  dec,
  fixedLength,
  isValueError,
  isZero,
  mul,
  plain,
  round,
  scale,
  sub,
  truncQuotient,
  type ValueError,
  ZERO,
} from './decimal.ts';
import type { Duration } from './duration.ts';
import type { Money } from './money.ts';

/** The characters of a text, counted in Unicode code points (docs/FORMULAS.md "Text
 * functions"), as `textResultMax` counts them. */
export function charCount(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // A low surrogate right after a high surrogate is the second half of one code point.
    if (c >= 0xdc00 && c <= 0xdfff && i > 0) {
      const p = s.charCodeAt(i - 1);
      if (p >= 0xd800 && p <= 0xdbff) continue;
    }
    n++;
  }
  return n;
}

/** `limit_size` when a text of `n` characters would be longer than `textResultMax`. */
export function checkTextSize(n: number): ValueError | undefined {
  return n > FORMULA_LIMITS.textResultMax ? { error: 'limit_size' } : undefined;
}

const MS_HOUR = dec('3600000');
const MS_MINUTE = dec('60000');
const MS_SECOND = dec('1000');

/** `x` with exactly `places` decimals (rounded half away from zero), or with its own decimals
 * but at least `min`, followed by `suffix`; `limit_size` before a text over `textResultMax` is
 * built. */
function decimalText(
  x: Decimal,
  places: number | undefined,
  min: number,
  suffix = '',
): string | ValueError {
  const r = places === undefined ? (isZero(x) ? ZERO : x) : round(x, places, 'half');
  const own = scale(r);
  const dp = places ?? maxInt(own, min);
  return checkTextSize(fixedLength(r, dp) + suffix.length) ?? r.toFixed(dp) + suffix;
}

/** A number: plain (`1.50` gives `1.5`); with `places`, exactly that many decimals, rounded half
 * away from zero. */
export function numberText(x: Decimal, places?: number): string | ValueError {
  return decimalText(x, places, 0);
}

/** Money: the plain amount padded with zeros to the currency's `digits`, more digits kept, a
 * space and the code (`1050.00 EUR`, `15.375 EUR`); with `places`, exactly that many decimals. */
export function moneyText(m: Money, digits: number, places?: number): string | ValueError {
  return decimalText(m.amount, places, digits, ` ${m.currency}`);
}

/** A duration rounded to whole milliseconds (half away from zero), then `[-]H:MM:SS[.fff]`:
 * total hours, two-digit minutes and seconds, milliseconds without trailing zeros. */
export function durationText(d: Duration): string {
  const ms = round(d.ms, 0, 'half');
  const sign = ms.lt(ZERO) ? '-' : '';
  let rest = abs(ms);
  const hours = truncQuotient(rest, MS_HOUR);
  rest = sub(rest, mul(hours, MS_HOUR));
  const minutes = truncQuotient(rest, MS_MINUTE);
  rest = sub(rest, mul(minutes, MS_MINUTE));
  const seconds = truncQuotient(rest, MS_SECOND);
  const milli = sub(rest, mul(seconds, MS_SECOND));
  const two = (x: Decimal) => plain(x).padStart(2, '0');
  const frac = isZero(milli) ? '' : `.${plain(milli).padStart(3, '0').replace(/0+$/, '')}`;
  return `${sign}${plain(hours)}:${two(minutes)}:${two(seconds)}${frac}`;
}

/** Currency digits: a number, or `ctx.currencyDigits`. */
export type CurrencyDigits = number | ((code: string) => number);

/**
 * The text form of a value of type `type`: numbers plain, money `10.50 EUR`, booleans `TRUE` and
 * `FALSE`, dates and date-times ISO, durations `36:00:00`, ids as they are, a list's elements
 * joined by `, `, empty as no text. `digits` gives a currency's digits; `places` (0 to 20, the
 * digits of `TEXT`) fixes the decimals of a number or money amount. A text over `textResultMax`
 * is `limit_size`, found before it is built.
 */
export function toText(
  value: FValue | null,
  type: FType,
  digits: CurrencyDigits,
  places?: number,
): string | ValueError {
  if (value === null) return '';
  if (typeof type === 'object' && 'list' in type) {
    if (!Array.isArray(value)) return '';
    let out = '';
    let outChars = 0;
    for (const [i, el] of value.entries()) {
      const t = toText(el, type.list, digits, places);
      if (isValueError(t)) return t;
      const sep = i === 0 ? '' : ', ';
      const tChars = charCount(t);
      const size = checkTextSize(outChars + sep.length + tChars);
      if (size) return size;
      out += sep + t;
      outChars += sep.length + tChars;
    }
    return out;
  }
  let s: string;
  switch (type) {
    case 'number':
      return numberText(value as Decimal, places);
    case 'money': {
      const m = value as Money;
      return moneyText(m, typeof digits === 'number' ? digits : digits(m.currency), places);
    }
    case 'boolean':
      s = value === true ? 'TRUE' : 'FALSE';
      break;
    case 'duration':
      s = durationText(value as Duration);
      break;
    default:
      // text, date, dateTime (stored ISO forms), user, record and choice ids.
      s = typeof value === 'string' ? value : '';
  }
  return checkTextSize(charCount(s)) ?? s;
}
