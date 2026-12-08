// Entry `@erp/formula/expr`: `toExpr` translates a boolean plan of the simple subset to a version
// 1 condition (docs/FORMULAS.md, "toExpr"; records.md section 4; design 2.14, 4.3), and
// `whereToExpr` gives a rollup's `Need.where` the same way. The condition means exactly what the
// formula means, empty values included (records.md 4.5, docs/FORMULAS.md "Empty values"):
//
// - comparisons with an empty operand are false and `<>` is `NOT (=)` in both;
// - `AND`, `OR`, `NOT` read empty as false, and every condition node is two-valued, so a bare
//   boolean field becomes `eq true` (empty is not true);
// - `ISBLANK`, `IN`, `CONTAINS`, `STARTSWITH` follow records.md 4.4 and 4.5 (an empty first
//   argument gives false, the empty part is contained in every value, case is ignored);
// - a number literal is kept only when its JSON number prints back to the same decimal and it
//   does not overflow (an overflowing literal is an evaluation error, never true).
//
// Everything else is `not_filterable` at the first node, in text order, that is outside the
// subset. The result is plain JSON; it never imports `@erp/records` (the condition schema).
import { lookupFunction } from './functions/registry.ts';
import type { FType, Node, Plan } from './types.ts';
import { fromJsNumber, toJsNumber } from './values/convert.ts';
import { checkRange, dec, isValueError, neg } from './values/decimal.ts';

/** The condition operators of the own fields, by field id (`Plan.filterOps`). */
export type FilterOps = Record<string, readonly string[]>;

type VarName = 'user.id' | 'now' | 'today';
type Operand = { field: string } | { value: string | number | boolean } | { var: VarName };
type CompareOp = 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte';
/** A node of a version 1 condition (records.md 4.1), the forms this translation produces. */
export type ExprNode =
  | { op: 'and' | 'or'; args: ExprNode[] }
  | { op: 'not'; arg: ExprNode }
  | { op: CompareOp | 'contains' | 'startsWith'; left: Operand; right: Operand }
  | { op: 'in'; left: Operand; right: Operand[] }
  | { op: 'empty'; arg: Operand };

export type ToExprResult =
  | { ok: true; expr: unknown }
  | { ok: false; code: 'not_filterable'; from: number; to: number };

export type WhereToExprResult =
  | { ok: true; expr: unknown }
  | { ok: false; code: 'where_not_filterable'; from: number; to: number };

/** The limits of records.md 4.1: depth 10, 200 nodes, 100 `and`/`or` args, 200 `in` entries. */
const LIMITS = { depth: 10, nodes: 200, args: 100, entries: 200 } as const;

/** `Need.where` leaves room for the loader's `and(in(reference, ids), where)`: one level and
 * two nodes. */
const WHERE_LIMITS = { depth: LIMITS.depth - 1, nodes: LIMITS.nodes - 2 } as const;

const COMPARE: ReadonlyMap<string, CompareOp> = new Map<string, CompareOp>([
  ['=', 'eq'],
  ['<>', 'ne'],
  ['<', 'lt'],
  ['<=', 'lte'],
  ['>', 'gt'],
  ['>=', 'gte'],
]);

/** The operator with its operands exchanged: `5 < x` is `x > 5`. */
const SWAP: Record<CompareOp, CompareOp> = {
  eq: 'eq',
  ne: 'ne',
  lt: 'gt',
  lte: 'gte',
  gt: 'lt',
  gte: 'lte',
};

/** The volatile functions that are condition variables, with their result type. */
const VARIABLES: ReadonlyMap<string, { type: FType; name: VarName }> = new Map<
  string,
  { type: FType; name: VarName }
>([
  ['CURRENT_USER', { type: 'user', name: 'user.id' }],
  ['TODAY', { type: 'date', name: 'today' }],
  ['NOW', { type: 'dateTime', name: 'now' }],
]);

/** The variable a registered volatile function without arguments stands for, by its type (the
 * three volatile functions have three different types). */
const VARIABLE_BY_TYPE: ReadonlyMap<string, VarName> = new Map<string, VarName>([
  ['user', 'user.id'],
  ['date', 'today'],
  ['dateTime', 'now'],
]);

/** The first node outside the subset; thrown inside this file only. */
class NotFilterable {
  readonly from: number;
  readonly to: number;
  constructor(node: Node) {
    this.from = node.at === undefined ? 0 : node.at[0];
    this.to = node.at === undefined ? 0 : node.at[1];
  }
}

function refuse(node: Node): never {
  throw new NotFilterable(node);
}

type CallNode = Extract<Node, { k: 'call' }>;
type FieldNode = Extract<Node, { k: 'field' }>;

/** A translated operand: an own field (with the operators it allows) or a value. */
type Side = { k: 'field'; id: string; ops: readonly string[] } | { k: 'value'; operand: Operand };

/** The walk over one tree, with the operators of the fields it may read. */
class Translator {
  constructor(private readonly ops: FilterOps) {}

