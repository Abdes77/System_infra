// The match (docs/design/part-32.md, 2.4, 2.5, 2.7, 2.10, 2.12; spec Q32.12, Q32.13): whether a
// stored rollup gives exactly the live answer to one totals query of one caller, and the plan to
// read it, or the reason it does not; and the definition hash that stops the use of stored totals
// at once when the schema changes. Pure and browser-safe: dates through `@erp/formula/eval`, the
// canonical JSON of `@erp/workflow`, SHA-256 of `@noble/hashes`.
import { addDays, dateToDays } from '@erp/formula/eval';
import { canonicalJson } from '@erp/workflow';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { FIELD_TYPES, type Measure, type Period, type RecordTypeDef } from '../contract.ts';
import { TOTALS_MAX_DIMS, TOTALS_MAX_MEASURES } from './constants.ts';
import { fieldTypeIn, intersect, storedTypeIn } from './constraints.ts';
import type {
  Advice,
  Constraints,
  FieldConstraint,
  GroupKey,
  RangeBound,
  RollupDef,
  RollupPlan,
  SetValue,
} from './types.ts';

// ---------- the definition hash (design 2.7) ----------

/** What `defHash` reads of a rollup: its definition, without what the store keeps about it. */
export type RollupDefinition = Omit<
  RollupDef,
  'id' | 'defHash' | 'state' | 'rowCount' | 'memberCount'
>;

/**
 * Lower-case hex SHA-256 of the canonical JSON of the definition against the current schema:
 * `{ typeId, storage, table, grain, dateField: [id, fieldType] | null, dims: [[id, fieldType]…],
 * measures: [[id, fieldType]…] }`. A field the type lacks has the type `null`; `table` is null
 * for a `json` type. Choice options, labels, `required`, `indexed` and other members of a field
 * do not count: a change of them needs no rebuild.
 */
export function defHash(def: RollupDefinition, type: RecordTypeDef): string {
  const typeOf = fieldTypeIn(type);
  const typed = (ref: string): [string, string | null] => [ref, typeOf(ref) ?? null];
  const text = canonicalJson({
    typeId: def.typeId,
    storage: type.storage,
    table: type.storage === 'table' ? (type.table ?? null) : null,
    grain: def.grain,
    dateField: def.dateField === null ? null : typed(def.dateField),
    dims: def.dims.map(typed),
    measures: def.measures.map(typed),
  });
  return bytesToHex(sha256(utf8ToBytes(text)));
}

// ---------- the match (design 2.4) ----------

/**
 * One totals query of one caller. `read` and `filter`: `null` is no condition, `'unmappable'` a
 * condition `toConstraints` could not reduce. `unknownMembers`: the query has a member the
 * matcher does not know (never a plan). `behind`: ids of rollups the caller found stale (2.10).
 */
export interface MatchInput {
  type: RecordTypeDef;
  filter: Constraints | null | 'unmappable';
  read: Constraints | null | 'unmappable';
  groupKeys: GroupKey[];
  measures: Measure[];
  rollups: RollupDef[];
  unknownMembers: boolean;
  behind?: readonly string[];
}

export type MatchResult = { plan: RollupPlan } | { advice: Advice };

/** The order in which an advice is preferred among the candidates' outcomes. */
const ADVICE_ORDER: readonly Advice[] = [
  'preparing',
  'behind',
  'scope',
  'filter',
  'group',
  'measure',
  'none',
];

const PERIODS: ReadonlySet<string> = new Set<Period>(['day', 'week', 'month', 'quarter', 'year']);
/** The stored form of a whole UTC hour (records.md §2.1 stored date-time, minutes to ms zero). */
const WHOLE_HOUR = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):00:00\.000Z$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;

type Dim = 1 | 2 | 3 | 4;
type Buckets = NonNullable<RollupPlan['buckets']>;
/** A candidate's outcome: the advice of its first failing check, or what a plan needs. */
type Outcome =
  | { advice: Exclude<Advice, 'none'> }
  | {
      empty: boolean;
      buckets?: Buckets;
      dimSets: RollupPlan['dimSets'];
      groups: RollupPlan['groups'];
    };

