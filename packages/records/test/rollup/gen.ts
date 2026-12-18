// A seeded generator for the exact reduction (TS9MS08, design part 32, 2.4 and 9): record types
// (both sample types and one type with a field of every type), records, scopes and expressions.
// Importable: `generated.test.ts` compares `toConstraints` with `evaluate` on its cases, and
// TS9MS02 reuses it for the plan translation. Values come from small pools per field class, so a
// record value often equals a constant of an expression (both outcomes, boundary values).
import {
  type Expr,
  type ExprNode,
  FIELD_TYPE_KEYS,
  FIELD_TYPES,
  type FieldClass,
  type FieldDef,
  type FieldTypeKey,
  type Literal,
  type Operand,
  type RecordRow,
  type RecordTypeDef,
  type Scope,
  type ScopeValue,
  SYSTEM_FIELDS,
  type Values,
  type VarName,
} from '../../src/contract.ts';
import { fits } from '../../src/expr/check.ts';
import { sampleSchema } from '../../src/testing.ts';

// ---------- randomness ----------

/** mulberry32: small, fast and the same on every machine. */
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    if (list.length === 0) throw new Error('gen: pick from an empty list');
    return list[this.int(list.length)] as T;
  }
}

// ---------- types and fields ----------

/** The id of the test-local type and its fields: `…03nn`. */
const genId = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const ALL_TYPE_ID = genId(0x300);

/** A `json` type with one field of every `FieldTypeKey`, keyed by the type's name. */
export function allFieldsType(): RecordTypeDef {
  const fields = FIELD_TYPE_KEYS.map(
    (type, i): FieldDef => ({
      id: genId(0x301 + i),
      key: `f_${type.toLowerCase()}`,
      type,
      ...(type === 'choice' ? { options: CHOICES.map((id) => ({ id })) } : {}),
      ...(type === 'multiChoice' ? { options: MULTI.map((id) => ({ id })) } : {}),
      ...(type === 'reference' || type === 'multiReference' ? { targetTypeId: ALL_TYPE_ID } : {}),
    }),
  );
  return {
    id: ALL_TYPE_ID,
    key: 'gen_all',
    storage: 'json',
    labelFieldId: fields[0]?.id as string,
    fields,
  };
}

/** Both sample types of `sampleSchema()` and `allFieldsType()`. */
export function genTypes(): RecordTypeDef[] {
  return [...sampleSchema().types, allFieldsType()];
}

/** A field an expression may name: a custom field or a system field. */
export interface GenField {
  ref: string;
  type: FieldTypeKey;
  cls: FieldClass;
  system: boolean;
}

export function fieldsOf(type: RecordTypeDef): GenField[] {
  const custom = type.fields.map((f) => ({
    ref: f.id,
    type: f.type,
    cls: FIELD_TYPES[f.type].class,
    system: false,
  }));
  const system = Object.entries(SYSTEM_FIELDS).map(([ref, s]) => ({
    ref,
    type: s.type as FieldTypeKey,
    cls: FIELD_TYPES[s.type].class,
    system: true,
  }));
  return [...custom, ...system];
}

/** Classes on which design 2.4 reduces `eq` (and an `or` of sets): every class with `eq` but money. */
export const SET_CLASSES: readonly FieldClass[] = [
  'text',
  'number',
  'date',
  'dateTime',
  'boolean',
  'choice',
  'id',
];
/** Classes on which design 2.4 reduces `lt`, `lte`, `gt`, `gte` to a range. */
export const RANGE_CLASSES: readonly FieldClass[] = ['number', 'date', 'dateTime'];
const ALL_CLASSES: readonly FieldClass[] = [...SET_CLASSES, 'money', 'multiChoice'];

const has = (f: GenField, op: string) =>
  (FIELD_TYPES[f.type].ops as readonly string[]).includes(op);
const isSetField = (f: GenField) => SET_CLASSES.includes(f.cls) && has(f, 'eq');
const isRangeField = (f: GenField) => RANGE_CLASSES.includes(f.cls);

// ---------- value pools ----------

export const USER = '018f3c00-0000-7000-8000-000000000001';
export const OTHER = '018f3c00-0000-7000-8000-000000000002';
const CHOICES = ['todo', 'doing', 'done'];
const MULTI = ['red', 'green', 'blue'];
const CURRENCIES = ['EUR', 'USD', 'SEK', 'JPY'];

