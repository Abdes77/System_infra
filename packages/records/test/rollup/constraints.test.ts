// TS9MS01: the exact reduction of design part 32, 2.4, case by case. Every reducible node row on
// both sample types and every field class it accepts; every non-reducible kind gives null; on
// every frozen case of expr-cases.json with a record, a reduction that is not null holds exactly
// when `evaluate` is true; `intersect` is exact. The generated comparison is TS9MS08.
import { describe, expect, it } from 'vitest';
import type {
  Expr,
  ExprNode,
  Operand,
  RecordRow,
  RecordTypeDef,
  Scope,
} from '../../src/contract.ts';
import { evaluate, parseExpr } from '../../src/expr/index.ts';
import {
  type Constraints,
  constrainedFields,
  type FieldConstraint,
  fieldTypeIn,
  holds,
  intersect,
  TOTALS_BATCH,
  TOTALS_CHECK_RECORDS,
  TOTALS_MAX_AGE_SECONDS,
  TOTALS_MAX_DIMS,
  TOTALS_MAX_MEASURES,
  TOTALS_MIN_SAVING,
  TOTALS_PLAN_FROM,
  TOTALS_REBUILD_AFTER_DAYS,
  TOTALS_ROLLUPS_PER_TENANT,
  TOTALS_ROLLUPS_PER_TYPE,
  TOTALS_SYNC_SECONDS,
  TOTALS_UNUSED_DAYS,
  toConstraints,
} from '../../src/rollup/index.ts';
import table from '../contract/expr-cases.json';
import { ref, STORAGES, sampleType, valuesById, withIds } from '../contract/support.ts';

const SCOPE = table.scope as Scope;
const USER = '018f3c00-0000-7000-8000-000000000001';
const OTHER = '018f3c00-0000-7000-8000-000000000002';

const F = (name: string): Operand => ({ field: name });
const V = (value: string | number | boolean | { amount: number; currency: string }): Operand => ({
  value,
});
const X = (name: string): Operand => ({ var: name }) as Operand;
const e = (root: ExprNode): Expr => ({ v: 1, root });
const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
const or = (...args: ExprNode[]): ExprNode => ({ op: 'or', args });
const cmp =
  (op: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'contains' | 'startsWith') =>
  (left: Operand, right: Operand): ExprNode => ({ op, left, right });
const [eq, ne, lt, lte, gt, gte] = (['eq', 'ne', 'lt', 'lte', 'gt', 'gte'] as const).map(cmp);
const inList = (left: Operand, right: Operand[]): ExprNode => ({ op: 'in', left, right });

const set = (...values: (string | number | boolean)[]): FieldConstraint => ({
  kind: 'set',
  values,
});
const range = (
  lo?: [string | number, boolean],
  hi?: [string | number, boolean],
): FieldConstraint => ({
  kind: 'range',
  ...(lo ? { lo: { v: lo[0], incl: lo[1] } } : {}),
  ...(hi ? { hi: { v: hi[0], incl: hi[1] } } : {}),
});

/** Expected constraints written under `$<key>` names, keyed by field id. */
const ids = (type: RecordTypeDef, c: Record<string, FieldConstraint>): Constraints =>
  Object.fromEntries(Object.entries(c).map(([name, fc]) => [ref(type, name), fc]));

const reduce = (type: RecordTypeDef, root: ExprNode, scope: Scope = SCOPE) =>
  toConstraints(withIds(type, e(root)), scope, fieldTypeIn(type));
const fieldsOf = (type: RecordTypeDef, root: ExprNode) =>
  constrainedFields(withIds(type, e(root)), fieldTypeIn(type));