  /** A node in a boolean position. */
  cond(node: Node): ExprNode {
    switch (node.k) {
      case 'bin': {
        if (node.op === 'and' || node.op === 'or') {
          return this.logic(node, node.op, [node.l, node.r]);
        }
        const op = COMPARE.get(node.op);
        if (op === undefined) return refuse(node);
        return this.compare(node, op, node.l, node.r);
      }
      case 'un':
        if (node.op !== 'not') return refuse(node);
        return { op: 'not', arg: this.cond(node.a) };
      case 'call':
        return this.call(node);
      case 'field': {
        const field = this.field(node);
        this.allows(field, 'eq', node);
        return { op: 'eq', left: { field: field.id }, right: { value: true } };
      }
      default:
        return refuse(node);
    }
  }

  /** `AND`, `OR` (operators and calls), flattened: no `and` directly inside `and`, no `or`
   * directly inside `or`; one operand alone is that operand. */
  private logic(node: Node, op: 'and' | 'or', operands: Node[]): ExprNode {
    const args: ExprNode[] = [];
    for (const operand of operands) {
      const c = this.cond(operand);
      if (c.op === op) args.push(...(c as { args: ExprNode[] }).args);
      else args.push(c);
    }
    if (args.length > LIMITS.args) return refuse(node);
    if (args.length === 1) return args[0] as ExprNode;
    return { op, args };
  }

  private call(node: CallNode): ExprNode {
    const args = node.args;
    switch (node.fn) {
      case 'AND':
      case 'OR':
        if (args.length === 0) return refuse(node);
        return this.logic(node, node.fn === 'AND' ? 'and' : 'or', args);
      case 'NOT':
        if (args.length !== 1) return refuse(node);
        return { op: 'not', arg: this.cond(args[0] as Node) };
      case 'ISBLANK': {
        if (args.length !== 1) return refuse(node);
        const field = this.fieldArg(args[0] as Node);
        this.allows(field, 'empty', node);
        return { op: 'empty', arg: { field: field.id } };
      }
      case 'IN': {
        if (args.length < 2) return refuse(node);
        const first = args[0] as Node;
        const listed = node.argTypes?.[0];
        if (listed !== undefined && typeof listed === 'object' && 'list' in listed) {
          return refuse(first);
        }
        const field = this.fieldArg(first);
        const right: Operand[] = [];
        for (const entry of args.slice(1)) {
          if (entry.k === 'call') refuse(entry);
          const side = this.operand(entry);
          if (side.k === 'field') refuse(entry);
          right.push(this.valueFor(field, side.operand, entry));
        }
        if (right.length > LIMITS.entries) return refuse(node);
        this.allows(field, 'in', node);
        return { op: 'in', left: { field: field.id }, right };
      }
      case 'CONTAINS':
      case 'STARTSWITH': {
        if (args.length !== 2) return refuse(node);
        const field = this.fieldArg(args[0] as Node);
        const part = args[1] as Node;
        if (part.k !== 'text') return refuse(part);
        const op = node.fn === 'CONTAINS' ? 'contains' : 'startsWith';
        this.allows(field, op, node);
        return { op, left: { field: field.id }, right: { value: part.v } };
      }
      default:
        return refuse(node);
    }
  }

  /** A comparison of an own field with a value, on either side. */
  private compare(node: Node, op: CompareOp, l: Node, r: Node): ExprNode {
    const left = this.operand(l);
    const right = this.operand(r);
    if (left.k === 'field' && right.k === 'value') {
      this.allows(left, op, node);
      return { op, left: { field: left.id }, right: this.valueFor(left, right.operand, r) };
    }
    if (right.k === 'field' && left.k === 'value') {
      const swapped = SWAP[op];
      this.allows(right, swapped, node);
      return {
        op: swapped,
        left: { field: right.id },
        right: this.valueFor(right, left.operand, l),
      };
    }
    // Two fields or two values: no comparison of the subset.
    return refuse(node);
  }

  /** An option names an option of the field it is compared with. */
  private valueFor(field: { id: string }, operand: Operand, node: Node): Operand {
    if (node.k === 'option' && node.fieldId !== field.id) refuse(node);
    return operand;
  }

  /** An operand of a comparison or an `IN` entry. */
  private operand(node: Node): Side {
    switch (node.k) {
      case 'field': {
        const field = this.field(node);
        return { k: 'field', id: field.id, ops: field.ops };
      }
      case 'num':
        return { k: 'value', operand: { value: numberOf(node.v, false, node) } };
      case 'un':
        // A minus before a number literal is a negative literal (the grammar has no other).
        if (node.op === '-' && node.a.k === 'num') {
          return { k: 'value', operand: { value: numberOf(node.a.v, true, node) } };
        }
        return refuse(node);
      case 'text':
        return { k: 'value', operand: { value: node.v } };
      case 'bool':
        return { k: 'value', operand: { value: node.v } };
      case 'option':
        return { k: 'value', operand: { value: node.id } };
      case 'call': {
        const name = variableOf(node);
        if (name === undefined) return refuse(node);
        return { k: 'value', operand: { var: name } };
      }
      default:
        return refuse(node);
    }
  }