/**
 * Stored values per class (records.md §2.1): dates with years below 100 and `9999-12-31`,
 * date-times at and off whole hours (the scope's `now` among them).
 */
export const POOLS: Readonly<Record<Exclude<FieldClass, 'money' | 'multiChoice'>, Literal[]>> = {
  text: ['acme', 'Acme', 'Acme GmbH', 'ÄRGER im Büro', '', 'b', '50%_off'],
  number: [-7, -1, 0, 0.1, 1, 3, 3.5, 40, 42.5, 1000000],
  date: [
    '0001-01-01',
    '0050-03-01',
    '0099-12-31',
    '2025-12-31',
    '2026-03-14',
    '2026-03-15',
    '2026-03-16',
    '9999-12-31',
  ],
  dateTime: [
    '0050-01-01T00:00:00.000Z',
    '0099-12-31T23:30:00.000Z',
    '2025-12-31T23:59:59.999Z',
    '2026-03-15T10:00:00.000Z',
    '2026-03-15T10:30:00.000Z',
    '2026-03-15T11:00:00.000Z',
    '2026-03-15T12:00:00.000Z',
    '9999-12-31T23:00:00.000Z',
    '9999-12-31T23:59:59.999Z',
  ],
  boolean: [true, false],
  choice: CHOICES,
  id: [USER, OTHER, '018f3c00-0000-7000-8000-0000000000a1', '018f3c00-0000-7000-8000-0000000000a2'],
};
const VERSIONS = [1, 2, 3, 10];

function money(rng: Rng): Literal {
  return { amount: rng.pick([0, 500, 12050, -100]), currency: rng.pick(CURRENCIES) };
}

/** A stored value of the class. */
export function storedValueOf(rng: Rng, cls: FieldClass): Literal | string[] {
  if (cls === 'money') return money(rng);
  if (cls === 'multiChoice') return MULTI.filter(() => rng.chance(0.5));
  return rng.pick(POOLS[cls]);
}

/** A literal of the class (a `multiChoice` entry is one string). */
function literalOf(rng: Rng, cls: FieldClass): Literal {
  if (cls === 'multiChoice') return rng.pick(MULTI);
  return storedValueOf(rng, cls) as Literal;
}

/** A value that does not fit the class by records.md §4.3. */
function unfitOf(rng: Rng, cls: FieldClass): Literal {
  for (;;) {
    const v = literalOf(rng, rng.pick(ALL_CLASSES));
    if (!fits(cls, v)) return v;
  }
}

// ---------- records ----------

const ROW_IDS = POOLS.id as string[];

/**
 * A record of the type: each custom field missing about a fifth of the time and, rarely, a raw
 * value of another class (read as no value); system fields from the same pools, the nullable ones
 * sometimes null.
 */
export function genRecord(rng: Rng, type: RecordTypeDef): RecordRow {
  const values: Values = {};
  for (const f of type.fields) {
    if (rng.chance(0.2)) continue;
    const cls = FIELD_TYPES[f.type].class;
    values[f.id] = rng.chance(0.03)
      ? unfitOf(rng, cls === 'multiChoice' ? 'text' : cls)
      : (storedValueOf(rng, cls) as Values[string]);
  }
  const nullable = () => (rng.chance(0.2) ? null : rng.pick(ROW_IDS));
  const createdAt = rng.pick(POOLS.dateTime) as string;
  return {
    id: rng.pick(ROW_IDS),
    typeId: type.id,
    ownerId: nullable(),
    createdAt,
    createdBy: nullable(),
    updatedAt: rng.chance(0.3) ? createdAt : (rng.pick(POOLS.dateTime) as string),
    updatedBy: nullable(),
    version: rng.pick(VERSIONS),
    values,
  };
}

// ---------- scopes ----------

/** The variable names of a class: `page.<class>1`, `page.<class>2`, `vars.<class>1`, … */
const varNames = (cls: FieldClass): VarName[] =>
  (['page', 'vars'] as const).flatMap((bag) => [1, 2].map((i) => `${bag}.${cls}${i}` as VarName));
const FIXED_VAR: Partial<Record<FieldClass, VarName>> = {
  id: 'user.id',
  dateTime: 'now',
  date: 'today',
};
/** A variable no scope ever has. */
export const MISSING_VAR: VarName = 'vars.ghost';

