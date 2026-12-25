// Which profile the tables of an upload belong to, and which table is which (design part 40, 14.3
// and M15; rules C1 to C3). A wrong guess would load records into wrong fields, so doubt is no
// answer. Pure: the answer depends on the arguments alone.
import { MAX_NAME, normalizeName } from './headers.ts';
import type { Profile, ProfileTable } from './profile.ts';

export interface ProfileMatch {
  profileId: string;
  /** The share of the tables with a column that the profile recognises. */
  score: number;
  /** The tables recognised, in the order given; those the profile leaves out are among them. */
  tables: { table: string; profileTable: string }[];
}

/**
 * The normalized header. One that only blanks make longer than a name is none either: a plan holds
 * a header as it is written, and a few of 100,000 signs would take the room of every other table.
 */
const nameOf = (header: string) => (header.length > MAX_NAME ? '' : normalizeName(header));

/** The columns by their normalized header; of two that are equal the first. */
function byNormalized(columns: readonly string[]): Map<string, string> {
  const headers = new Map<string, string>();
  for (const column of columns) {
    const normalized = nameOf(column);
    if (!headers.has(normalized)) headers.set(normalized, column);
  }
  return headers;
}

/**
 * Rule C3: the header of `columns` that each group of a table has, by group id (its first alias).
 * Of several headers that fit one group the first in alias order is taken, and of two that are
 * equal once normalized the first column. A group without a column has no entry.
 */
export function groupHeaders(
  columns: readonly string[],
  { required, optional = [] }: ProfileTable['recognise'],
): Map<string, string> {
  const headers = byNormalized(columns);
  const found = new Map<string, string>();
  for (const aliases of [...required, ...optional]) {
    const [id] = aliases;
    const alias = aliases.find((known) => headers.has(known));
    const header = alias === undefined ? undefined : headers.get(alias);
    if (id !== undefined && header !== undefined) found.set(id, header);
  }
  return found;
}

// ---- the index: from a header of the upload to the groups that have it

/** What a required group adds to the count of its table; every group adds 1 below it. */
const REQUIRED = 0x10000;

interface Candidate {
  profile: number;
  table: ProfileTable;
}

/**
 * A posting is one group as a small number, `candidate * 2`, plus one when the group is required.
 * Most groups have one header of the upload and need no care; a group with several is counted once
 * for a table however many of them the table has.
 */
interface Index {
  candidates: Candidate[];
  /** By header number, the postings of the groups that have no other header of the upload. */
  alone: number[][];
  /** By header number, the numbers of the groups that have others too. */
  several: number[][];
  /** By group number, the posting of a group of `several`. */
  shared: number[];
}

/** Every alias is looked at once, whatever the number of tables in the upload. */
function indexProfiles(profiles: readonly Profile[], numberOf: ReadonlyMap<string, number>): Index {
  const lists = () => Array.from({ length: numberOf.size }, (): number[] => []);
  const index: Index = { candidates: [], alone: lists(), several: lists(), shared: [] };
  const add = (posting: number, aliases: readonly string[]) => {
    let first: number | undefined;
    let group: number | undefined;
    for (const alias of aliases) {
      const header = numberOf.get(alias);
      if (header === undefined) continue;
      if (first === undefined) {
        first = header;
        continue;
      }
      if (group === undefined) {
        group = index.shared.push(posting) - 1;
        index.several[first]?.push(group);
      }
      index.several[header]?.push(group);
    }
    if (first !== undefined && group === undefined) index.alone[first]?.push(posting);
  };
  profiles.forEach(({ tables }, profile) => {
    for (const table of tables) {
      const candidate = index.candidates.push({ profile, table }) - 1;
      const { required, optional = [] } = table.recognise;
      for (const aliases of required) add(candidate * 2 + 1, aliases);
      for (const aliases of optional) add(candidate * 2, aliases);
    }
  });
  return index;
}

// ---- one table of the upload

/**
 * The names a file name fits: its last part, normalized, and every beginning of that which ends
 * before a space. `normalizeName` bounds them: an entry of an archive may have 65,535 signs.
 */
function fileNameForms(name: string): string[] {
  const whole = normalizeName(name.slice(name.lastIndexOf('/') + 1));
  const forms = [whole];
  for (let at = whole.indexOf(' '); at >= 0; at = whole.indexOf(' ', at + 1)) {
    forms.push(whole.slice(0, at));
  }
  return forms;
}

