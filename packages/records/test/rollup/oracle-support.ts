// The generated comparison of stored totals with live ones (TS9BS07, spec Q32.34, TS9B-KT2): what
// `oracle.test.ts` and `oracle.slow.test.ts` share. A world is a tenant with generated records of one
// type and six rollups over them. In rounds, records are created, changed, deleted, brought back and
// written in bulk, each rollup is brought up to date by one pass, and generated people ask generated
// totals of a store with stored totals and of one without. Everything is drawn from the seed.
//
// The comparison is exact. The generated numbers have at most 10 decimals: a stored sum keeps the
// most decimals any record ever gave it, and an average can then differ from the live one in the last
// digit of a JavaScript number: from 13 decimals on for averages of 10,000 to a million, the largest
// here (docs/DECISIONS.md, TS9BS05 and TS9BS07; records.md §6.7). That one known difference lies
// outside what is generated here; larger numbers would need fewer decimals.
import { isDeepStrictEqual } from 'node:util';
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type AccessRule,
  type ExprNode,
  FIELD_TYPES,
  type FieldClass,
  type FieldDef,
  type FieldTypeKey,
  type GroupBy,
  type Literal,
  type Measure,
  type RecordTypeDef,
  type TotalsResult,
  type TypePolicy,
  type ValuesPatch,
} from '../../src/contract.ts';
import { fits } from '../../src/expr/check.ts';
import {
  definitionAllowed,
  fieldTypeIn,
  type PlannedRollup,
  type SetValue,
} from '../../src/rollup/index.ts';
import { tableOf } from '../../src/store/get.ts';
import {
  ALL_TYPE_ID,
  fieldsOf,
  genExpr,
  genRecord,
  genScope,
  genTypes,
  OTHER,
  POOLS,
  Rng,
  storedValueOf,
  USER,
} from './gen.ts';
import { cond, eq, OWN, op, policyFor, type Query, refusalOf, storeOf } from './store-support.ts';
import {
  ACTOR,
  announce,
  buildAll,
  definition,
  putRecords,
  rollupOf,
  runPass,
  startRollup,
  type TestRecord,
} from './support.ts';

const NOW = () => new Date('2026-03-15T12:00:00.000Z');
const PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;
const PEOPLE = [USER, OTHER];
/** A choice that records hold and that the type no longer offers when totals are asked. */
const REMOVED = 'doing';
/** Texts of the greatest length that differ in their last character alone. */
const LONG = ['a', 'b'].map((end) => 'long text '.repeat(50).slice(0, 499) + end);
/** Beside the numbers of `gen.ts` (one decimal at most): up to 10 decimals. */
const DECIMALS = [0.3333333333, -12.3456789012, 2.25, 1234.0000000001];

// ---------- records ----------

/** The ids that `gen.ts` gives owners and people. */
const PERSON_IDS = POOLS.id as string[];

/** A generated value of the class: now and then a long text or a number of many decimals. */
function drawValue(rng: Rng, cls: FieldClass): Literal | string[] {
  if (cls === 'text' && rng.chance(0.15)) return rng.pick(LONG);
  if (cls === 'number' && rng.chance(0.25)) return rng.pick(DECIMALS);
  return storedValueOf(rng, cls);
}

/** A record of `gen.ts` as the store would hold it: a raw value of another class is left out. */
function recordOf(rng: Rng, type: RecordTypeDef): TestRecord {
  const row = genRecord(rng, type);
  const values: Record<string, unknown> = {};
  for (const f of type.fields) {
    const cls = FIELD_TYPES[f.type].class;
    const value = row.values[f.id];
    if (value === undefined) continue;
    if ((cls === 'text' || cls === 'number') && rng.chance(0.3))
      values[f.key] = drawValue(rng, cls);
    else if (Array.isArray(value) ? cls === 'multiChoice' : fits(cls, value)) values[f.key] = value;
  }
  return {
    id: newId(),
    values,
    createdAt: row.createdAt,
    system: {
      owner_id: row.ownerId,
      created_by: row.createdBy,
      updated_at: row.updatedAt,
      updated_by: row.updatedBy,
    },
  };
}

/** The fields a save through the store changes here; the others name records and people. */
const SAVED: readonly FieldTypeKey[] = [
  'text',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'choice',
];