/**
 * A scope: `user.id` the user, another or none; `now` a pool date-time or a value that is not
 * one; `today` given, not a real date, or derived from `now`; every `page.*` and `vars.*` name of
 * every class fitting (about 70 %), unfitting, null or missing.
 */
export function genScope(rng: Rng): Scope {
  const bags: Record<'page' | 'vars', Record<string, ScopeValue>> = { page: {}, vars: {} };
  for (const cls of ALL_CLASSES) {
    for (const name of varNames(cls)) {
      const [bag, key] = name.split('.') as ['page' | 'vars', string];
      const r = rng.next();
      if (r < 0.7) bags[bag][key] = literalOf(rng, cls);
      else if (r < 0.82) bags[bag][key] = unfitOf(rng, cls);
      else if (r < 0.88) bags[bag][key] = null;
    }
  }
  const r = rng.next();
  const now =
    r < 0.85 ? (rng.pick(POOLS.dateTime) as string) : rng.pick(['never', '2026-03-15T12:00:00Z']);
  const t = rng.next();
  return {
    user: { id: rng.chance(0.15) ? null : rng.pick([USER, OTHER]) },
    now,
    ...(t < 0.5
      ? { today: rng.pick(POOLS.date) as string }
      : t < 0.55
        ? { today: '2026-02-30' }
        : {}),
    page: bags.page,
    vars: bags.vars,
  };
}

// ---------- expressions ----------

/**
 * The node kinds and shapes outside design 2.4 that `genExpr` may draw; any one of them anywhere
 * in an expression makes it not reducible.
 */
export const OUTSIDE = [
  'not',
  'ne',
  'contains',
  'startsWith',
  'empty',
  'hasAny',
  'hasAll',
  'fieldField',
  'valueValue',
  'money',
  'orTwoFields',
  'orRangeChild',
  'orNone',
  'orNoConstraint',
] as const;
export type Outside = (typeof OUTSIDE)[number];

export interface GenExpr {
  expr: Expr;
  /** The kinds outside design 2.4 drawn into the expression (empty: only nodes of 2.4). */
  outside: Outside[];
}

export const MAX_DEPTH = 4;

class ExprGen {
  readonly outside = new Set<Outside>();
  private readonly fields: GenField[];
  private readonly setFields: GenField[];
  private readonly rangeFields: GenField[];
  constructor(
    private readonly rng: Rng,
    type: RecordTypeDef,
    /** The chance that a node is drawn from outside design 2.4. */
    private readonly pOutside: number,
  ) {
    this.fields = fieldsOf(type);
    this.setFields = this.fields.filter(isSetField);
    this.rangeFields = this.fields.filter(isRangeField);
  }

  /** A literal (mostly fitting) or a variable (fitting by name, sometimes not). */
  private constant(cls: FieldClass): Operand {
    const { rng } = this;
    if (rng.chance(0.6)) {
      return { value: rng.chance(0.03) ? unfitOf(rng, cls) : literalOf(rng, cls) };
    }
    const fixed = FIXED_VAR[cls];
    const r = rng.next();
    if (fixed && r < 0.3) return { var: fixed };
    if (r < 0.93) return { var: rng.pick(varNames(cls)) };
    if (r < 0.96) return { var: MISSING_VAR };
    // A variable of another class: unfit by value, or a fixed class that is a type error.
    return {
      var: rng.chance(0.5)
        ? rng.pick(varNames(rng.pick(ALL_CLASSES)))
        : rng.pick(['user.id', 'now', 'today'] as VarName[]),
    };
  }

  private eq(f: GenField): ExprNode {
    const c = this.constant(f.cls);
    const field = { field: f.ref };
    return this.rng.chance(0.5)
      ? { op: 'eq', left: field, right: c }
      : { op: 'eq', left: c, right: field };
  }

  private inList(f: GenField): ExprNode {
    const n = 1 + this.rng.int(4);
    return {
      op: 'in',
      left: { field: f.ref },
      right: Array.from({ length: n }, () => this.constant(f.cls)),
    };
  }

