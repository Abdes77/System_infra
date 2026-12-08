// Type rules of the checker (docs/FORMULAS.md, "Types", "BLANK", "Operators"; design 4.3,
// "Types"). Plain data and small functions: no parser library.
import type { BinOp, FType, UnOp } from '../types.ts';

/** Structural equality of two formula types. */
export function typeEq(a: FType, b: FType): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if ('record' in a) return 'record' in b && a.record === b.record;
  if ('choice' in a) return 'choice' in b && a.choice === b.choice;
  return 'list' in b && typeEq(a.list, b.list);
}

export const isList = (t: FType): t is { list: FType } => typeof t === 'object' && 'list' in t;
export const isChoice = (t: FType): t is { choice: string } =>
  typeof t === 'object' && 'choice' in t;
export const isRecord = (t: FType): t is { record: string } =>
  typeof t === 'object' && 'record' in t;

/** A short readable form of a type, for messages and tests. */
export function typeText(t: FType): string {
  if (typeof t === 'string') return t;
  if ('record' in t) return `record(${t.record})`;
  if ('choice' in t) return `choice(${t.choice})`;
  return `list(${typeText(t.list)})`;
}

type Scalar = 'text' | 'number' | 'money' | 'boolean' | 'date' | 'dateTime' | 'duration' | 'user';
type Rule = readonly [Scalar, Scalar, Scalar];

/** The arithmetic table of docs/FORMULAS.md, in its order. */
const ARITHMETIC: Readonly<Record<'+' | '-' | '*' | '/', readonly Rule[]>> = {
  '+': [
    ['number', 'number', 'number'],
    ['money', 'money', 'money'],
    ['date', 'duration', 'date'],
    ['dateTime', 'duration', 'dateTime'],
    ['duration', 'duration', 'duration'],
  ],
  '-': [
    ['number', 'number', 'number'],
    ['money', 'money', 'money'],
    ['date', 'date', 'duration'],
    ['dateTime', 'dateTime', 'duration'],
    ['date', 'duration', 'date'],
    ['dateTime', 'duration', 'dateTime'],
    ['duration', 'duration', 'duration'],
  ],
  '*': [
    ['number', 'number', 'number'],
    ['money', 'number', 'money'],
    ['number', 'money', 'money'],
    ['duration', 'number', 'duration'],
    ['number', 'duration', 'duration'],
  ],
  '/': [
    ['number', 'number', 'number'],
    ['money', 'number', 'money'],
    ['money', 'money', 'number'],
    ['duration', 'number', 'duration'],
  ],
};

/** Types `=` and `<>` take, in the order the rules are listed (records and choices follow). */
const EQUALITY: readonly Scalar[] = [
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
  'duration',
  'user',
];
/** Types with an order (`<`, `<=`, `>`, `>=`). */
const ORDERED: readonly Scalar[] = ['text', 'number', 'money', 'date', 'dateTime', 'duration'];

const isScalar = (t: FType, list: readonly Scalar[]): boolean =>
  typeof t === 'string' && (list as readonly string[]).includes(t);

/** The rules of a binary operator as pairs over concrete operand types. */
type OpRules = {
  /** The result for two operand types, or undefined when no rule takes them. */
  result(l: FType, r: FType): FType | undefined;
  /** Whether some rule has this type in first place. */
  first(t: FType): boolean;
  /** The first rule (in table order) with `t` on the given side: the type the other side takes. */
  partner(t: FType, side: 'l' | 'r'): FType | undefined;
  /** The operand types of the operator's first rule. */
  firstRule: FType;
};

function tableRules(rules: readonly Rule[]): OpRules {
  return {
    result: (l, r) => rules.find(([a, b]) => a === l && b === r)?.[2],
    first: (t) => rules.some(([a]) => a === t),
    partner: (t, side) => {
      const hit = rules.find((rule) => rule[side === 'l' ? 0 : 1] === t);
      return hit === undefined ? undefined : hit[side === 'l' ? 1 : 0];
    },
    firstRule: (rules[0] as Rule)[0],
  };
}

