// The checker's rules beyond types (docs/FORMULAS.md, "Check options", "Money rounding",
// "Issue order"): the one issue a check reports, the `allow` members, `expect` and the money
// rounding rule of design 2.26.
import type { CheckOptions, FormulaIssue, FormulaIssueCode, FType, Node } from '../types.ts';
import { typeEq } from './types.ts';

/** The first issue of the walk. Thrown inside the checker and caught by `checkFormula` only. */
export class CheckFail extends Error {
  readonly issue: FormulaIssue;
  constructor(issue: FormulaIssue) {
    super(issue.code);
    this.issue = issue;
  }
}

/** The `[from, to]` of a node; a node without `at` (one the checker made) covers nothing. */
export function spanOf(node: Node): [number, number] {
  return node.at === undefined ? [0, 0] : [node.at[0], node.at[1]];
}

/** Ends the check with one issue covering `span`. */
export function fail(code: FormulaIssueCode, span: [number, number], name?: string): never {
  const issue: FormulaIssue = { code, from: span[0], to: span[1] };
  if (name !== undefined) issue.name = name;
  throw new CheckFail(issue);
}

export type Allow = { volatile: boolean; cross: boolean; rollup: boolean };

/** `allow` with every member defaulting to true. */
export function allowOf(opts: CheckOptions | undefined): Allow {
  const a = opts?.allow;
  return {
    volatile: a?.volatile !== false,
    cross: a?.cross !== false,
    rollup: a?.rollup !== false,
  };
}

/** A volatile function under `allow.volatile: false`: `not_allowed_here` covering the call. */
export function checkVolatile(allow: Allow, call: Node): void {
  if (!allow.volatile) fail('not_allowed_here', spanOf(call));
}

/** A `via` path or a record variable under `allow.cross: false`: `not_allowed_here`. */
export function checkCross(allow: Allow, name: Node): void {
  if (!allow.cross) fail('not_allowed_here', spanOf(name));
}

/** A rollup needs `allow.rollup` and `allow.cross`. */
export function checkRollup(allow: Allow, call: Node): void {
  if (!allow.rollup || !allow.cross) fail('not_allowed_here', spanOf(call));
}

/** `expect`: the result type must equal it (`BLANK` alone meets any type). */
export function checkExpect(
  expect: FType | undefined,
  type: FType,
  wholeText: [number, number],
): void {
  if (expect !== undefined && !typeEq(expect, type)) fail('result_type', wholeText);
}

/**
 * The money rounding rule (design 2.26): for a node of money type, the first node of a
 * depth-first walk through the joins (`+`, `-`, unary `-`, the money arguments of a
 * `money: 'keeps'` function) that is not a rounded part, or undefined when the money value is
 * rounded by construction. `parts` are the already-known answers for the node's operands.
 */
export type MoneyShape =
  /** A rounded part: a money field (own, `via`, record variable), `BLANK`, a `rounds` call, a
   * `SUM`/`MIN`/`MAX` money rollup. */
  | { k: 'rounded' }
  /** A join: rounded when every money part is. */
  | { k: 'join'; parts: (Node | undefined)[] }
  /** Anything else of money type. */
  | { k: 'other' };

export function unroundedOf(node: Node, shape: MoneyShape): Node | undefined {
  if (shape.k === 'rounded') return undefined;
  if (shape.k === 'other') return node;
  return shape.parts.find((p) => p !== undefined);
}

/** `money_needs_round` under `moneyRound` for a money result built with an unrounded part. */
export function checkMoneyRound(
  moneyRound: boolean,
  type: FType,
  unrounded: Node | undefined,
): void {
  if (moneyRound && type === 'money' && unrounded !== undefined) {
    fail('money_needs_round', spanOf(unrounded));
  }
}