/** Values for a save: a third of the fields each, now and then cleared. */
function patchOf(rng: Rng, type: RecordTypeDef): ValuesPatch {
  const out: Record<string, unknown> = {};
  for (const f of type.fields) {
    if (!SAVED.includes(f.type) || rng.chance(0.6)) continue;
    out[f.id] = rng.chance(0.2) ? null : drawValue(rng, FIELD_TYPES[f.type].class);
  }
  return out as ValuesPatch;
}

/** Brings deleted records back in one change, with a new version, as every write gives one. */
const undelete = (db: TenantDb, type: RecordTypeDef, ids: readonly string[]) =>
  commitChange(db, {
    actor: ACTOR,
    action: 'test.rollup',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query<{ id: string; version: number }>(
        `update ${tableOf(type)} set deleted_at = null, version = version + 1
          where tenant_id = $1::uuid and id = any($2::uuid[])
          returning id::text as id, version`,
        [tx.tenantId, ids],
      ),
    audit: () => ({}),
    events: (rows) =>
      rows.map(({ id, version }) => ({
        topic: 'record.updated',
        payload: { typeId: type.id, id, version },
      })),
  });

// ---------- a world ----------

interface World {
  db: TenantDb;
  /** The type the records are written with. */
  type: RecordTypeDef;
  /** The type as totals are asked: without the option `REMOVED`. */
  asked: RecordTypeDef;
  /** Every record ever made, in that order. */
  ids: string[];
  rollups: { id: string; def: PlannedRollup }[];
}

const fieldOfType = (type: RecordTypeDef, key: FieldTypeKey): string =>
  (type.fields.find((f) => f.type === key) as FieldDef).id;

/** Three rollups every world has, which hold what the roles ask, and three drawn at random. */
function definitionsOf(rng: Rng, type: RecordTypeDef): PlannedRollup[] {
  const f = (key: FieldTypeKey) => fieldOfType(type, key);
  const defs = [
    definition(type, {
      dateField: f('date'),
      grain: 'day',
      dims: ['ownerId', f('choice'), f('text')],
      measures: [f('number'), f('money')],
    }),
    definition(type, {
      dateField: f('dateTime'),
      grain: 'hour',
      dims: [f('choice'), 'ownerId'],
      measures: [f('money')],
    }),
    definition(type, {
      dims: ['ownerId', f('choice'), f('boolean'), f('user')],
      measures: [f('number')],
    }),
  ];
  const all = fieldsOf(type).filter((x) => x.ref !== 'id');
  const groupable = all.filter((x) => FIELD_TYPES[x.type].groupable).map((x) => x.ref);
  const dates = all.filter((x) => x.type === 'date' || x.type === 'dateTime');
  const totalable = all.filter((x) => FIELD_TYPES[x.type].totalable).map((x) => x.ref);
  while (defs.length < 6) {
    const date = rng.chance(0.75) ? rng.pick(dates) : null;
    const dims = ['ownerId', f('choice')].filter(() => rng.chance(0.6));
    while (dims.length < 4 && rng.chance(0.6)) dims.push(rng.pick(groupable));
    const def = definition(type, {
      dateField: date?.ref ?? null,
      grain: date === null ? 'none' : date.type === 'date' ? 'day' : 'hour',
      dims: [...new Set(dims)],
      measures: totalable.filter(() => rng.chance(0.6)),
    });
    if (!definitionAllowed(def, type)) throw new Error('oracle: a definition that is not allowed');
    if (!defs.some((d) => d.defHash === def.defHash)) defs.push(def);
  }
  return defs;
}

async function worldOf(
  rng: Rng,
  tenantDb: () => Promise<TenantDb>,
  type: RecordTypeDef,
  count: number,
): Promise<World> {
  const db = await tenantDb();
  const records = Array.from({ length: count }, () => ({
    ...recordOf(rng, type),
    deleted: rng.chance(0.1),
  }));
  await putRecords(db, type, records);
  const rollups: World['rollups'] = [];
  for (const def of definitionsOf(rng, type)) {
    const id = await startRollup(db, def);
    await buildAll(db, id, type);
    if ((await rollupOf(db, id)).state !== 'live') throw new Error('oracle: a rollup is not live');
    rollups.push({ id, def });
  }
  const fields = type.fields.map(
    (f): FieldDef =>
      f.type === 'choice' ? { ...f, options: f.options?.filter((o) => o.id !== REMOVED) } : f,
  );
  return { db, type, asked: { ...type, fields }, ids: records.map((r) => r.id), rollups };
}