const instantOfDay = (date: string) => `${date}T00:00:00.000Z`;

/** A valid date text (`YYYY-MM-DD`, year 1 to 9999), else undefined. */
function dateOf(v: SetValue): string | undefined {
  return typeof v === 'string' && DATE_TEXT.test(v) && dateToDays(v) !== undefined ? v : undefined;
}

/** The date `n` days after a valid date; undefined past 9999-12-31 (or before 0001-01-01). */
function shifted(date: string, n: number): string | undefined {
  const r = addDays(date, n);
  return typeof r === 'string' ? r : undefined;
}

/** A whole UTC hour in the stored form, else undefined. */
function wholeHourOf(v: string | number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const m = WHOLE_HOUR.exec(v);
  return m && dateToDays(m[1] as string) !== undefined ? v : undefined;
}

/** Rule-independent checks of a stored definition (staff rows are not trusted). */
function definitionAdvice(def: RollupDefinition, type: RecordTypeDef): 'group' | 'measure' | null {
  const typeOf = storedTypeIn(type);
  if (!Array.isArray(def.dims) || def.dims.length > TOTALS_MAX_DIMS) return 'group';
  for (const dim of def.dims) {
    const t = typeOf(dim);
    if (t === undefined || dim === 'id' || !FIELD_TYPES[t].groupable) return 'group';
  }
  if (def.grain === 'none') {
    if (def.dateField !== null) return 'group';
  } else if (def.grain === 'day' || def.grain === 'hour') {
    const t = def.dateField === null ? undefined : typeOf(def.dateField);
    if (t !== (def.grain === 'day' ? 'date' : 'dateTime')) return 'group';
  } else {
    return 'group';
  }
  if (!Array.isArray(def.measures) || def.measures.length > TOTALS_MAX_MEASURES) return 'measure';
  for (const m of def.measures) {
    const t = typeOf(m);
    if (t === undefined || !FIELD_TYPES[t].totalable) return 'measure';
  }
  return null;
}

/**
 * Whether stored totals may have this definition against the current type: its dimensions, date
 * field, grain and measured fields are ones the match accepts, none of them computed.
 */
export function definitionAllowed(def: RollupDefinition, type: RecordTypeDef): boolean {
  return definitionAdvice(def, type) === null;
}

const sameBound = (a: RangeBound | undefined, b: RangeBound) =>
  a !== undefined && a.v === b.v && a.incl === b.incl;

/**
 * The advice for a failing atom of the intersection on `ref`: `scope` when the read side
 * contributes it (alone or with the filter), `filter` when only the filter does. The atom is the
 * set, or the surviving bound `bound` of a range (`which` end).
 */
function blame(
  ref: string,
  read: Constraints,
  filter: Constraints,
  atom: { set: true } | { which: 'lo' | 'hi'; bound: RangeBound } | { range: true },
): 'scope' | 'filter' {
  const sides = [
    { advice: 'scope' as const, c: Object.hasOwn(read, ref) ? read[ref] : undefined },
    { advice: 'filter' as const, c: Object.hasOwn(filter, ref) ? filter[ref] : undefined },
  ];
  const contributes = (c: FieldConstraint | undefined): boolean => {
    if (!c) return false;
    if ('set' in atom) return c.kind === 'set';
    if ('which' in atom) return c.kind === 'range' && sameBound(c[atom.which], atom.bound);
    return true;
  };
  let found = sides.filter((s) => contributes(s.c));
  // Never reached for constraints of `intersect`; any side on the field otherwise.
  if (found.length === 0) found = sides.filter((s) => s.c !== undefined);
  return found.some((s) => s.advice === 'scope') ? 'scope' : 'filter';
}

/**
 * Rules 1 and 2 on the intersection: the dimension sets and the buckets, or the advice of the
 * failing atoms (`scope` when any is the read side's), or `'none-match'` when a bound lies past
 * every possible date (`gt 9999-12-31`): then no record can match.
 */
