// TS9MS02: the generated comparison of `matchRollup`'s plans with `holds` (design part 32, 2.4,
// 2.9 and 5.2; spec Q32.12). On seeded cases of `gen.ts`: a read condition and a filter reduced by
// `toConstraints`, rollups drawn partly to fit them and partly at random, group keys drawn over
// the rollups' fields. For every plan and every generated record, "the record's bucket lies in
// `buckets` (or among `days`) and each dimension value lies in its `dimSets` entry" (never, for an
// `empty` plan) must equal `holds(intersect(read, filter))` (false when the intersection is
// `'empty'`). The record's bucket is the one design 2.9 stores: the day of a date value, the UTC
// hour of a date-time value, `-infinity` (in no range, no day) without a value.
import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPES,
  type FieldTypeKey,
  type Measure,
  type RecordRow,
  type RecordTypeDef,
} from '../../src/contract.ts';
import { fits } from '../../src/expr/check.ts';
import { fieldValue } from '../../src/expr/evaluate.ts';
import {
  type Constraints,
  defHash,
  fieldTypeIn,
  type GroupKey,
  holds,
  intersect,
  matchRollup,
  type RollupDef,
  type RollupPlan,
  toConstraints,
} from '../../src/rollup/index.ts';
import { fieldsOf, genExpr, genRecord, genScope, genTypes, Rng } from './gen.ts';

const SEEDS = 6000;
const CHUNKS = 6;
const PER_CHUNK = SEEDS / CHUNKS;
const RECORDS = 24;
const FLOOR_PLANS = 1500;
const FLOOR_PAIRS = 30000;

const TYPES = genTypes();

// ---------- what a rollup may hold ----------

const groupable = (type: RecordTypeDef) =>
  fieldsOf(type)
    .filter((f) => f.ref !== 'id' && FIELD_TYPES[f.type].groupable)
    .map((f) => f.ref);
const dateFields = (type: RecordTypeDef) =>
  fieldsOf(type).filter((f) => f.type === 'date' || f.type === 'dateTime');
const totalable = (type: RecordTypeDef) =>
  fieldsOf(type)
    .filter((f) => FIELD_TYPES[f.type].totalable)
    .map((f) => f.ref);

let nextId = 0;
function makeRollup(
  type: RecordTypeDef,
  dateField: string | null,
  dims: string[],
  measures: string[],
): RollupDef {
  nextId += 1;
  const t = dateField === null ? undefined : fieldTypeIn(type)(dateField);
  const def = {
    typeId: type.id,
    dateField,
    grain: (t === 'date' ? 'day' : t === 'dateTime' ? 'hour' : 'none') as RollupDef['grain'],
    dims: [...new Set(dims)].slice(0, 4),
    measures,
  };
  return {
    id: `0190a5e0-0000-7000-8000-${nextId.toString(16).padStart(12, '0')}`,
    ...def,
    defHash: defHash(def, type),
    state: 'live',
    rowCount: 1,
    memberCount: 1,
  };
}

/** A rollup made for the constraints: their set fields as dimensions, their date field. */
function fittingRollup(rng: Rng, type: RecordTypeDef, both: Constraints): RollupDef {
  const typeOf = fieldTypeIn(type);
  const can = new Set(groupable(type));
  const refs = Object.keys(both);
  const dated = refs.filter((r) => {
    const t = typeOf(r);
    return t === 'date' || t === 'dateTime';
  });
  const dateField =
    dated.length > 0 && rng.chance(0.85)
      ? rng.pick(dated)
      : rng.chance(0.6)
        ? rng.pick(dateFields(type)).ref
        : null;
  const dims = refs.filter(
    (r) => can.has(r) && both[r]?.kind === 'set' && (r !== dateField || rng.chance(0.3)),
  );
  const extra = groupable(type);
  while (dims.length < 4 && rng.chance(0.4)) dims.push(rng.pick(extra));
  const measures = totalable(type).filter(() => rng.chance(0.4));
  return makeRollup(type, dateField, rng.chance(0.1) ? dims.reverse() : dims, measures);
}

/** A rollup drawn at random over the type. */
function randomRollup(rng: Rng, type: RecordTypeDef): RollupDef {
  const all = groupable(type);
  const dims = Array.from({ length: rng.int(4) }, () => rng.pick(all));
  const dateField = rng.chance(0.7) ? rng.pick(dateFields(type)).ref : null;
  return makeRollup(
    type,
    dateField,
    dims,
    totalable(type).filter(() => rng.chance(0.3)),
  );
}

// ---------- the record as the stored rows hold it (design 2.9) ----------

const NO_BUCKET = '-infinity';

