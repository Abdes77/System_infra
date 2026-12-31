// The cases of the permission matrix of part 32 (docs/design/part-32.md 5.3 "K2" and 2.4;
// docs/contracts/permissions.md §3, §5.2; records.md §6.7) and the reference model that says what
// each of them must give. The model reads the roles themselves, evaluates their conditions on the
// rows it holds, and groups, adds up and orders the rows a caller may read; it uses neither
// `buildAccessPolicy`, the record store nor anything of the stored totals (no matcher, no
// reduction of conditions). Whether stored totals can answer a query is decided here from the
// words of design 2.4 over the two definitions of `STORED`.
//
// The matrix: role set (those of the frozen matrix, and five that read by the owner, by two
// choices, by a field they hide, and by two fields) × query × source (live, stored).
import type { Expr, ExprNode, RecordTypeDef } from '@erp/records';
import type { RoleDef, TypeRule } from '../../src/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { ALLOW, eq, fieldId, OTHER, OWN, USER, when } from '../contract/support.ts';

export type Storage = 'json' | 'table';

// ---------- the rows ----------

interface Money {
  amount: number;
  currency: string;
}
export interface Row {
  ownerId: string | null;
  createdAt: string;
  deleted: boolean;
  /** By field key; a field without a value is absent. */
  values: { choice?: string; number?: number; money?: Money; date?: string };
}

const CHOICES = ['todo', 'doing', 'done'] as const;
const two = (n: number) => String(n).padStart(2, '0');

/** 48 records, every field missing in some, two deleted; the amounts differ per storage. */
export const rowsOf = (storage: Storage): Row[] =>
  Array.from({ length: 48 }, (_, i) => ({
    ownerId: i % 5 === 4 ? null : i % 2 === 0 ? USER : OTHER,
    createdAt: `2026-${two((i % 4) + 1)}-${two((i % 9) + 10)}T${two(i % 24)}:${two((i * 13) % 60)}:07.250Z`,
    deleted: i === 5 || i === 18,
    values: {
      ...(i % 7 === 0 ? {} : { choice: CHOICES[i % 3] as string }),
      ...(i % 6 === 5 ? {} : { number: i + (storage === 'json' ? 1 : 1000) }),
      ...(i % 4 === 3
        ? {}
        : {
            money: {
              amount: (storage === 'json' ? 100 : 7000) + i * i,
              currency: i % 5 < 2 ? 'USD' : 'EUR',
            },
          }),
      ...(i % 8 === 7 ? {} : { date: `2026-${two((i % 5) + 1)}-${two(((i * 3) % 27) + 1)}` }),
    },
  }));

// ---------- the stored totals ----------

/** A field of a query: the key of a type's field, or a system field. */
type Key = 'choice' | 'number' | 'money' | 'date' | 'text' | 'ownerId' | 'createdAt';

/** The definitions the test builds, once each: the same dimensions and measures, two date fields. */
export const STORED = [
  { date: 'date', grain: 'day', dims: ['ownerId', 'choice'], measures: ['number', 'money'] },
  { date: 'createdAt', grain: 'hour', dims: ['ownerId', 'choice'], measures: ['number', 'money'] },
] as const;

// ---------- the queries ----------

export interface QuerySpec {
  name: string;
  measures: { fn: 'count' | 'sum' | 'avg'; field?: 'number' | 'money' }[];
  groupBy?: { field: Key; period?: 'month' };
  filter?:
    | { op: 'eq'; field: Key; value: string }
    | { op: 'in'; field: Key; values: string[] }
    | { op: 'gte'; field: Key; value: number }
    /** From `from` on, up to and with `to`: whole days of a date field. */
    | { op: 'days'; field: 'date'; from: string; to: string }
    /** From `from` on, up to but without `to`. */
    | { op: 'instants'; field: 'createdAt'; from: string; to: string };
}

