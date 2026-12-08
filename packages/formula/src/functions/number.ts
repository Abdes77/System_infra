// Number functions (docs/FORMULAS.md "Number functions", "Division and rounding", "Money";
// design 4.3): `ROUND`, `ROUNDUP`, `ROUNDDOWN`, `ABS`, `SIGN`, `MIN`, `MAX`, `FLOOR`,
// `CEILING`, `MOD`, `POWER`. Every rounding is half away from zero; `ROUNDUP` rounds away from
// zero, `ROUNDDOWN` toward zero. Exact decimals only (no JavaScript numbers in arithmetic).
import type { Decimal, FType, FunctionDef } from '../types.ts';
import { decFromInt, minInt, toJsNumber, toWholeNumber } from '../values/convert.ts';
import {
  abs,
  add,
  cmp,
  dec,
  isInteger,
  isValueError,
  isZero,
  mul,
  ONE,
  pow,
  type RoundMode,
  round,
  sub,
  truncQuotient,
  type ValueError,
  ZERO,
} from '../values/decimal.ts';
import { absMoney, type Money, roundMoney } from '../values/money.ts';
import {
  countOk,
  firstNot,
  mismatch,
  type TypeResult,
  VARIADIC,
  type Value,
  WRONG_ARGUMENTS,
} from './logic.ts';
import { defineFunction } from './registry.ts';

const BAD_NUMBER: ValueError = { error: 'bad_number' };

/** A whole-number argument from `min` to `max` as a JavaScript integer, else `bad_number`. */
export function wholeArg(d: Decimal, min: number, max: number): number | ValueError {
  return toWholeNumber(d, min, max);
}

/** The largest count a text function needs: more than any text holds. */
const COUNT_CAP = 1_000_000_000;
const COUNT_CAP_DEC = dec(String(COUNT_CAP));

/** A whole count of at least `min` (`LEFT`, `MID`, `PAD`), else `bad_number`; a larger count
 * than any text holds is read as `COUNT_CAP`, which keeps the whole text. */
export function countArg(d: Decimal, min: number): number | ValueError {
  if (!isInteger(d) || cmp(d, decFromInt(min)) < 0) return BAD_NUMBER;
  return cmp(d, COUNT_CAP_DEC) > 0 ? COUNT_CAP : toJsNumber(d);
}

const isAmount = (t: FType | undefined): boolean => t === 'number' || t === 'money';

// ---- ROUND, ROUNDUP, ROUNDDOWN -----------------------------------------------------------

function roundFunction(name: string, mode: RoundMode): FunctionDef {
  return {
    name,
    params: ['value', 'digits'],
    returns: 'the type of value',
    money: 'rounds',
    minArgs: 1,
    maxArgs: 2,
    typeOf(args) {
      if (!countOk(args.length, 1, 2)) return WRONG_ARGUMENTS;
      if (!isAmount(args[0])) return mismatch(0);
      if (args.length === 2 && args[1] !== 'number') return mismatch(1);
      return args[0] as FType;
    },
    run(args, rt) {
      const a = args as Value[];
      const x = a[0] ?? null;
      if (x === null || (a.length === 2 && a[1] === null)) return null;
      const isMoney = rt.argTypes[0] === 'money';
      let digits = 0;
      if (a.length === 2) {
        const d = wholeArg(a[1] as Decimal, -20, 20);
        if (isValueError(d)) return d;
        digits = d;
      }
      if (!isMoney) return round(x as Decimal, digits, mode);
      const m = x as Money;
      const own = rt.ctx.currencyDigits(m.currency);
      // Money: the currency's digits are the default and the most.
      return roundMoney(m, a.length === 2 ? minInt(digits, own) : own, mode);
    },
  };
}

defineFunction(roundFunction('ROUND', 'half'));
defineFunction(roundFunction('ROUNDUP', 'up'));
defineFunction(roundFunction('ROUNDDOWN', 'down'));

// ---- ABS, SIGN -----------------------------------------------------------------------------

function oneAmount(result: 'same' | 'number') {
  return (args: FType[]): TypeResult => {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    if (!isAmount(args[0])) return mismatch(0);
    return result === 'same' ? (args[0] as FType) : 'number';
  };
}

defineFunction({
  name: 'ABS',
  params: ['value'],
  returns: 'the type of value',
  minArgs: 1,
  maxArgs: 1,
  typeOf: oneAmount('same'),
  run(args, rt) {
    const x = (args as Value[])[0] ?? null;
    if (x === null) return null;
    return rt.argTypes[0] === 'money' ? absMoney(x as Money) : abs(x as Decimal);
  },
});

