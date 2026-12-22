// Amounts (Q41.903). We count in minor units, TikTok in decimal numbers. Both ways work on the
// decimal text, never by dividing or multiplying a float.
import { refuse } from './refuse.ts';
import currency from './vendor/currency.json' with { type: 'json' };
import type { WireContext } from './wire.ts';

type Money = Pick<WireContext, 'currency' | 'currencyDigits'>;

/** ISO 4217 has no currency with more. */
const MAX_DIGITS = 4;
const DECIMAL = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

const goodDigits = (digits: number): boolean =>
  Number.isInteger(digits) && digits >= 0 && digits <= MAX_DIGITS;

/**
 * Minor units as the number TikTok takes. Refused as `amount_precision` when TikTok cannot state
 * it exactly: finer than its table allows, a currency the table lacks, or more digits than a JSON
 * number keeps.
 */
export function toAmount(minor: number, ctx: Money, field = 'amount'): number {
  const { currencyDigits } = ctx;
  if (!Number.isSafeInteger(minor) || minor < 0) refuse('amount_invalid', field);
  if (!goodDigits(currencyDigits)) refuse('amount_invalid', 'currencyDigits');
  const table: Readonly<Record<string, number>> = currency.digits;
  const allowed = Object.hasOwn(table, ctx.currency) ? table[ctx.currency] : undefined;
  if (allowed === undefined) refuse('amount_precision', field);
  const digits = String(minor).padStart(currencyDigits + 1, '0');
  const point = digits.length - currencyDigits;
  const fraction = digits.slice(point);
  if (/[1-9]/.test(fraction.slice(allowed))) refuse('amount_precision', field);
  const amount = Number(`${digits.slice(0, point)}.${fraction}`);
  // From about 15 digits on, the number written into the JSON is no longer the one meant.
  if (fromAmount(amount, ctx, 'down') !== minor) refuse('amount_precision', field);
  return amount;
}

/**
 * TikTok's amount, a number or a text, as minor units. Decimals beyond the currency's are rounded
 * `up` for spending and budgets, `down` for money that can be taken back. null when it cannot be
 * read, never 0.
 */
export function fromAmount(value: unknown, ctx: Money, rounding: 'up' | 'down'): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value);
  if (text.length > 100 || !goodDigits(ctx.currencyDigits)) return null;
  const match = DECIMAL.exec(text);
  if (match === null) return null;
  const [, sign, whole = '', fraction = match[4] ?? '', , exponent = '0'] = match;
  const digits = (whole + fraction).replace(/^0+/, '');
  if (digits === '') return 0;
  // How many digits stand before the end of the minor units.
  const length = digits.length - fraction.length + Number(exponent) + ctx.currencyDigits;
  if (length > 16) return null;
  const kept = length <= 0 ? 0 : Number(digits.slice(0, length).padEnd(length, '0'));
  const more = /[1-9]/.test(digits.slice(Math.max(length, 0)));
  const negative = sign === '-';
  // `up` and `down` are directions on the number line, so a debt grows when rounded down.
  const minor = kept + (more && negative === (rounding === 'down') ? 1 : 0);
  if (!Number.isSafeInteger(minor)) return null;
  return negative && minor !== 0 ? -minor : minor;
}