function sameTypeRules(takes: (t: FType) => boolean, result: FType, firstRule: FType): OpRules {
  return {
    result: (l, r) => (takes(l) && typeEq(l, r) ? result : undefined),
    first: takes,
    partner: (t) => (takes(t) ? t : undefined),
    firstRule,
  };
}

const equality = sameTypeRules(
  (t) => isScalar(t, EQUALITY) || isRecord(t) || isChoice(t),
  'boolean',
  'text',
);
const ordering = sameTypeRules((t) => isScalar(t, ORDERED), 'boolean', 'text');
const logic = sameTypeRules((t) => t === 'boolean', 'boolean', 'boolean');
/** `&` takes any two values, lists included, and gives text. */
const join: OpRules = {
  result: () => 'text',
  first: () => true,
  partner: (t) => t,
  firstRule: 'text',
};

const BIN_RULES: Readonly<Record<BinOp, OpRules>> = {
  or: logic,
  and: logic,
  '=': equality,
  '<>': equality,
  '<': ordering,
  '<=': ordering,
  '>': ordering,
  '>=': ordering,
  '&': join,
  '+': tableRules(ARITHMETIC['+']),
  '-': tableRules(ARITHMETIC['-']),
  '*': tableRules(ARITHMETIC['*']),
  '/': tableRules(ARITHMETIC['/']),
};

/**
 * Types a binary operator. `null` stands for a `BLANK` operand, which takes the type its place
 * demands (docs/FORMULAS.md, "BLANK"). Returns the result, or the operand the issue covers.
 */
export function binaryType(
  op: BinOp,
  l: FType | null,
  r: FType | null,
): { ok: true; type: FType } | { ok: false; at: 'l' | 'r' } {
  // An own member only: an operator of an edited tree never reaches the prototype.
  if (!Object.hasOwn(BIN_RULES, op)) throw new Error(`checkFormula: no binary operator ${op}`);
  const rules = BIN_RULES[op];
  let lt = l;
  let rt = r;
  if (lt === null && rt === null) {
    lt = rules.firstRule;
    rt = rules.partner(lt, 'l') as FType;
  } else if (lt === null) {
    const right = rt as FType;
    lt = rules.result(right, right) !== undefined ? right : (rules.partner(right, 'r') ?? null);
    if (lt === null) return { ok: false, at: 'r' };
  } else if (rt === null) {
    if (!rules.first(lt)) return { ok: false, at: 'l' };
    rt = rules.result(lt, lt) !== undefined ? lt : (rules.partner(lt, 'l') as FType);
  }
  if (!rules.first(lt)) return { ok: false, at: 'l' };
  const result = rules.result(lt, rt as FType);
  return result === undefined ? { ok: false, at: 'r' } : { ok: true, type: result };
}

/** Types a unary operator; `null` is a `BLANK` operand (the first rule: number, boolean). */
export function unaryType(op: UnOp, a: FType | null): FType | undefined {
  if (op === 'not') return a === null || a === 'boolean' ? 'boolean' : undefined;
  if (a === null) return 'number';
  return a === 'number' || a === 'money' || a === 'duration' ? a : undefined;
}

/** Types a `BLANK` argument may take when a function's rule is tried, after the expected type
 * and before the types of the call's other arguments ("Alone, with nothing to go by: text"). */
export const BLANK_CANDIDATES: readonly FType[] = [
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
  'duration',
  'user',
];

/** The rollup functions and their typing table (docs/FORMULAS.md, "Rollups"); not the registry. */
export const ROLLUP_FUNCTIONS = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'] as const;
export type RollupFn = (typeof ROLLUP_FUNCTIONS)[number];

export const isRollupFn = (fn: string): fn is RollupFn =>
  (ROLLUP_FUNCTIONS as readonly string[]).includes(fn);

/** The type of a rollup over values of type `measured`, or undefined (`type_mismatch`). */
export function rollupType(fn: RollupFn, measured: FType): FType | undefined {
  if (fn === 'COUNT') return 'number';
  if (fn === 'SUM' || fn === 'AVG') {
    return measured === 'number' || measured === 'money' ? measured : undefined;
  }
  return measured === 'number' ||
    measured === 'money' ||
    measured === 'date' ||
    measured === 'dateTime'
    ? measured
    : undefined;
}
