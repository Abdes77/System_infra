// Browser evaluation of an expression on one record (docs/contracts/records.md §4.4, §4.5, §4.7).
import {
  type Expr,
  ExprError,
  type ExprRecord,
  FIELD_TYPES,
  type FieldClass,
  type FieldTypeKey,
  type Literal,
  type Money,
  type RecordTypeDef,
  type Scope,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '../contract.ts';
import { type Bound, checkExpr, isMoney, type Plan, type TypeOf } from './check.ts';

type Value = Literal | string[] | null;

/** The field types of one record type, system fields included. */
function typeOfType(type: RecordTypeDef): TypeOf {
  return (ref) => {
    if (Object.hasOwn(SYSTEM_FIELDS, ref)) return SYSTEM_FIELDS[ref as SystemFieldName].type;
    const field = type.fields.find((f) => f.id === ref);
    if (!field) throw new ExprError('unknown_field', `unknown field ${ref}`);
    return field.type;
  };
}

export function typeOfRecord(record: ExprRecord): TypeOf {
  return typeOfType(record.type);
}

export function fieldValue(record: ExprRecord, ref: string, type: FieldTypeKey): Value {
  const raw: unknown = Object.hasOwn(SYSTEM_FIELDS, ref)
    ? (record.row as Record<string, unknown>)[ref]
    : record.row.values[ref];
  if (raw === undefined || raw === null) return null;
  const cls = FIELD_TYPES[type].class;
  switch (cls) {
    case 'number':
      return typeof raw === 'number' ? raw : null;
    case 'boolean':
      return typeof raw === 'boolean' ? raw : null;
    case 'money':
      return isMoney(raw) ? raw : null;
    case 'multiChoice':
      return Array.isArray(raw) && raw.every((x) => typeof x === 'string')
        ? (raw as string[])
        : null;
    default:
      return typeof raw === 'string' ? raw : null;
  }
}

export function equal(cls: FieldClass, a: Literal, b: Literal): boolean {
  if (cls === 'money') {
    const x = a as Money;
    const y = b as Money;
    return x.amount === y.amount && x.currency === y.currency;
  }
  if (cls === 'dateTime') return Date.parse(a as string) === Date.parse(b as string);
  return a === b;
}

/** Negative, zero or positive; null when the values cannot be ordered (money of two currencies). */
export function order(cls: FieldClass, a: Literal, b: Literal): number | null {
  if (cls === 'money') {
    const x = a as Money;
    const y = b as Money;
    return x.currency === y.currency ? Math.sign(x.amount - y.amount) : null;
  }
  const [x, y] = (
    cls === 'dateTime' ? [Date.parse(a as string), Date.parse(b as string)] : [a, b]
  ) as [number | string | boolean, number | string | boolean];
  return x < y ? -1 : x > y ? 1 : 0;
}

function compare(op: string, cls: FieldClass, a: Literal, b: Literal): boolean {
  switch (op) {
    case 'eq':
      return equal(cls, a, b);
    case 'contains':
      return String(a).toLowerCase().includes(String(b).toLowerCase());
    case 'startsWith':
      return String(a).toLowerCase().startsWith(String(b).toLowerCase());
    default: {
      const o = order(cls, a, b);
      if (o === null) return false;
      return op === 'lt' ? o < 0 : op === 'lte' ? o <= 0 : op === 'gt' ? o > 0 : o >= 0;
    }
  }
}

function run(plan: Plan, value: (b: Bound) => Value): boolean {
  switch (plan.op) {
    case 'and':
      return plan.args.every((p) => run(p, value));
    case 'or':
      return plan.args.some((p) => run(p, value));
    case 'not':
      return !run(plan.arg, value);
    case 'empty':
      return value(plan.arg) === null;
    case 'in':
    case 'hasAny':
    case 'hasAll': {
      const left = value(plan.left);
      const entries = plan.right.map(value).filter((e): e is Literal => e !== null);
      if (left === null || entries.length === 0) return false;
      if (plan.op === 'in') return entries.some((e) => equal(plan.cls, left as Literal, e));
      const has = (e: Literal) => (left as string[]).includes(e as string);
      return plan.op === 'hasAny' ? entries.some(has) : entries.every(has);
    }
    case 'ne':
      return !run({ ...plan, op: 'eq' }, value);
    default: {
      const [a, b] = [value(plan.left), value(plan.right)];
      if (a === null || b === null) return false;
      return compare(plan.op, plan.cls, a as Literal, b as Literal);
    }
  }
}

/**
 * records.md §4.7, checked once: the expression is checked (§4.6) against `type`, or against no
 * record when `type` is null, and the answer runs that plan on one record of the type (or on
 * none). The plan depends on the expression, the type and the scope only, never on the values,
 * so a caller that evaluates one expression over many records checks it once. Throws the
 * `ExprError` `evaluate` would throw, here instead of at the record.
 */
export function evaluator(
  expr: Expr,
  type: RecordTypeDef | null,
  scope: Scope,
): (record: ExprRecord | null) => boolean {
  const plan = checkExpr(expr, type ? typeOfType(type) : null, scope);
  return (record) =>
    run(plan, (b) => {
      if (b.kind === 'const') return b.value;
      return record ? fieldValue(record, b.ref, b.type) : null;
    });
}

/** records.md §4.7: the value of an expression on one record, or on none. */
export function evaluate(expr: Expr, record: ExprRecord | null, scope: Scope): boolean {
  return evaluator(expr, record ? record.type : null, scope)(record);
}
