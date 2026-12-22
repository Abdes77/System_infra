// The measure of KIMP1a (design part 40, M15): how well a run of the import over the fixture
// exports gives what the fixtures expect. Pure: what is read, planned and applied comes in as
// `runs`. Without `targets` the record types are those of `templates/crm`, read once.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { AppliedRow, IntakeValue, TargetType } from '../../packages/intake/src/index.ts';
import type {
  ExpectedRow,
  ExportTable,
  VendorExport,
} from '../../templates/crm/intake/fixtures/types.ts';
import { NEW_FIELDS } from './crm-new-fields.ts';
import { targetsOf } from './template-intake.ts';

export interface TableRun {
  table: string;
  /** The profile and its table that recognised this one; `null`: none did. */
  got: { profile: string; profileTable: string } | null;
  /** Header -> the value keys the plan fills from it (`sourceId` and `currency` too). */
  mapped: Record<string, string[]>;
  /** Empty for a table without an object in the plan. */
  rows: (AppliedRow | { exception: string })[];
}

export interface ExportRun {
  id: string;
  tables: TableRun[];
}

/** So many of so many. */
export interface Tally {
  right: number;
  of: number;
}

/** A column that is not right, with the first row (from 1) that shows it. */
export interface ColumnMiss {
  export: string;
  table: string;
  column: string;
  key: string;
  row: number;
  expected: string;
  got: string;
}

export interface SystemScore {
  /** The id of a profile, or `all`. */
  system: string;
  /** Shares from 0 to 1; 0 where there was nothing to measure. */
  recognised: number;
  rows: number;
  columns: number;
  /** Tables that another profile or profile table took, or any one where none should. */
  wrong: number;
  /** What the three shares are made of. */
  counts: { recognised: Tally; rows: Tally; columns: Tally };
  /** Beside the figures: rows the plan format cannot say rightly, by limit. */
  limits: Record<string, number>;
  /** Beside the figures: rows the store would refuse, and how often for want of which field. */
  missingRequired: { rows: number; fields: Record<string, number> };
  misses: ColumnMiss[];
  /** Every target is met; for `all`: by each system. */
  pass: boolean;
}

export const TARGETS = { recognised: 1, wrong: 0, rows: 1, columns: 0.95 } as const;

const crm = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'crm');
let read: TargetType[] | undefined;
function crmTargets(): TargetType[] {
  read ??= targetsOf(crm);
  return read;
}

/** One score for each profile, in the order of the exports, and one for all of them together. */
export function score(
  exports: VendorExport[],
  runs: ExportRun[],
  targets: TargetType[] = crmTargets(),
): SystemScore[] {
  const runOf = byName(runs, ({ id }) => id, 'export');
  for (const id of runOf.keys())
    if (!exports.some((made) => made.id === id)) throw new Error(`a run of no export: ${id}`);

  const systems = new Map<string, SystemScore>();
  for (const made of exports) {
    const system = systems.get(made.profile) ?? emptyScore(made.profile);
    systems.set(made.profile, system);
    const tables = byName(runOf.get(made.id)?.tables ?? [], ({ table }) => table, 'table');
    for (const name of tables.keys())
      if (!made.tables.some((table) => table.name === name))
        throw new Error(`a run of no table of ${made.id}: ${name}`);
    for (const table of made.tables) addTable(system, made, table, tables.get(table.name), targets);
  }

  const each = [...systems.values()].map(finished);
  const all = emptyScore('all');
  for (const system of each) add(all, system);
  return [...each, { ...finished(all), pass: each.length > 0 && each.every(({ pass }) => pass) }];
}

function byName<T>(list: T[], nameOf: (item: T) => string, what: string): Map<string, T> {
  const named = new Map(list.map((item) => [nameOf(item), item]));
  if (named.size !== list.length) throw new Error(`two runs of one ${what}`);
  return named;
}

const emptyScore = (system: string): SystemScore => ({
  system,
  recognised: 0,
  rows: 0,
  columns: 0,
  wrong: 0,
  counts: {
    recognised: { right: 0, of: 0 },
    rows: { right: 0, of: 0 },
    columns: { right: 0, of: 0 },
  },
  limits: {},
  missingRequired: { rows: 0, fields: {} },
  misses: [],
  pass: false,
});

/** Nothing measured is no success. */
const share = ({ right, of }: Tally) => (of === 0 ? 0 : right / of);

function finished(system: SystemScore): SystemScore {
  const { counts, wrong } = system;
  const recognised = share(counts.recognised);
  const rows = share(counts.rows);
  const columns = share(counts.columns);
  const pass =
    recognised >= TARGETS.recognised &&
    wrong <= TARGETS.wrong &&
    rows >= TARGETS.rows &&
    columns >= TARGETS.columns;
  return { ...system, recognised, rows, columns, pass };
}

const count = (tally: Tally, right: boolean) => {
  tally.of += 1;
  if (right) tally.right += 1;
};
const addTo = (counts: Record<string, number>, key: string, by = 1) => {
  counts[key] = (counts[key] ?? 0) + by;
};