const COUNT = { fn: 'count' } as const;
const SUM = { fn: 'sum', field: 'number' } as const;
const SUM_MONEY = { fn: 'sum', field: 'money' } as const;
const AVG_MONEY = { fn: 'avg', field: 'money' } as const;
const DAYS = { op: 'days', field: 'date', from: '2026-02-05', to: '2026-04-10' } as const;
const HOURS = {
  op: 'instants',
  field: 'createdAt',
  from: '2026-01-14T06:00:00.000Z',
  to: '2026-03-15T14:00:00.000Z',
} as const;

export const QUERIES: QuerySpec[] = [
  { name: 'count', measures: [COUNT] },
  { name: 'sum of the number', measures: [SUM] },
  { name: 'sum of the money', measures: [COUNT, SUM_MONEY] },
  { name: 'average of the money', measures: [AVG_MONEY] },
  { name: 'by choice', measures: [COUNT, SUM], groupBy: { field: 'choice' } },
  { name: 'by owner', measures: [COUNT, SUM], groupBy: { field: 'ownerId' } },
  {
    name: 'by month of the date',
    measures: [COUNT, SUM],
    groupBy: { field: 'date', period: 'month' },
  },
  {
    name: 'average of the money by month of the date',
    measures: [AVG_MONEY],
    groupBy: { field: 'date', period: 'month' },
  },
  {
    name: 'by month of createdAt',
    measures: [COUNT, SUM],
    groupBy: { field: 'createdAt', period: 'month' },
  },
  {
    name: 'choice eq',
    measures: [COUNT, SUM],
    filter: { op: 'eq', field: 'choice', value: 'todo' },
  },
  {
    name: 'choice in',
    measures: [COUNT, SUM],
    filter: { op: 'in', field: 'choice', values: ['doing', 'done'] },
  },
  {
    name: 'owner eq, by choice',
    measures: [COUNT],
    groupBy: { field: 'choice' },
    filter: { op: 'eq', field: 'ownerId', value: OTHER },
  },
  { name: 'whole days', measures: [COUNT, SUM], filter: DAYS },
  { name: 'whole hours', measures: [COUNT, SUM], filter: HOURS },
  {
    name: 'a range not on an hour',
    measures: [COUNT, SUM],
    filter: { ...HOURS, from: '2026-01-14T06:30:00.000Z' },
  },
  {
    name: 'whole hours by month of the date',
    measures: [COUNT],
    groupBy: { field: 'date', period: 'month' },
    filter: HOURS,
  },
  { name: 'by a field not stored', measures: [COUNT], groupBy: { field: 'text' } },
  {
    name: 'a filter on a measured field',
    measures: [COUNT],
    filter: { op: 'gte', field: 'number', value: 20 },
  },
];

// ---------- the role sets ----------

const roleId = (n: number) =>
  `0190d000-0000-7000-8000-0000000032${n.toString(16).padStart(2, '0')}`;

/** The role sets of the frozen matrix and those of design 5.3 that it lacks. */
export function part32RoleSets(type: RecordTypeDef): Record<string, RoleDef[]> {
  const choice = fieldId(type, 'choice');
  const role = (n: number, rule: TypeRule): RoleDef => ({
    id: roleId(n),
    grants: {},
    rules: { [type.id]: rule },
  });
  const own = role(1, {
    read: OWN,
    update: OWN,
    fields: { [fieldId(type, 'number')]: 'readonly' },
  });
  const done = role(2, { read: when(eq(choice, { value: 'done' })) });
  const blind = role(3, {
    read: when(eq(choice, { value: 'todo' })),
    fields: { [choice]: 'hidden' },
  });
  const frozen = roleSets(type);
  const clerk = frozen.clerk as RoleDef[];
  return {
    ...frozen,
    'own records': [own],
    'own records and viewer': [own, ...(frozen.viewer as RoleDef[])],
    'clerk and done': [...clerk, done],
    'rule on a field it hides': [blind],
    'own records and clerk': [own, ...clerk],
  };
}

// ---------- the reference model ----------

