// The exact reduction of a condition to per-field sets and ranges (docs/design/part-32.md, 2.4).
// Stored totals answer a caller only through it, so it accepts a node only where "the field's
// value is one of these" or "lies in this range" means exactly what `evaluate` computes, and gives
// up (null) everywhere else. It reduces the plan of `checkExpr`, so the one type of a node, the
// operators, literal fit and variable binding are the evaluator's own rules (records.md §4.3 to
// §4.5). Browser-safe.
import {
  type Expr,
  ExprError,
  FIELD_TYPES,
  type FieldClass,
  type FieldTypeKey,
  type RecordRow,
  type RecordTypeDef,
  type Scope,
  SYSTEM_FIELDS,
} from '../contract.ts';
import { type Bound, checkExpr, type Plan, type TypeOf } from '../expr/check.ts';
import { equal, fieldValue, order, typeOfRecord } from '../expr/evaluate.ts';
import type { Constraints, FieldConstraint, RangeBound, SetValue } from './types.ts';

/** The type of a field of one record type; undefined for a field the type does not have. */
export type TypeOfField = (ref: string) => FieldTypeKey | undefined;

/** The field types of one record type, system fields included (`typeOfRecord` of `evaluate`). */
export function fieldTypeIn(type: RecordTypeDef): TypeOfField {
  const typeOf = typeOfRecord({ type, row: { values: {} } });
  return (ref) => {
    try {
      return typeOf(ref);
    } catch (e) {
      if (e instanceof ExprError) return undefined;
      throw e;
    }
  };
}

/**
 * Whether a field may be in stored totals: a system field, or a field of the type that is not
 * `computed`. A stored computed value can change with no new version and no change-log row
 * (`writeComputed`), so upkeep could not see it.
 */
export function mayBeStored(type: RecordTypeDef, ref: string): boolean {
  return (
    Object.hasOwn(SYSTEM_FIELDS, ref) ||
    type.fields.some((f) => f.id === ref && f.computed === undefined)
  );
}

/** `fieldTypeIn` over the fields that may be in stored totals; undefined for every other ref. */
export function storedTypeIn(type: RecordTypeDef): TypeOfField {
  const typeOf = fieldTypeIn(type);
  return (ref) => (mayBeStored(type, ref) ? typeOf(ref) : undefined);
}

/** Classes on which `lt`, `lte`, `gt`, `gte` reduce to a range. */
const RANGE_CLASSES: ReadonlySet<FieldClass> = new Set<FieldClass>(['number', 'date', 'dateTime']);
const FLIP = { lt: 'gt', lte: 'gte', gt: 'lt', gte: 'lte' } as const;

/**
 * What the walk knows about one field: the kind of constraint, and the constraint itself unless
 * it depends on a variable whose value is not known (only in `constrainedFields`).
 */
interface Part {
  kind: 'set' | 'range';
  exact: FieldConstraint | null;
}
type Parts = Map<string, Part>;