/** Writes of every kind, then one pass per rollup. */
async function change(rng: Rng, world: World): Promise<void> {
  const { db, type, ids } = world;
  const rows = await db.read((tx) =>
    tx.query<{ id: string; version: number; deleted: boolean }>(
      `select id::text as id, version, deleted_at is not null as deleted from ${tableOf(type)}
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, ids],
    ),
  );
  const state = new Map(rows.map((r) => [r.id, r]));
  const shuffled = ids
    .map((id) => [rng.next(), id] as const)
    .sort(([a], [b]) => a - b)
    .map(([, id]) => id);
  const take = (n: number, deleted: boolean) => {
    const picked = shuffled.filter((id) => state.get(id)?.deleted === deleted).slice(0, n);
    for (const id of picked) shuffled.splice(shuffled.indexOf(id), 1);
    return picked;
  };
  const versionOf = (id: string) => state.get(id)?.version as number;

  const store = storeOf(db, type, { user: rng.pick(PEOPLE) });
  const back = take(5, true);
  for (const id of take(8, false)) {
    const values = patchOf(rng, type);
    await store.update(type.id, id, { expectedVersion: versionOf(id), values });
  }
  for (const id of take(5, false)) {
    await store.remove(type.id, id, { expectedVersion: versionOf(id) });
  }
  const bulk = take(15, false).map((id) => ({
    ...recordOf(rng, type),
    id,
    version: versionOf(id) + 1,
  }));
  for (let i = 0; i < 4; i++) {
    ids.push((await store.create(type.id, { values: patchOf(rng, type) })).id);
  }
  await undelete(db, type, back);
  await putRecords(db, type, bulk);
  await announce(
    db,
    type,
    bulk.map((r) => r.id),
  );
  for (const { id } of world.rollups) await runPass(db, id, type);
}

// ---------- people ----------

export const SHAPES = [
  'none',
  'all',
  'hidden field',
  'own records',
  'choice and hidden field',
  'union on one field',
  'union on two fields',
  'union with all',
  'role variable',
  'read and export',
] as const;
type Shape = (typeof SHAPES)[number];

/** What one role gives to read: nothing, all (no condition) or a condition, and what it hides. */
interface Role {
  when: ExprNode | 'all' | null;
  hidden: string[];
}

interface Person {
  shape: Shape;
  user: string;
  access: Partial<TypePolicy>;
}

/** The union of two roles as `buildAccessPolicy` gives it (permissions.md §2.2, §2.3). */
function unionOf(a: Role, b: Role): Role {
  const hidden = a.hidden.filter((id) => b.hidden.includes(id));
  if (a.when === 'all' || b.when === 'all') return { when: 'all', hidden };
  if (a.when === null || b.when === null) throw new Error('oracle: a role that gives nothing');
  return { when: { op: 'or', args: [a.when, b.when] }, hidden };
}

/** What a person reads and exports, as `joinRules` of `actionPolicy` gives it (permissions.md §2.13). */
const joinOf = (read: ExprNode, exporting: ExprNode): Role => ({
  when: isDeepStrictEqual(read, exporting) ? read : { op: 'and', args: [read, exporting] },
  hidden: [],
});

function personOf(rng: Rng, type: RecordTypeDef): Person {
  const choice = fieldOfType(type, 'choice');
  const someField = () => rng.pick(type.fields).id;
  const ofChoice = (): ExprNode => {
    const value = rng.pick(POOLS.choice);
    const node = rng.chance(0.5)
      ? eq(choice, value)
      : op('in', choice, [{ value }, { value: rng.pick(POOLS.choice) }]);
    return node as ExprNode;
  };
  // `user.colleagues` and the like, as `expandRoleVars` leaves them: ids, or false for none.
  const ofList = (): ExprNode => {
    const ids = PERSON_IDS.filter(() => rng.chance(0.5));
    if (ids.length === 0) return { op: 'or', args: [] };
    return op(
      'in',
      'ownerId',
      ids.map((value) => ({ value })),
    ) as ExprNode;
  };
  const own = OWN as ExprNode;
  const roles: Record<Shape, () => Role> = {
    none: () => ({ when: null, hidden: [] }),
    all: () => ({ when: 'all', hidden: [] }),
    'hidden field': () => ({ when: 'all', hidden: [someField()] }),
    'own records': () => ({ when: own, hidden: [] }),
    'choice and hidden field': () => ({
      when: ofChoice(),
      hidden: [rng.chance(0.5) ? choice : someField()],
    }),
    'union on one field': () => {
      const hidden = [someField(), someField()];
      const [a, b] = rng.chance(0.5) ? [ofChoice(), ofChoice()] : [own, ofList()];
      return unionOf({ when: a, hidden }, { when: b, hidden: hidden.slice(0, 1) });
    },
    'union on two fields': () =>
      unionOf({ when: own, hidden: [] }, { when: ofChoice(), hidden: [] }),
    'union with all': () => {
      const hidden = [someField()];
      return unionOf({ when: ofChoice(), hidden }, { when: 'all', hidden });
    },
    'role variable': () => ({ when: ofList(), hidden: [] }),
    // On one field or on two, and now and then no record can meet both.
    'read and export': () => {
      const rules = [() => own, ofChoice, ofList];
      return joinOf(rng.pick(rules)(), rng.pick(rules)());
    },
  };
  // Of the shapes that stored totals cannot answer a few are enough.
  const rare = rng.next();
  let shape: Shape;
  if (rare < 0.02) shape = 'none';
  else if (rare < 0.05) shape = 'union on two fields';
  else shape = rng.pick(SHAPES.filter((s) => s !== 'none' && s !== 'union on two fields'));
  const { when, hidden } = roles[shape]();
  const read: AccessRule =
    when === null
      ? { allow: false }
      : when === 'all'
        ? { allow: true }
        : { allow: true, when: { v: 1, root: when } };
  return { shape, user: rng.pick(PEOPLE), access: { read, hidden: [...new Set(hidden)] } };
}

// ---------- questions ----------

interface Question {
  q: Query;
  /** What it is made of, for the counts of the answers. */
  parts: string[];
}

const WHOLE_HOURS = (POOLS.dateTime as string[]).filter((t) => t.endsWith(':00:00.000Z'));

/** A question made for one rollup: mostly one it holds the answer to. */
function questionOf(rng: Rng, type: RecordTypeDef, def: PlannedRollup): Question {
  const typeOf = fieldTypeIn(type);
  const classOf = (ref: string) => FIELD_TYPES[typeOf(ref) as FieldTypeKey].class;
  const parts: string[] = [];
  const { dateField, grain, dims } = def;

  const range = (field: string): ExprNode[] => {
    const cls = classOf(field);
    // Off the boundaries of the hours: a bound inside an hour, or one the hour itself belongs to.
    const off = grain === 'hour' && rng.chance(0.15);
    const pool = (cls === 'date' ? POOLS.date : off ? POOLS.dateTime : WHOLE_HOURS) as SetValue[];
    const any = grain === 'day' || off;
    const bounds = [
      () => op(any ? rng.pick(['gt', 'gte']) : 'gte', field, { value: rng.pick(pool) }),
      () => op(any ? rng.pick(['lt', 'lte']) : 'lt', field, { value: rng.pick(pool) }),
    ];
    const r = rng.next();
    const made = (r < 0.35 ? bounds.slice(0, 1) : r < 0.7 ? bounds.slice(1) : bounds).map((b) =>
      b(),
    );
    const inside = (b: ReturnType<typeof op>) =>
      grain === 'hour' &&
      ((b.op !== 'gte' && b.op !== 'lt') ||
        !WHOLE_HOURS.includes((b.right as { value: string }).value));
    parts.push(made.some(inside) ? 'range off a boundary' : 'range');
    return made as ExprNode[];
  };
  const among = (field: string): ExprNode => {
    const value = () => ({ value: drawValue(rng, classOf(field)) });
    if (rng.chance(0.5)) {
      parts.push('eq');
      return { op: 'eq', left: { field }, right: value() } as ExprNode;
    }
    parts.push('in');
    const right = Array.from({ length: 1 + rng.int(4) }, value);
    return { op: 'in', left: { field }, right } as ExprNode;
  };

  const q: Query = { measures: [] };
  if (rng.chance(0.1)) {
    // Any condition of the language, with variables.
    const { page, vars } = genScope(rng);
    q.filter = genExpr(rng, type, 0.03).expr;
    q.scope = { ...(page ? { page } : {}), ...(vars ? { vars } : {}) };
    parts.push('any condition');
  } else {
    const args: ExprNode[] = [];
    if (dateField !== null && rng.chance(0.45)) {
      if (grain === 'day' && rng.chance(0.25)) args.push(among(dateField));
      else args.push(...range(dateField));
    }
    for (const dim of dims) if (rng.chance(0.25)) args.push(among(dim));
    // A condition on a field the rollup does not hold.
    if (rng.chance(0.03)) args.push(op('gte', fieldOfType(type, 'number'), { value: 1 }) as never);
    const [first] = args;
    if (first) q.filter = cond(args.length === 1 && rng.chance(0.5) ? first : { op: 'and', args });
  }

  const groups: (() => GroupBy)[] = dims.map((field) => () => {
    parts.push('by dimension');
    return { field };
  });
  if (dateField !== null) {
    const byPeriod = () => {
      parts.push('by period');
      return { field: dateField, period: rng.pick(PERIODS) };
    };
    groups.push(byPeriod, byPeriod, byPeriod);
    if (grain === 'day') groups.push(() => ({ field: dateField }));
  }
  if (groups.length > 0 && rng.chance(0.75)) {
    q.groupBy = rng.pick(groups)();
    if (rng.chance(0.4)) q.thenBy = rng.pick(groups)();
    parts.push(q.thenBy ? 'two keys' : 'one key');
  } else parts.push('not grouped');

  const totalable = type.fields.filter((f) => FIELD_TYPES[f.type].totalable).map((f) => f.id);
  const measure = (): Measure => {
    const fields = rng.chance(0.03) ? totalable : def.measures;
    if (fields.length === 0 || rng.chance(0.3)) return { fn: 'count' };
    const field = rng.pick(fields);
    const fn = rng.pick(['sum', 'avg'] as const);
    parts.push(`${fn} of ${typeOf(field)}`);
    return { fn, field };
  };
  q.measures = Array.from({ length: 1 + rng.int(3) }, measure);
  if (rng.chance(0.1)) q.moneyCounts = true;
  return { q, parts };
}

// ---------- the comparison ----------

export interface Difference {
  seed: number;
  round: number;
  person: Person;
  q: Query;
  stored: unknown;
  live: unknown;
}

export interface Tally {
  /** Answers from stored totals, each compared with the live answer. */
  comparisons: number;
  /** Computed live by the store with stored totals too, and compared. */
  live: number;
  /** Refused by both, and the refusals compared. */
  refused: number;
  differences: Difference[];
  /** Answers from stored totals that hold any record. */
  notEmpty: number;
  /** Answers from stored totals of more than one group. */
  grouped: number;
  /** Answers from stored totals of pairs (`thenBy`). */
  twoKeys: number;
  /** Answers from stored totals with amounts in more than one currency. */
  currencies: number;
  /** Answers from stored totals per shape of the person and per part of the question. */
  stored: Record<string, number>;
  /** Live answers per part of the question. */
  computed: Record<string, number>;
}

const REFUSALS = ['ForbiddenError', 'ValidationError'];

type Outcome = { result: TotalsResult } | { refusal: unknown };

/** The answer, or the refusal; any other error (of the database) is thrown on. */
async function outcomeOf(ask: () => Promise<TotalsResult>): Promise<Outcome> {
  let result: TotalsResult | undefined;
  let error: unknown;
  const refusal = await refusalOf(async () => {
    try {
      result = await ask();
    } catch (e) {
      error = e;
      throw e;
    }
  });
  if (result) return { result };
  if (error instanceof Error && REFUSALS.includes(error.name)) return { refusal };
  throw error;
}

/** Asks once with stored totals and once without, and counts what came. */
async function compare(
  tally: Tally,
  world: World,
  at: { seed: number; round: number },
  person: Person,
  { q, parts }: Question,
): Promise<void> {
  const { db, asked } = world;
  const deps = { policy: policyFor(asked, person.access), user: person.user, now: NOW };
  const query = { typeId: asked.id, ...q };
  const ask = (rollups: boolean) =>
    outcomeOf(() => storeOf(db, asked, rollups ? { ...deps, rollups } : deps).totals(query));
  const [given, live] = [await ask(true), await ask(false)];
  let stored: Outcome = given;
  const add = (to: Record<string, number>) => {
    const names = new Set([person.shape, ...parts]);
    if (person.shape === 'read and export' && q.groupBy) {
      names.add(`${person.shape}, ${q.thenBy ? 'two keys' : 'one key'}`);
    }
    for (const name of names) to[name] = (to[name] ?? 0) + 1;
  };
  if ('refusal' in given) tally.refused += 1;
  else if (given.result.computedAt === undefined) {
    tally.live += 1;
    add(tally.computed);
  } else {
    const { computedAt: _, ...result } = given.result;
    stored = { result };
    tally.comparisons += 1;
    add(tally.stored);
    const { groups } = result;
    const lists = groups.flatMap((g) => g.values).filter((v) => Array.isArray(v));
    if (groups.some((g) => g.values.some((v) => (Array.isArray(v) ? v.length > 0 : v))))
      tally.notEmpty += 1;
    if (groups.length > 1) tally.grouped += 1;
    if (q.thenBy !== undefined) tally.twoKeys += 1;
    if (lists.some((list) => list.length > 1)) tally.currencies += 1;
  }
  if (!isDeepStrictEqual(stored, live)) {
    tally.differences.push({ ...at, person, q, stored, live });
  }
}

export interface OracleInput {
  /** One world each. */
  seeds: readonly number[];
  records: number;
  rounds: number;
  /** Questions per round. */
  questions: number;
}

/** Questions of one world asked at the same time. */
const AT_ONCE = 4;

/** One world per seed, the types in turn, each through all its rounds. */
export async function runOracle(
  tenantDb: () => Promise<TenantDb>,
  input: OracleInput,
): Promise<Tally> {
  const tally: Tally = {
    comparisons: 0,
    live: 0,
    refused: 0,
    differences: [],
    notEmpty: 0,
    grouped: 0,
    twoKeys: 0,
    currencies: 0,
    stored: {},
    computed: {},
  };
  const types = genTypes();
  if (types.at(-1)?.id !== ALL_TYPE_ID) throw new Error('oracle: other generated types');
  for (const [i, seed] of input.seeds.entries()) {
    const rng = new Rng(seed);
    const world = await worldOf(
      rng,
      tenantDb,
      types[i % types.length] as RecordTypeDef,
      input.records,
    );
    for (let round = 0; round < input.rounds; round++) {
      await change(rng, world);
      // All drawn before the first is asked, so that the order of the answers changes nothing.
      const asked = Array.from({ length: input.questions }, () => {
        const { def } = rng.pick(world.rollups);
        return [personOf(rng, world.asked), questionOf(rng, world.asked, def)] as const;
      });
      const next = asked.values();
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (const [person, question] of next) {
            await compare(tally, world, { seed, round }, person, question);
          }
        }),
      );
    }
  }
  return tally;
}

/** The names of `names` that no count is kept for: what a run has not covered. */
export const missingIn = (counts: Record<string, number>, names: readonly string[]): string[] =>
  names.filter((name) => !counts[name]);

/** The shapes of role and forms of question that stored totals answer. */
export const ANSWERED = [
  ...SHAPES.filter((s) => s !== 'none' && s !== 'union on two fields'),
  'eq',
  'in',
  'range',
  'any condition',
  'by dimension',
  'by period',
  'not grouped',
  'one key',
  'two keys',
  'read and export, one key',
  'read and export, two keys',
  'sum of number',
  'avg of number',
  'sum of money',
  'avg of money',
];
/** Those it computes live (a range off a boundary unless the question can match nothing). */
export const COMPUTED = ['union on two fields', 'range off a boundary'];

/** The differences in short, the smallest first, for the message of a failed test. */
export const told = (tally: Tally): string =>
  JSON.stringify(
    [...tally.differences]
      .sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)
      .slice(0, 3),
    null,
    1,
  );
