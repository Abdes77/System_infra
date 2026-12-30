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
//
// In that last call, and nowhere before it, a profile that knows the tables goes before the rules
// (`proposeLast`; autobuild/SPEC.md Q40.342).
import { INTAKE_PLAN_OBJECTS_MAX } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import {
  type ColumnProfile,
  type Dictionary,
  type IntakePlan,
  loadDictionary,
  matchProfile,
  normalizeHeader,
  type OpenItem,
  type PlanField,
  type Profile,
  type ProfileMatch,
  type ProposeHints,
  planFromProfile,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '@erp/intake';
import type { ProjectOptions, ReadyTable } from './store.ts';

/**
 * The most work (`rankWork` and `typedWork`) of one call. Measured on 24 December 2026 on 4 CPUs with
 * headers that are misspelt labels, for 1 to 50 types and labels of one word to those of a survey: a
 * unit takes at most 25 ns, so this many take at most 10 s.
 */
export const CALL_WORK_MAX = 400_000_000;
/** What a header costs with each type besides its names, in names. */
const TYPE_WORK = 80;
/** How many pairs of letters are compared in the time of one name passed over. */
const PAIRS_A_NAME = 4;
/** The most pairs of names `headerWork` looks at for the names of one length and number of words. */
const LOOKS_MAX = 1_000_000;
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

/** What the options of a project say to the rules and to the model's side. */
export const hintsOf = ({
  defaultCountry,
  defaultCurrency,
  zone,
}: ProjectOptions): ProposeHints => ({
  ...(defaultCountry !== undefined && { defaultCountry }),
  ...(defaultCurrency !== undefined && { defaultCurrency }),
  zone: zone ?? 'UTC',
  // So that no column disappears unseen.
  allowNewFields: true,
});

export const rulesOf = (
  targets: TargetType[],
  config: Pick<ResolvedConfig, 'recordTypes'>,
  options: ProjectOptions,
): ProposeRules => ({
  targets,
  perHeader: headerWork(targets),
  dictionary: loadDictionary(languagesOf(config)),
  hints: hintsOf(options),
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

/** One key or label, with which of 32 kinds of letter are in it, a bit each, and how often. */
interface Name {
  length: number;
  present: number;
  letters: Uint16Array;
}
function nameOf(normalized: string): Name {
  const letters = new Uint16Array(32);
  let present = 0;
  for (let i = 0; i < normalized.length; i++) {
    const place = normalized.charCodeAt(i) % 32;
    present |= 1 << place;
    letters[place] = (letters[place] ?? 0) + 1;
  }
  return { length: normalized.length, present, letters };
}
/** The most letters two names of these lengths may differ by, to be compared letter by letter. */
const limitOf = (a: number, b: number): number => Math.floor((Math.max(a, b) * 3) / 20);

/** Whether two names of as many words are so alike that the rules compare them letter by letter. */
function areAlike(a: Name, b: Name, limit: number): boolean {
  let more = 0;
  let fewer = 0;
  // Most pairs are settled by the letters only one of them has.
  for (let bits = a.present & ~b.present; bits !== 0; bits &= bits - 1) {
    if (++more > limit) return false;
  }
  for (let bits = b.present & ~a.present; bits !== 0; bits &= bits - 1) {
    if (++fewer > limit) return false;
  }
  more = 0;
  fewer = 0;
  for (let i = 0; i < 32; i++) {
    const difference = (a.letters[i] as number) - (b.letters[i] as number);
    if (difference > 0) more += difference;
    else fewer -= difference;
  }
  return more <= limit && fewer <= limit;
}

/** The names of one number of words and one length, and those near enough to be alike. */
interface Group {
  length: number;
  names: Name[];
  near: Group[];
  /** The pairs of letters if a header were alike every name of `near`. */
  most: number;
}
function groupsOf(texts: readonly string[]): Group[] {
  const byWords = new Map<number, Map<number, Group>>();
  for (const text of texts) {
    const words = text.split(' ').length;
    const lengths = byWords.get(words) ?? new Map<number, Group>();
    byWords.set(words, lengths);
    const { length } = text;
    const group = lengths.get(length) ?? { length, names: [], near: [], most: 0 };
    lengths.set(length, group);
    group.names.push(nameOf(text));
  }
  const all: Group[] = [];
  for (const lengths of byWords.values()) {
    for (const group of lengths.values()) {
      const { length } = group;
      group.near = [...lengths.values()].filter(
        (other) => Math.abs(other.length - length) <= limitOf(other.length, length),
      );
      group.most = group.near.reduce((sum, o) => sum + length * o.length * o.names.length, 0);
      all.push(group);
    }
  }
  return all.sort((a, b) => b.most - a.most);
}
/** The pairs of letters by which the dearest header like a name of `group` is compared. */
function dearestOf({ length, names, near }: Group): number {
  const looks = near.reduce((sum, other) => sum + other.names.length, 0) * names.length;
  let dearest = 0;
  // Of very many names every second, third and so on: a few alike that this misses cost little.
  for (let at = 0; at < names.length; at += Math.ceil(looks / LOOKS_MAX)) {
    const header = names[at] as Name;
    let pairs = 0;
    for (const other of near) {
      const limit = limitOf(length, other.length);
      for (const name of other.names) {
        if (areAlike(header, name, limit)) pairs += length * other.length;
      }
    }
    dearest = Math.max(dearest, pairs);
  }
  return dearest;
}

/**
 * What it costs at most to rank one header, in names it is held against. Most names are passed over
 * at a look; those much like the header are compared letter by letter, which for thousands of long
 * labels with the same beginning takes a hundred times as long. How many there are is counted for
 * the names themselves, as if each stood misspelt in a file; the dearest one counts.
 */
export function headerWork(targets: readonly TargetType[]): number {
  const texts = targets.flatMap(({ fields }) =>
    fields.flatMap(({ key, labels }) => [key, ...labels].map(normalizeHeader)),
  );
  let dearest = 0;
  for (const group of groupsOf(texts)) {
    // The groups behind it can cost no more.
    if (group.most <= dearest) break;
    dearest = Math.max(dearest, dearestOf(group));
  }
  return targets.length * TYPE_WORK + texts.length + Math.ceil(dearest / PAIRS_A_NAME);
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

/** The most characters of a header that is compared letter by letter. */
const HEADER_MAX = 200;
const spaceless = (text: string): string => normalizeHeader(text).replaceAll(' ', '');

/**
 * What the tables with a type cost in that call, in the unit of `rankWork`: such a table is still held
 * against its own type, and a header that is no key and no label of it is compared with all of them.
 */
export function typedWork(
  tables: readonly ProfiledTable[],
  types: FoundTypes,
  targets: readonly TargetType[],
): number {
  const known = new Map<string, { perHeader: number; names: Set<string> }>();
  let work = 0;
  for (const { table } of tables) {
    const target = targets.find(({ key }) => key === types[table.name]);
    if (!target) continue;
    const type = known.get(target.key) ?? {
      perHeader: headerWork([target]),
      names: new Set(target.fields.flatMap(({ key, labels }) => [key, ...labels].map(spaceless))),
    };
    known.set(target.key, type);
    const compared = table.columns.filter(
      (header) => header.length <= HEADER_MAX && !type.names.has(spaceless(header)),
    );
    work += compared.length * type.perHeader;
  }
  return work;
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

/** The plan of all tables by the rules in one call, and what it leaves open. */
export const proposeAll = (
  tables: ProfiledTable[],
  { targets, dictionary, hints }: Omit<ProposeRules, 'perHeader'>,
  types: FoundTypes,
): Proposal => proposePlan({ tables, targets, dictionary, hints, types });

export interface Proposal {
  plan: IntakePlan;
  open: OpenItem[];
}

/** `rankWork` of tables that were read. */
const readWork = (tables: readonly ProfiledTable[], types: FoundTypes, perHeader: number) =>
  rankWork(
    tables.map(({ table }) => ({ key: table.name, headers: table.columns.length })),
    types,
    perHeader,
  );

const keyOf = ({ to }: PlanField): string => {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
};

/**
 * What `planFromProfile` costs at most, in the unit of `rankWork`. It ranks the tables the profile
 * does not know anew, without the types found. A table it knows is held against its own type, in
 * which each field the profile fills has one name more; that every header is counted, those the
 * profile names too, costs little and spares telling them apart here. A table it leaves out, or of
 * a type that is no target, costs nothing, and none behind the last one a plan has room for.
 */
function profileWork(
  profile: Profile,
  match: ProfileMatch,
  tables: readonly ProfiledTable[],
  { targets, perHeader }: ProposeRules,
): number {
  const typeOf: FoundTypes = Object.fromEntries(
    match.tables.map(({ table, profileTable }) => [table, profileTable]),
  );
  const isKnown = ({ table }: ProfiledTable) => Object.hasOwn(typeOf, table.name);
  // One type for each table of the profile, by its id.
  const types = profile.tables.flatMap((table): TargetType[] => {
    if (!('object' in table)) return [];
    const { target, fields } = table.object;
    const type = targets.find(({ key }) => 'typeKey' in target && key === target.typeKey);
    if (!type) return [];
    const filled = [...new Set(fields.map(keyOf))].map((key, n) => ({
      key,
      labels: [`~profile anchor ${n + 1}`],
      type: 'text' as const,
      required: false,
      writable: true,
      indexed: false,
    }));
    return [{ ...type, key: table.id, fields: [...type.fields, ...filled] }];
  });
  const planned = tables
    .filter((entry) => isKnown(entry) && types.some(({ key }) => key === typeOf[entry.table.name]))
    .slice(0, INTAKE_PLAN_OBJECTS_MAX);
  const others = tables.filter((entry) => !isKnown(entry));
  return readWork(others, {}, perHeader) + typedWork(planned, typeOf, types);
}

/**
 * The plan of the last call: by the one of `profiles` that knows the tables, where its work fits
 * into `maxWork`, else by the rules with the types found. Null when neither fits.
 */
export function proposeLast(
  tables: ProfiledTable[],
  rules: ProposeRules,
  types: FoundTypes,
  { profiles, maxWork }: { profiles: readonly Profile[]; maxWork: number },
): Proposal | null {
  const { targets, dictionary, hints, perHeader } = rules;
  const match = matchProfile(
    tables.map(({ table }) => table),
    profiles,
  );
  const profile = profiles.find(({ id }) => id === match?.profileId);
  if (match && profile && profileWork(profile, match, tables, rules) <= maxWork) {
    return planFromProfile(profile, match, tables, targets, { dictionary, hints });
  }
  const work = readWork(tables, types, perHeader) + typedWork(tables, types, targets);
  return work > maxWork ? null : proposeAll(tables, rules, types);
}
