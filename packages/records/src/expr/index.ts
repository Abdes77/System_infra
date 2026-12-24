// @erp/records/expr: the expression format and its evaluation in the browser
// (docs/contracts/records.md §4). Safe for the browser.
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
export { evaluate, evaluator } from './evaluate.ts';
export { parseExpr } from './schema.ts';

// T21AS06b: added for the offline answers (packages/runtime/src/offline/local.ts).
import { fieldValue, order } from './evaluate.ts';

export { fieldValue, order };
