// The whole-expression check of records.md §4.3 to §4.6, shared by `evaluate` and `compileExpr`:
// it types every comparison, refuses what does not fit, and binds variables to their values.
// Browser-safe.
import {
  type CompareOp,
  type Expr,
  ExprError,
  type ExprNode,
  FIELD_TYPES,
  type FieldClass,
  type FieldTypeKey,
  type ListOp,
  type Literal,
  type Operand,
  type Scope,
  type ScopeValue,
} from '../contract.ts';
import { parseExpr } from './schema.ts';

/** The type of a field operand; throws `ExprError('unknown_field')`. */
export type TypeOf = (ref: string) => FieldTypeKey;

/** An operand after checking: a field, or a value (null: missing, null or unfit variable). */
export type Bound =
  | { kind: 'field'; ref: string; type: FieldTypeKey }
  | { kind: 'const'; value: Literal | null };

export type Plan =
  | { op: 'and' | 'or'; args: Plan[] }
  | { op: 'not'; arg: Plan }
  | { op: CompareOp; cls: FieldClass; left: Bound; right: Bound }
  | { op: ListOp; cls: FieldClass; left: Bound; right: Bound[] }
  | { op: 'empty'; arg: Bound };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CURRENCY = /^[A-Z]{3}$/;

export const isMoney = (v: unknown): v is { amount: number; currency: string } =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  Number.isSafeInteger((v as { amount?: unknown }).amount) &&
  CURRENCY.test(String((v as { currency?: unknown }).currency));

/** What starts with it is no stored value: the calendar and PostgreSQL have no year 0000. */
const NO_YEAR = '0000-';

function isRealDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m || s.startsWith(NO_YEAR)) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 100) t.setUTCFullYear(y);
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
function isStoredDateTime(s: string): boolean {
  if (!DATE_TIME.test(s) || s.startsWith(NO_YEAR)) return false;
  const t = new Date(s);
  return !Number.isNaN(t.getTime()) && t.toISOString() === s;
}

/** Whether a literal or a variable value is a stored value of the class (§4.3). */
export function fits(cls: FieldClass, v: unknown): v is Literal {
  switch (cls) {
    case 'text':
    case 'choice':
    case 'multiChoice':
      return typeof v === 'string';
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    case 'boolean':
      return typeof v === 'boolean';
    case 'money':
      return isMoney(v);
    case 'date':
      return typeof v === 'string' && isRealDate(v);
    case 'dateTime':
      return typeof v === 'string' && isStoredDateTime(v);
    case 'id':
      return typeof v === 'string' && UUID.test(v);
  }
}

const VAR_CLASS: Record<string, FieldClass> = { 'user.id': 'id', now: 'dateTime', today: 'date' };
const VAR_TYPE: Record<string, FieldTypeKey> = {
  'user.id': 'user',
  now: 'dateTime',
  today: 'date',
};

/** The value of a variable in the scope; null when missing (§4.2). */
export function varValue(name: string, scope: Scope): ScopeValue {
  if (name === 'user.id') return scope.user?.id ?? null;
  if (name === 'now') return scope.now ?? null;
  if (name === 'today') {
    if (scope.today !== undefined) return scope.today;
    const t = new Date(scope.now);
    return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10);
  }
  const dot = name.indexOf('.');
  const bag = name.slice(0, dot) === 'page' ? scope.page : scope.vars;
  const key = name.slice(dot + 1);
  return bag && Object.hasOwn(bag, key) ? (bag[key] ?? null) : null;
}

function literalType(v: unknown): FieldTypeKey | null {
  if (typeof v === 'string') return 'text';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (isMoney(v)) return 'money';
  return null;
}

/** §4.3: the one type of a comparison or list node. */
function nodeType(
  operands: Operand[],
  fieldTypes: Map<Operand, FieldTypeKey>,
  scope: Scope,
): FieldTypeKey {
  for (const o of operands) {
    const t = fieldTypes.get(o);
    if (t) return t;
  }
  for (const o of operands) {
    const t = 'var' in o ? VAR_TYPE[o.var] : undefined;
    if (t) return t;
  }
  for (const o of operands) {
    if ('value' in o) return literalType(o.value) ?? 'text';
  }
  for (const o of operands) {
    if ('var' in o) {
      const t = literalType(varValue(o.var, scope));
      if (t) return t;
    }
  }
  return 'text';
}