// Two fitting values per field that `eq` reduces on: every class but money and multiChoice.
const EQ_VALUES: [
  name: string,
  value: string | number | boolean,
  other: string | number | boolean,
][] = [
  ['$text', 'Acme GmbH', 'acme'],
  ['$email', 'info@acme.example', 'a@b.example'],
  ['$phone', '+4930123456', '+1555'],
  ['$url', 'https://acme.example/about', 'https://b.example'],
  ['$number', 42.5, -7],
  ['$date', '2026-03-15', '0026-03-15'],
  ['$date_time', '2026-03-15T10:30:00.000Z', '2026-03-15T10:29:59.999Z'],
  ['$boolean', true, false],
  ['$choice', 'doing', 'todo'],
  ['$reference', '018f3c00-0000-7000-8000-0000000000a1', '018f3c00-0000-7000-8000-0000000000a0'],
  ['$user', USER, OTHER],
  ['id', '018f3c00-0000-7000-8000-0000000000f1', '018f3c00-0000-7000-8000-0000000000f2'],
  ['ownerId', USER, OTHER],
  ['createdAt', '2026-01-10T08:00:00.000Z', '2025-01-10T08:00:00.000Z'],
  ['version', 3, 10],
];
// A low and a high value per field of a range class (number, date, dateTime).
const RANGE_VALUES: [name: string, lo: string | number, hi: string | number][] = [
  ['$number', -7, 42.5],
  ['version', 1, 3],
  ['$date', '2025-12-31', '2026-03-15'],
  ['$date_time', '2025-12-31T23:59:59.999Z', '2026-03-15T10:30:00.000Z'],
  ['createdAt', '2025-12-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z'],
  ['updatedAt', '0050-01-01T00:00:00.000Z', '9999-12-31T23:59:59.999Z'],
];

describe('constants of design 2.16', () => {
  it('has the twelve values', () => {
    expect({
      TOTALS_PLAN_FROM,
      TOTALS_MAX_DIMS,
      TOTALS_MAX_MEASURES,
      TOTALS_ROLLUPS_PER_TYPE,
      TOTALS_ROLLUPS_PER_TENANT,
      TOTALS_MAX_AGE_SECONDS,
      TOTALS_SYNC_SECONDS,
      TOTALS_BATCH,
      TOTALS_MIN_SAVING,
      TOTALS_UNUSED_DAYS,
      TOTALS_REBUILD_AFTER_DAYS,
      TOTALS_CHECK_RECORDS,
    }).toEqual({
      TOTALS_PLAN_FROM: 40000,
      TOTALS_MAX_DIMS: 4,
      TOTALS_MAX_MEASURES: 10,
      TOTALS_ROLLUPS_PER_TYPE: 8,
      TOTALS_ROLLUPS_PER_TENANT: 24,
      TOTALS_MAX_AGE_SECONDS: 120,
      TOTALS_SYNC_SECONDS: 15,
      TOTALS_BATCH: 1000,
      TOTALS_MIN_SAVING: 4,
      TOTALS_UNUSED_DAYS: 7,
      TOTALS_REBUILD_AFTER_DAYS: 12,
      TOTALS_CHECK_RECORDS: 2000,
    });
  });
});

describe.each(STORAGES)('fieldTypeIn, the %s sample type', (storage) => {
  const type = sampleType(storage);
  it('types custom and system fields, and knows no other', () => {
    const typeOf = fieldTypeIn(type);
    expect(typeOf(ref(type, '$money'))).toBe('money');
    expect(typeOf('createdAt')).toBe('dateTime');
    expect(typeOf('version')).toBe('number');
    expect(typeOf('text')).toBeUndefined();
    expect(typeOf('0190a5e0-0000-7000-8000-00000000ffff')).toBeUndefined();
  });
});

