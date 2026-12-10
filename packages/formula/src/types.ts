// Shared types and constants of the formula language (docs/design/part-07.md section 4.3).
// Types and constants only: the browser's evaluation entry imports this file.
import type { Big } from 'big.js';

/** The decimal library's instance type (`big.js`, design 2.15). */
export type Decimal = Big;

/** Limits counted the same way in browser and server (design 2.17). */
export const FORMULA_LIMITS = {
  textMax: 4000,
  nodesMax: 500,
  depthMax: 32,
  relationDepthMax: 2,
  stepsMax: 10000,
  listMax: 200,
  textResultMax: 10000,
  deadlineServerMs: 50,
  deadlineBrowserMs: 20,
  checkEvery: 256,
} as const;

/** Issue codes of the check time, in the order of design 4.3. */
export const FORMULA_ISSUE_CODES = [
  'syntax',
  'too_long',
  'too_complex',
  'too_deep',
  'unknown_name',
  'unknown_function',
  'unknown_option',
  'ambiguous_option',
  'wrong_arguments',
  'type_mismatch',
  'result_type',
  'relation_too_deep',
  'not_allowed_here',
  'money_needs_round',
  'where_not_filterable',
] as const;
export type FormulaIssueCode = (typeof FORMULA_ISSUE_CODES)[number];

/** Error codes of evaluation. */
export const FORMULA_ERROR_CODES = [
  'div_zero',
  'currency_mix',
  'bad_date',
  'bad_number',
  'overflow',
  'limit_steps',
  'limit_time',
  'limit_size',
] as const;
export type FormulaErrorCode = (typeof FORMULA_ERROR_CODES)[number];

/** Binary operators of a tree, weakest first (`or`, `and`, comparison, `&`, sum, product). */
export const FORMULA_BIN_OPS = [
  'or',
  'and',
  '=',
  '<>',
  '<',
  '<=',
  '>',
  '>=',
  '&',
  '+',
  '-',
  '*',
  '/',
] as const;
export type BinOp = (typeof FORMULA_BIN_OPS)[number];

/** Unary operators of a tree. */
export const FORMULA_UN_OPS = ['-', 'not'] as const;
export type UnOp = (typeof FORMULA_UN_OPS)[number];

/** Character offsets of a node in the formula text; `to` is exclusive. */
export type NodeAt = [from: number, to: number];

/** A tree is JSON. Every node may carry `at`, set by the parser and kept on plan nodes. */
export type Node = { at?: NodeAt } & (
  | { k: 'num'; v: string }
  | { k: 'text'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'blank' }
  /** `via`: the reference field ids walked first, at most two. */
  | { k: 'field'; id: string; via?: string[] }
  /** A record variable (`old`, `user`); `fieldId` names a field of it (`old.stage`). */
  | { k: 'var'; name: string; fieldId?: string }
  | { k: 'option'; fieldId: string; id: string }
  | { k: 'un'; op: UnOp; a: Node }
  | { k: 'bin'; op: BinOp; l: Node; r: Node }
  /** `where` is the parser output of `COUNT(task WHERE ...)`; the checker turns it into `rollup`.
   * On a plan the checker sets `argTypes` (one per argument, appended ones included) and `type`
   * (the result), which the interpreter passes to the function as `FnRuntime`. */
  | { k: 'call'; fn: string; args: Node[]; where?: Node; argTypes?: FType[]; type?: FType }
  | { k: 'rollup'; fn: string; typeId: string; fieldId: string; measure?: string; where?: Node }
  /** Unresolved name before checking: `customer.country` is `['customer', 'country']`. */
  | { k: 'name'; path: string[] }
);

export type FType =
  | 'text'
  | 'number'
  | 'money'
  | 'boolean'
  | 'date'
  | 'dateTime'
  | 'duration'
  | 'user'
  | { record: string }
  | { choice: string }
  | { list: FType };

/**
 * Text is a string; boolean a boolean; number a decimal; money `{ amount, currency }`; date
 * `YYYY-MM-DD`; date-time an ISO string in UTC; duration `{ ms }`; user, record and choice an id;
 * a list an array. Empty is `null` (outside this type).
 */