  private range(f: GenField): ExprNode {
    const op = this.rng.pick(['lt', 'lte', 'gt', 'gte'] as const);
    const c = this.constant(f.cls);
    const field = { field: f.ref };
    return this.rng.chance(0.5) ? { op, left: field, right: c } : { op, left: c, right: field };
  }

  /** A leaf of design 2.4 on `f`: `eq` either way, `in`, or a range. */
  private leafOn(f: GenField): ExprNode {
    const kinds: ('eq' | 'in' | 'range')[] = ['eq'];
    if (has(f, 'in')) kinds.push('in');
    if (isRangeField(f)) kinds.push('range', 'range');
    const kind = this.rng.pick(kinds);
    return kind === 'eq' ? this.eq(f) : kind === 'in' ? this.inList(f) : this.range(f);
  }

  /** A field of `list`, its class drawn first so that every class gets its share. */
  private fieldIn(list: GenField[]): GenField {
    const cls = this.rng.pick([...new Set(list.map((f) => f.cls))]);
    return this.rng.pick(list.filter((f) => f.cls === cls));
  }

  /** A node that reduces to a set on `f`: `eq`, `in`, an `or` of such, an `and` with a set. */
  private setOn(f: GenField, depth: number): ExprNode {
    const r = this.rng.next();
    if (depth < MAX_DEPTH && r < 0.15) return this.orOn(f, depth);
    if (depth < MAX_DEPTH && r < 0.45) {
      const args = [this.setOn(f, depth + 1)];
      const more = 1 + this.rng.int(2);
      for (let i = 0; i < more; i++) {
        args.push(
          isRangeField(f) && this.rng.chance(0.5) ? this.range(f) : this.setOn(f, depth + 1),
        );
      }
      return { op: 'and', args: this.shuffle(args) };
    }
    return has(f, 'in') && this.rng.chance(0.4) ? this.inList(f) : this.eq(f);
  }