/** Two values of one field: negative, zero or positive. */
function cmp(a: SetValue, b: SetValue): number {
  if (typeof a !== typeof b) {
    throw new Error(`rollup constraints: a ${typeof a} and a ${typeof b} on one field`);
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Sorted (numbers by value, strings by code unit, false before true) and unique. */
function sortUnique(values: SetValue[]): SetValue[] {
  const sorted = [...values].sort((a, b) =>
    typeof a === typeof b ? cmp(a, b) : typeof a < typeof b ? -1 : 1,
  );
  return sorted.filter((v, i) => i === 0 || sorted[i - 1] !== v);
}

const emptySet = (): FieldConstraint => ({ kind: 'set', values: [] });

function rangeOf(lo: RangeBound | undefined, hi: RangeBound | undefined): FieldConstraint {
  return { kind: 'range', ...(lo ? { lo: { ...lo } } : {}), ...(hi ? { hi: { ...hi } } : {}) };
}

function inRange(v: SetValue, r: Extract<FieldConstraint, { kind: 'range' }>): boolean {
  if (r.lo) {
    const c = cmp(v, r.lo.v);
    if (c < 0 || (c === 0 && !r.lo.incl)) return false;
  }
  if (r.hi) {
    const c = cmp(v, r.hi.v);
    if (c > 0 || (c === 0 && !r.hi.incl)) return false;
  }
  return true;
}

/** The higher of two lower ends (on a tie, exclusive wins). */
function tighterLo(a: RangeBound | undefined, b: RangeBound | undefined): RangeBound | undefined {
  if (!a || !b) return a ?? b;
  const c = cmp(a.v, b.v);
  return c > 0 ? a : c < 0 ? b : { v: a.v, incl: a.incl && b.incl };
}
/** The lower of two upper ends (on a tie, exclusive wins). */
function tighterHi(a: RangeBound | undefined, b: RangeBound | undefined): RangeBound | undefined {
  if (!a || !b) return a ?? b;
  const c = cmp(a.v, b.v);
  return c < 0 ? a : c > 0 ? b : { v: a.v, incl: a.incl && b.incl };
}

/**
 * Both constraints of one field at once; an empty set when no value can satisfy both. The values
 * of a field are of one kind: numbers, or strings whose code-unit order is the order of `order`
 * (a `date` is compared as text; a `dateTime` constant is in the stored form, whose text order
 * is its chronological order for the four-digit years it allows).
 */
function meet(a: FieldConstraint, b: FieldConstraint): FieldConstraint {
  if (a.kind === 'set' && b.kind === 'set') {
    return { kind: 'set', values: a.values.filter((v) => b.values.some((w) => cmp(v, w) === 0)) };
  }
  if (a.kind === 'set' || b.kind === 'set') {
    const [set, range] = (a.kind === 'set' ? [a, b] : [b, a]) as [
      Extract<FieldConstraint, { kind: 'set' }>,
      Extract<FieldConstraint, { kind: 'range' }>,
    ];
    return { kind: 'set', values: set.values.filter((v) => inRange(v, range)) };
  }
  const lo = tighterLo(a.lo, b.lo);
  const hi = tighterHi(a.hi, b.hi);
  if (lo && hi) {
    const c = cmp(lo.v, hi.v);
    if (c > 0 || (c === 0 && !(lo.incl && hi.incl))) return emptySet();
  }
  return rangeOf(lo, hi);
}

function meetPart(a: Part, b: Part): Part {
  if (a.exact && b.exact) {
    const exact = meet(a.exact, b.exact);
    return { kind: exact.kind, exact };
  }
  return { kind: a.kind === 'set' || b.kind === 'set' ? 'set' : 'range', exact: null };
}

/**
 * A bound constant as a value: `undefined` when it makes the node not reducible, `null` for a
 * variable taken as "some value" (`anyValue`). A null constant is a missing, null or unfit
 * variable (literals are never null): live it counts as null, and the reduction gives up.
 */
function constOf(b: Bound, anyValue: boolean): SetValue | null | undefined {
  if (b.kind !== 'const') return undefined;
  if (b.value === null) return anyValue ? null : undefined;
  return typeof b.value === 'object' ? undefined : b.value;
}

/** A field and a constant in either order; null for anything else. */
function fieldAndConst(
  left: Bound,
  right: Bound,
): { ref: string; c: Bound; flipped: boolean } | null {
  if (left.kind === 'field' && right.kind === 'const')
    return { ref: left.ref, c: right, flipped: false };
  if (left.kind === 'const' && right.kind === 'field')
    return { ref: right.ref, c: left, flipped: true };
  return null;
}

const one = (ref: string, part: Part): Parts => new Map([[ref, part]]);

function reduce(plan: Plan, anyValue: boolean): Parts | null {
  switch (plan.op) {
    case 'and': {
      const parts: Parts = new Map();
      for (const arg of plan.args) {
        const r = reduce(arg, anyValue);
        if (!r) return null;
        for (const [ref, p] of r) {
          const before = parts.get(ref);
          parts.set(ref, before ? meetPart(before, p) : p);
        }
      }
      return parts;
    }
    case 'or': {
      if (plan.args.length === 0) return null;
      let field: string | undefined;
      let values: SetValue[] | null = [];
      for (const arg of plan.args) {
        const r = reduce(arg, anyValue);
        if (r?.size !== 1) return null;
        const [[ref, p]] = [...r] as [[string, Part]];
        if (p.kind !== 'set' || (field !== undefined && field !== ref)) return null;
        field = ref;
        values = values && p.exact?.kind === 'set' ? [...values, ...p.exact.values] : null;
      }
      const exact: FieldConstraint | null = values
        ? { kind: 'set', values: sortUnique(values) }
        : null;
      return one(field as string, { kind: 'set', exact });
    }
    case 'eq': {
      if (plan.cls === 'money') return null;
      const fc = fieldAndConst(plan.left, plan.right);
      if (!fc) return null;
      const v = constOf(fc.c, anyValue);
      if (v === undefined) return null;
      return one(fc.ref, { kind: 'set', exact: v === null ? null : { kind: 'set', values: [v] } });
    }
    case 'in': {
      if (plan.cls === 'money' || plan.left.kind !== 'field') return null;
      const values: SetValue[] = [];
      let known = true;
      for (const entry of plan.right) {
        const v = constOf(entry, anyValue);
        if (v === undefined) return null;
        if (v === null) known = false;
        else values.push(v);
      }
      const exact: FieldConstraint | null = known
        ? { kind: 'set', values: sortUnique(values) }
        : null;
      return one(plan.left.ref, { kind: 'set', exact });
    }
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      if (!RANGE_CLASSES.has(plan.cls)) return null;
      const fc = fieldAndConst(plan.left, plan.right);
      if (!fc) return null;
      const v = constOf(fc.c, anyValue);
      if (v === undefined || typeof v === 'boolean') return null;
      if (v === null) return one(fc.ref, { kind: 'range', exact: null });
      const op = fc.flipped ? FLIP[plan.op] : plan.op;
      const end: RangeBound = { v, incl: op === 'lte' || op === 'gte' };
      const exact = op === 'gt' || op === 'gte' ? rangeOf(end, undefined) : rangeOf(undefined, end);
      return one(fc.ref, { kind: 'range', exact });
    }
    default:
      // `not`, `ne`, `contains`, `startsWith`, `empty`, `hasAny`, `hasAll`, and any node a later
      // expression version adds: not reducible.
      return null;
  }
}

/** `checkExpr`'s typer over `typeOfField`: a field it does not know is `unknown_field`. */
function typerOf(typeOfField: TypeOfField): TypeOf {
  return (ref) => {
    const t = typeOfField(ref);
    if (t === undefined || !Object.hasOwn(FIELD_TYPES, t)) {
      throw new ExprError('unknown_field', `unknown field ${ref}`);
    }
    return t;
  };
}

/** The plan of `checkExpr`; null for an expression `evaluate` would refuse (an `ExprError`). */
function planOf(expr: Expr, typeOfField: TypeOfField, scope: Scope): Plan | null {
  try {
    return checkExpr(expr, typerOf(typeOfField), scope);
  } catch (e) {
    if (e instanceof ExprError) return null;
    throw e;
  }
}

/**
 * The per-field sets and ranges that mean exactly what `expr` means in `scope` (design 2.4), or
 * null when the expression is not reducible: a record satisfies the result (`holds`) exactly
 * when `evaluate(expr, record, scope)` is true. An `and` that can match nothing gives an empty
 * set on the field concerned; an `and` of none gives `{}`.
 */
export function toConstraints(
  expr: Expr,
  scope: Scope,
  typeOfField: TypeOfField,
): Constraints | null {
  const plan = planOf(expr, typeOfField, scope);
  const parts = plan && reduce(plan, false);
  if (!parts) return null;
  const out: Constraints = {};
  for (const ref of [...parts.keys()].sort()) {
    const exact = parts.get(ref)?.exact;
    if (!exact) return null;
    out[ref] = exact;
  }
  return out;
}

/** A scope without any value: every variable is taken as "some value" by the walk. */
const NO_VALUES: Scope = { user: { id: null }, now: '' };

/**
 * For planning (design 2.17 step 1): the fields `expr` would constrain with a set and with a
 * range, every variable counting as some value whatever its value; sorted ids. Null where
 * `toConstraints` would be null for a reason other than a value.
 */
export function constrainedFields(
  expr: Expr,
  typeOfField: TypeOfField,
): { sets: string[]; ranges: string[] } | null {
  const plan = planOf(expr, typeOfField, NO_VALUES);
  const parts = plan && reduce(plan, true);
  if (!parts) return null;
  const refs = [...parts.keys()].sort();
  return {
    sets: refs.filter((ref) => parts.get(ref)?.kind === 'set'),
    ranges: refs.filter((ref) => parts.get(ref)?.kind === 'range'),
  };
}

const copy = (c: FieldConstraint): FieldConstraint =>
  c.kind === 'set' ? { kind: 'set', values: [...c.values] } : rangeOf(c.lo, c.hi);

/** Both reductions at once (exact); `'empty'` when some field can hold no value. */
export function intersect(a: Constraints, b: Constraints): Constraints | 'empty' {
  const out: Constraints = {};
  const refs = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  for (const ref of refs) {
    const x = Object.hasOwn(a, ref) ? a[ref] : undefined;
    const y = Object.hasOwn(b, ref) ? b[ref] : undefined;
    const m = x && y ? meet(x, y) : copy((x ?? y) as FieldConstraint);
    if (m.kind === 'set' && m.values.length === 0) return 'empty';
    out[ref] = m;
  }
  return out;
}

/**
 * Whether a record satisfies the constraints: every constrained field has a value in its set or
 * range, read and compared exactly as `evaluate` does (`fieldValue`, `equal`, `order`).
 */
export function holds(c: Constraints, row: RecordRow, type: RecordTypeDef): boolean {
  const record = { type, row };
  const typeOf = typeOfRecord(record);
  for (const [ref, fc] of Object.entries(c)) {
    const t = typeOf(ref);
    const cls = FIELD_TYPES[t].class;
    const value = fieldValue(record, ref, t);
    if (value === null || Array.isArray(value)) return false;
    if (fc.kind === 'set') {
      if (!fc.values.some((v) => equal(cls, value, v))) return false;
      continue;
    }
    if (fc.lo) {
      const o = order(cls, value, fc.lo.v);
      if (o === null || o < 0 || (o === 0 && !fc.lo.incl)) return false;
    }
    if (fc.hi) {
      const o = order(cls, value, fc.hi.v);
      if (o === null || o > 0 || (o === 0 && !fc.hi.incl)) return false;
    }
  }
  return true;
}
