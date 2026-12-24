// The proposal by rules, cut to the slices of a job (docs/design/part-40-core.md 5.2;
// docs/design/part-40.md 14.3; autobuild/CORRECTIONS.md, line 6). Pure: rules, dictionary and plan are
// `@erp/intake`'s; this file says how much of a wide input one call may hold, and what stands between
// two slices. The job is `../jobs/intake-propose.ts`.
//
// `proposePlan` cannot be stopped half-way, and what costs time is to rank a table: each header is
// held against every key and label of every type. So a wide input is typed table by table, and
// then one call with all tables gets the types it found (`types`) and ranks only the tables that
// have none. The plan is always that of one call: which table refers to which, the keys of new
// fields and the limits of a plan are decided across all tables together.
import { INTAKE_PLAN_OBJECTS_MAX } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import {
  type ColumnProfile,
  type Dictionary,
  type IntakePlan,
  loadDictionary,
  normalizeHeader,
  type OpenItem,
  type ProposeHints,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '@erp/intake';
import type { ProjectOptions, ReadyTable } from './store.ts';

/**
 * The most work (`rankWork`) of one call. Measured on 24 December 2026 on 4 CPUs with headers that
 * are misspelt labels, for 1 to 50 types and labels of one word to those of a survey: a unit takes
 * 6 to 18 ns, so this many take at most 9 s.
 */
export const CALL_WORK_MAX = 500_000_000;
/** What a header costs with each type besides its names, in names. */
const TYPE_WORK = 80;
/** How many pairs of letters are compared in the time of one name passed over. */
const PAIRS_A_NAME = 10;
/** How many of the names stand for the headers of a file in `headerWork`. */
const SAMPLE = 100;
/** The most bytes of staged rows one call reads: of the tables above their share the first rows. */
export const CALL_BYTES_MAX = 32 * 1024 * 1024;

/** What the rules go by beside the tables; the same for every call of a run. */
export interface ProposeRules {
  targets: TargetType[];
  dictionary: Dictionary;
  hints: ProposeHints;
  /** What one header of a table without a type costs (`headerWork`). */
  perHeader: number;
}
export interface ProfiledTable {
  table: SourceTable;
  profiles: ColumnProfile[];
}
/** The types found so far: the name of a table, and the key of its type. */
export type FoundTypes = Readonly<Record<string, string>>;

/**
 * The languages the headers are looked up in. A workspace has no list of its languages, and its
 * labels do not tell in which one its files are written: so those of every dictionary there is, and
 * those of the labels, for a dictionary still to come.
 */
export const languagesOf = ({ recordTypes }: Pick<ResolvedConfig, 'recordTypes'>): string[] => [
  ...new Set(['en', 'sv', ...recordTypes.flatMap(({ name }) => Object.keys(name))]),
];

export const rulesOf = (
  targets: TargetType[],
  config: Pick<ResolvedConfig, 'recordTypes'>,
  { defaultCountry, defaultCurrency, zone }: ProjectOptions,
): ProposeRules => ({
  targets,
  perHeader: headerWork(targets),
  dictionary: loadDictionary(languagesOf(config)),
  hints: {
    ...(defaultCountry !== undefined && { defaultCountry }),
    ...(defaultCurrency !== undefined && { defaultCurrency }),
    zone: zone ?? 'UTC',
    // So that no column disappears unseen.
    allowNewFields: true,
  },
});

/**
 * The type of one table, found by itself; undefined when the rules leave it open, and when the table
 * alone is too wide for a call.
 */
export function typeAlone(
  { table, profiles }: ProfiledTable,
  rules: ProposeRules,
): string | undefined {
  const size = { key: table.name, headers: table.columns.length };
  if (rankWork([size], {}, rules.perHeader) > CALL_WORK_MAX) return undefined;
  // The type goes by the profiles alone, so no row has to be read.
  const { plan } = proposeAll([{ table: { ...table, rows: [] }, profiles }], rules, {});
  const target = plan.objects[0]?.target;
  return target && 'typeKey' in target ? target.typeKey : undefined;
}

/**
 * Of the types found those the one call may be told: of a type that is a target still, and of a
 * name only one table has, since `types` goes by name and the call gives the second table none.
 */
export function usableTypes(
  tables: readonly { key: string }[],
  found: FoundTypes,
  targets: readonly TargetType[],
): FoundTypes {
  const known = new Set(targets.map(({ key }) => key));
  const times = new Map<string, number>();
  for (const { key } of tables) times.set(key, (times.get(key) ?? 0) + 1);
  return Object.fromEntries(
    Object.entries(found).filter(([name, type]) => times.get(name) === 1 && known.has(type)),
  );
}

/** Whether a plan can hold no more tables than have a type: the call looks at no other one. */
export const isPlanFull = (types: FoundTypes): boolean =>
  Object.keys(types).length >= INTAKE_PLAN_OBJECTS_MAX;

/** One key or label, with how often each of 32 kinds of letter is in it. */
interface Name {
  length: number;
  words: number;
  letters: Uint16Array;
}
function nameOf(text: string): Name {
  const normalized = normalizeHeader(text);
  const letters = new Uint16Array(32);
  for (let i = 0; i < normalized.length; i++) {
    const place = normalized.charCodeAt(i) % 32;
    letters[place] = (letters[place] ?? 0) + 1;
  }
  return { length: normalized.length, words: normalized.split(' ').length, letters };
}
/** Whether two names are so alike that the rules compare them letter by letter. */
function areAlike(a: Name, b: Name): boolean {
  const limit = (Math.max(a.length, b.length) * 3) / 20;
  if (a.words !== b.words || Math.abs(a.length - b.length) > limit) return false;
  let more = 0;
  let fewer = 0;
  for (let i = 0; i < 32; i++) {
    const difference = (a.letters[i] as number) - (b.letters[i] as number);
    if (difference > 0) more += difference;
    else fewer -= difference;
  }
  return more <= limit && fewer <= limit;
}

/**
 * What it costs at most to rank one header, in names it is held against. Most names are passed over
 * at a look; those much like the header are compared letter by letter, which for thousands of long
 * labels with the same beginning takes a hundred times as long. How many there are is counted for
 * a sample of the names themselves, as if each stood misspelt in a file; the dearest one counts.
 */
export function headerWork(targets: readonly TargetType[]): number {
  const names = targets
    .flatMap(({ fields }) => fields.flatMap(({ key, labels }) => [key, ...labels].map(nameOf)))
    // By length, so that the sample has names of every length, and not the keys alone.
    .sort((a, b) => b.length - a.length);
  let dearest = 0;
  for (let at = 0; at < names.length; at += Math.max(1, names.length / SAMPLE)) {
    const header = names[Math.floor(at)] as Name;
    let pairs = 0;
    for (const name of names) if (areAlike(header, name)) pairs += header.length * name.length;
    dearest = Math.max(dearest, pairs);
  }
  return targets.length * TYPE_WORK + names.length + Math.ceil(dearest / PAIRS_A_NAME);
}

/**
 * What a call costs that is told `types`: the headers of the tables it has to rank, `perHeader` each.
 * The tables behind the last one a plan has room for are not ranked.
 */
export function rankWork(
  tables: readonly Pick<ReadyTable, 'key' | 'headers'>[],
  types: FoundTypes,
  perHeader: number,
): number {
  let headers = 0;
  let typed = 0;
  for (const table of tables) {
    if (typed === INTAKE_PLAN_OBJECTS_MAX) break;
    if (Object.hasOwn(types, table.key)) typed++;
    else headers += table.headers;
  }
  return headers * perHeader;
}

/**
 * How many rows of each table a call reads, in the order of `tables`: all of them where they fit in
 * `bytes`. What the small tables leave goes to the large ones.
 */
export function rowsToRead(
  tables: readonly Pick<ReadyTable, 'rows' | 'bytes'>[],
  bytes = CALL_BYTES_MAX,
): number[] {
  const rows = tables.map((table) => table.rows);
  const smallestFirst = [...tables.entries()].sort(([, a], [, b]) => a.bytes - b.bytes);
  let left = bytes;
  for (const [n, [at, table]] of smallestFirst.entries()) {
    const share = left / (tables.length - n);
    if (table.bytes > share) rows[at] = Math.ceil((table.rows * share) / table.bytes);
    left -= Math.min(table.bytes, share);
  }
  return rows;
}

/** The plan of all tables in one call, and what it leaves open. */
export const proposeAll = (
  tables: ProfiledTable[],
  { targets, dictionary, hints }: Omit<ProposeRules, 'perHeader'>,
  types: FoundTypes,
): { plan: IntakePlan; open: OpenItem[] } =>
  // TIMPP: a profile that matches goes before the rules (`matchProfile`, `planFromProfile`).
  proposePlan({ tables, targets, dictionary, hints, types });