/** The bucket of the record: the day or the UTC hour of its date value, else `-infinity`. */
function bucketOf(plan: RollupPlan, type: RecordTypeDef, row: RecordRow): string {
  const { dateField, grain } = plan.rollup;
  if (dateField === null || grain === 'none') return NO_BUCKET;
  const t = fieldTypeIn(type)(dateField) as FieldTypeKey;
  const v = fieldValue({ type, row }, dateField, t);
  if (typeof v !== 'string') return NO_BUCKET;
  // The stored form: `YYYY-MM-DD` and `YYYY-MM-DDTHH:MM:SS.mmmZ`; the bucket is its truncation.
  return grain === 'day' ? `${v}T00:00:00.000Z` : `${v.slice(0, 13)}:00:00.000Z`;
}

/** What the plan reads for this record: its bucket in range and its dimension values in sets. */
function planSelects(plan: RollupPlan, type: RecordTypeDef, row: RecordRow): boolean {
  if (plan.empty) return false;
  const typeOf = fieldTypeIn(type);
  if (plan.buckets) {
    const b = bucketOf(plan, type, row);
    if (b === NO_BUCKET) return false;
    const { from, to, days } = plan.buckets;
    if (days && !days.includes(b)) return false;
    // Instants in the stored form with four-digit years: text order is time order.
    if (from !== undefined && b < from) return false;
    if (to !== undefined && b >= to) return false;
  }
  for (const { dim, values } of plan.dimSets) {
    const ref = plan.rollup.dims[dim - 1] as string;
    const v = fieldValue({ type, row }, ref, typeOf(ref) as FieldTypeKey);
    // The stored key is the value itself (JSON null without a value), compared exactly.
    if (v === null || Array.isArray(v) || !values.some((x) => x === v)) return false;
  }
  return true;
}

/**
 * The record as the store keeps it: the store never writes a raw value of another class (the
 * generator draws some for `evaluate`), and the SQL cast of the rollup's date field would refuse
 * one live and stored alike; such a date value is dropped (it counts as no value).
 */
function storable(row: RecordRow, type: RecordTypeDef, dateField: string | null): RecordRow {
  if (dateField === null || !Object.hasOwn(row.values, dateField)) return row;
  const t = fieldTypeIn(type)(dateField) as FieldTypeKey;
  if (fits(FIELD_TYPES[t].class, row.values[dateField])) return row;
  totals.dropped += 1;
  const values = { ...row.values };
  delete values[dateField];
  return { ...row, values };
}

// ---------- the run ----------

interface Difference {
  seed: number;
  read: Constraints | null;
  filter: Constraints | null;
  plan: RollupPlan;
  row: RecordRow;
  plans: boolean;
  holds: boolean | string;
}

const totals = {
  cases: 0,
  plans: 0,
  empty: 0,
  withBuckets: { day: 0, hour: 0 },
  withDays: 0,
  withDimSets: 0,
  pairs: 0,
  selected: 0,
  edgeYears: 0,
  lastDay: 0,
  dropped: 0,
  differences: [] as Difference[],
  advice: new Map<string, number>(),
};

const attempt = (fn: () => boolean): boolean | string => {
  try {
    return fn();
  } catch (e) {
    return `throws ${(e as Error).message}`;
  }
};

/** A reduced condition: null (none) about a fifth of the time; 'unmappable' when not reducible. */
function condition(rng: Rng, type: RecordTypeDef, scope: ReturnType<typeof genScope>) {
  if (rng.chance(0.2)) return null;
  const { expr } = genExpr(rng, type, 0.03);
  return toConstraints(expr, scope, fieldTypeIn(type)) ?? ('unmappable' as const);
}

