// The cases of the report permission matrix of part 10B (docs/design/part-10.md section 5, T10B,
// "K2 cases"; 2.22, 2.25; docs/contracts/permissions.md §3) and the reference model that says
// what each of them must give. Built like `part-10a-oracle.ts`: the model reads the role itself,
// evaluates its read condition on the record values it holds, groups and adds up the rows it
// admits, and applies the rules of the design and of permissions.md §3 as written:
// - a type the role may not read: `FORBIDDEN` for every store query (§3.1), an empty sheet;
// - a read condition: totals and lists count and show only the rows it admits (§3.2);
// - a hidden field named by a query (measure, `groupBy`, `thenBy`, sort, filter): `unknown_field`
//   at that place (§3.5), whatever the data; a list query does not name its columns, and a hidden
//   column is absent from every row (§3.4);
// - the spreadsheet is the page the person sees (step TUI10S04; design section 11, "Corrections"):
//   a hidden `groupBy`, `thenBy` or only measure takes the block, and so does a type the role may
//   not read: no sheet, no title, no heading of it; a hidden measure beside others and a hidden
//   list column take their column alone, heading included; no notice counts or names any of it.
//   When no sheet is left the workbook is one empty sheet with the page's title.
// It uses neither `buildAccessPolicy`, the record store, `@erp/print` nor any source file of the
// server package.
//
// The matrix: read rule {allowed, by condition true, by condition false, denied} × the field of
// the case {measure, groupBy, thenBy, list column} in the blocks that hold it × mode {visible,
// hidden} × block {report.table, report.pivot, report.chart, report.compare, report.list} × path
// {screen, spreadsheet}. One role per person: the read rule on the reported type, and at most one
// hidden field (the case's field when its mode is hidden).
import type { AccessRule, ExprNode, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { RoleDef, TypeRule } from '../../src/index.ts';
import { ALLOW, eq, STORAGES, when } from '../contract/support.ts';

export const READ_RULES = ['allowed', 'by condition true', 'by condition false', 'denied'] as const;
export type ReadRule = (typeof READ_RULES)[number];
export const FIELD_ROLES = ['measure', 'groupBy', 'thenBy', 'list column'] as const;
export type FieldRole = (typeof FIELD_ROLES)[number];
export const FIELD_MODES = ['visible', 'hidden'] as const;
export type FieldMode = (typeof FIELD_MODES)[number];
export const BLOCKS = [
  'report.table',
  'report.pivot',
  'report.chart',
  'report.compare',
  'report.list',
] as const;
export type Block = (typeof BLOCKS)[number];
export const PATHS = ['screen', 'spreadsheet'] as const;
export type ReportPath = (typeof PATHS)[number];
export type Storage = (typeof STORAGES)[number];

/** The fields each block holds (design 4.3): `thenBy` is the pivot's columns, the chart's series. */
export const BLOCK_FIELDS: Record<Block, readonly FieldRole[]> = {
  'report.table': ['measure', 'groupBy', 'thenBy'],
  'report.pivot': ['measure', 'groupBy', 'thenBy'],
  'report.chart': ['measure', 'groupBy', 'thenBy'],
  'report.compare': ['measure'],
  'report.list': ['list column'],
};

/** The field key each role names in every block. */
export const FIELD_KEY: Record<FieldRole, string> = {
  measure: 'amount',
  groupBy: 'stage',
  thenBy: 'region',
  'list column': 'code',
};

/** The email of the records the read condition admits; the condition "false" asks for another. */
export const SEEN = 'seen@example.com';
const ELSEWHERE = 'elsewhere@example.com';
const NOBODY = 'nobody@example.com';

/** The page variables of the comparison, and the range a year earlier (design 4.3). */
export const RANGE = { from: '2026-01-01', to: '2026-12-31' } as const;

// ---------- the schema ----------

const id = (n: number) => `0190da1b-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
/** Tenant objects carry the tenant prefix (configuration.md); the schema uses the same keys. */
export const keyOf = (k: string) => `x_${k}`;

function typeOf(storage: Storage): RecordTypeDef {
  const base = storage === 'json' ? 0x100 : 0x200;
  const table = storage === 'table';
  const field = (n: number, key: string, type: FieldDef['type'], column?: string) =>
    ({
      id: id(base + n),
      key: keyOf(key),
      type,
      ...(table && column ? { column } : {}),
    }) as FieldDef;
  return {
    id: id(base),
    key: keyOf(`r10b_${storage}`),
    storage,
    ...(table ? { table: 'rt_sample' } : {}),
    labelFieldId: id(base + 1),
    fields: [
      field(1, 'title', 'text', 'c_text'),
      field(2, 'code', 'text'),
      field(3, 'email', 'email'),
      field(4, 'stage', 'text'),
      field(5, 'region', 'text'),
      field(6, 'amount', 'number', 'c_numeric'),
      field(7, 'closed', 'date', 'c_date'),
    ],
  };
}

/** The reported type of each storage setting, as one schema. */
export function part10bSchema(): SchemaView {
  return { types: STORAGES.map(typeOf) };
}

export function typeIn(schema: SchemaView, storage: Storage): RecordTypeDef {
  const own = typeOf(storage);
  const found = schema.types.find((t) => t.id === own.id);
  if (!found) throw new Error(`no type ${own.key}`);
  return found;
}

export const fieldOf = (type: RecordTypeDef, key: string): string => {
  const found = type.fields.find((f) => f.key === keyOf(key));
  if (!found) throw new Error(`type ${type.key} has no field ${key}`);
  return found.id;
};

// ---------- the records ----------

/** A record of the fixture, by field key; `deleted` records are removed after they were made. */
export interface Row {
  title: string;
  code: string;
  email: string;
  stage: string;
  region: string;
  amount: number;
  closed: string;
  deleted?: true;
}
const TEXT_KEYS = ['title', 'code', 'stage', 'region'] as const;

/**
 * The records of one storage setting. Every text holds the storage's name, so nothing of the
 * other setting can be taken for it. `eve` shares the group of `ann` but not the read condition,
 * `dan` holds a stage and a region no readable record holds, `gus` is deleted.
 */
export function fixtureOf(storage: Storage): Row[] {
  const row = (
    name: string,
    email: string,
    stage: string,
    region: string,
    amount: number,
    closed: string,
    deleted?: true,
  ): Row => ({
    title: `title${name}${storage}`,
    code: `code${name}${storage}`,
    email,
    stage: `${stage}${storage}`,
    region: `${region}${storage}`,
    amount,
    closed,
    ...(deleted ? { deleted } : {}),
  });
  return [
    row('ann', SEEN, 'alpha', 'north', 1100, '2026-03-10'),
    row('bob', SEEN, 'alpha', 'south', 230, '2026-07-20'),
    row('cid', SEEN, 'beta', 'north', 45, '2025-05-05'),
    row('dan', ELSEWHERE, 'delta', 'west', 90000, '2026-04-04'),
    row('eve', ELSEWHERE, 'alpha', 'north', 7000000, '2025-08-08'),
    row('gus', SEEN, 'omega', 'east', 66600, '2026-02-02', true),
  ];
}

// ---------- the blocks ----------

/** The settings of each block, by field ids of `type` (design 4.3); the test makes the nodes. */
export function blockSettings(type: RecordTypeDef, block: Block): Record<string, unknown> {
  const f = (k: string) => fieldOf(type, k);
  const sum = { fn: 'sum', field: f(FIELD_KEY.measure) };
  const title = { en: blockTitle(block, type.storage) };
  switch (block) {
    case 'report.table':
      return {
        typeId: type.id,
        title,
        groupBy: { field: f(FIELD_KEY.groupBy) },
        thenBy: { field: f(FIELD_KEY.thenBy) },
        measures: [
          { key: 'n', fn: 'count' },
          { key: 'total', ...sum },
        ],
      };
    case 'report.pivot':
      return {
        typeId: type.id,
        title,
        rows: { field: f(FIELD_KEY.groupBy) },
        columns: { field: f(FIELD_KEY.thenBy) },
        measure: sum,
      };
    case 'report.chart':
      return {
        typeId: type.id,
        title,
        groupBy: { field: f(FIELD_KEY.groupBy) },
        seriesBy: { field: f(FIELD_KEY.thenBy) },
        measure: sum,
        kind: 'bar',
      };
    case 'report.compare':
      return {
        typeId: type.id,
        dateFieldId: f('closed'),
        fromVar: 'from',
        toVar: 'to',
        measure: sum,
        compareWith: 'previousYear',
        label: title,
      };
    case 'report.list':
      return {
        typeId: type.id,
        title,
        columns: [f('title'), f(FIELD_KEY['list column'])],
        sort: [{ field: f('title'), dir: 'asc' }],
      };
  }
}

/** A measure of a query: the row count, or the sum of the measure field. */
export type Measure = 'count' | 'sum';

/** One store query a block sends (design 4.3), by field keys. */
export type QuerySpec =
  | {
      kind: 'totals';
      name: string;
      groupBy?: string;
      thenBy?: string;
      measures: Measure[];
      /** The comparison's range: the variables', or the same dates a year earlier. */
      range?: 'current' | 'earlier';
    }
  | { kind: 'list'; name: string; columns: string[]; sort: string };

/**
 * The queries of each block: the table one two-level total; the pivot the cells (rows by
 * columns) and the columns (their order and totals); the chart one two-level total; the
 * comparison the range and the earlier range; the list its rows.
 */
export const QUERIES: Record<Block, QuerySpec[]> = {
  'report.table': [
    {
      kind: 'totals',
      name: 'groups',
      groupBy: FIELD_KEY.groupBy,
      thenBy: FIELD_KEY.thenBy,
      measures: ['count', 'sum'],
    },
  ],
  'report.pivot': [
    {
      kind: 'totals',
      name: 'cells',
      groupBy: FIELD_KEY.groupBy,
      thenBy: FIELD_KEY.thenBy,
      measures: ['sum'],
    },
    { kind: 'totals', name: 'columns', groupBy: FIELD_KEY.thenBy, measures: ['sum'] },
  ],
  'report.chart': [
    {
      kind: 'totals',
      name: 'groups',
      groupBy: FIELD_KEY.groupBy,
      thenBy: FIELD_KEY.thenBy,
      measures: ['sum'],
    },
  ],
  'report.compare': [
    { kind: 'totals', name: 'current', measures: ['sum'], range: 'current' },
    { kind: 'totals', name: 'earlier', measures: ['sum'], range: 'earlier' },
  ],
  'report.list': [
    { kind: 'list', name: 'rows', columns: ['title', FIELD_KEY['list column']], sort: 'title' },
  ],
};

// ---------- the persons ----------

/** A person: the read rule of their role and the one field it hides, if any. */
export interface Person {
  key: string;
  read: ReadRule;
  hidden: FieldRole | null;
  role: RoleDef;
}

/** The one role of a person: the read rule and the hidden field on the type of each storage. */
function roleOf(n: number, read: ReadRule, hidden: FieldRole | null): RoleDef {
  const ruleFor = (type: RecordTypeDef): TypeRule => {
    const email = fieldOf(type, 'email');
    const reads: Record<ReadRule, AccessRule | undefined> = {
      allowed: ALLOW,
      'by condition true': when(eq(email, { value: SEEN })),
      'by condition false': when(eq(email, { value: NOBODY })),
      denied: undefined,
    };
    const rule: TypeRule = {};
    const readRule = reads[read];
    if (readRule) rule.read = readRule;
    if (hidden) rule.fields = { [fieldOf(type, FIELD_KEY[hidden])]: 'hidden' };
    return rule;
  };
  return {
    id: id(0xf000 + n),
    grants: {},
    rules: Object.fromEntries(STORAGES.map((s) => [typeOf(s).id, ruleFor(typeOf(s))])),
  };
}

export const personKey = (read: ReadRule, hidden: FieldRole | null) =>
  `${read}, hides ${hidden ?? 'nothing'}`;

/** Every person of the matrix: each read rule with no hidden field and with each one. */
export const PERSONS: Person[] = READ_RULES.flatMap((read, r) =>
  [null, ...FIELD_ROLES].map((hidden, h) => ({
    key: personKey(read, hidden),
    read,
    hidden,
    role: roleOf(r * 8 + h + 1, read, hidden),
  })),
);

// ---------- the reference model ----------

/** A condition of permissions.md §1.5 on values keyed by field id: `eq`, `and`, `or`. */
function holds(node: ExprNode, values: Record<string, unknown>): boolean {
  const n = node as unknown as Record<string, unknown>;
  if (n.op === 'and') return (n.args as ExprNode[]).every((a) => holds(a, values));
  if (n.op === 'or') return (n.args as ExprNode[]).some((a) => holds(a, values));
  if (n.op === 'eq') {
    const side = (o: unknown): unknown => {
      const x = o as { field?: string; value?: unknown };
      if (typeof x?.field === 'string') return values[x.field] ?? null;
      return x?.value;
    };
    return side(n.left) === side(n.right);
  }
  throw new Error(`the oracle does not know the condition ${String(n.op)}`);
}

function model(roles: readonly RoleDef[], type: RecordTypeDef) {
  const byId = (row: Row): Record<string, unknown> =>
    Object.fromEntries(
      (['title', 'code', 'email', 'stage', 'region', 'amount', 'closed'] as const).map((k) => [
        fieldOf(type, k),
        row[k],
      ]),
    );
  /** Whether some role reads the type at all. */
  const readsType = roles.some((role) => role.rules[type.id]?.read?.allow === true);
  /** Whether a role's read rule admits a live record (permissions.md §3.2; records.md §6.10). */
  const readable = (row: Row): boolean =>
    !row.deleted &&
    roles.some((role) => {
      const rule = role.rules[type.id]?.read;
      if (!rule?.allow) return false;
      return rule.when === undefined || holds(rule.when.root, byId(row));
    });
  /** Hidden when every role that reads the type hides it (permissions.md §2.3). */
  const hidden = (key: string): boolean => {
    const reading = roles.filter((r) => r.rules[type.id]?.read?.allow === true);
    const fid = fieldOf(type, key);
    return reading.length > 0 && reading.every((r) => r.rules[type.id]?.fields?.[fid] === 'hidden');
  };
  return { readsType, readable, hidden };
}

/** A group of a totals answer (records.md §6.7): `key2` exactly when the query has `thenBy`. */
export interface Group {
  key: string | null;
  key2?: string | null;
  values: (number | null)[];
}

/** The same dates a year earlier, 29 February becoming 28 (design 4.3, `comparisonRange`). */
function yearEarlier(date: string): string {
  const [y, m, d] = date.split('-');
  const day = m === '02' && d === '29' ? '28' : d;
  return `${Number(y) - 1}-${m}-${day}`;
}

function inRange(row: Row, range: 'current' | 'earlier' | undefined): boolean {
  if (range === undefined) return true;
  const from = range === 'current' ? RANGE.from : yearEarlier(RANGE.from);
  const to = range === 'current' ? RANGE.to : yearEarlier(RANGE.to);
  return row.closed >= from && row.closed <= to;
}

/** A sum of a number field is 0 when no row has a value, as a count of none (records.md §6.7). */
const sumOf = (rows: readonly Row[]): number => rows.reduce((s, r) => s + r.amount, 0);

/** The groups of a totals query over the rows the person reads, in key order, nulls never. */
function groupsOf(spec: Extract<QuerySpec, { kind: 'totals' }>, rows: readonly Row[]): Group[] {
  const these = rows.filter((r) => inRange(r, spec.range));
  const valuesOf = (rs: readonly Row[]) =>
    spec.measures.map((m) => (m === 'count' ? rs.length : sumOf(rs)));
  const { groupBy, thenBy } = spec;
  if (groupBy === undefined) return [{ key: null, values: valuesOf(these) }];
  const keyOf = (r: Row) => r[groupBy as keyof Row] as string;
  const key2Of = (r: Row) => (thenBy === undefined ? '' : (r[thenBy as keyof Row] as string));
  const keys = [...new Set(these.map((r) => `${keyOf(r)}\u0000${key2Of(r)}`))].sort();
  return keys.map((k) => {
    const [key, key2] = k.split('\u0000') as [string, string];
    const rs = these.filter((r) => keyOf(r) === key && key2Of(r) === key2);
    return thenBy === undefined
      ? { key, values: valuesOf(rs) }
      : { key, key2, values: valuesOf(rs) };
  });
}

/** What the API answers one query of the block, sent as the person (permissions.md §3). */
export type ScreenAnswer =
  | { kind: 'forbidden' }
  | { kind: 'unknown_field'; path: 'measures' | 'groupBy' | 'thenBy' | 'sort' }
  | { kind: 'totals'; groups: Group[] }
  | { kind: 'list'; rows: Record<string, string>[] };

function answerOf(
  spec: QuerySpec,
  m: ReturnType<typeof model>,
  rows: readonly Row[],
): ScreenAnswer {
  if (!m.readsType) return { kind: 'forbidden' };
  const readable = rows.filter(m.readable);
  if (spec.kind === 'list') {
    // The query names only its sort; the columns are what the rows hold.
    if (m.hidden(spec.sort)) return { kind: 'unknown_field', path: 'sort' };
    const sorted = [...readable].sort((a, b) => (a.title < b.title ? -1 : 1));
    return {
      kind: 'list',
      rows: sorted.map((r) =>
        Object.fromEntries(
          spec.columns.filter((k) => !m.hidden(k)).map((k) => [k, r[k as keyof Row] as string]),
        ),
      ),
    };
  }
  if (spec.measures.includes('sum') && m.hidden(FIELD_KEY.measure)) {
    return { kind: 'unknown_field', path: 'measures' };
  }
  if (spec.groupBy !== undefined && m.hidden(spec.groupBy)) {
    return { kind: 'unknown_field', path: 'groupBy' };
  }
  if (spec.thenBy !== undefined && m.hidden(spec.thenBy)) {
    return { kind: 'unknown_field', path: 'thenBy' };
  }
  return { kind: 'totals', groups: groupsOf(spec, readable) };
}

/**
 * What the block's sheet holds, read back without its layout: `rows` the first keys (the table's
 * `groupBy`, the pivot's rows, the chart's categories, the list's titles) in sheet order, `cols`
 * the second keys (`thenBy`, the pivot's columns, the chart's series), ascending, and `values`
 * every filled value cell, keyed `<key>|<key2>|<measure>` (the comparison: `now`, `before`,
 * `change`, `percent`; the list: `<title>|code`).
 */
export interface Facts {
  rows: string[];
  cols: string[];
  values: Record<string, number | string>;
}
export const EMPTY: Facts = { rows: [], cols: [], values: {} };

/** The spreadsheet of one block, as the person may see it. */
export interface FileOutcome {
  /** Whether the workbook has the block's sheet; without it, one empty sheet named by the page. */
  sheet: boolean;
  facts: Facts;
  /**
   * The headings of the sheet in order: the keys of fields (`stage`), `count` and `sum`, for the
   * blocks whose columns are the settings' (table, list); `null` where they are data (`cols`).
   */
  headings: string[] | null;
  /** Words that would tell of what is hidden: a hidden field's name, the title of a gone block. */
  untold: string[];
}

/** The title of a block, or the label of the comparison, as its settings hold it. */
export const blockTitle = (block: Block, storage: Storage): string =>
  block === 'report.compare' ? `Amount closed ${storage}` : `${block} ${storage}`;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The facts of a block over `readable` rows, `shows(key)` saying which fields the person sees. */
function factsOf(block: Block, readable: readonly Row[], shows: (key: string) => boolean): Facts {
  const [first] = QUERIES[block];
  if (!first) return EMPTY;
  if (block === 'report.list') {
    const rows = [...readable].sort((a, b) => (a.title < b.title ? -1 : 1));
    const values: Facts['values'] = {};
    if (shows('code')) for (const r of rows) values[`${r.title}|code`] = r.code;
    return { rows: rows.map((r) => r.title), cols: [], values };
  }
  if (block === 'report.compare') {
    const now = sumOf(readable.filter((r) => inRange(r, 'current')));
    const before = sumOf(readable.filter((r) => inRange(r, 'earlier')));
    const values: Facts['values'] = {};
    if (shows(FIELD_KEY.measure)) {
      values.now = now;
      values.before = before;
      values.change = now - before;
      // No change in per cent of an earlier 0.
      if (before !== 0) values.percent = round1(((now - before) / Math.abs(before)) * 100);
    }
    return { rows: [], cols: [], values };
  }
  // A hidden grouping takes the block (design section 11).
  if (!shows(FIELD_KEY.groupBy) || !shows(FIELD_KEY.thenBy)) return EMPTY;
  const groups = groupsOf(first as Extract<QuerySpec, { kind: 'totals' }>, readable);
  const values: Facts['values'] = {};
  for (const g of groups) {
    (first as Extract<QuerySpec, { kind: 'totals' }>).measures.forEach((measure, i) => {
      const v = g.values[i];
      if (measure === 'sum' && !shows(FIELD_KEY.measure)) return;
      if (v !== null && v !== undefined) values[`${g.key}|${g.key2}|${measure}`] = v;
    });
  }
  return {
    rows: [...new Set(groups.map((g) => g.key as string))],
    cols: [...new Set(groups.map((g) => g.key2 as string))].sort(),
    values,
  };
}

/**
 * Whether the page has the block for the person: every grouping, and at least one measure or list
 * column, is a field they see. The row count of a table is a measure without a field.
 */
function hasBlock(block: Block, m: ReturnType<typeof model>): boolean {
  if (!m.readsType) return false;
  return QUERIES[block].every((spec) => {
    if (spec.kind === 'list') return spec.columns.some((k) => !m.hidden(k));
    const groupings = [spec.groupBy, spec.thenBy].filter((k) => k !== undefined);
    if (groupings.some((k) => m.hidden(k))) return false;
    return spec.measures.some((measure) => measure === 'count' || !m.hidden(FIELD_KEY.measure));
  });
}

/** The headings of the block's sheet, less those of hidden fields; `null` where they are data. */
function headingsOf(block: Block, m: ReturnType<typeof model>): string[] | null {
  const [spec] = QUERIES[block];
  if (spec?.kind === 'list') return spec.columns.filter((k) => !m.hidden(k));
  if (block !== 'report.table' || !spec) return null;
  return [
    ...[spec.groupBy, spec.thenBy].filter((k) => k !== undefined),
    ...spec.measures.filter((measure) => measure === 'count' || !m.hidden(FIELD_KEY.measure)),
  ];
}

function fileOf(
  block: Block,
  m: ReturnType<typeof model>,
  rows: readonly Row[],
  storage: Storage,
): FileOutcome {
  const sheet = hasBlock(block, m);
  const used = BLOCK_FIELDS[block].map((f) => FIELD_KEY[f]);
  return {
    sheet,
    facts: sheet ? factsOf(block, rows.filter(m.readable), (k) => !m.hidden(k)) : EMPTY,
    headings: sheet ? headingsOf(block, m) : null,
    untold: [
      ...used.filter((k) => !m.readsType || m.hidden(k)).map(keyOf),
      ...(sheet ? [] : [blockTitle(block, storage)]),
    ],
  };
}

/** Marker values a case must not show anywhere: texts, and numbers of value cells or measures. */
export interface Absent {
  texts: string[];
  numbers: number[];
}

/**
 * What only a forbidden row or a hidden field holds: every text and amount of the other storage
 * setting, of the deleted record, of the records the person may not read, and of the field the
 * person may not see (for a hidden measure also every total of it), less what a record the
 * person reads shows in a field they see.
 */
function absentOf(
  block: Block,
  m: ReturnType<typeof model>,
  rows: readonly Row[],
  other: readonly Row[],
  expected: Facts | null,
): Absent {
  const readable = rows.filter(m.readable);
  const texts = new Set<string>();
  const numbers = new Set<number>();
  for (const r of other) {
    for (const k of TEXT_KEYS) texts.add(r[k]);
  }
  for (const r of rows) {
    if (m.readable(r)) continue;
    for (const k of TEXT_KEYS) texts.add(r[k]);
    numbers.add(r.amount);
  }
  for (const k of TEXT_KEYS) if (m.hidden(k)) for (const r of rows) texts.add(r[k]);
  if (m.hidden(FIELD_KEY.measure)) {
    for (const r of rows) numbers.add(r.amount);
    for (const v of Object.values(factsOf(block, readable, () => true).values)) {
      if (typeof v === 'number') numbers.add(v);
    }
  }
  for (const r of readable) {
    for (const k of TEXT_KEYS) if (!m.hidden(k)) texts.delete(r[k]);
  }
  // A number the case shows (a count) is never a marker of it, nor is 0.
  for (const v of Object.values(expected?.values ?? {})) {
    if (typeof v === 'number') numbers.delete(v);
  }
  numbers.delete(0);
  return { texts: [...texts].sort(), numbers: [...numbers].sort((a, b) => a - b) };
}

// ---------- the cases ----------

export interface Part10bCase {
  title: string;
  storage: Storage;
  read: ReadRule;
  field: FieldRole;
  mode: FieldMode;
  block: Block;
  path: ReportPath;
  person: Person;
  /** The screen: each query of the block and what the API answers it. */
  screen: { spec: QuerySpec; answer: ScreenAnswer }[];
  /** The spreadsheet of the block; null on the screen path. */
  file: FileOutcome | null;
  absent: Absent;
}

/** Every case of one storage setting: read rule × field × mode × block × path. */
export function part10bCases(type: RecordTypeDef, storage: Storage): Part10bCase[] {
  const rows = fixtureOf(storage);
  const other = STORAGES.filter((s) => s !== storage).flatMap(fixtureOf);
  const cases: Part10bCase[] = [];
  for (const read of READ_RULES) {
    for (const block of BLOCKS) {
      for (const field of BLOCK_FIELDS[block]) {
        for (const mode of FIELD_MODES) {
          const person = PERSONS.find(
            (p) => p.key === personKey(read, mode === 'hidden' ? field : null),
          );
          if (!person) throw new Error('no person');
          const m = model([person.role], type);
          for (const path of PATHS) {
            const screen =
              path === 'screen'
                ? QUERIES[block].map((spec) => ({ spec, answer: answerOf(spec, m, rows) }))
                : [];
            const file = path === 'spreadsheet' ? fileOf(block, m, rows, storage) : null;
            cases.push({
              title: `read ${read}, ${field} ${mode}, ${block}, ${path}, ${storage} storage`,
              storage,
              read,
              field,
              mode,
              block,
              path,
              person,
              screen,
              file,
              absent: absentOf(block, m, rows, other, file?.facts ?? null),
            });
          }
        }
      }
    }
  }
  return cases;
}