  /** The first argument of `ISBLANK`, `IN`, `CONTAINS`, `STARTSWITH`: an own field. */
  private fieldArg(node: Node): { id: string; ops: readonly string[] } {
    if (node.k !== 'field') return refuse(node);
    return this.field(node);
  }

  /** An own field with condition operators; a `via` field or a field without them is not
   * filterable. */
  private field(node: FieldNode): { id: string; ops: readonly string[] } {
    if (node.via !== undefined && node.via.length > 0) return refuse(node);
    const ops = Object.hasOwn(this.ops, node.id) ? this.ops[node.id] : undefined;
    if (ops === undefined) return refuse(node);
    return { id: node.id, ops };
  }

  /** `filterOps` is the only source of the operators a field allows. */
  private allows(field: { ops: readonly string[] }, op: string, node: Node): void {
    if (!field.ops.includes(op)) refuse(node);
  }
}

/**
 * The JSON number of a number literal (negated for `-5`): refused when it overflows (an
 * evaluation error) or does not print back to the same decimal (`12345678901234567`).
 */
function numberOf(text: string, negative: boolean, node: Node): number {
  let d: ReturnType<typeof dec>;
  try {
    d = dec(text);
  } catch {
    return refuse(node);
  }
  if (isValueError(checkRange(d))) return refuse(node);
  const value = negative ? neg(d) : d;
  const n = toJsNumber(value);
  const back = fromJsNumber(n);
  if (isValueError(back) || !back.eq(value)) return refuse(node);
  return n;
}

/** The condition variable a call stands for: `CURRENT_USER()`, `TODAY()`, `NOW()`, or a
 * registered volatile function without arguments of the type of one of them. */
function variableOf(node: CallNode): VarName | undefined {
  if (node.args.length > 0) return undefined;
  const known = VARIABLES.get(node.fn);
  if (known !== undefined) {
    if (node.type !== undefined && node.type !== known.type) return undefined;
    return known.name;
  }
  const def = lookupFunction(node.fn);
  if (def === undefined || def.volatile !== true || typeof node.type !== 'string') return undefined;
  return VARIABLE_BY_TYPE.get(node.type);
}

/** The depth (the root is 1) and node count of a condition, as records.md 4.1 counts them. */
export function exprSize(root: ExprNode): { depth: number; nodes: number } {
  let nodes = 0;
  let depth = 0;
  const stack: [ExprNode, number][] = [[root, 1]];
  while (stack.length > 0) {
    const [n, d] = stack.pop() as [ExprNode, number];
    nodes++;
    if (d > depth) depth = d;
    if (n.op === 'and' || n.op === 'or') for (const a of n.args) stack.push([a, d + 1]);
    else if (n.op === 'not') stack.push([n.arg, d + 1]);
  }
  return { depth, nodes };
}

function translate(
  node: Node,
  ops: FilterOps,
  limits: { depth: number; nodes: number },
): { ok: true; root: ExprNode } | { ok: false; from: number; to: number } {
  try {
    const root = new Translator(ops).cond(node);
    const size = exprSize(root);
    if (size.depth > limits.depth || size.nodes > limits.nodes) refuse(node);
    return { ok: true, root };
  } catch (e) {
    if (e instanceof NotFilterable) return { ok: false, from: e.from, to: e.to };
    throw e;
  }
}

/**
 * Translates a boolean plan of the simple subset to a version 1 condition `{ v: 1, root }`
 * within depth 10 and 200 nodes; else `not_filterable` at the first node outside the subset (a
 * plan that is not boolean, or a result over the limits: the whole tree).
 */
export function toExpr(plan: Plan): ToExprResult {
  if (plan.type !== 'boolean') {
    const at = plan.ast.at;
    return { ok: false, code: 'not_filterable', from: at ? at[0] : 0, to: at ? at[1] : 0 };
  }
  const r = translate(plan.ast, plan.filterOps ?? {}, LIMITS);
  if (!r.ok) return { ok: false, code: 'not_filterable', from: r.from, to: r.to };
  return { ok: true, expr: { v: 1, root: r.root } };
}

/**
 * A rollup's `WHERE` (a checked condition over the related type) as `Need.where`: flattened and
 * within depth 9 and 198 nodes, so that the loader can wrap it in `and(in(...), where)`; else
 * `where_not_filterable` covering the whole condition. `ops` are the condition operators of the
 * related fields it reads.
 */
export function whereToExpr(where: Node, ops: FilterOps): WhereToExprResult {
  const r = translate(where, ops, WHERE_LIMITS);
  if (r.ok) return { ok: true, expr: { v: 1, root: r.root } };
  const at = where.at;
  return { ok: false, code: 'where_not_filterable', from: at ? at[0] : 0, to: at ? at[1] : 0 };
}