const fieldValue = (row: Row, key: Key): unknown =>
  key === 'ownerId' || key === 'createdAt'
    ? row[key]
    : ((row.values as Record<string, unknown>)[key] ?? null);

/** The two conditions the roles use: `<field> = <literal>` and `ownerId = user.id`. */
function condition(type: RecordTypeDef, expr: Expr): { key: Key; value: string } {
  const node = expr.root as ExprNode & { left?: unknown; right?: unknown };
  const left = node.left as { field?: string } | undefined;
  const right = node.right as { var?: string; value?: unknown } | undefined;
  if (node.op !== 'eq' || !left?.field || !right) throw new Error('part 32: unknown condition');
  if (left.field === 'ownerId' && right.var === 'user.id') return { key: 'ownerId', value: USER };
  if (left.field === fieldId(type, 'choice') && typeof right.value === 'string') {
    return { key: 'choice', value: right.value };
  }
  throw new Error('part 32: unknown condition');
}

function model(roles: readonly RoleDef[], type: RecordTypeDef) {
  const reading = roles
    .map((r) => r.rules[type.id] ?? {})
    .filter((rule) => rule.read?.allow === true);
  /** One role without a condition reads everything; else the conditions, any of which admits. */
  const everything = reading.some((r) => r.read?.when === undefined);
  const scope = everything ? [] : reading.map((r) => condition(type, r.read?.when as Expr));
  return {
    readsType: reading.length > 0,
    readable: (row: Row) =>
      !row.deleted && (everything || scope.some((c) => fieldValue(row, c.key) === c.value)),
    /** The fields the rows a caller reads depend on. */
    scopeFields: [...new Set(scope.map((c) => c.key))],
    hidden: (key: Key) =>
      key !== 'ownerId' &&
      key !== 'createdAt' &&
      reading.every((r) => r.fields?.[fieldId(type, key)] === 'hidden'),
  };
}

function passes(row: Row, filter: QuerySpec['filter']): boolean {
  if (!filter) return true;
  const v = fieldValue(row, filter.field);
  if (v === null) return false;
  switch (filter.op) {
    case 'eq':
      return v === filter.value;
    case 'in':
      return filter.values.includes(v as string);
    case 'gte':
      return (v as number) >= filter.value;
    case 'days':
      return (v as string) >= filter.from && (v as string) <= filter.to;
    case 'instants':
      return (v as string) >= filter.from && (v as string) < filter.to;
  }
}

type Value = number | null | Money[];

/** A measure over some rows (records.md §6.7, "Values"). */
function measured(rows: readonly Row[], { fn, field }: QuerySpec['measures'][number]): Value {
  if (fn === 'count') return rows.length;
  if (field === 'number') {
    const all = rows.flatMap((r) => r.values.number ?? []);
    const sum = all.reduce((s, n) => s + n, 0);
    return fn === 'sum' ? sum : all.length === 0 ? null : sum / all.length;
  }
  const all = rows.flatMap((r) => r.values.money ?? []);
  return [...new Set(all.map((m) => m.currency))].sort().map((currency) => {
    const of = all.filter((m) => m.currency === currency);
    const sum = of.reduce((s, m) => s + m.amount, 0);
    // The amounts are positive, so half away from zero is half up.
    return { currency, amount: fn === 'sum' ? sum : Math.round(sum / of.length) };
  });
}

export interface Group {
  key: string | null;
  values: Value[];
}

/** The groups of a query over the rows given, by key ascending, those without a value last. */
function groupsOf(q: QuerySpec, rows: readonly Row[]): Group[] {
  const values = (of: readonly Row[]) => q.measures.map((m) => measured(of, m));
  const by = q.groupBy;
  if (!by) return [{ key: null, values: values(rows) }];
  const keyOf = (row: Row): string | null => {
    const v = fieldValue(row, by.field) as string | null;
    return v !== null && by.period === 'month' ? `${v.slice(0, 7)}-01` : v;
  };
  // A choice is ordered by its options, everything else here by its text.
  const place = (key: string | null) => {
    if (key === null) return '~';
    return by.field === 'choice' ? String(CHOICES.indexOf(key as 'todo')) : key;
  };
  return [...new Set(rows.map(keyOf))]
    .sort((a, b) => (place(a) < place(b) ? -1 : 1))
    .map((key) => ({ key, values: values(rows.filter((r) => keyOf(r) === key)) }));
}