/**
 * A function that counts the groups of every profile table that a set of headers has and gives, for
 * each profile with a table that has all its required ones, the fitting tables with most groups.
 */
function fitter({ candidates, alone, several, shared }: Index) {
  const postings = Int32Array.from(shared);
  const counts = new Int32Array(candidates.length);
  const seen = new Int32Array(shared.length); // the last call that counted the group
  let call = 0;
  const count = (posting: number) => {
    const candidate = posting >> 1;
    counts[candidate] = (counts[candidate] as number) + 1 + (posting & 1) * REQUIRED;
  };
  return (headers: ReadonlySet<number>): Map<number, ProfileTable[]> => {
    call += 1;
    counts.fill(0);
    for (const header of headers) {
      for (const posting of alone[header] ?? []) count(posting);
      for (const group of several[header] ?? []) {
        if (seen[group] === call) continue;
        seen[group] = call;
        count(postings[group] as number);
      }
    }
    const fitting = new Map<number, ProfileTable[]>();
    const most = new Map<number, number>(); // by profile, the groups of its fitting tables
    candidates.forEach(({ profile, table }, c) => {
      const total = counts[c] as number;
      if (Math.floor(total / REQUIRED) < table.recognise.required.length) return;
      const present = total % REQUIRED;
      const current = most.get(profile) ?? 0;
      if (present < current) return;
      if (present > current) {
        most.set(profile, present);
        fitting.set(profile, []);
      }
      fitting.get(profile)?.push(table);
    });
    return fitting;
  };
}

// ---- the upload

/**
 * The profile that recognises the largest share of the tables, and which of its tables each one is;
 * `null` when no table is recognised or two profiles recognise equally many. Of the tables of one
 * profile that a table fits, the one with most groups present is taken, then the one whose
 * `fileNames` fit the table's name; when that does not leave exactly one, the table is not
 * recognised. Neither of two tables of one name is recognised: a plan names a table by its name.
 */
export function matchProfile(
  tables: { name: string; columns: readonly string[] }[],
  profiles: readonly Profile[],
): ProfileMatch | null {
  const numberOf = new Map<string, number>(); // by normalized header
  const numberOfColumn = new Map<string, number>(); // by header as written
  const number = (column: string) => {
    let known = numberOfColumn.get(column);
    if (known === undefined) {
      const normalized = nameOf(column);
      known = numberOf.get(normalized) ?? numberOf.size;
      numberOf.set(normalized, known);
      numberOfColumn.set(column, known);
    }
    return known;
  };
  const headers = tables.map(({ columns }) => new Set(columns.map(number)));
  const names = new Map<string, number>(); // how many tables have each
  for (const { name } of tables) names.set(name, (names.get(name) ?? 0) + 1);

  const fit = fitter(indexProfiles(profiles, numberOf));
  const fileNames = new Map<ProfileTable, Set<string>>();
  const namesOf = (table: ProfileTable) => {
    let known = fileNames.get(table);
    if (!known) {
      known = new Set(table.recognise.fileNames);
      fileNames.set(table, known);
    }
    return known;
  };
  const recognised = profiles.map((): ProfileMatch['tables'] => []);
  tables.forEach(({ name }, t) => {
    if (names.get(name) !== 1) return;
    let forms: string[] | undefined;
    for (const [profile, fitting] of fit(headers[t] as Set<number>)) {
      let left = fitting;
      if (left.length > 1) {
        forms ??= fileNameForms(name);
        const asked = forms;
        left = left.filter((table) => asked.some((form) => namesOf(table).has(form)));
      }
      const [only] = left;
      if (only && left.length === 1) {
        recognised[profile]?.push({ table: name, profileTable: only.id });
      }
    }
  });

  const most = recognised.reduce((max, found) => Math.max(max, found.length), 0);
  const [winner, second] = profiles.flatMap(({ id }, p) => {
    const found = recognised[p] ?? [];
    return found.length === most ? [{ id, found }] : [];
  });
  if (most === 0 || !winner || second) return null;
  const withColumns = tables.filter(({ columns }) => columns.length > 0).length;
  return { profileId: winner.id, score: most / withColumns, tables: winner.found };
}