describe.each(STORAGES)('reducible nodes, the %s sample type', (storage) => {
  const type = sampleType(storage);

  it.each(EQ_VALUES)('eq %s, value: a set of one, in either order', (name, value, _other) => {
    const want = ids(type, { [name]: set(value) });
    expect(reduce(type, eq(F(name), V(value)))).toEqual(want);
    expect(reduce(type, eq(V(value), F(name)))).toEqual(want);
  });

  // `boolean` has no `in` (records.md §2.1).
  it.each(EQ_VALUES.filter(([, v]) => typeof v !== 'boolean'))(
    'in %s, values: the sorted unique set',
    (name, value, other) => {
      const want = ids(type, { [name]: set(...[value, other].sort((a, b) => (a < b ? -1 : 1))) });
      expect(reduce(type, inList(F(name), [V(value), V(other), V(value)]))).toEqual(want);
    },
  );

  it.each(RANGE_VALUES)('each range operator on %s, in either order (flipped)', (name, lo, hi) => {
    const field = F(name);
    expect(reduce(type, gt(field, V(lo)))).toEqual(ids(type, { [name]: range([lo, false]) }));
    expect(reduce(type, gte(field, V(lo)))).toEqual(ids(type, { [name]: range([lo, true]) }));
    expect(reduce(type, lt(field, V(hi)))).toEqual(
      ids(type, { [name]: range(undefined, [hi, false]) }),
    );
    expect(reduce(type, lte(field, V(hi)))).toEqual(
      ids(type, { [name]: range(undefined, [hi, true]) }),
    );
    expect(reduce(type, lt(V(lo), field))).toEqual(ids(type, { [name]: range([lo, false]) }));
    expect(reduce(type, lte(V(lo), field))).toEqual(ids(type, { [name]: range([lo, true]) }));
    expect(reduce(type, gt(V(hi), field))).toEqual(
      ids(type, { [name]: range(undefined, [hi, false]) }),
    );
    expect(reduce(type, gte(V(hi), field))).toEqual(
      ids(type, { [name]: range(undefined, [hi, true]) }),
    );
    expect(reduce(type, and(gte(field, V(lo)), lt(field, V(hi))))).toEqual(
      ids(type, { [name]: range([lo, true], [hi, false]) }),
    );
  });

  it('and of none: no constraint', () => {
    expect(reduce(type, and())).toEqual({});
    expect(reduce(type, and(and(), and(and())))).toEqual({});
  });

  it('nested and: the intersection per field', () => {
    const root = and(
      and(gte(F('$number'), V(1)), and(eq(F('$text'), V('x')))),
      and(
        and(lt(F('$number'), V(5)), gt(F('$number'), V(1))),
        inList(F('$choice'), [V('done'), V('todo')]),
      ),
      eq(V('todo'), F('$choice')),
    );
    expect(reduce(type, root)).toEqual(
      ids(type, {
        $number: range([1, false], [5, false]),
        $text: set('x'),
        $choice: set('todo'),
      }),
    );
  });

  it('a set within a range keeps the values inside it', () => {
    const root = and(
      inList(F('$date'), [V('2026-01-01'), V('2026-02-01'), V('2026-03-01')]),
      gt(F('$date'), V('2026-01-01')),
    );
    expect(reduce(type, root)).toEqual(ids(type, { $date: set('2026-02-01', '2026-03-01') }));
  });

  it('or over one field: the union of its sets', () => {
    const root = or(
      eq(F('$choice'), V('todo')),
      inList(F('$choice'), [V('done'), V('todo')]),
      or(eq(V('doing'), F('$choice'))),
      and(eq(F('$choice'), V('todo')), eq(F('$choice'), V('todo'))),
    );
    expect(reduce(type, root)).toEqual(ids(type, { $choice: set('doing', 'done', 'todo') }));
    expect(reduce(type, or(eq(F('$number'), V(3)), eq(F('$number'), V(-1))))).toEqual(
      ids(type, { $number: set(-1, 3) }),
    );
    expect(reduce(type, or(eq(F('$boolean'), V(true)), eq(F('$boolean'), V(false))))).toEqual(
      ids(type, { $boolean: set(false, true) }),
    );
    const t1 = '2026-03-15T10:30:00.000Z';
    const t0 = '2026-03-15T09:00:00.000Z';
    expect(reduce(type, or(eq(F('createdAt'), V(t1)), eq(F('createdAt'), V(t0))))).toEqual({
      createdAt: set(t0, t1),
    });
  });

  it('a contradiction gives an empty set on the field', () => {
    expect(reduce(type, and(eq(F('$number'), V(1)), eq(F('$number'), V(2))))).toEqual(
      ids(type, { $number: set() }),
    );
    expect(reduce(type, and(gt(F('$number'), V(5)), lt(F('$number'), V(3))))).toEqual(
      ids(type, { $number: set() }),
    );
    expect(
      reduce(type, and(gte(F('$date'), V('2026-03-15')), lt(F('$date'), V('2026-03-15')))),
    ).toEqual(ids(type, { $date: set() }));
    expect(
      reduce(type, and(eq(F('$text'), V('a')), eq(F('$text'), V('b')), eq(F('$user'), V(USER)))),
    ).toEqual(ids(type, { $text: set(), $user: set(USER) }));
    expect(
      reduce(type, or(and(gt(F('$number'), V(5)), lt(F('$number'), V(3))), eq(F('$number'), V(4)))),
    ).toEqual(ids(type, { $number: set(4) }));
  });

  it('variables with a fitting value are values', () => {
    expect(reduce(type, eq(F('ownerId'), X('user.id')))).toEqual({ ownerId: set(USER) });
    expect(reduce(type, inList(F('$user'), [X('vars.owner'), V(OTHER)]))).toEqual(
      ids(type, { $user: set(USER, OTHER) }),
    );
    expect(reduce(type, gte(F('$date'), X('today')))).toEqual(
      ids(type, { $date: range(['2026-03-15', true]) }),
    );
    expect(reduce(type, lt(X('now'), F('updatedAt')))).toEqual({
      updatedAt: range(['2026-03-15T12:00:00.000Z', false]),
    });
    expect(reduce(type, eq(F('$choice'), X('page.status')))).toEqual(
      ids(type, { $choice: set('doing') }),
    );
    expect(reduce(type, lte(F('$number'), X('page.limit')))).toEqual(
      ids(type, { $number: range(undefined, [40, true]) }),
    );
    expect(reduce(type, eq(F('$date'), X('vars.day')))).toEqual(
      ids(type, { $date: set('2026-03-15') }),
    );
  });
});