function add(all: SystemScore, one: SystemScore): void {
  for (const figure of ['recognised', 'rows', 'columns'] as const) {
    all.counts[figure].right += one.counts[figure].right;
    all.counts[figure].of += one.counts[figure].of;
  }
  all.wrong += one.wrong;
  for (const [limit, rows] of Object.entries(one.limits)) addTo(all.limits, limit, rows);
  all.missingRequired.rows += one.missingRequired.rows;
  for (const [field, rows] of Object.entries(one.missingRequired.fields))
    addTo(all.missingRequired.fields, field, rows);
  all.misses.push(...one.misses);
}

function addTable(
  system: SystemScore,
  made: VendorExport,
  table: ExportTable,
  run: TableRun | undefined,
  types: TargetType[],
): void {
  for (const header of Object.keys(run?.mapped ?? {}))
    if (!table.columns.some((column) => column.header === header))
      throw new Error(`a run of no column of ${made.id} ${table.name}: ${header}`);

  const got = run?.got ?? null;
  const right = got?.profile === made.profile && got.profileTable === table.profileTable;
  if (table.profileTable !== null) count(system.counts.recognised, right);
  if (got !== null && !right) system.wrong += 1;

  for (const { limit, missingRequired } of table.expected) {
    if (limit) addTo(system.limits, limit);
    if (missingRequired.length > 0) system.missingRequired.rows += 1;
    for (const field of missingRequired) addTo(system.missingRequired.fields, field);
  }

  const rows = run?.rows ?? [];
  // Lost is a row that is expected and did not come, and one more than is expected: past the end
  // of the file, or any of a table the profile leaves out. Only a sheet of no profile may give
  // rows nobody wrote down.
  for (let r = 0; r < Math.max(rows.length, table.expected.length); r++) {
    const row = rows[r];
    const stray = table.profileTable !== null && r >= table.expected.length;
    count(system.counts.rows, !stray && row !== undefined && endsWell(row));
  }

  // A table without records has no value to compare: what the rules make of a sheet of the
  // customer's own is not judged.
  if (table.type !== null) judgeColumns(system, made.id, table, run, keysOf(table.type, types));
}

/** With at least one value or an issue with a code, and without an exception. */
const endsWell = (row: TableRun['rows'][number]): boolean =>
  !('exception' in row) &&
  (Object.values(row.values).some((value) => value !== undefined) ||
    row.issues.some(({ code }) => Boolean(code)));

/** The keys that are judged: the template's fields, the new fields of the profiles, the owner. */
const keysOf = (type: string, types: TargetType[]): Set<string> =>
  new Set([
    'sourceId',
    'ownerId',
    ...(types.find(({ key }) => key === type)?.fields ?? []).map(({ key }) => key),
    ...Object.keys(NEW_FIELDS[type] ?? {}),
  ]);

function judgeColumns(
  system: SystemScore,
  id: string,
  table: ExportTable,
  run: TableRun | undefined,
  judged: Set<string>,
): void {
  const mapped = new Map(Object.entries(run?.mapped ?? {}));
  for (const { header, to } of table.columns) {
    const filled = mapped.get(header) ?? [];
    const wanted = to === null ? [] : typeof to === 'string' ? [to] : to;
    // A key the rules made themselves is in neither list.
    const keys = [...new Set([...wanted, ...filled.filter((key) => judged.has(key))])];
    if (keys.length === 0) continue;
    const miss = firstMiss(table, run, filled, keys);
    count(system.counts.columns, miss === null);
    if (miss) system.misses.push({ export: id, table: table.name, column: header, ...miss });
  }
}

/** The first row where one of the keys has not exactly the expected value or issue. */
function firstMiss(
  { expected }: ExportTable,
  run: TableRun | undefined,
  filled: string[],
  keys: string[],
): Pick<ColumnMiss, 'key' | 'row' | 'expected' | 'got'> | null {
  for (const [r, wanted] of expected.entries()) {
    if (wanted.limit) continue;
    const row = run?.rows[r];
    for (const key of keys) {
      const miss = (got: string, want = shown(wanted, key)) => ({
        key,
        row: r + 1,
        expected: want,
        got,
      });
      if (row === undefined) return miss('no row');
      if ('exception' in row) return miss(`an exception: ${row.exception}`);
      if (key === 'currency') {
        // It has no value of its own: its cells show in the amounts, judged in their column.
        if (!filled.includes(key)) return miss('not used', 'the currency of the amounts');
      } else if (!agree(wanted, row, key)) return miss(shown(row, key));
    }
  }
  return null;
}

type Answer = Pick<ExpectedRow, 'sourceId' | 'issues'> & {
  values: Record<string, IntakeValue | undefined>;
};

const valueAt = ({ sourceId, values }: Answer, key: string): IntakeValue | null => {
  if (key === 'sourceId') return sourceId;
  return Object.hasOwn(values, key) ? (values[key] ?? null) : null;
};
const codesAt = ({ issues }: Answer, key: string): string[] =>
  issues.flatMap(({ to, code }) => (to === key ? [code] : [])).sort();

const agree = (wanted: Answer, got: Answer, key: string): boolean =>
  isDeepStrictEqual(valueAt(got, key), valueAt(wanted, key)) &&
  isDeepStrictEqual(codesAt(got, key), codesAt(wanted, key));

/** A value and issues as a short text for the report. */
function shown(answer: Answer, key: string): string {
  const value = valueAt(answer, key);
  const parts = [...(value === null ? [] : [JSON.stringify(value)]), ...codesAt(answer, key)];
  const text = parts.join(' and ') || 'nothing';
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}