  private orOn(f: GenField, depth: number): ExprNode {
    const n = 1 + this.rng.int(this.rng.chance(0.5) ? 2 : 4);
    return { op: 'or', args: Array.from({ length: n }, () => this.setOn(f, depth + 1)) };
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.rng.int(i + 1);
      [list[i], list[j]] = [list[j] as T, list[i] as T];
    }
    return list;
  }

  /** Any node at `depth` (1 is the root). */
  node(depth: number): ExprNode {
    const { rng } = this;
    if (rng.chance(this.pOutside)) return this.outsideNode(depth);
    if (depth < MAX_DEPTH && rng.chance(depth === 1 ? 0.45 : 0.3)) {
      if (rng.chance(0.4)) return this.orOn(this.fieldIn(this.setFields), depth);
      if (rng.chance(0.08)) return { op: 'and', args: [] };
      const n = 1 + rng.int(3);
      if (rng.chance(0.45)) {
        // Every child on one field: intersections, sets within ranges, contradictions.
        const f = this.fieldIn(this.setFields);
        const args = Array.from({ length: n + 1 }, () =>
          isRangeField(f) && rng.chance(0.5) ? this.range(f) : this.setOn(f, depth + 1),
        );
        return { op: 'and', args };
      }
      return { op: 'and', args: Array.from({ length: n }, () => this.node(depth + 1)) };
    }
    return this.leafOn(this.fieldIn(rng.chance(0.3) ? this.rangeFields : this.setFields));
  }

  private outsideNode(depth: number): ExprNode {
    const { rng } = this;
    const kinds: Outside[] = [...OUTSIDE];
    if (depth >= MAX_DEPTH) {
      kinds.splice(kinds.indexOf('not'), 1);
      for (const k of ['orTwoFields', 'orRangeChild', 'orNoConstraint'] as const) {
        kinds.splice(kinds.indexOf(k), 1);
      }
    }
    const kind = rng.pick(kinds);
    this.outside.add(kind);
    const byOp = (op: string) => this.fields.filter((f) => has(f, op));
    switch (kind) {
      case 'not':
        return { op: 'not', arg: this.node(depth + 1) };
      case 'ne': {
        const f = rng.pick(byOp('ne'));
        return { op: 'ne', left: { field: f.ref }, right: this.constant(f.cls) };
      }
      case 'contains':
      case 'startsWith': {
        const f = rng.pick(byOp(kind));
        return { op: kind, left: { field: f.ref }, right: this.constant('text') };
      }
      case 'empty': {
        const r = rng.next();
        if (r < 0.6) return { op: 'empty', arg: { field: rng.pick(this.fields).ref } };
        return { op: 'empty', arg: this.constant(rng.pick(SET_CLASSES)) };
      }
      case 'hasAny':
      case 'hasAll': {
        const f = rng.pick(byOp(kind));
        const n = 1 + rng.int(3);
        return {
          op: kind,
          left: { field: f.ref },
          right: Array.from({ length: n }, () => this.constant('multiChoice')),
        };
      }
      case 'fieldField': {
        const a = rng.pick(this.setFields);
        const same = this.fields.filter((f) => f.cls === a.cls && has(f, 'eq'));
        const b = rng.pick(same);
        const r = rng.next();
        if (r < 0.4) return { op: 'eq', left: { field: a.ref }, right: { field: b.ref } };
        if (r < 0.7 && has(a, 'in')) {
          return {
            op: 'in',
            left: { field: a.ref },
            right: [this.constant(a.cls), { field: b.ref }],
          };
        }
        const ra = rng.pick(this.rangeFields);
        const rb = rng.pick(this.rangeFields.filter((f) => f.cls === ra.cls));
        const op = rng.pick(['lt', 'lte', 'gt', 'gte'] as const);
        return { op, left: { field: ra.ref }, right: { field: rb.ref } };
      }
      case 'valueValue': {
        const cls = rng.pick(['text', 'number', 'boolean'] as const);
        const r = rng.next();
        if (r < 0.5) {
          return { op: 'eq', left: { value: literalOf(rng, cls) }, right: this.constant(cls) };
        }
        if (r < 0.75) {
          return {
            op: 'lt',
            left: { value: literalOf(rng, 'number') },
            right: this.constant('number'),
          };
        }
        return {
          op: 'in',
          left: { value: literalOf(rng, 'text') },
          right: [this.constant('text')],
        };
      }
      case 'money': {
        const f = rng.pick(this.fields.filter((x) => x.cls === 'money'));
        const op = rng.pick(['eq', 'lt', 'lte', 'gt', 'gte'] as const);
        const c = this.constant('money');
        const field = { field: f.ref };
        return rng.chance(0.5) ? { op, left: field, right: c } : { op, left: c, right: field };
      }
      case 'orTwoFields': {
        const a = rng.pick(this.setFields);
        const b = rng.pick(this.setFields.filter((f) => f.ref !== a.ref));
        return {
          op: 'or',
          args: this.shuffle([this.setOn(a, depth + 1), this.setOn(b, depth + 1)]),
        };
      }
      case 'orRangeChild': {
        const f = rng.pick(this.rangeFields);
        return { op: 'or', args: this.shuffle([this.setOn(f, depth + 1), this.range(f)]) };
      }
      case 'orNone':
        return { op: 'or', args: [] };
      case 'orNoConstraint': {
        const f = rng.pick(this.setFields);
        return {
          op: 'or',
          args: this.shuffle([this.setOn(f, depth + 1), { op: 'and', args: [] }]),
        };
      }
    }
  }
}

/**
 * An expression over the type: every node kind of records.md §4.1, each node drawn from design
 * 2.4 about two thirds of the time (`pOutside` 1/3), operands field, literal or variable,
 * nested up to `MAX_DEPTH`.
 */
export function genExpr(rng: Rng, type: RecordTypeDef, pOutside = 1 / 3): GenExpr {
  const gen = new ExprGen(rng, type, pOutside);
  const root = gen.node(1);
  return { expr: { v: 1, root }, outside: [...gen.outside].sort() };
}

/** One case: a type, a scope, an expression and the records to evaluate it on. */
export interface GenCase extends GenExpr {
  seed: number;
  type: RecordTypeDef;
  scope: Scope;
  records: RecordRow[];
}

const TYPES = genTypes();

/** The case of one seed: everything drawn from `new Rng(seed)`. */
export function genCase(seed: number, records = 16): GenCase {
  const rng = new Rng(seed);
  const type = rng.pick(TYPES);
  const scope = genScope(rng);
  const { expr, outside } = genExpr(rng, type);
  return {
    seed,
    type,
    scope,
    expr,
    outside,
    records: Array.from({ length: records }, () => genRecord(rng, type)),
  };
}