describe.each(STORAGES)('not reducible, the %s sample type', (storage) => {
  const type = sampleType(storage);
  const noUser: Scope = { ...SCOPE, user: { id: null } };
  const cases: [string, ExprNode, Scope?][] = [
    ['not', { op: 'not', arg: eq(F('$text'), V('a')) }],
    ['ne', ne(F('$text'), V('a'))],
    ['contains', cmp('contains')(F('$text'), V('a'))],
    ['startsWith', cmp('startsWith')(F('$text'), V('a'))],
    ['empty of a field', { op: 'empty', arg: F('$text') }],
    ['empty of a value', { op: 'empty', arg: V('a') }],
    ['hasAny', { op: 'hasAny', left: F('$multi_choice'), right: [V('red')] }],
    ['hasAll', { op: 'hasAll', left: F('$multi_choice'), right: [V('red')] }],
    ['eq field, field', eq(F('$text'), F('$email'))],
    ['lt field, field', lt(F('createdAt'), F('updatedAt'))],
    ['gte field, field (one field)', gte(F('$number'), F('$number'))],
    ['in with a field entry', inList(F('$text'), [V('a'), F('$email')])],
    ['in with a value on the left', inList(V('a'), [F('$text')])],
    ['eq value, value', eq(V('a'), V('a'))],
    ['lt value, value', lt(V(1), V(2))],
    ['or over two fields', or(eq(F('$text'), V('a')), eq(F('$email'), V('a')))],
    ['or of none', or()],
    ['or with a range child', or(eq(F('$number'), V(1)), gt(F('$number'), V(5)))],
    ['or with a child of no constraint', or(eq(F('$number'), V(1)), and())],
    ['or with a child on two fields', or(and(eq(F('$text'), V('a')), eq(F('$email'), V('b'))))],
    ['or with a child not reducible', or(eq(F('$text'), V('a')), ne(F('$text'), V('b')))],
    ['and with a child not reducible', and(eq(F('$text'), V('a')), ne(F('$text'), V('b')))],
    ['eq on a money field', eq(F('$money'), V({ amount: 100, currency: 'EUR' }))],
    ['eq on a money field, value first', eq(V({ amount: 100, currency: 'EUR' }), F('$money'))],
    ['gte on a money field', gte(F('$money'), V({ amount: 100, currency: 'EUR' }))],
    ['lt on a money field, value first', lt(V({ amount: 100, currency: 'EUR' }), F('$money'))],
    ['a money variable', eq(F('$money'), X('vars.amount'))],
    ['a missing variable', eq(F('$text'), X('vars.missing'))],
    ['a missing variable, value first', eq(X('vars.missing'), F('$text'))],
    ['a null variable', eq(F('$choice'), X('page.nothing'))],
    ['an unfit variable', eq(F('$number'), X('vars.name'))],
    ['an unfit variable in a range', gt(F('$date'), X('vars.name'))],
    ['an unfit variable in a range, value first', lt(X('page.limit'), F('$date'))],
    ['a missing entry of in', inList(F('$text'), [V('a'), X('vars.missing')])],
    ['user.id without a user', eq(F('ownerId'), X('user.id')), noUser],
    [
      'user.id without a user in or',
      or(eq(F('ownerId'), X('user.id')), eq(F('ownerId'), V(USER))),
      noUser,
    ],
    ['today without a value', gte(F('$date'), X('today')), { user: { id: USER }, now: 'never' }],
    ['an unknown field (ExprError)', eq(F('0190a5e0-0000-7000-8000-00000000ffff'), V('a'))],
    ['a literal of another class (ExprError)', eq(F('$number'), V('x'))],
    ['an operator the type has not (ExprError)', lt(F('$text'), V('a'))],
    ['a range on a choice (ExprError)', gte(F('$choice'), V('a'))],
    ['a variable of a fixed other class (ExprError)', eq(F('$date'), X('now'))],
    ['an eq on a long text (ExprError)', eq(F('$long_text'), V('a'))],
  ];
  it.each(cases)('%s gives null', (_name, root, scope) => {
    expect(reduce(type, root, scope)).toBeNull();
  });

  it('an expression of unknown shape gives null', () => {
    const typeOf = fieldTypeIn(type);
    expect(
      toConstraints({ v: 1, root: { op: 'between' } } as unknown as Expr, SCOPE, typeOf),
    ).toBeNull();
    expect(toConstraints({ v: 2, root: and() } as unknown as Expr, SCOPE, typeOf)).toBeNull();
    expect(
      toConstraints(
        { v: 1, root: { op: 'eq', left: F('$text'), right: V('a'), extra: 1 } } as unknown as Expr,
        SCOPE,
        typeOf,
      ),
    ).toBeNull();
    expect(
      constrainedFields({ v: 1, root: { op: 'between' } } as unknown as Expr, typeOf),
    ).toBeNull();
  });

  it('an error that is not an ExprError is rethrown', () => {
    const boom = () => {
      throw new RangeError('boom');
    };
    expect(() => toConstraints(e(eq(F('x'), V('a'))), SCOPE, boom)).toThrow(RangeError);
  });
});

