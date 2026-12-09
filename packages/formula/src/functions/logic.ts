// Logic functions (docs/FORMULAS.md "Logic functions", "Empty values", "Errors"; design 4.3):
// `IF`, `IFS`, `SWITCH`, `AND`, `OR`, `NOT`, `ISBLANK`, `IFBLANK`, `IN`. The small type and value
// helpers at the top are shared with the other function modules of this folder; they never import
// the checker, so the evaluation entry stays free of it.
import {
  type Decimal,
  FORMULA_LIMITS,
  type FType,
  type FunctionDef,
  type FValue,
} from '../types.ts';
import { cmp } from '../values/decimal.ts';
import { cmpDuration, type Duration } from '../values/duration.ts';
import { eqMoney, type Money } from '../values/money.ts';
import { defineFunction } from './registry.ts';

export type Value = FValue | null;
export type Thunk = () => Value;
export type TypeResult = ReturnType<FunctionDef['typeOf']>;

/** The largest argument count of a function with a variable count: a call cannot have more
 * arguments than a formula has nodes. */
export const VARIADIC = FORMULA_LIMITS.nodesMax;

export const WRONG_ARGUMENTS = { code: 'wrong_arguments' } as const;

/** `type_mismatch` at argument `arg`. */
export function mismatch(arg: number): { code: 'type_mismatch'; arg: number } {
  return { code: 'type_mismatch', arg };
}

/** Structural equality of two formula types. */
export function sameType(a: FType, b: FType): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if ('record' in a) return 'record' in b && a.record === b.record;
  if ('choice' in a) return 'choice' in b && a.choice === b.choice;
  return 'list' in b && sameType(a.list, b.list);
}

export const isListType = (t: FType): t is { list: FType } => typeof t === 'object' && 'list' in t;
export const isChoiceType = (t: FType): t is { choice: string } =>
  typeof t === 'object' && 'choice' in t;

/** `n` is a valid argument count of `def`'s range. */
export function countOk(n: number, min: number, max: number): boolean {
  return n >= min && n <= max;
}

/** The first argument whose type is not `want`, or undefined. */
export function firstNot(args: FType[], want: FType, from = 0): number | undefined {
  for (let i = from; i < args.length; i++) {
    if (!sameType(args[i] as FType, want)) return i;
  }
  return undefined;
}

/** Types `=` takes on both sides: everything but a list. */
const comparable = (t: FType): boolean => !isListType(t);

/** `=` of two values of one type (docs/FORMULAS.md "Comparison"): an empty side is never equal;
 * numbers, amounts and durations by value; money in two currencies is never equal. */