const mismatch = (what: string) => new ExprError('type_mismatch', what);

function bind(
  o: Operand,
  cls: FieldClass,
  fieldTypes: Map<Operand, FieldTypeKey>,
  scope: Scope,
  entry: boolean,
): Bound {
  if ('field' in o) {
    const type = fieldTypes.get(o);
    if (!type || entry || FIELD_TYPES[type].class !== cls) throw mismatch(`field ${o.field}`);
    return { kind: 'field', ref: o.field, type };
  }
  if ('value' in o) {
    if (!fits(cls, o.value)) throw mismatch('a literal does not fit the field type');
    return { kind: 'const', value: o.value };
  }
  const fixed = VAR_CLASS[o.var];
  if (fixed && fixed !== cls) throw mismatch(`variable ${o.var}`);
  const value = varValue(o.var, scope);
  return { kind: 'const', value: fits(cls, value) ? value : null };
}

function bindFree(o: Operand, scope: Scope): Bound {
  if ('field' in o) throw new ExprError('unknown_field', 'unreachable');
  return { kind: 'const', value: 'value' in o ? o.value : varValue(o.var, scope) };
}

function checkNode(n: ExprNode, typeOf: TypeOf, scope: Scope): Plan {
  switch (n.op) {
    case 'and':
    case 'or':
      return { op: n.op, args: n.args.map((a) => checkNode(a, typeOf, scope)) };
    case 'not':
      return { op: 'not', arg: checkNode(n.arg, typeOf, scope) };
    case 'empty': {
      if ('field' in n.arg) return { op: 'empty', arg: bound(n.arg.field, typeOf) };
      return { op: 'empty', arg: bindFree(n.arg, scope) };
    }
    default:
      return checkComparison(n, typeOf, scope);
  }
}

const bound = (ref: string, typeOf: TypeOf): Bound => ({
  kind: 'field',
  ref,
  type: typeOf(ref),
});

function checkComparison(
  n: Extract<ExprNode, { left: Operand }>,
  typeOf: TypeOf,
  scope: Scope,
): Plan {
  const list = Array.isArray(n.right);
  const rights = Array.isArray(n.right) ? n.right : [n.right];
  const operands = [n.left, ...rights];
  const fieldTypes = new Map<Operand, FieldTypeKey>();
  for (const o of operands) if ('field' in o) fieldTypes.set(o, typeOf(o.field));
  const type = nodeType(operands, fieldTypes, scope);
  if (!FIELD_TYPES[type].ops.includes(n.op)) {
    throw new ExprError('operator_not_allowed', `${n.op} on ${type}`);
  }
  if (n.op === 'hasAny' || n.op === 'hasAll') {
    // A field of class `multiChoice`: `multiChoice`, `multiReference` or `attachment` (§4.3).
    const leftType = 'field' in n.left ? fieldTypes.get(n.left) : undefined;
    if (leftType === undefined || FIELD_TYPES[leftType].class !== 'multiChoice') {
      throw new ExprError('operator_not_allowed', `${n.op} needs a multiChoice field on the left`);
    }
  }
  const cls = FIELD_TYPES[type].class;
  const left = bind(n.left, cls, fieldTypes, scope, false);
  const entry = n.op === 'hasAny' || n.op === 'hasAll';
  const right = rights.map((o) => bind(o, cls, fieldTypes, scope, entry));
  if (list) return { op: n.op as ListOp, cls, left, right };
  return { op: n.op as CompareOp, cls, left, right: right[0] as Bound };
}

/**
 * Checks the whole expression (§4.6) and returns the plan both back ends run. `typeOf` is null
 * when there is no record or resolver: any field operand is then `unknown_field`.
 */
export function checkExpr(expr: Expr, typeOf: TypeOf | null, scope: Scope): Plan {
  const doc = parseExpr(expr);
  const types: TypeOf =
    typeOf ??
    ((ref) => {
      throw new ExprError('unknown_field', `field ${ref} without a record`);
    });
  return checkNode(doc.root, types, scope);
}
