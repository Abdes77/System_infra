// @erp/records/expr: the expression format and its evaluation in the browser
// (docs/contracts/records.md §4). Safe for the browser.
import type { Expr, ExprRecord, Scope } from '../contract.ts';
import { notBuilt } from '../pending.ts';

export type {
  CompareOp,
  Expr,
  ExprErrorReason,
  ExprNode,
  ExprRecord,
  FieldRef,
  ListOp,
  Literal,
  Operand,
  Scope,
  ScopeValue,
  VarName,
} from '../contract.ts';
export { EXPR_MAX_DEPTH, EXPR_MAX_NODES, EXPR_VERSION, ExprError } from '../contract.ts';

/** records.md §4.1, §4.8: checks the shape and the version of a stored expression. Built by S016. */
export function parseExpr(_input: unknown): Expr {
  throw notBuilt('parseExpr', 'S016');
}

/** records.md §4.7: the value of an expression on one record, or on none. Built by S016. */
export function evaluate(_expr: Expr, _record: ExprRecord | null, _scope: Scope): boolean {
  throw notBuilt('evaluate', 'S016');
}