export function sameValue(a: Value, b: Value): boolean {
  if (a === null || b === null) return false;
  if (typeof a === 'string' || typeof a === 'boolean') return a === b;
  if (typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  if (Object.hasOwn(a, 'currency')) {
    return Object.hasOwn(b, 'currency') && eqMoney(a as Money, b as Money);
  }
  if (Object.hasOwn(a, 'ms')) {
    return Object.hasOwn(b, 'ms') && cmpDuration(a as Duration, b as Duration) === 0;
  }
  if (Object.hasOwn(b, 'currency') || Object.hasOwn(b, 'ms')) return false;
  return cmp(a as Decimal, b as Decimal) === 0;
}

// ---- IF, IFS, SWITCH ---------------------------------------------------------------------

defineFunction({
  name: 'IF',
  params: ['condition', 'then', 'else'],
  returns: 'the type of then',
  lazy: true,
  money: 'keeps',
  minArgs: 2,
  maxArgs: 3,
  typeOf(args) {
    if (!countOk(args.length, 2, 3)) return WRONG_ARGUMENTS;
    if (args[0] !== 'boolean') return mismatch(0);
    const then = args[1] as FType;
    if (args.length === 3 && !sameType(args[2] as FType, then)) return mismatch(2);
    return then;
  },
  run(args) {
    const a = args as Thunk[];
    if ((a[0] as Thunk)() === true) return (a[1] as Thunk)();
    return a.length > 2 ? (a[2] as Thunk)() : null;
  },
});

defineFunction({
  name: 'IFS',
  params: ['condition1', 'value1', 'condition2', 'value2', 'default'],
  returns: 'the type of the values',
  lazy: true,
  minArgs: 2,
  maxArgs: VARIADIC,
  typeOf(args) {
    if (!countOk(args.length, 2, VARIADIC)) return WRONG_ARGUMENTS;
    const result = args[1] as FType;
    for (let i = 0; i < args.length; i++) {
      const isCondition = i % 2 === 0 && i + 1 < args.length;
      if (isCondition ? args[i] !== 'boolean' : !sameType(args[i] as FType, result)) {
        return mismatch(i);
      }
    }
    return result;
  },
  run(args) {
    const a = args as Thunk[];
    const pairs = a.length - (a.length % 2);
    for (let i = 0; i < pairs; i += 2) {
      if ((a[i] as Thunk)() === true) return (a[i + 1] as Thunk)();
    }
    return a.length % 2 === 1 ? (a[a.length - 1] as Thunk)() : null;
  },
});

defineFunction({
  name: 'SWITCH',
  params: ['value', 'case1', 'result1', 'case2', 'result2', 'default'],
  returns: 'the type of the results',
  lazy: true,
  options: 'switch',
  minArgs: 3,
  maxArgs: VARIADIC,
  typeOf(args) {
    if (!countOk(args.length, 3, VARIADIC)) return WRONG_ARGUMENTS;
    const value = args[0] as FType;
    if (!comparable(value)) return mismatch(0);
    const result = args[2] as FType;
    for (let i = 1; i < args.length; i++) {
      const isCase = i % 2 === 1 && i + 1 < args.length;
      if (!sameType(args[i] as FType, isCase ? value : result)) return mismatch(i);
    }
    return result;
  },
  run(args) {
    const a = args as Thunk[];
    const n = a.length;
    const value = (a[0] as Thunk)();
    // An empty value matches no case, so no case is needed.
    if (value !== null) {
      for (let i = 1; i + 1 < n; i += 2) {
        if (sameValue(value, (a[i] as Thunk)())) return (a[i + 1] as Thunk)();
      }
    }
    return n % 2 === 0 ? (a[n - 1] as Thunk)() : null;
  },
});

// ---- AND, OR, NOT ------------------------------------------------------------------------

function booleans(args: FType[]): TypeResult {
  if (!countOk(args.length, 1, VARIADIC)) return WRONG_ARGUMENTS;
  const bad = firstNot(args, 'boolean');
  return bad === undefined ? 'boolean' : mismatch(bad);
}

defineFunction({
  name: 'AND',
  params: ['condition1', 'condition2'],
  returns: 'boolean',
  lazy: true,
  minArgs: 1,
  maxArgs: VARIADIC,
  typeOf: booleans,
  run(args) {
    for (const t of args as Thunk[]) if (t() !== true) return false;
    return true;
  },
});

defineFunction({
  name: 'OR',
  params: ['condition1', 'condition2'],
  returns: 'boolean',
  lazy: true,
  minArgs: 1,
  maxArgs: VARIADIC,
  typeOf: booleans,
  run(args) {
    for (const t of args as Thunk[]) if (t() === true) return true;
    return false;
  },
});

defineFunction({
  name: 'NOT',
  params: ['condition'],
  returns: 'boolean',
  minArgs: 1,
  maxArgs: 1,
  typeOf(args) {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    return args[0] === 'boolean' ? 'boolean' : mismatch(0);
  },
  run(args) {
    return (args as Value[])[0] !== true;
  },
});

// ---- ISBLANK, IFBLANK, IN ----------------------------------------------------------------

defineFunction({
  name: 'ISBLANK',
  params: ['value'],
  returns: 'boolean',
  minArgs: 1,
  maxArgs: 1,
  typeOf(args) {
    return countOk(args.length, 1, 1) ? 'boolean' : WRONG_ARGUMENTS;
  },
  run(args) {
    // The interpreter hands the empty text and the empty list over as empty.
    return (args as Value[])[0] === null;
  },
});

defineFunction({
  name: 'IFBLANK',
  params: ['value', 'fallback'],
  returns: 'the type of value',
  lazy: true,
  money: 'keeps',
  minArgs: 2,
  maxArgs: 2,
  typeOf(args) {
    if (!countOk(args.length, 2, 2)) return WRONG_ARGUMENTS;
    const first = args[0] as FType;
    return sameType(args[1] as FType, first) ? first : mismatch(1);
  },
  run(args) {
    const a = args as Thunk[];
    const v = (a[0] as Thunk)();
    return v === null ? (a[1] as Thunk)() : v;
  },
});

defineFunction({
  name: 'IN',
  params: ['value', 'candidate1', 'candidate2'],
  returns: 'boolean',
  options: 'in',
  minArgs: 2,
  maxArgs: VARIADIC,
  typeOf(args) {
    if (!countOk(args.length, 2, VARIADIC)) return WRONG_ARGUMENTS;
    const first = args[0] as FType;
    let base: FType;
    if (isListType(first)) {
      if (!isChoiceType(first.list)) return mismatch(0);
      base = first.list;
    } else {
      base = first;
    }
    const bad = firstNot(args, base, 1);
    return bad === undefined ? 'boolean' : mismatch(bad);
  },
  run(args, rt) {
    const [x, ...candidates] = args as Value[];
    if (x === undefined || x === null) return false;
    const values = Array.isArray(x) ? x : [x];
    for (const v of values) {
      if (Array.isArray(x)) rt.step();
      if (candidates.some((c) => sameValue(v, c))) return true;
    }
    return false;
  },
});
