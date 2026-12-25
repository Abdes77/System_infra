// Amounts: our whole number of minor units, and Microsoft's decimal number in the main unit. All
// arithmetic is on the digits; a float is never multiplied (0.29 * 100 is 28.999999999999996).
import { refuse } from './request.ts';

/** The most digits a currency of ISO 4217 has. */
const MAX_DIGITS = 4;
const areDigits = (digits: number) =>
  Number.isInteger(digits) && digits >= 0 && digits <= MAX_DIGITS;

export function toVendor(minor: number, digits: number, field: string): number {
  if (!areDigits(digits)) {
    refuse('bad_currency', 'currencyDigits', 'A currency has 0 to 4 digits after the point.');
  }
  if (!Number.isSafeInteger(minor) || minor < 0) {
    refuse('bad_amount', field, 'An amount is a whole number of minor units, 0 or more.');
  }
  const text = String(minor).padStart(digits + 1, '0');
  const point = text.length - digits;
  const fraction = text.slice(point).replace(/0+$/, '');
  const decimal = text.slice(0, point) + (fraction === '' ? '' : `.${fraction}`);
  const value = Number(decimal);
  if (String(value) !== decimal) {
    refuse('bad_amount', field, 'The amount is too large to be sent without a change.');
  }
  return value;
}

/** Minor units, half up; null for what is no plain decimal number, or too large. */
export function fromVendor(value: unknown, digits: number): number | null {
  if (!areDigits(digits) || (typeof value !== 'number' && typeof value !== 'string')) return null;
  // `String` gives the shortest text that means this number: 0.29, not 0.28999999999999998.
  const match = /^([0-9]{1,20})(?:\.([0-9]+))?$/.exec(String(value));
  if (match === null) return null;
  const [, whole = '', fraction = ''] = match;
  const kept = BigInt(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  const minor = Number((fraction[digits] ?? '0') >= '5' ? kept + 1n : kept);
  return Number.isSafeInteger(minor) ? minor : null;
}