defineFunction({
  name: 'SIGN',
  params: ['value'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: oneAmount('number'),
  run(args, rt) {
    const x = (args as Value[])[0] ?? null;
    if (x === null) return null;
    const d = rt.argTypes[0] === 'money' ? (x as Money).amount : (x as Decimal);
    return decFromInt(cmp(d, ZERO));
  },
});

// ---- MIN, MAX ------------------------------------------------------------------------------

function extreme(name: 'MIN' | 'MAX'): FunctionDef {
  const better = name === 'MIN' ? (c: number) => c < 0 : (c: number) => c > 0;
  return {
    name,
    params: ['value1', 'value2'],
    returns: 'the type of the values',
    money: 'keeps',
    minArgs: 1,
    maxArgs: VARIADIC,
    typeOf(args) {
      if (!countOk(args.length, 1, VARIADIC)) return WRONG_ARGUMENTS;
      if (!isAmount(args[0])) return mismatch(0);
      const bad = firstNot(args, args[0] as FType, 1);
      return bad === undefined ? (args[0] as FType) : mismatch(bad);
    },
    run(args, rt) {
      const isMoney = rt.argTypes[0] === 'money';
      let best: Value = null;
      for (const v of args as Value[]) {
        if (v === null) continue;
        if (best === null) {
          best = v;
          continue;
        }
        if (isMoney) {
          const a = v as Money;
          const b = best as Money;
          if (a.currency !== b.currency) return { error: 'currency_mix' };
          if (better(cmp(a.amount, b.amount))) best = v;
        } else if (better(cmp(v as Decimal, best as Decimal))) {
          best = v;
        }
      }
      return best;
    },
  };
}

defineFunction(extreme('MIN'));
defineFunction(extreme('MAX'));

// ---- FLOOR, CEILING, MOD, POWER ------------------------------------------------------------

function numbers(min: number, max: number) {
  return (args: FType[]): TypeResult => {
    if (!countOk(args.length, min, max)) return WRONG_ARGUMENTS;
    const bad = firstNot(args, 'number');
    return bad === undefined ? 'number' : mismatch(bad);
  };
}

/** The multiple of `step` (above 0) next to `x`: at most `x` (`down`) or at least `x` (`up`). */
function toMultiple(x: Decimal, step: Decimal, dir: 'down' | 'up'): Decimal | ValueError {
  if (cmp(step, ZERO) <= 0) return BAD_NUMBER;
  let q = truncQuotient(x, step);
  const rest = sub(x, mul(q, step));
  if (dir === 'down' && cmp(rest, ZERO) < 0) q = sub(q, ONE);
  if (dir === 'up' && cmp(rest, ZERO) > 0) q = add(q, ONE);
  const r = mul(q, step);
  return isZero(r) ? ZERO : r;
}

function multipleFunction(name: string, dir: 'down' | 'up'): FunctionDef {
  return {
    name,
    params: ['value', 'step'],
    returns: 'number',
    minArgs: 1,
    maxArgs: 2,
    typeOf: numbers(1, 2),
    run(args) {
      const a = args as Value[];
      if (a.includes(null)) return null;
      const step = a.length === 2 ? (a[1] as Decimal) : ONE;
      return toMultiple(a[0] as Decimal, step, dir);
    },
  };
}

defineFunction(multipleFunction('FLOOR', 'down'));
defineFunction(multipleFunction('CEILING', 'up'));

defineFunction({
  name: 'MOD',
  params: ['dividend', 'divisor'],
  returns: 'number',
  minArgs: 2,
  maxArgs: 2,
  typeOf: numbers(2, 2),
  run(args) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    const x = a[0] as Decimal;
    const y = a[1] as Decimal;
    if (isZero(y)) return { error: 'div_zero' };
    // a - b * FLOOR(a / b) on the exact quotient: the remainder takes the sign of b.
    let r = sub(x, mul(y, truncQuotient(x, y)));
    if (!isZero(r) && cmp(r, ZERO) !== cmp(y, ZERO)) r = add(r, y);
    return isZero(r) ? ZERO : r;
  },
});

defineFunction({
  name: 'POWER',
  params: ['base', 'exponent'],
  returns: 'number',
  minArgs: 2,
  maxArgs: 2,
  typeOf: numbers(2, 2),
  run(args) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    const n = wholeArg(a[1] as Decimal, 0, 100);
    if (isValueError(n)) return n;
    return pow(a[0] as Decimal, n);
  },
});
