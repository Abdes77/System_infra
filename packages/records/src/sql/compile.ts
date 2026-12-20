// Compiles an expression to parameterized SQL (docs/contracts/records.md §4.7). Every literal and
// variable value is a parameter; field SQL comes from the resolver only.

import type {
  CompiledExpr,
  CompileOptions,
  Expr,
  FieldClass,
  FieldResolver,
  FieldSql,
  Literal,
  Scope,
} from '../contract.ts';
import { type Bound, checkExpr, type Plan } from '../expr/check.ts';

const CAST: Record<FieldClass, string> = {
  text: 'text',
  choice: 'text',
  multiChoice: 'text',
  number: 'numeric',
  date: 'date',
  dateTime: 'timestamptz',
  boolean: 'boolean',
  id: 'uuid',
  money: 'bigint',
};
const SQL_OP = { eq: '=', lt: '<', lte: '<=', gt: '>', gte: '>=' } as const;
/**
 * The fewest constants of one `in` whose array is computed once per statement (a scalar
 * subquery) instead of being written into the plan of every scan that tests it.
 */
export const SHARED_LIST_MIN = 100;

interface Side {
  sql: string;
  currency?: string;
}

export function compileExpr(
  expr: Expr,
  resolve: FieldResolver | null,
  scope: Scope,
  opts: CompileOptions = {},
): CompiledExpr {
  const first = opts.firstParam ?? 1;
  const params: unknown[] = [];
  const fields = new Map<string, FieldSql>();
  const lookup = (ref: string): FieldSql => {
    let f = fields.get(ref);
    if (!f) {
      f = (resolve as FieldResolver)(ref);
      fields.set(ref, f);
    }
    return f;
  };
  const param = (value: unknown, cast: string): string => {
    params.push(value);
    return `$${first + params.length - 1}::${cast}`;
  };

  const isNull = (b: Bound): boolean => b.kind === 'const' && b.value === null;
  /** The SQL of an operand that is not a null value (§4.5); a constant becomes parameters. */
  const side = (b: Bound, cls: FieldClass): Side => {
    if (b.kind === 'field') {
      const f = lookup(b.ref);
      return f.currencySql === undefined ? { sql: f.sql } : { sql: f.sql, currency: f.currencySql };
    }
    if (cls === 'money') {
      const m = b.value as { amount: number; currency: string };
      return { sql: param(m.amount, 'bigint'), currency: param(m.currency, 'text') };
    }
    return { sql: param(b.value as Literal, CAST[cls]) };
  };

  const lower = (s: string) => `lower(${s} collate "und-x-icu")`;
  const test = (op: string, cls: FieldClass, a: Side, b: Side): string => {
    if (op === 'contains') return `strpos(${lower(a.sql)}, ${lower(b.sql)}) > 0`;
    if (op === 'startsWith') return `starts_with(${lower(a.sql)}, ${lower(b.sql)})`;
    const sqlOp = SQL_OP[op as keyof typeof SQL_OP];
    if (cls !== 'money') return `${a.sql} ${sqlOp} ${b.sql}`;
    return `(${a.currency} = ${b.currency} and ${a.sql} ${sqlOp} ${b.sql})`;
  };
  const is = (sql: string) => `((${sql}) is true)`;

  const equalSql = (cls: FieldClass, l: Bound, r: Bound): string => {
    if (isNull(l) || isNull(r)) return 'false';
    return is(test('eq', cls, side(l, cls), side(r, cls)));
  };

  const build = (p: Plan): string => {
    switch (p.op) {
      case 'and':
        return p.args.length === 0 ? 'true' : `(${p.args.map(build).join(' and ')})`;
      case 'or':
        return p.args.length === 0 ? 'false' : `(${p.args.map(build).join(' or ')})`;
      case 'not':
        return `(not ${build(p.arg)})`;
      case 'empty': {
        if (p.arg.kind === 'const') return p.arg.value === null ? 'true' : 'false';
        return `(${lookup(p.arg.ref).sql} is null)`;
      }
      case 'ne':
        return `(not ${equalSql(p.cls, p.left, p.right)})`;
      case 'in': {
        const parts = p.right.filter((e) => !isNull(e));
        if (isNull(p.left) || parts.length === 0) return 'false';
        const consts = parts.filter((e) => e.kind === 'const');
        if (p.left.kind !== 'field' || p.cls === 'money' || consts.length < 2) {
          return `(${parts.map((e) => equalSql(p.cls, p.left, e)).join(' or ')})`;
        }
        // A field against several constants is one `= any` over an array of their parameters:
        // true exactly when one entry is equal, as the `or` of the equalities is, with the same
        // parameters in the same order (a field binds none). One array test instead of an `or`
        // of thousands keeps a large id list (a read condition at `ACCESS_PARAMS_MAX`, a role
        // variable of 10,000 ids) cheap to plan and to evaluate. From `SHARED_LIST_MIN` entries
        // the array is an uncorrelated scalar subquery, computed once per statement: a scan of
        // the 32 parts of `tenant.records_v2` then repeats a reference to it, not the array, in
        // its plan (which a parallel plan copies to shared memory).
        const left = side(p.left, p.cls);
        const list = `array[${consts.map((e) => side(e, p.cls).sql).join(', ')}]`;
        const array = consts.length < SHARED_LIST_MIN ? list : `(select ${list})::${CAST[p.cls]}[]`;
        const terms = [
          is(`${left.sql} = any(${array})`),
          ...parts.filter((e) => e.kind !== 'const').map((e) => equalSql(p.cls, p.left, e)),
        ];
        return `(${terms.join(' or ')})`;
      }
      case 'hasAny':
      case 'hasAll': {
        const entries = p.right.filter((e) => !isNull(e));
        if (isNull(p.left) || entries.length === 0) return 'false';
        const left = side(p.left, p.cls);
        const has = entries.map(
          (e) => `${left.sql} @> to_jsonb(${param((e as { value: Literal }).value, 'text')})`,
        );
        return is(has.join(p.op === 'hasAny' ? ' or ' : ' and '));
      }
      default: {
        if (isNull(p.left) || isNull(p.right)) return 'false';
        return is(test(p.op, p.cls, side(p.left, p.cls), side(p.right, p.cls)));
      }
    }
  };

  const plan = checkExpr(
    expr,
    resolve
      ? (ref) => {
          const f = lookup(ref);
          return f.type;
        }
      : null,
    scope,
  );
  return { sql: build(plan), params };
}