function align(
  def: RollupDef,
  both: Constraints,
  read: Constraints,
  filter: Constraints,
):
  | { advice: 'scope' | 'filter' }
  | 'none-match'
  | { dimSets: RollupPlan['dimSets']; buckets?: Buckets } {
  const failures: ('scope' | 'filter')[] = [];
  const dimSets: RollupPlan['dimSets'] = [];
  let buckets: Buckets | undefined;
  let noneMatch = false;
  for (const ref of Object.keys(both).sort()) {
    const c = both[ref] as FieldConstraint;
    const dimIndex = def.dims.indexOf(ref);
    if (c.kind === 'set') {
      if (dimIndex >= 0) {
        dimSets.push({ dim: (dimIndex + 1) as Dim, values: [...c.values] });
        continue;
      }
      if (ref === def.dateField && def.grain === 'day') {
        const days = c.values.map(dateOf);
        if (days.every((d) => d !== undefined)) {
          buckets = { days: (days as string[]).map(instantOfDay) };
          continue;
        }
      }
      failures.push(blame(ref, read, filter, { set: true }));
      continue;
    }
    if (ref !== def.dateField || def.grain === 'none') {
      const ends = (['lo', 'hi'] as const).filter((w) => c[w] !== undefined);
      if (ends.length === 0) failures.push(blame(ref, read, filter, { range: true }));
      for (const w of ends) {
        failures.push(blame(ref, read, filter, { which: w, bound: c[w] as RangeBound }));
      }
      continue;
    }
    const b: Buckets = {};
    if (def.grain === 'day') {
      if (c.lo) {
        const d = dateOf(c.lo.v);
        if (d === undefined) failures.push(blame(ref, read, filter, { which: 'lo', bound: c.lo }));
        else {
          // `gte D` from D; `gt D` from the next day, which past 9999-12-31 no date reaches.
          const from = c.lo.incl ? d : shifted(d, 1);
          if (from === undefined) noneMatch = true;
          else b.from = instantOfDay(from);
        }
      }
      if (c.hi) {
        const d = dateOf(c.hi.v);
        if (d === undefined) failures.push(blame(ref, read, filter, { which: 'hi', bound: c.hi }));
        else {
          // `lt D` to D (exclusive); `lte D` to the next day, open past 9999-12-31.
          const to = c.hi.incl ? shifted(d, 1) : d;
          if (to !== undefined) b.to = instantOfDay(to);
        }
      }
    } else {
      // Grain `hour`: only `gte` and `lt` at a whole UTC hour fall on bucket boundaries.
      if (c.lo) {
        const h = c.lo.incl ? wholeHourOf(c.lo.v) : undefined;
        if (h === undefined) failures.push(blame(ref, read, filter, { which: 'lo', bound: c.lo }));
        else b.from = h;
      }
      if (c.hi) {
        const h = c.hi.incl ? undefined : wholeHourOf(c.hi.v);
        if (h === undefined) failures.push(blame(ref, read, filter, { which: 'hi', bound: c.hi }));
        else b.to = h;
      }
    }
    buckets = b;
  }
  if (failures.length > 0) return { advice: failures.includes('scope') ? 'scope' : 'filter' };
  if (noneMatch) return 'none-match';
  dimSets.sort((x, y) => x.dim - y.dim);
  return buckets ? { dimSets, buckets } : { dimSets };
}

/** Rule 3: the group keys as dimensions or buckets, or null when one is not answerable. */
function groupsOf(def: RollupDef, keys: GroupKey[]): RollupPlan['groups'] | null {
  if (keys.length > 2) return null;
  const groups: RollupPlan['groups'] = [];
  for (const key of keys) {
    const dimIndex = def.dims.indexOf(key.field);
    if (key.period === undefined && dimIndex >= 0) {
      groups.push({ dim: (dimIndex + 1) as Dim });
    } else if (key.field === def.dateField && def.grain !== 'none') {
      if (key.period !== undefined) {
        if (!PERIODS.has(key.period)) return null;
        groups.push({ bucket: key.period });
      } else if (def.grain === 'day') {
        groups.push({ bucket: 'day-key' });
      } else {
        return null;
      }
    } else {
      return null;
    }
  }
  return groups;
}