/**
 * Design 2.4: the caller's rule and the filter must each be sets of values of dimensions, or a range
 * of the definition's date field on its bucket boundaries (a condition over two fields is neither);
 * the group must be a dimension or a period of that date field; every measured field must be stored.
 */
function storedCanAnswer(q: QuerySpec, scopeFields: readonly Key[]): boolean {
  if (scopeFields.length > 1) return false;
  return STORED.some((def) => {
    const isDim = (key: Key) => (def.dims as readonly Key[]).includes(key);
    const wholeHour = (at: string) => at.endsWith(':00:00.000Z');
    const { filter, groupBy } = q;
    const filterFits =
      !filter ||
      ((filter.op === 'eq' || filter.op === 'in') && isDim(filter.field)) ||
      (filter.op === 'days' && def.date === filter.field) ||
      (filter.op === 'instants' &&
        def.date === filter.field &&
        wholeHour(filter.from) &&
        wholeHour(filter.to));
    const groupFits =
      !groupBy || (groupBy.period ? groupBy.field === def.date : isDim(groupBy.field));
    return (
      scopeFields.every(isDim) &&
      filterFits &&
      groupFits &&
      q.measures.every((m) => !m.field || def.measures.includes(m.field))
    );
  });
}

export type Outcome =
  | { kind: 'forbidden' }
  | { kind: 'unknown_field'; path: 'measures' | 'groupBy' | 'filter' }
  /** `stored`: the answer comes from stored totals and says so (`computedAt`). */
  | { kind: 'totals'; groups: Group[]; stored: boolean };

function outcomeOf(
  q: QuerySpec,
  roles: readonly RoleDef[],
  type: RecordTypeDef,
  rows: readonly Row[],
  source: Source,
): Outcome {
  const m = model(roles, type);
  if (!m.readsType) return { kind: 'forbidden' };
  if (q.measures.some((x) => x.field && m.hidden(x.field))) {
    return { kind: 'unknown_field', path: 'measures' };
  }
  if (q.groupBy && m.hidden(q.groupBy.field)) return { kind: 'unknown_field', path: 'groupBy' };
  if (q.filter && m.hidden(q.filter.field)) return { kind: 'unknown_field', path: 'filter' };
  return {
    kind: 'totals',
    groups: groupsOf(
      q,
      rows.filter((r) => m.readable(r) && passes(r, q.filter)),
    ),
    stored: source === 'stored' && storedCanAnswer(q, m.scopeFields),
  };
}

// ---------- the cases ----------

export const SOURCES = ['live', 'stored'] as const;
export type Source = (typeof SOURCES)[number];
export interface Part32Case {
  title: string;
  set: string;
  roles: RoleDef[];
  query: QuerySpec;
  source: Source;
  expected: Outcome;
}

/** Every case of one storage setting: role set × query × source. */
export function part32Cases(type: RecordTypeDef, storage: Storage): Part32Case[] {
  const rows = rowsOf(storage);
  return Object.entries(part32RoleSets(type)).flatMap(([set, roles]) =>
    QUERIES.flatMap((query) =>
      SOURCES.map((source) => ({
        title: `${set}: ${query.name}, ${source}`,
        set,
        roles,
        query,
        source,
        expected: outcomeOf(query, roles, type, rows, source),
      })),
    ),
  );
}

/** A role that reads everything, for the person whose role is taken away. */
export const READER: (type: RecordTypeDef) => RoleDef = (type) => ({
  id: roleId(9),
  grants: {},
  rules: { [type.id]: { read: ALLOW } },
});