describe.each(STORAGES)('constrainedFields, the %s sample type', (storage) => {
  const type = sampleType(storage);
  const sorted = (...names: string[]) => names.map((n) => ref(type, n)).sort();

  it('takes every variable as some value, whatever its value', () => {
    const root = and(
      eq(F('$choice'), X('vars.missing')),
      gte(F('$date'), X('today')),
      inList(F('$user'), [X('user.id'), X('page.nothing'), V(USER)]),
      or(eq(F('$text'), X('page.status')), eq(F('$text'), V('a'))),
      lt(X('now'), F('createdAt')),
      lte(F('$number'), X('vars.name')),
    );
    expect(fieldsOf(type, root)).toEqual({
      sets: sorted('$choice', '$user', '$text'),
      ranges: sorted('$date', 'createdAt', '$number'),
    });
  });

  it('gives the same fields as toConstraints where every value is known', () => {
    const root = and(
      eq(F('$choice'), V('todo')),
      and(gte(F('$number'), V(1)), lt(F('$number'), V(5))),
      and(gt(F('$date'), V('2026-03-01')), eq(F('$date'), V('2026-03-02'))),
      and(gt(F('version'), V(5)), lt(F('version'), V(3))),
    );
    const c = reduce(type, root) as Constraints;
    const kinds = (kind: string) =>
      Object.keys(c)
        .filter((k) => c[k]?.kind === kind)
        .sort();
    expect(fieldsOf(type, root)).toEqual({ sets: kinds('set'), ranges: kinds('range') });
    expect(fieldsOf(type, root)).toEqual({
      sets: sorted('$choice', '$date', 'version'),
      ranges: sorted('$number'),
    });
  });

  it('a set and a range with a variable on one field is a set', () => {
    expect(fieldsOf(type, and(eq(F('$number'), X('vars.x')), gt(F('$number'), V(1))))).toEqual({
      sets: sorted('$number'),
      ranges: [],
    });
    expect(
      fieldsOf(type, and(gt(F('$number'), X('vars.x')), lt(F('$number'), X('vars.y')))),
    ).toEqual({
      sets: [],
      ranges: sorted('$number'),
    });
    expect(fieldsOf(type, and())).toEqual({ sets: [], ranges: [] });
  });

  it.each<[string, ExprNode]>([
    ['not', { op: 'not', arg: eq(F('$text'), X('vars.x')) }],
    ['ne', ne(F('$text'), X('vars.x'))],
    ['money', eq(F('$money'), X('vars.amount'))],
    ['or over two fields', or(eq(F('$text'), X('vars.x')), eq(F('$email'), X('vars.x')))],
    ['or with a range child', or(eq(F('$number'), X('vars.x')), gt(F('$number'), X('vars.x')))],
    ['or of none', or()],
    ['a variable of a fixed other class', eq(F('$date'), X('now'))],
    ['field against field', eq(F('$text'), F('$email'))],
  ])('%s gives null', (_name, root) => {
    expect(fieldsOf(type, root)).toBeNull();
  });
});

