// The ordinary forms of the rollup names (docs/FORMULAS.md "Rollups", "Money"; design 4.3):
// `SUM` and `AVG` on one or more number or money arguments, and `COUNT`, which exists only as a
// rollup. `MIN` and `MAX` are defined in `number.ts`. A rollup (`SUM(task.hours)`) never reaches
// these definitions: the checker types it from its fixed table and the interpreter reads its
// value from `ctx.rollup`; nothing here loads anything.
import type { Decimal, FType } from '../types.ts';
import { decFromInt } from '../values/convert.ts';
import { add, div, isValueError, type ValueError, ZERO } from '../values/decimal.ts';
import { addMoney, divMoney, type Money } from '../values/money.ts';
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

const isAmount = (t: FType | undefined): boolean => t === 'number' || t === 'money';

/** Number or money arguments, all of the first one's type. */
function amounts(args: FType[]): TypeResult {
  if (!countOk(args.length, 1, VARIADIC)) return WRONG_ARGUMENTS;
  if (!isAmount(args[0])) return mismatch(0);
  const bad = firstNot(args, args[0] as FType, 1);
  return bad === undefined ? (args[0] as FType) : mismatch(bad);
}

/** The sum and count of the values left after skipping empties; money in one currency, else
 * `currency_mix` (`addMoney`). The sum is `null` when no value is left. */
function total(
  values: Value[],
  isMoney: boolean,
): { sum: Decimal | Money | null; count: number } | ValueError {
  let sum: Decimal | Money | null = null;
  let count = 0;
  for (const v of values) {
    if (v === null) continue;
    count++;
    if (sum === null) {
      sum = isMoney ? { ...(v as Money) } : add(ZERO, v as Decimal);
    } else if (isMoney) {
      const next = addMoney(sum as Money, v as Money);
      if (isValueError(next)) return next;
      sum = next;
    } else {
      sum = add(sum as Decimal, v as Decimal);
    }
  }
  return { sum, count };
}

defineFunction({
  name: 'SUM',
  params: ['value1', 'value2'],
  returns: 'the type of the values',
  money: 'keeps',
  minArgs: 1,
  maxArgs: VARIADIC,
  typeOf: amounts,
  run(args, rt) {
    const isMoney = rt.argTypes[0] === 'money';
    const t = total(args as Value[], isMoney);
    if ('error' in t) return t;
    // None left: 0 for numbers, empty for money.
    if (t.sum === null) return isMoney ? null : ZERO;
    return t.sum;
  },
});

defineFunction({
  name: 'AVG',
  params: ['value1', 'value2'],
  returns: 'the type of the values',
  minArgs: 1,
  maxArgs: VARIADIC,
  typeOf: amounts,
  run(args, rt) {
    const isMoney = rt.argTypes[0] === 'money';
    const t = total(args as Value[], isMoney);
    if ('error' in t) return t;
    if (t.sum === null) return null;
    const n = decFromInt(t.count);
    // 20 places; money is not rounded to its currency's digits.
    return isMoney ? divMoney(t.sum as Money, n) : div(t.sum as Decimal, n);
  },
});

defineFunction({
  name: 'COUNT',
  params: ['relation'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  // `COUNT` exists only as a rollup, which the checker types from its own table before it looks
  // a function up: every ordinary call is `type_mismatch` at its argument.
  typeOf(args) {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    return mismatch(0);
  },
  run() {
    throw new TypeError('formula plan: COUNT is a rollup only and has no ordinary call');
  },
});