function runSeeds(from: number, to: number): Difference[] {
  const found: Difference[] = [];
  for (let seed = from; seed < to; seed++) {
    const rng = new Rng(seed);
    const type = rng.pick(TYPES);
    const scope = genScope(rng);
    const read = condition(rng, type, scope);
    const filter = condition(rng, type, scope);
    totals.cases += 1;
    const both =
      read === 'unmappable' || filter === 'unmappable' ? null : intersect(read ?? {}, filter ?? {});
    const rollups: RollupDef[] = [];
    if (both !== null && both !== 'empty') {
      for (let i = 0; i < 1 + rng.int(2); i++) rollups.push(fittingRollup(rng, type, both));
    } else {
      rollups.push(fittingRollup(rng, type, {}));
    }
    for (let i = 0; i < rng.int(3); i++) rollups.push(randomRollup(rng, type));
    const pick = rng.pick(rollups);
    const keyFields = [...pick.dims, ...(pick.dateField ? [pick.dateField] : [])];
    const groupKeys: GroupKey[] = [];
    for (let i = 0; i < rng.int(3) && keyFields.length > 0; i++) {
      const field = rng.pick(keyFields);
      const period = field === pick.dateField && rng.chance(0.7) ? rng.pick(PERIODS) : undefined;
      groupKeys.push(period ? { field, period } : { field });
    }
    // Mostly a field the drawn rollup measures; sometimes any totalable field of the type.
    const measured = rng.chance(0.15) ? totalable(type) : pick.measures;
    const measures: Measure[] =
      measured.length > 0 && rng.chance(0.5)
        ? [{ fn: 'count' }, { fn: rng.pick(['sum', 'avg'] as const), field: rng.pick(measured) }]
        : [{ fn: 'count' }];
    const result = matchRollup({
      type,
      read,
      filter,
      groupKeys,
      measures,
      rollups,
      unknownMembers: false,
    });
    if ('advice' in result) {
      totals.advice.set(result.advice, (totals.advice.get(result.advice) ?? 0) + 1);
      continue;
    }
    const { plan } = result;
    // A plan never comes from a condition that is not reducible.
    if (both === null) throw new Error(`seed ${seed}: a plan for an unmappable condition`);
    totals.plans += 1;
    if (plan.empty) totals.empty += 1;
    if (plan.buckets) {
      if (plan.rollup.grain === 'day') totals.withBuckets.day += 1;
      if (plan.rollup.grain === 'hour') totals.withBuckets.hour += 1;
      if (plan.buckets.days) totals.withDays += 1;
    }
    if (plan.dimSets.length > 0) totals.withDimSets += 1;
    for (let i = 0; i < RECORDS; i++) {
      const row = storable(genRecord(rng, type), type, plan.rollup.dateField);
      const plans = planSelects(plan, type, row);
      const truth = both === 'empty' ? false : attempt(() => holds(both, row, type));
      totals.pairs += 1;
      if (plans) totals.selected += 1;
      if (plan.buckets && plan.rollup.dateField) {
        const b = bucketOf(plan, type, row);
        if (/^00\d\d-/.test(b)) totals.edgeYears += 1;
        if (b.startsWith('9999-12-31')) totals.lastDay += 1;
      }
      if (plans !== truth) {
        found.push({ seed, read, filter, plan, row, plans, holds: truth });
      }
    }
  }
  totals.differences.push(...found);
  return found;
}

const PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;

const smallest = (list: Difference[]) =>
  [...list].sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)[0];

describe('matchRollup plans against holds on generated queries and records', () => {
  for (let i = 0; i < CHUNKS; i++) {
    const from = i * PER_CHUNK;
    const to = from + PER_CHUNK;
    it(`seeds ${from} to ${to - 1}: every plan selects exactly the records holds accepts`, () => {
      const found = runSeeds(from, to);
      expect(found.length, JSON.stringify(smallest(found), null, 1)).toBe(0);
    });
  }

  it('totals: plans, pairs, differences and coverage', () => {
    // process.stdout.write, not console.log: the runner hides console output of passing tests,
    // and the gate reads this line from the run's output.
    process.stdout.write(
      `MATCH: ${totals.plans} plans, ${totals.pairs} pairs, ${totals.differences.length} differences\n` +
        `MATCH coverage: ${totals.empty} empty, ${totals.withBuckets.day} day and ` +
        `${totals.withBuckets.hour} hour plans with buckets (${totals.withDays} with days), ` +
        `${totals.withDimSets} with dimension sets, ${totals.selected} pairs selected, ` +
        `${totals.edgeYears} pairs in years below 100, ${totals.lastDay} on 9999-12-31, ` +
        `${totals.dropped} unstorable date values dropped; advice ${JSON.stringify(Object.fromEntries(totals.advice))}\n`,
    );
    expect(totals.cases).toBe(SEEDS);
    expect(totals.differences.length, JSON.stringify(smallest(totals.differences))).toBe(0);
    expect(totals.plans).toBeGreaterThanOrEqual(FLOOR_PLANS);
    expect(totals.pairs).toBeGreaterThanOrEqual(FLOOR_PAIRS);
    // Both outcomes, every shape of plan, and the year edges are covered.
    expect(totals.selected).toBeGreaterThan(totals.pairs / 20);
    expect(totals.selected).toBeLessThan(totals.pairs);
    expect(totals.empty).toBeGreaterThan(20);
    expect(totals.withBuckets.day).toBeGreaterThan(50);
    expect(totals.withBuckets.hour).toBeGreaterThan(20);
    expect(totals.withDays).toBeGreaterThan(20);
    expect(totals.withDimSets).toBeGreaterThan(100);
    expect(totals.edgeYears).toBeGreaterThan(50);
    expect(totals.lastDay).toBeGreaterThan(20);
    // The refusals occur too (every drawn rollup is live with a current hash, and no case is
    // behind or without a rollup, so `preparing`, `behind` and `none` do not).
    for (const a of ['scope', 'filter', 'group', 'measure']) {
      expect(totals.advice.get(a) ?? 0, a).toBeGreaterThan(0);
    }
  });
});