describe.each(STORAGES)('expr-cases.json, the %s sample type', (storage) => {
  const type = sampleType(storage);
  const records: Record<string, { values: object }> = table.records;
  const typed = table.cases.filter(
    (c): c is typeof c & { record: string; expected: boolean } =>
      c.record !== null && typeof c.expected === 'boolean',
  );

  it('a reduction that is not null holds exactly when evaluate is true', () => {
    let reduced = 0;
    for (const c of typed) {
      const spec = records[c.record];
      if (!spec) throw new Error(`no record ${c.record}`);
      const row = { ...spec, values: valuesById(type, spec.values) } as unknown as RecordRow;
      const scope = (c.scope ?? table.scope) as Scope;
      const expr = parseExpr(withIds(type, c.expr));
      const constraints = toConstraints(expr, scope, fieldTypeIn(type));
      if (constraints === null) continue;
      reduced += 1;
      expect(evaluate(expr, { type, row }, scope), c.name).toBe(c.expected);
      expect(holds(constraints, row, type), c.name).toBe(c.expected);
    }
    expect(reduced).toBeGreaterThanOrEqual(50);
  });

  it('a case that is an ExprError on a record gives null', () => {
    for (const c of table.cases) {
      // Without a record every field is unknown; the reduction always has the type's fields.
      if (typeof c.expected === 'boolean' || c.record === null) continue;
      let expr: Expr;
      try {
        expr = parseExpr(withIds(type, c.expr));
      } catch {
        continue;
      }
      const scope = (c.scope ?? table.scope) as Scope;
      expect(toConstraints(expr, scope, fieldTypeIn(type)), c.name).toBeNull();
    }
  });
});

describe.each(STORAGES)('holds, the %s sample type', (storage) => {
  const type = sampleType(storage);
  const row = (values: object, system: Partial<RecordRow> = {}) =>
    ({ ...system, values: valuesById(type, values) }) as RecordRow;

  it('a field without a value satisfies no constraint', () => {
    expect(holds(ids(type, { $number: range([0, true]) }), row({}), type)).toBe(false);
    expect(holds(ids(type, { $text: set('a') }), row({}), type)).toBe(false);
    expect(holds({ ownerId: set(USER) }, row({}, { ownerId: null }), type)).toBe(false);
    expect(holds({}, row({}), type)).toBe(true);
  });

  it('reads and compares as evaluate does', () => {
    const r = row(
      { number: 5, date: '2026-03-15', date_time: '2026-03-15T10:30:00.000Z' },
      {
        createdAt: '2026-01-10T08:00:00.000Z',
      },
    );
    expect(holds(ids(type, { $number: range([5, true], [5, true]) }), r, type)).toBe(true);
    expect(holds(ids(type, { $number: range([5, false]) }), r, type)).toBe(false);
    expect(holds(ids(type, { $number: range(undefined, [5, false]) }), r, type)).toBe(false);
    expect(holds(ids(type, { $date: set('2026-03-14', '2026-03-15') }), r, type)).toBe(true);
    expect(
      holds(
        ids(type, {
          $date_time: range(
            ['2026-03-15T10:00:00.000Z', true],
            ['2026-03-15T11:00:00.000Z', false],
          ),
        }),
        r,
        type,
      ),
    ).toBe(true);
    expect(holds({ createdAt: set('2026-01-10T08:00:00.000Z') }, r, type)).toBe(true);
    expect(holds(ids(type, { $number: set(5), $date: set() }), r, type)).toBe(false);
    expect(holds(ids(type, { $number: range(['5', true]) }), row({ number: '5' }), type)).toBe(
      false,
    );
  });
});

