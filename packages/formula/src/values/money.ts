// Money: an exact decimal amount and a currency code (docs/FORMULAS.md "Money", "Arithmetic";
// design 4.3). Two currencies in `+`, `-` or money `/` money are `currency_mix`; money is never
// rounded implicitly. Every amount produced is range checked (`overflow`).
import type { Decimal } from '../types.ts';
import { decFromInt, truncToInt } from './convert.ts';
import {
  abs,
  add,
  checkRange,
  cmp,
  dec,
  div,
  isInteger,
  isValueError,
  mul,
  neg,
  type RoundMode,
  round,
  sub,
  type ValueError,
} from './decimal.ts';

export type Money = { amount: Decimal; currency: string };

/** `^[A-Z]{3}$`, the codes `MONEY` accepts. */
export const CURRENCY_CODE = /^[A-Z]{3}$/;

function checked(amount: Decimal, currency: string): Money | ValueError {
  const r = checkRange(amount);
  return isValueError(r) ? r : { amount: r, currency };
}

/** money `+` money (one currency). */
export function addMoney(a: Money, b: Money): Money | ValueError {
  if (a.currency !== b.currency) return { error: 'currency_mix' };
  return checked(add(a.amount, b.amount), a.currency);
}

/** money `-` money (one currency). */
export function subMoney(a: Money, b: Money): Money | ValueError {
  if (a.currency !== b.currency) return { error: 'currency_mix' };
  return checked(sub(a.amount, b.amount), a.currency);
}

/** money `*` number and number `*` money: exact. */
export function mulMoney(m: Money, n: Decimal): Money | ValueError {
  return checked(mul(m.amount, n), m.currency);
}

/** money `/` number: 20 places; `div_zero`. */
export function divMoney(m: Money, n: Decimal): Money | ValueError {
  const q = div(m.amount, n);
  return isValueError(q) ? q : checked(q, m.currency);
}

/** money `/` money gives a number (one currency, else `currency_mix`; `div_zero`). */
export function divMoneyByMoney(a: Money, b: Money): Decimal | ValueError {
  if (a.currency !== b.currency) return { error: 'currency_mix' };
  const q = div(a.amount, b.amount);
  return isValueError(q) ? q : checkRange(q);
}

/** unary `-`. */
export function negMoney(m: Money): Money {
  return { amount: neg(m.amount), currency: m.currency };
}

export function absMoney(m: Money): Money {
  return { amount: abs(m.amount), currency: m.currency };
}

/** Order of two amounts in one currency; `undefined` for two currencies, which have no order
 * (`<`, `<=`, `>`, `>=` are then false; records.md 4.4). */
export function cmpMoney(a: Money, b: Money): -1 | 0 | 1 | undefined {
  return a.currency === b.currency ? cmp(a.amount, b.amount) : undefined;
}

/** `=`: the same amount (by value) and the same currency; two currencies are never equal. */
export function eqMoney(a: Money, b: Money): boolean {
  return cmpMoney(a, b) === 0;
}

/** The amount rounded to `digits` places (`ROUND`, `ROUNDUP`, `ROUNDDOWN` on money). */
export function roundMoney(m: Money, digits: number, mode: RoundMode = 'half'): Money {
  return { amount: round(m.amount, digits, mode), currency: m.currency };
}

/** The whole minor units of `m` for a currency with `digits` places (`10.50 EUR` is 1050), or
 * `undefined` when a digit would be lost (a third EUR digit, any JPY digit) or the count is
 * beyond the integers a JSON number holds exactly. */
export function toMinor(m: Money, digits: number): number | undefined {
  const units = mul(m.amount, dec(`1e${digits}`));
  return isInteger(units) ? truncToInt(units) : undefined;
}

/** Money from whole minor units: `fromMinor(1050, 'EUR', 2)` is `10.5 EUR`. */
export function fromMinor(amount: number, currency: string, digits: number): Money {
  return { amount: mul(decFromInt(amount), dec(`1e-${digits}`)), currency };
}
