// Amounts: whole minor units on our side, decimal text at LinkedIn's, never a floating number
// (Q41.1022).
import { digitsOf } from './currencies.ts';
import type { WireContext } from './wire.ts';

/** As many places as a currency can have. */
export const MOST_DIGITS = 10;
const goodDigits = (digits: number) =>
  Number.isInteger(digits) && digits >= 0 && digits <= MOST_DIGITS;

/** `(1250, 2)` is `12.50`, `(5, 3)` is `0.005`, `(1250, 0)` is `1250`. */
export function decimalText(minor: number, digits: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0 || !goodDigits(digits)) {
    throw new TypeError(
      'An amount is a whole number of minor units, not negative, in the safe range',
    );
  }
  const text = String(minor).padStart(digits + 1, '0');
  const point = text.length - digits;
  return digits === 0 ? text : `${text.slice(0, point)}.${text.slice(point)}`;
}

/** An amount as LinkedIn takes it. Digits that are not the currency's are a `TypeError`. */
export function money(ctx: WireContext, minor: number): { amount: string; currencyCode: string } {
  return { amount: decimalText(minor, digitsOf(ctx)), currencyCode: ctx.currency };
}

/** An amount that limits spending: null, zero and less are a `TypeError`. */
export function moneyAboveZero(ctx: WireContext, minor: number | null): ReturnType<typeof money> {
  if (minor === null || !(minor > 0)) throw new TypeError('The amount is not above zero');
  return money(ctx, minor);
}

/**
 * Takes the source text of an amount, or a safe integer as `readJson` gives it. `part`: what becomes
 * of a part of a minor unit.
 */
function readMinor(text: unknown, digits: number, part: 'refuse' | 'up' | 'down'): number | null {
  const source = Number.isSafeInteger(text) ? String(text) : text;
  if (typeof source !== 'string' || source.length > 31 || !goodDigits(digits)) return null;
  const [, whole, fraction = ''] = /^([0-9]+)(?:\.([0-9]+))?$/.exec(source) ?? [];
  if (whole === undefined || whole.length + fraction.length > 30) return null;
  const kept = BigInt(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  const more = /[1-9]/.test(fraction.slice(digits));
  if (more && part === 'refuse') return null;
  const minor = more && part === 'up' ? kept + 1n : kept;
  return minor > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(minor);
}

/** The amount in minor units; null when it does not fit them exactly or is no plain amount. */
export function minorExact(text: unknown, digits: number): number | null {
  return readMinor(text, digits, 'refuse');
}

/** The amount in minor units, a part of one rounded up; null when it is no plain amount. */
export function minorUp(text: unknown, digits: number): number | null {
  return readMinor(text, digits, 'up');
}

/** The amount in minor units, a part of one left out; null when it is no plain amount. */
export function minorDown(text: unknown, digits: number): number | null {
  return readMinor(text, digits, 'down');
}