/** Rule 4: every `sum` and `avg` field is measured by the rollup; a `count` needs none. */
function measuresFit(def: RollupDef, measures: Measure[]): boolean {
  return measures.every((m) =>
    m.fn === 'count' ? true : (m.fn === 'sum' || m.fn === 'avg') && def.measures.includes(m.field),
  );
}

/** Whether a constraint set holds an empty set (no record matches it). */
const hasEmptySet = (c: Constraints) =>
  Object.values(c).some((fc) => fc.kind === 'set' && fc.values.length === 0);

/** Every check of design 2.4 rules 1 to 4 for one candidate, in the order of the brief. */
function checkCandidate(def: RollupDef, input: MatchInput): Outcome {
  const invalid = definitionAdvice(def, input.type);
  if (invalid) return { advice: invalid };
  if (input.read === 'unmappable') return { advice: 'scope' };
  if (input.filter === 'unmappable') return { advice: 'filter' };
  const read = input.read ?? {};
  const filter = input.filter ?? {};
  const both = intersect(read, filter);
  let empty = both === 'empty' || hasEmptySet(read) || hasEmptySet(filter) || hasEmptySet(both);
  let dimSets: RollupPlan['dimSets'] = [];
  let buckets: Buckets | undefined;
  if (!empty && both !== 'empty') {
    const aligned = align(def, both, read, filter);
    if (aligned === 'none-match') empty = true;
    else if ('advice' in aligned) return { advice: aligned.advice };
    else {
      dimSets = aligned.dimSets;
      buckets = aligned.buckets;
    }
  }
  if (input.unknownMembers) return { advice: 'group' };
  const groups = groupsOf(def, input.groupKeys);
  if (!groups) return { advice: 'group' };
  if (!measuresFit(def, input.measures)) return { advice: 'measure' };
  if (empty) return { empty: true, dimSets: [], groups };
  return buckets ? { empty: false, buckets, dimSets, groups } : { empty: false, dimSets, groups };
}

/** The smaller rollup first: fewest dimensions, then fewest measures, then smallest id. */
function smaller(a: RollupDef, b: RollupDef): number {
  return (
    a.dims.length - b.dims.length ||
    a.measures.length - b.measures.length ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * The plan to read stored totals that equal the live answer of the query for this caller, or the
 * advice an author sees (design 2.12). Never a plan when any rule of design 2.4 fails: a plan
 * selects exactly the records `holds(intersect(read, filter))` accepts (none for `empty`).
 */
export function matchRollup(input: MatchInput): MatchResult {
  const candidates = input.rollups.filter(
    (r) => r.typeId === input.type.id && (r.state === 'building' || r.state === 'live'),
  );
  if (candidates.length === 0) return { advice: 'none' };
  const behind = new Set(input.behind ?? []);
  const advices: Advice[] = [];
  const usable: { def: RollupDef; outcome: Exclude<Outcome, { advice: unknown }> }[] = [];
  for (const def of candidates) {
    const outcome = checkCandidate(def, input);
    if ('advice' in outcome) advices.push(outcome.advice);
    else if (def.state === 'building' || defHash(def, input.type) !== def.defHash) {
      advices.push('preparing');
    } else if (behind.has(def.id)) advices.push('behind');
    else usable.push({ def, outcome });
  }
  if (usable.length > 0) {
    const [best] = usable.sort((a, b) => smaller(a.def, b.def)) as [(typeof usable)[number]];
    const { def, outcome } = best;
    const plan: RollupPlan = {
      rollup: def,
      ...(outcome.empty ? { empty: true as const } : {}),
      ...(outcome.buckets ? { buckets: outcome.buckets } : {}),
      dimSets: outcome.dimSets,
      groups: outcome.groups,
      measures: input.measures.map((m) => (m.fn === 'count' ? { fn: 'count' } : { ...m })),
    };
    return { plan };
  }
  const rank = (a: Advice) => ADVICE_ORDER.indexOf(a);
  const [first] = advices.sort((a, b) => rank(a) - rank(b)) as [Advice];
  return { advice: first };
}
