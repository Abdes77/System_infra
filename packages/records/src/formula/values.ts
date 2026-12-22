// Stored values and formula values (docs/design/part-07.md 2.15, 4.4; docs/FORMULAS.md "Values
// and text forms", "Money"). Browser-safe. A `number` field receives a JSON number of 15
// significant digits; a `money` field whole minor units, or nothing when digits would be lost.
import type { Decimal, FValue } from '@erp/formula';
import { fromJsNumber, fromMinor, toMinor, toStoredNumber } from '@erp/formula/eval';
import type { FieldDef, FieldValue, Money } from '../contract.ts';

const digitsCache = new Map<string, number>();

/** The minor-unit digits of an ISO 4217 code (2 for EUR, 0 for JPY, 3 for KWD), from `Intl`;
 * 2 for a code `Intl` refuses. */
export function currencyDigits(code: string): number {
  const cached = digitsCache.get(code);
  if (cached !== undefined) return cached;
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    // A malformed code: stored money codes match ^[A-Z]{3}$ (records.md §2.2), which Intl takes.
  }
  digitsCache.set(code, digits);
  return digits;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A decimal of the formula language (a `big.js` value: digits `c`, exponent `e`, sign `s`). */
function isDecimal(v: unknown): v is Decimal {
  return (
    isObject(v) &&
    Array.isArray(v.c) &&
    typeof v.e === 'number' &&
    typeof v.s === 'number' &&
    typeof v.prec === 'function'
  );
}

const isStoredMoney = (v: unknown): v is Money =>
  isObject(v) &&
  typeof v.amount === 'number' &&
  Number.isSafeInteger(v.amount) &&
  typeof v.currency === 'string';

const isMoneyValue = (v: unknown): v is { amount: Decimal; currency: string } =>
  isObject(v) && isDecimal(v.amount) && typeof v.currency === 'string';

const isTextList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x !== '');

/**
 * The formula value of a stored value of `field`: numbers through `fromJsNumber`, money through
 * `fromMinor`. `null` for no value, an empty list, a value of the wrong shape, and a field the
 * language cannot use.
 */
export function toFValue(field: FieldDef, stored: FieldValue | undefined): FValue | null {
  if (stored === undefined || stored === null) return null;
  switch (field.type as string) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
    case 'date':
    case 'dateTime':
    case 'choice':
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity':
      return typeof stored === 'string' && stored !== '' ? stored : null;
    case 'number': {
      if (typeof stored !== 'number') return null;
      const d = fromJsNumber(stored);
      return isDecimal(d) ? d : null;
    }
    case 'money':
      return isStoredMoney(stored)
        ? fromMinor(stored.amount, stored.currency, currencyDigits(stored.currency))
        : null;
    case 'boolean':
      return typeof stored === 'boolean' ? stored : null;
    case 'multiChoice':
    case 'multiReference':
      return isTextList(stored) ? [...stored] : null;
    default:
      return null;
  }
}

/**
 * The stored value of `field` for a formula value: a number rounded to 15 significant digits
 * (`toStoredNumber`), money in whole minor units (`toMinor`), `undefined` for `null`, for money
 * with more digits than its currency has, for a value of the wrong shape, and for a field the
 * language cannot use.
 */
export function fromFValue(
  field: FieldDef,
  value: FValue | null,
  digitsOf: (code: string) => number = currencyDigits,
): FieldValue | undefined {
  if (value === null || value === undefined) return undefined;
  switch (field.type as string) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
    case 'date':
    case 'dateTime':
    case 'choice':
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity':
      return typeof value === 'string' && value !== '' ? value : undefined;
    case 'number':
      return isDecimal(value) ? toStoredNumber(value) : undefined;
    case 'money': {
      if (!isMoneyValue(value)) return undefined;
      const amount = toMinor(value, digitsOf(value.currency));
      return amount === undefined ? undefined : { amount, currency: value.currency };
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'multiChoice':
    case 'multiReference':
      return isTextList(value) ? [...value] : undefined;
    default:
      return undefined;
  }
}
