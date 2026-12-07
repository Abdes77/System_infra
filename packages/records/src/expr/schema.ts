// The Zod schema of the stored expression format and parseExpr (docs/contracts/records.md §4.1,
// §4.2, §4.6, §4.8). Browser-safe.
import { z } from 'zod';
import {
  EXPR_MAX_DEPTH,
  EXPR_MAX_NODES,
  EXPR_VERSION,
  type Expr,
  ExprError,
  type ExprNode,
  type VarName,
} from '../contract.ts';

const VAR_NAME = /^(user\.id|now|today|(page|vars)\.[A-Za-z][A-Za-z0-9_]{0,63})$/;

const money = z.strictObject({
  amount: z.number().refine(Number.isSafeInteger),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const literal = z.union([z.string(), z.number(), z.boolean(), money]);
const operand = z.union([
  z.strictObject({ field: z.string() }),
  z.strictObject({ value: literal }),
  z.strictObject({
    var: z.custom<VarName>((x) => typeof x === 'string' && VAR_NAME.test(x)),
  }),
]);

const node: z.ZodType<ExprNode> = z.lazy(() =>
  z.union([
    z.strictObject({ op: z.enum(['and', 'or']), args: z.array(node).max(100) }),
    z.strictObject({ op: z.literal('not'), arg: node }),
    z.strictObject({
      op: z.enum(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith']),
      left: operand,
      right: operand,
    }),
    z.strictObject({
      op: z.enum(['in', 'hasAny', 'hasAll']),
      left: operand,
      right: z.array(operand).min(1).max(200),
    }),
    z.strictObject({ op: z.literal('empty'), arg: operand }),
  ]),
);

const documentV1 = z.strictObject({ v: z.literal(1), root: node });

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Walks only the and, or and not nodes, so that a huge document is refused before Zod sees it. */
function checkComplexity(root: unknown): void {
  let count = 0;
  const walk = (n: unknown, depth: number): void => {
    if (depth > EXPR_MAX_DEPTH) throw new ExprError('too_complex', 'expression is too deep');
    if (++count > EXPR_MAX_NODES) throw new ExprError('too_complex', 'expression is too large');
    if (!isObject(n)) return;
    if ((n.op === 'and' || n.op === 'or') && Array.isArray(n.args)) {
      for (const child of n.args) walk(child, depth + 1);
    } else if (n.op === 'not') walk(n.arg, depth + 1);
  };
  walk(root, 1);
}

/** One entry per known version: checks a document of that version and returns the newest form. */
const VERSIONS: Record<number, (input: Record<string, unknown>) => Expr> = {
  [EXPR_VERSION]: (input) => {
    checkComplexity(input.root);
    const parsed = documentV1.safeParse(input);
    if (!parsed.success) throw new ExprError('invalid_shape', parsed.error.message);
    return parsed.data;
  },
};

/** records.md §4.1, §4.8: checks the shape, the version and the size of a stored expression. */
export function parseExpr(input: unknown): Expr {
  if (!isObject(input)) throw new ExprError('invalid_shape', 'an expression is an object');
  const { v } = input;
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    throw new ExprError('invalid_shape', 'v must be an integer');
  }
  const parse = Object.hasOwn(VERSIONS, v) ? VERSIONS[v] : undefined;
  if (!parse) throw new ExprError('unsupported_version', `version ${v} is not known`);
  return parse(input);
}