export type FValue =
  | string
  | boolean
  | Decimal
  | { amount: Decimal; currency: string }
  | { ms: Decimal }
  | FValue[];

/** What a plan needs from other records before it can be evaluated. */
export type Need =
  | { k: 'via'; path: string[]; fields: string[] }
  | {
      k: 'rollup';
      key: string;
      fn: string;
      typeId: string;
      fieldId: string;
      measure?: string;
      /** A version 1 condition (records.md section 4). */
      where?: unknown;
    };

export type Plan = {
  v: 1;
  ast: Node;
  type: FType;
  /** Field ids of the own record. */
  deps: string[];
  needs: Need[];
  volatile: boolean;
  cross: boolean;
  nodes: number;
  /** For the own fields read: the condition operators of the field (copied from `FieldInfo`). */
  filterOps?: Record<string, readonly string[]>;
};

export type FieldInfo = {
  id: string;
  type: FType;
  target?: TypeEnv;
  options?: { id: string; labels: string[] }[];
  computed?: 'save' | 'read' | 'job';
  /** Condition operators of records.md section 2.1 the field has, `empty` included; without it
   * the field is not filterable. */
  filterOps?: readonly string[];
  /** A field the language cannot use (`not_allowed_here`). */
  unusable?: true;
};

export type TypeEnv = {
  field(name: string): FieldInfo | undefined;
  reverse(name: string): { typeId: string; fieldId: string; env: TypeEnv } | undefined;
  variable(name: string): FType | { record: TypeEnv } | undefined;
};

export type EvalContext = {
  field(id: string): FValue | null;
  via?(path: string[], fieldId: string): FValue | null;
  rollup?(key: string): FValue | null;
  vars?: Record<string, FValue | null | ((fieldId: string) => FValue | null)>;
  now: Date;
  today: string;
  timeZone: string;
  userId: string | null;
  currencyDigits(code: string): number;
  deadlineMs?: number;
  /**
   * The time source of the deadline check, in milliseconds. Omitted in production: the meter
   * then reads `performance.now()`. Tests pass their own clock so the result does not depend on
   * how busy the machine is (the corpus runs pass a frozen clock).
   */
  clock?: () => number;
};

export type EvalResult = { value: FValue | null; error?: FormulaErrorCode };

export type FormulaIssue = { code: FormulaIssueCode; from: number; to: number; name?: string };

export type CheckOptions = {
  expect?: FType;
  allow?: { volatile?: boolean; cross?: boolean; rollup?: boolean };
  /** True applies the money rounding rule of design 2.26; default false. */
  moneyRound?: boolean;
  /** The length of the formula text, so that an issue covering the whole text (`result_type`)
   * starts at 0 and ends at the text's end; without it such an issue covers the root node. */
  textLength?: number;
};

/** What a function sees while it runs. */
export type FnRuntime = {
  ctx: EvalContext;
  argTypes: FType[];
  resultType: FType;
  /** Counts evaluation steps (one per list element a function walks). */
  step(n?: number): void;
};

export type FunctionDef = {
  /** `^[A-Z][A-Z0-9_]*$` */
  name: string;
  /** Display texts for the editor. */
  params: string[];
  returns: string;
  volatile?: boolean;
  /** Lazy functions get thunks instead of values. */
  lazy?: boolean;
  minArgs: number;
  maxArgs: number;
  /** `rounds` (`ROUND`, `ROUNDUP`, `ROUNDDOWN`) or `keeps` (`IF`, `IFBLANK`, `MIN`, `MAX`, `SUM`)
   * feed the money rounding rule (design 2.26). */
  money?: 'rounds' | 'keeps';
  /** `in`: arguments after the first are options of the first's choice field; `switch`: the case
   * arguments of `SWITCH`. */
  options?: 'in' | 'switch';
  /** Asks the checker for the option-label pairs of `LABEL`. */
  label?: true;
  typeOf(args: FType[]): FType | { code: 'wrong_arguments' | 'type_mismatch'; arg?: number };
  run(
    args: (FValue | null)[] | (() => FValue | null)[],
    rt: FnRuntime,
  ): FValue | null | { error: FormulaErrorCode };
};