describe('intersect', () => {
  const a = 'a';
  const b = 'b';

  it('set and set: the common values', () => {
    expect(intersect({ [a]: set(1, 2, 3) }, { [a]: set(2, 3, 4) })).toEqual({ [a]: set(2, 3) });
    expect(intersect({ [a]: set('x', 'y') }, { [a]: set('y') })).toEqual({ [a]: set('y') });
    expect(intersect({ [a]: set(false, true) }, { [a]: set(true) })).toEqual({ [a]: set(true) });
  });

  it('set and range: the values inside, either order', () => {
    const r = range([2, true], [4, false]);
    expect(intersect({ [a]: set(1, 2, 3, 4) }, { [a]: r })).toEqual({ [a]: set(2, 3) });
    expect(intersect({ [a]: r }, { [a]: set(1, 2, 3, 4) })).toEqual({ [a]: set(2, 3) });
    expect(intersect({ [a]: set('2026-01-01') }, { [a]: range(['2026-01-01', false]) })).toBe(
      'empty',
    );
    expect(
      intersect(
        { [a]: set('2026-03-15T10:00:00.000Z', '2026-03-15T11:00:00.000Z') },
        {
          [a]: range(undefined, ['2026-03-15T11:00:00.000Z', false]),
        },
      ),
    ).toEqual({ [a]: set('2026-03-15T10:00:00.000Z') });
  });

  it('range and range: the tighter end, exclusive winning a tie', () => {
    expect(intersect({ [a]: range([1, true]) }, { [a]: range(undefined, [5, true]) })).toEqual({
      [a]: range([1, true], [5, true]),
    });
    expect(
      intersect({ [a]: range([1, true], [9, false]) }, { [a]: range([3, false], [5, true]) }),
    ).toEqual({
      [a]: range([3, false], [5, true]),
    });
    const mixes: [boolean, boolean, boolean][] = [
      [true, true, true],
      [true, false, false],
      [false, true, false],
      [false, false, false],
    ];
    for (const [x, y, want] of mixes) {
      expect(intersect({ [a]: range([2, x]) }, { [a]: range([2, y]) })).toEqual({
        [a]: range([2, want]),
      });
      expect(
        intersect({ [a]: range(undefined, [7, x]) }, { [a]: range(undefined, [7, y]) }),
      ).toEqual({
        [a]: range(undefined, [7, want]),
      });
      const meet = intersect({ [a]: range([3, x]) }, { [a]: range(undefined, [3, y]) });
      expect(meet).toEqual(want ? { [a]: range([3, true], [3, true]) } : 'empty');
    }
    expect(
      intersect({ [a]: range(['2026-01-01', true]) }, { [a]: range(['2026-02-01', false]) }),
    ).toEqual({
      [a]: range(['2026-02-01', false]),
    });
  });

  it('fields on one side only are kept; keys are sorted', () => {
    const out = intersect({ [b]: set(1) }, { [a]: range([0, true]) });
    expect(out).toEqual({ [a]: range([0, true]), [b]: set(1) });
    expect(Object.keys(out)).toEqual([a, b]);
    expect(intersect({}, {})).toEqual({});
  });

  it("'empty' when some field can hold no value", () => {
    expect(intersect({ [a]: set(1) }, { [a]: set(2), [b]: set(1) })).toBe('empty');
    expect(intersect({ [a]: set(1) }, { [a]: range([1, false]) })).toBe('empty');
    expect(intersect({ [a]: range([5, true]) }, { [a]: range(undefined, [4, true]) })).toBe(
      'empty',
    );
    expect(intersect({ [a]: set() }, {})).toBe('empty');
    expect(intersect({ [b]: set(1) }, { [a]: set() })).toBe('empty');
  });

  it('does not change its arguments', () => {
    const x: Constraints = { [a]: range([1, true]), [b]: set(1, 2) };
    const y: Constraints = { [a]: range([2, false]), [b]: set(2) };
    const before = JSON.stringify([x, y]);
    const out = intersect(x, y);
    expect(JSON.stringify([x, y])).toBe(before);
    if (out !== 'empty') (out[a] as { lo: { v: number } }).lo.v = 99;
    expect(JSON.stringify([x, y])).toBe(before);
  });
});
