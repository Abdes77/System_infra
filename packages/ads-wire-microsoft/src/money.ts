// Amounts: our whole number of minor units, and Microsoft's decimal number in the main unit. All
// arithmetic is on the digits; a float is never multiplied (0.29 * 100 is 28.999999999999996).
import { heldContext, refusal, refuse } from './request.ts';
import currencies from './vendor/currencies.json' with { type: 'json' };
import type { WireContext, WireError, WireOperation } from './wire.ts';

/**
 * The codes and digits of `@erp/money`, which our minor units are counted with. They follow CLDR,
 * not ISO 4217: HUF, IDR, COP, PKR and IQD, for example, have none. A server test compares the two
 * tables.
 */
const DIGITS_OF: ReadonlyMap<unknown, number> = new Map(Object.entries(currencies));

/** Can our wire work in this currency? Its digits must be known. */
export const isKnownCurrency = (currency: string): boolean => DIGITS_OF.has(currency);

/** Why no amount of this context can be trusted; null when its currency has these digits. */
function currencyFault(ctx: WireContext): WireError | null {
  const digits = DIGITS_OF.get(ctx.currency);
  if (digits === undefined) {
    return refusal('bad_currency', 'currency', 'This currency is not known.');
  }
  if (digits === ctx.currencyDigits) return null;
  return refusal('bad_currency', 'currencyDigits', 'The currency does not have these digits.');
}

/** Comes first in the `build` of every operation that sends an amount or whose answer has one. */
export function checkCurrency(ctx: WireContext): void {
  const fault = currencyFault(ctx);
  if (fault !== null) refuse(fault.code, fault.field, fault.message);
}

/**
 * The same for an answer. A change may have been made while the context was still right, or with a
 * wrong amount: neither "done" nor "not applied" is known.
 */
export function currencyDoubt(ctx: WireContext, effect: 'read' | 'change'): WireError | null {
  const fault = currencyFault(ctx);
  return fault === null || effect === 'read' ? fault : { ...fault, outcome: 'unknown' };
}

/**
 * An operation with amounts: without a currency that fits it builds nothing and reads nothing.
 * `holdsAmount` says for which inputs; every other one goes through with any currency.
 */
export const withCurrency = <I, O>(
  operation: WireOperation<I, O>,
  holdsAmount: (input: NoInfer<I>) => boolean = () => true,
): WireOperation<I, O> => ({
  effect: operation.effect,
  build(ctx, input) {
    // The amount is made with the digits that were checked, also when the context changes meanwhile.
    const held = heldContext(ctx);
    if (holdsAmount(input)) checkCurrency(held);
    return operation.build(held, input);
  },
  parse(ctx, input, response) {
    const held = heldContext(ctx);
    const error = holdsAmount(input) ? currencyDoubt(held, operation.effect) : null;
    return error === null ? operation.parse(held, input, response) : { ok: false, error };
  },
});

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
