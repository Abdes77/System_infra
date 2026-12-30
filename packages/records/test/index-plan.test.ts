// Plans agree (KD, docs/design/part-01.md §2.3 fork 5, §9): the shared record index only supplies
// candidate ids, so `list` with the index returns exactly the pages `list` returns with
// `RECORD_INDEX=off` (rows, order, `nextCursor`), for generated filters, sorts, page sizes and
// cursor walks, on both storage settings, with `systemPolicy()` and with a restricted policy.
// With lowered limits, the counters of `index-plan.ts` prove that every path answered cases:
// lookup, walk at the first and at the second size, the three reasons a walk falls back, scan.
// The frozen read cases of `store-cases.json` agree too; under `pnpm test:contract:indexed`
// their entries come from `insertRawRecord` itself (records.md, Deviations §7.2).
//
// Step T01BS04 writes this file before the planner exists (step T01BS05). Step T02BS12 (design
// part-02 2.18) extends the comparison to ranges (each operator, several parts on one field, open
// and closed ends, ranges under and over `lookupMax`) and to `eq` and `in` on text, email, phone
// and URL fields, whose entries hold the first 200 characters of a value.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  type ListQuery,
  type ListResult,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type Sort,
  ValidationError,
} from '../src/index.ts';
import { indexColumnOf, indexValueSql } from '../src/store/index-entries.ts';
import {
  type IndexPlanCounts,
  type IndexPlanLimits,
  indexPlanCounts,
  indexPlanLimits,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../src/store/index-plan.ts';
import { systemPolicy } from '../src/system.ts';
import {
  insertRawRecord,
  recordTablesOf,
  sampleSchema,
  testIndexTable,
  testRecordTable,
} from '../src/testing.ts';
import table from './contract/store-cases.json';
import { valuesById, withIds } from './contract/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];

/** The fixed seed and sizes of the generated data and cases. */
const SEED = 0x7015b504;
const COUNT = 3200;
const CASES = 48;
/** The time a test over the big type may take; the whole file stays under 60 seconds. */
const LONG = 40_000;

const fixedId = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const USER = fixedId(0xa001);
const OTHER = fixedId(0xa002);
const THIRD = fixedId(0xa003);
const USERS = [USER, OTHER, THIRD];
const REFS = [0xb001, 0xb002, 0xb003, 0xb004, 0xb005, 0xb006].map(fixedId);
const ABSENT_REF = fixedId(0xb0ff);
const OPTIONS = ['todo', 'doing', 'done'];
const DATES = Array.from({ length: 12 }, (_, k) =>
  new Date(Date.UTC(2026, 0, 1 + 7 * k)).toISOString().slice(0, 10),
);
const NEW_DATE = '2026-06-30';
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'Epsilon', 'zeta', 'Ärger', 'eta'];
const NOW = new Date('2026-02-01T00:00:00.000Z');
const BASE_TIME = Date.UTC(2026, 0, 1);

/** The fields the big type flags `indexed`: every supported field. `user` is never ready. */
const FLAGGED = ['number', 'date', 'date_time', 'choice', 'reference', 'user'];
const READY = ['number', 'date', 'date_time', 'choice', 'reference'];
const NOT_READY = 'user';

/** Limit sets the generated cases run under: the defaults and three lowered ones. */
const DEFAULTS: Partial<IndexPlanLimits> = {};
const SMALL: Partial<IndexPlanLimits> = { lookupMax: 300, walkSizes: [20, 200], spreadFactor: 4 };
const TINY: Partial<IndexPlanLimits> = { lookupMax: 50, walkSizes: [5, 60], spreadFactor: 2 };
const MID: Partial<IndexPlanLimits> = { lookupMax: 1000, walkSizes: [100, 1000], spreadFactor: 4 };
const PRESETS = [DEFAULTS, SMALL, TINY, MID];

// The comparison sets `RECORD_INDEX=off` itself; any other value lets the index answer.
vi.stubEnv('RECORD_INDEX', '');

afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
});

describe('the test hooks of index-plan.ts', () => {
  it('set and reset the limits, and reset the counters', () => {
    expect(indexPlanLimits()).toEqual({
      lookupMax: 20_000,
      walkSizes: [2_000, 20_000],
      spreadFactor: 4,
    });
    setIndexPlanLimits({ lookupMax: 7, walkSizes: [3, 9], spreadFactor: 2 });
    expect(indexPlanLimits()).toEqual({ lookupMax: 7, walkSizes: [3, 9], spreadFactor: 2 });
    expect(() => setIndexPlanLimits({ walkSizes: [9, 3] })).toThrow();
    expect(() => setIndexPlanLimits({ lookupMax: 0 })).toThrow();
    resetIndexPlanLimits();
    expect(indexPlanLimits().walkSizes).toEqual([2_000, 20_000]);
    resetIndexPlanCounts();
    expect(indexPlanCounts()).toEqual({
      lookup: 0,
      walk1: 0,
      walk2: 0,
      scan: 0,
      walkTooFew: 0,
      walkTooSpread: 0,
      walkNotFilled: 0,
      native: 0,
    });
  });
});

/** mulberry32: a small generator with a fixed seed, so the data and the cases never change. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rnd = () => number;
const pick = <T>(rnd: Rnd, xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
const maybe = <T>(rnd: Rnd, missing: number, make: () => T): T | undefined =>
  rnd() < missing ? undefined : make();

const fieldOf = (type: RecordTypeDef, key: string) => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field;
};
const sampleOf = (storage: Storage): RecordTypeDef => {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
};
/** The sample schema with exactly the fields of `flagged` (short keys) of `typeId` flagged. */
function viewWith(typeId: string, flagged: readonly string[]): SchemaView {
  return {
    types: sampleSchema().types.map((t) =>
      t.id !== typeId
        ? t
        : {
            ...t,
            fields: t.fields.map(({ indexed: _i, ...f }) =>
              flagged.includes(f.key) ? { ...f, indexed: true } : f,
            ),
          },
    ),
  };
}
const ALL_KEYS = sampleSchema().types[0]?.fields.map((f) => f.key) ?? [];

/** Writes rows the store never writes (set-based seeding, entries, state rows). */
function rawWrite(db: TenantDb, statements: [string, unknown[]][]): Promise<unknown> {
  return commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'test.index-plan' },
    action: 'test.index_plan',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      for (const [text, params] of statements) await tx.query(text, params);
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.index_plan', payload: {} }],
  });
}

/** Reads the tenant's tables as `erp_admin`. */
async function read<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return (await c.query(text, params)) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}

/**
 * The entries of the fields `keys`, set-based with `indexValueSql` (as the fill does), for the
 * live records of the type that have a value and match `only` (SQL over `r`), and state rows with
 * `ready` as given.
 */
function indexStatements(
  tenantId: string,
  type: RecordTypeDef,
  table: string,
  keys: readonly string[],
  ready: boolean,
  only = 'true',
): [string, unknown[]][] {
  const out: [string, unknown[]][] = [];
  for (const key of keys) {
    const field = fieldOf(type, key);
    const column = indexColumnOf(field);
    if (column === null) throw new Error(`${key} is not a field the index keeps`);
    const value = indexValueSql(type, field);
    out.push([
      `insert into ${testIndexTable()} (tenant_id, type_id, record_id, field_id, ${column})
       select r.tenant_id, r.type_id, r.id, $3::uuid, ${value} from ${table} r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
          and ${value} is not null and (${only})
       on conflict (tenant_id, type_id, record_id, field_id)
       do update set ${column} = excluded.${column}`,
      [tenantId, type.id, field.id],
    ]);
    out.push([
      `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::boolean, case when $4::boolean then now() end)
       on conflict (tenant_id, type_id, field_id)
       do update set ready = excluded.ready, ready_at = excluded.ready_at`,
      [tenantId, type.id, field.id, ready],
    ]);
  }
  return out;
}

/** The record table of `type` in the tenant's layout (`recordTablesOf`); a typed type keeps its own. */
async function tableIn(db: TenantDb, type: RecordTypeDef): Promise<string> {
  return type.storage === 'json' ? (await recordTablesOf(db)).records : `tenant."${type.table}"`;
}

/** Updates the planner statistics of the record and index tables (as their owner). */
function analyze(): Promise<unknown> {
  return withConn('migrator', 'tenant', (c) =>
    c.query(`analyze ${testRecordTable()}, tenant.rt_sample, ${testIndexTable()}`),
  );
}

// ---------- the comparison ----------

type Outcome = { ok: ListResult } | { error: unknown };
const outcome = (p: Promise<ListResult>): Promise<Outcome> =>
  p.then(
    (ok) => ({ ok }),
    (e: unknown) => ({
      error:
        e instanceof ValidationError
          ? { validation: e.issues.map(({ path, code }) => ({ path, code })) }
          : String(e),
    }),
  );

/** One `list` call with `RECORD_INDEX=off`. */
async function listOff(store: RecordStore, q: ListQuery): Promise<Outcome> {
  const before = process.env.RECORD_INDEX;
  process.env.RECORD_INDEX = 'off';
  try {
    return await outcome(store.list(q));
  } finally {
    process.env.RECORD_INDEX = before;
  }
}

/**
 * The answers with `RECORD_INDEX=off` of the stores marked `fixed`, by query (T02BS21e). A fixed
 * store is one whose records do not change while it is used, so the same query gets the same
 * answer without the index; a query compared under several limit sets reads that answer once.
 * Every call with the index is still made and compared.
 */
const fixedAnswers = new WeakMap<RecordStore, Map<string, Outcome>>();

/** Marks `store` as one whose records stay as they are for as long as it is used. */
function fixed(store: RecordStore): RecordStore {
  fixedAnswers.set(store, new Map());
  return store;
}

/** The answer of `q` with `RECORD_INDEX=off`; read once per query for a fixed store. */
async function reference(store: RecordStore, q: ListQuery): Promise<Outcome> {
  const answers = fixedAnswers.get(store);
  if (!answers) return listOff(store, q);
  const key = JSON.stringify(q);
  const known = answers.get(key);
  if (known) return known;
  const off = await listOff(store, q);
  answers.set(key, off);
  return off;
}

const ZERO: IndexPlanCounts = {
  lookup: 0,
  walk1: 0,
  walk2: 0,
  scan: 0,
  walkTooFew: 0,
  walkTooSpread: 0,
  walkNotFilled: 0,
  native: 0,
};
const addCounts = (a: IndexPlanCounts, before: IndexPlanCounts, after: IndexPlanCounts) => {
  const out = { ...a };
  for (const k of Object.keys(ZERO) as (keyof IndexPlanCounts)[]) {
    out[k] += after[k] - before[k];
  }
  return out;
};

interface Walk {
  /** The pages read (with the index), in order. */
  pages: ListResult[];
  /** What the calls with the index counted. */
  counts: IndexPlanCounts;
}

/**
 * Reads up to `maxPages` pages of `q` both ways under the limits `limits` and expects every page
 * with the index to equal the page with `RECORD_INDEX=off`, error or not.
 */
async function agree(
  store: RecordStore,
  q: ListQuery,
  label: string,
  maxPages = 4,
  limits: Partial<IndexPlanLimits> = {},
): Promise<Walk> {
  const walk: Walk = { pages: [], counts: { ...ZERO } };
  resetIndexPlanLimits();
  setIndexPlanLimits(limits);
  let cursor: string | null = null;
  for (let page = 1; page <= maxPages; page++) {
    const query: ListQuery = cursor ? { ...q, cursor } : q;
    const off = await reference(store, query);
    const before = indexPlanCounts();
    const on = await outcome(store.list(query));
    walk.counts = addCounts(walk.counts, before, indexPlanCounts());
    expect(on, `${label}, page ${page}, limits ${JSON.stringify(limits)}`).toEqual(off);
    if (!('ok' in off)) break;
    walk.pages.push(off.ok);
    if (off.ok.nextCursor === null) break;
    cursor = off.ok.nextCursor;
  }
  resetIndexPlanLimits();
  return walk;
}

// ---------- the data of the big type ----------

interface Spec {
  deleted: boolean;
  ownerId: string;
  values: Record<string, unknown>;
}

/**
 * COUNT records in id order. `number` has 40 values (groups of about 70), `date` 12 (groups of
 * about 230), `date_time` rises with the record (groups of 3); each has records without a value.
 * `text` is `tenth` on every tenth record and `rare` on every 400th, so a filter on it matches a
 * known share of any stretch of the `date_time` order.
 */
function makeSpecs(): Spec[] {
  const rnd = prng(SEED);
  return Array.from({ length: COUNT }, (_, i): Spec => {
    let text = maybe(rnd, 0.05, () => pick(rnd, WORDS));
    if (i % 10 === 0) text = 'tenth';
    if (i % 400 === 7) text = 'rare';
    const values: Record<string, unknown> = {
      text,
      number: maybe(rnd, 0.1, () => Math.floor(rnd() * 40) - 5 + (rnd() < 0.05 ? 0.5 : 0)),
      money: maybe(rnd, 0.1, () => ({
        amount: Math.floor(rnd() * 50) * 100,
        currency: pick(rnd, ['EUR', 'USD']),
      })),
      date: maybe(rnd, 0.15, () => pick(rnd, DATES)),
      date_time: maybe(rnd, 0.05, () =>
        new Date(BASE_TIME + Math.floor(i / 3) * 60_000).toISOString(),
      ),
      boolean: maybe(rnd, 0.1, () => rnd() < 0.5),
      choice: maybe(rnd, 0.1, () => pick(rnd, OPTIONS)),
      reference: maybe(rnd, 0.2, () => pick(rnd, REFS)),
      user: maybe(rnd, 0.15, () => pick(rnd, USERS)),
      email: maybe(rnd, 0.5, () => `p${i % 97}@example.test`),
    };
    for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
    return { deleted: rnd() < 0.05, ownerId: rnd() < 0.5 ? USER : OTHER, values };
  });
}

/** Writes the records set-based, a chunk per statement, in one `commitChange`. */
async function seedRecords(db: TenantDb, type: RecordTypeDef, specs: Spec[]): Promise<void> {
  const ids = specs.map(() => newId()).sort();
  const objects = specs.map((s, i) => {
    const created = new Date(BASE_TIME + i * 1000).toISOString();
    const row: Record<string, unknown> = {
      tenant_id: db.tenantId,
      id: ids[i],
      type_id: type.id,
      owner_id: s.ownerId,
      created_at: created,
      created_by: null,
      updated_at: created,
      updated_by: null,
      version: 1,
      deleted_at: s.deleted ? created : null,
    };
    const inJson: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(s.values)) {
      const field = fieldOf(type, key);
      if (type.storage === 'table' && field.column) {
        if (field.type === 'money') {
          const money = value as { amount: number; currency: string };
          row[field.column] = money.amount;
          row[`${field.column}_currency`] = money.currency;
        } else {
          row[field.column] = value;
        }
      } else {
        inJson[field.id] = value;
      }
    }
    row[type.storage === 'json' ? 'data' : 'extra'] = inJson;
    return row;
  });
  const columns = [
    ...new Set(['tenant_id', 'data', 'extra', ...objects.flatMap((o) => Object.keys(o))]),
  ].filter((c) => (type.storage === 'json' ? c !== 'extra' : c !== 'data'));
  const list = columns.join(', ');
  const table = await tableIn(db, type);
  const statements: [string, unknown[]][] = [];
  for (let start = 0; start < objects.length; start += 800) {
    statements.push([
      `insert into ${table} (${list})
       select ${list} from jsonb_populate_recordset(null::${table}, $1::jsonb)`,
      [JSON.stringify(objects.slice(start, start + 800))],
    ]);
  }
  await rawWrite(db, statements);
}

// ---------- generated cases ----------

const VALUES: Record<string, readonly unknown[]> = {
  choice: OPTIONS,
  reference: [...REFS, ABSENT_REF],
  user: USERS,
  number: [...Array.from({ length: 40 }, (_, k) => k - 5), 2.5, 99],
  date: [...DATES, '2027-01-01'],
};

function eqIn(rnd: Rnd, f: (key: string) => string): ExprNode {
  const key = pick(rnd, Object.keys(VALUES));
  const values = VALUES[key] as readonly (string | number)[];
  const field = { field: f(key) };
  if (rnd() < 0.55) {
    if (key === 'user' && rnd() < 0.4) return { op: 'eq', left: field, right: { var: 'user.id' } };
    const value = { value: pick(rnd, values) };
    return rnd() < 0.15
      ? { op: 'eq', left: value, right: field }
      : { op: 'eq', left: field, right: value };
  }
  const n = 1 + Math.floor(rnd() * 4);
  return {
    op: 'in',
    left: field,
    right: Array.from({ length: n }, () => ({ value: pick(rnd, values) })),
  };
}

function range(rnd: Rnd, f: (key: string) => string): ExprNode {
  const key = pick(rnd, ['number', 'date', 'date_time']);
  const op = pick(rnd, ['gt', 'gte', 'lt', 'lte'] as const);
  const value =
    key === 'number'
      ? Math.floor(rnd() * 44) - 7
      : key === 'date'
        ? pick(rnd, DATES)
        : new Date(BASE_TIME + Math.floor(rnd() * (COUNT / 3)) * 60_000).toISOString();
  return { op, left: { field: f(key) }, right: { value } };
}

function other(rnd: Rnd, f: (key: string) => string): ExprNode {
  switch (Math.floor(rnd() * 7)) {
    case 0:
      return { op: 'eq', left: { field: f('boolean') }, right: { value: rnd() < 0.5 } };
    case 1:
      return { op: 'eq', left: { field: f('text') }, right: { value: 'tenth' } };
    case 2:
      return { op: 'contains', left: { field: f('text') }, right: { value: 'ta' } };
    case 3:
      return { op: 'empty', arg: { field: f(pick(rnd, ['number', 'date', 'choice'])) } };
    case 4:
      return { op: 'ne', left: { field: f('choice') }, right: { value: pick(rnd, OPTIONS) } };
    case 5:
      return { op: 'not', arg: eqIn(rnd, f) };
    default:
      return {
        op: 'gt',
        left: { field: f('money') },
        right: { value: { amount: Math.floor(rnd() * 5000), currency: 'EUR' } },
      };
  }
}

function filterOf(rnd: Rnd, f: (key: string) => string): ListQuery['filter'] {
  const r = rnd();
  let root: ExprNode;
  if (r < 0.12) return undefined;
  if (r < 0.37) root = eqIn(rnd, f);
  else if (r < 0.67) {
    const second = pick(rnd, [range, other, eqIn])(rnd, f);
    const args = [eqIn(rnd, f), second];
    if (rnd() < 0.3) args.push(pick(rnd, [range, other])(rnd, f));
    root = { op: 'and', args };
  } else if (r < 0.79)
    root = { op: 'and', args: [pick(rnd, [range, other])(rnd, f), eqIn(rnd, f)] };
  else if (r < 0.88) root = { op: 'or', args: [eqIn(rnd, f), eqIn(rnd, f)] };
  else root = pick(rnd, [range, other])(rnd, f);
  return { v: 1, root };
}

const WALKABLE = ['number', 'date', 'date_time'];
const OTHER_SORTS = ['text', 'choice', 'boolean', 'money', 'email', 'createdAt', 'id'];

function sortOf(rnd: Rnd, f: (key: string) => string): Sort[] | undefined {
  const r = rnd();
  if (r < 0.12) return undefined;
  const name = (key: string) => (key === 'createdAt' || key === 'id' ? key : f(key));
  const first = rnd() < 0.75 ? pick(rnd, WALKABLE) : pick(rnd, OTHER_SORTS);
  const dir = () => (rnd() < 0.5 ? ('asc' as const) : ('desc' as const));
  const sort: Sort[] = [{ field: name(first), dir: dir() }];
  if (r > 0.62) {
    const pool = [...WALKABLE, ...OTHER_SORTS].filter((k) => k !== first);
    sort.push({ field: name(pick(rnd, pool)), dir: dir() });
  }
  return sort;
}

interface Case {
  query: Omit<ListQuery, 'typeId'>;
  pages: number;
  limits: Partial<IndexPlanLimits>;
}

function makeCases(seed: number, f: (key: string) => string): Case[] {
  const rnd = prng(seed);
  return Array.from({ length: CASES }, (): Case => {
    const filter = filterOf(rnd, f);
    const sort = sortOf(rnd, f);
    const limit = pick(rnd, [1, 2, 5, 7, 20, 50, 200, undefined]);
    return {
      query: {
        ...(filter ? { filter } : {}),
        ...(sort ? { sort } : {}),
        ...(limit ? { limit } : {}),
      },
      pages: limit !== undefined && limit <= 7 ? 6 : 4,
      limits: pick(rnd, PRESETS),
    };
  });
}

// ---------- the big type ----------

const ALLOW: AccessRule = { allow: true };

describe.each(STORAGES)('plans agree on a seeded %s type', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const type = sampleOf(storage);
  const f = (key: string) => fieldOf(type, key).id;
  const view = viewWith(type.id, FLAGGED);
  /** The read condition: own records, or records whose choice is `done`; `reference` is hidden. */
  const restricted: AccessPolicy = {
    types: {
      [type.id]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: {
              op: 'or',
              args: [
                { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
                { op: 'eq', left: { field: f('choice') }, right: { value: 'done' } },
              ],
            },
          },
        },
        create: ALLOW,
        update: ALLOW,
        delete: ALLOW,
        hidden: [f('reference')],
        readonly: [],
      },
    },
  };
  const storeOf = (schema: SchemaView, policy: AccessPolicy = systemPolicy()): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.index-plan' },
      now: () => NOW,
    });
  const q = (query: Omit<ListQuery, 'typeId'>): ListQuery => ({ typeId: type.id, ...query });

  beforeAll(async () => {
    // The record index holds the entries of the shared record table; a moved type has its own indexes.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    await seedRecords(db, type, makeSpecs());
    // Ready entries for five fields; `user` has entries for half of its records only (those of
    // an even seed position: `created_at` is one second per position) and is not ready, so a plan
    // that used it would lose rows. (Ids are UUIDv7 and all start with the same time digits, so
    // a condition on their text would not pick half.)
    const table = await tableIn(db, type);
    await rawWrite(db, [
      ...indexStatements(tenant.tenantId, type, table, READY, true),
      ...indexStatements(
        tenant.tenantId,
        type,
        table,
        [NOT_READY],
        false,
        `extract(epoch from r.created_at)::bigint % 2 = 0`,
      ),
    ]);
    // Fresh statistics after a bulk load, so PostgreSQL plans both ways from the data seeded and
    // not from what autovacuum happened to see earlier (the run time stays the same every run).
    await analyze();
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('is seeded with at least 3,000 records, ties, missing values and deleted records', async () => {
    const table = await tableIn(db, type);
    const [counts] = await read<{ total: number; live: number; entries: number; ready: number }>(
      tenant.tenantId,
      `select (select count(*)::int from ${table} where type_id = $1) as total,
              (select count(*)::int from ${table}
                where type_id = $1 and deleted_at is null) as live,
              (select count(*)::int from ${testIndexTable()} where type_id = $1) as entries,
              (select count(*)::int from tenant.record_index_fields
                where type_id = $1 and ready) as ready`,
      [type.id],
    );
    expect(counts?.total).toBeGreaterThanOrEqual(3000);
    expect(counts?.live).toBeLessThan(counts?.total as number);
    expect(counts?.entries).toBeGreaterThan(4 * 2500);
    expect(counts?.ready).toBe(READY.length);
    // The field that is not ready lacks the entries of about half of its records.
    const user = fieldOf(type, NOT_READY);
    const [partial] = await read<{ withValue: number; entries: number }>(
      tenant.tenantId,
      `select (select count(*)::int from ${table} r
                where r.type_id = $1 and r.deleted_at is null
                  and ${indexValueSql(type, user)} is not null) as "withValue",
              (select count(*)::int from ${testIndexTable()}
                where type_id = $1 and field_id = $2) as entries`,
      [type.id, user.id],
    );
    expect(partial?.entries).toBeGreaterThan(0.3 * (partial?.withValue as number));
    expect(partial?.entries).toBeLessThan(0.7 * (partial?.withValue as number));
  });

  it.each([
    ['systemPolicy()', 0],
    ['a restricted policy with a read condition and a hidden field', 1],
  ] as const)(
    'generated cases agree with %s',
    async (_name, which) => {
      const store = storeOf(view, which === 0 ? systemPolicy() : restricted);
      for (const [i, c] of makeCases(SEED + 1 + which, f).entries()) {
        await agree(store, q(c.query), `case ${i}: ${JSON.stringify(c.query)}`, c.pages, c.limits);
      }
    },
    LONG,
  );

  it(
    'cursor walks cross groups of equal values',
    async () => {
      const store = fixed(storeOf(view));
      const walks: [string, string, number][] = [
        ['number', 'asc', 50],
        ['number', 'desc', 50],
        ['date', 'asc', 150],
        ['date', 'desc', 150],
        ['date_time', 'desc', 7],
      ];
      for (const limits of [DEFAULTS, SMALL, TINY]) {
        for (const [key, dir, limit] of walks) {
          const sort = [{ field: f(key), dir: dir as 'asc' | 'desc' }];
          const { pages } = await agree(store, q({ sort, limit }), `walk ${key} ${dir}`, 8, limits);
          const keyValue = (r: ListResult['rows'][number]) => JSON.stringify(r.values[f(key)]);
          let split = 0;
          let spanning = 0;
          for (const [k, page] of pages.entries()) {
            if (new Set(page.rows.map(keyValue)).size > 1) spanning++;
            const next = pages[k + 1]?.rows[0];
            const last = page.rows.at(-1);
            if (next && last && keyValue(next) === keyValue(last)) split++;
          }
          expect(pages.length, `${key} ${dir}`).toBe(8);
          expect(split, `${key} ${dir}: a cursor inside a group`).toBeGreaterThan(0);
          expect(spanning, `${key} ${dir}: a page over two groups`).toBeGreaterThan(0);
        }
      }
      // Filtered walks over the groups, with the restricted policy too.
      const filter = {
        v: 1 as const,
        root: {
          op: 'in',
          left: { field: f('choice') },
          right: [{ value: 'todo' }, { value: 'done' }],
        },
      } as ListQuery['filter'];
      for (const policy of [systemPolicy(), restricted]) {
        const s = fixed(storeOf(view, policy));
        for (const limits of PRESETS) {
          const sort = [
            { field: f('number'), dir: 'desc' as const },
            { field: f('date'), dir: 'asc' as const },
          ];
          await agree(s, q({ filter, sort, limit: 30 }), 'filtered walk', 6, limits);
        }
      }
    },
    LONG,
  );

  it(
    'each path answers cases with lowered limits',
    async () => {
      const store = storeOf(view);
      let total = { ...ZERO };
      const run = async (
        label: string,
        query: Omit<ListQuery, 'typeId'>,
        limits: Partial<IndexPlanLimits>,
        pages = 4,
      ) => {
        const { counts } = await agree(store, q(query), label, pages, limits);
        total = addCounts(total, ZERO, counts);
        return counts;
      };
      const eq = (key: string, value: unknown): ExprNode => ({
        op: 'eq',
        left: { field: f(key) },
        right: { value: value as string },
      });
      const byTime = [{ field: f('date_time'), dir: 'asc' as const }];
      const lowered = {
        lookupMax: 2000,
        walkSizes: [20, 400] as [number, number],
        spreadFactor: 4,
      };

      const lookup = await run(
        'lookup',
        { filter: { v: 1, root: eq('choice', 'doing') } },
        lowered,
      );
      expect(lookup.lookup, 'lookup').toBeGreaterThan(0);
      const lookupIn = await run(
        'lookup in',
        {
          filter: {
            v: 1,
            root: {
              op: 'and',
              args: [
                {
                  op: 'in',
                  left: { field: f('reference') },
                  right: [{ value: REFS[0] as string }],
                },
                eq('boolean', true),
              ],
            },
          },
          sort: [{ field: f('text'), dir: 'asc' }],
          limit: 20,
        },
        lowered,
      );
      expect(lookupIn.lookup, 'lookup through in').toBeGreaterThan(0);

      const walk1 = await run('walk at the first size', { sort: byTime, limit: 10 }, lowered);
      expect(walk1.walk1, 'walk1').toBeGreaterThan(0);

      const tenth = { v: 1 as const, root: eq('text', 'tenth') };
      const walk2 = await run(
        'walk at the second size',
        { filter: tenth, sort: byTime, limit: 5 },
        lowered,
      );
      expect(walk2.walk2, 'walk2').toBeGreaterThan(0);

      const rare = { v: 1 as const, root: eq('text', 'rare') };
      const tooFew = await run('too few', { filter: rare, sort: byTime, limit: 5 }, lowered, 2);
      expect(tooFew.walkTooFew, 'walkTooFew').toBeGreaterThan(0);

      // Groups of about 230 equal dates: more than spreadFactor × N candidates at both sizes.
      const spread = await run(
        'too spread',
        { sort: [{ field: f('date'), dir: 'asc' }], limit: 10 },
        { lookupMax: 2000, walkSizes: [5, 20], spreadFactor: 2 },
        3,
      );
      expect(spread.walkTooSpread, 'walkTooSpread').toBeGreaterThan(0);

      // Both sizes above the entry count: every page takes all entries left; at the end the
      // records without a number follow and the entries left do not fill the page.
      const notFilled = await run(
        'not filled',
        { sort: [{ field: f('number'), dir: 'asc' }], limit: 200 },
        { lookupMax: 2000, walkSizes: [5000, 10000], spreadFactor: 4 },
        40,
      );
      expect(notFilled.walkNotFilled, 'walkNotFilled').toBeGreaterThan(0);

      const scan = await run(
        'scan',
        { sort: [{ field: f('text'), dir: 'asc' }], limit: 20 },
        lowered,
      );
      expect(scan.scan, 'scan').toBeGreaterThan(0);
      // A filter on the field that is not ready.
      await run('not ready', { filter: { v: 1, root: eq('user', OTHER) }, limit: 50 }, lowered);

      for (const k of Object.keys(ZERO) as (keyof IndexPlanCounts)[]) {
        // `native` is no path: it counts the lists of a type in its own table, and this one has not moved.
        if (k === 'native') expect(total[k]).toBe(0);
        else expect(total[k], `${k} over all cases`).toBeGreaterThan(0);
      }
    },
    LONG,
  );

  it(
    'ranges agree: a lookup under lookupMax, the walk or the scan over it',
    async () => {
      const cmp = (key: string, op: string, value: unknown): ExprNode =>
        ({ op, left: { field: f(key) }, right: { value } }) as ExprNode;
      const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
      const time = (minutes: number) => new Date(BASE_TIME + minutes * 60_000).toISOString();
      // Every operator at a value records hold (the edge of `gt` against `gte`, `lt` against
      // `lte`) and at one they do not; open ends (one part) and closed ones (two or three parts
      // on one field), an empty range, the literal on the left, and a range after an `eq`.
      const ranges: [string, ExprNode][] = [];
      for (const op of ['gt', 'gte', 'lt', 'lte']) {
        ranges.push([`number ${op} 30`, cmp('number', op, 30)]);
        ranges.push([`number ${op} -2.5`, cmp('number', op, -2.5)]);
        ranges.push([`date ${op} ${DATES[9]}`, cmp('date', op, DATES[9])]);
        ranges.push([`date_time ${op} 40 minutes`, cmp('date_time', op, time(40))]);
      }
      ranges.push(
        ['number from 3 to 6', and(cmp('number', 'gte', 3), cmp('number', 'lte', 6))],
        ['number between 3 and 6', and(cmp('number', 'gt', 3), cmp('number', 'lt', 6))],
        [
          'number in three parts',
          and(cmp('number', 'gt', 0), cmp('number', 'lt', 20), cmp('number', 'lte', 4)),
        ],
        ['number empty range', and(cmp('number', 'gt', 10), cmp('number', 'lt', 5))],
        ['number one value', and(cmp('number', 'gte', 7), cmp('number', 'lte', 7))],
        [
          'date range',
          and(
            cmp('date', 'gt', DATES[2]),
            cmp('date', 'lte', DATES[5]),
            cmp('boolean', 'eq', true),
          ),
        ],
        [
          'date_time range',
          and(cmp('date_time', 'gte', time(100)), cmp('date_time', 'lt', time(160))),
        ],
        [
          'literal on the left',
          { op: 'lte', left: { value: 12 }, right: { field: f('number') } } as ExprNode,
        ],
        [
          'two fields',
          and(cmp('date', 'gte', DATES[6]), cmp('number', 'lt', 0), cmp('date', 'lt', DATES[8])),
        ],
        [
          'eq first, then a range',
          and(cmp('choice', 'eq', 'todo'), cmp('number', 'gte', 20), cmp('number', 'lt', 25)),
        ],
        [
          'a range in an or',
          { op: 'or', args: [cmp('number', 'lt', -3), cmp('number', 'gt', 33)] },
        ],
      );
      const sorts: (Sort[] | undefined)[] = [
        undefined,
        [{ field: f('number'), dir: 'asc' }],
        [{ field: f('date_time'), dir: 'desc' }],
        [{ field: f('text'), dir: 'asc' }],
        [
          { field: f('date'), dir: 'desc' },
          { field: f('number'), dir: 'asc' },
        ],
      ];
      // This case writes nothing: one store answers every query of the plain policy.
      const plain = fixed(storeOf(view));
      let total = { ...ZERO };
      for (const [n, [label, root]] of ranges.entries()) {
        for (const limits of [DEFAULTS, n % 2 === 0 ? SMALL : TINY]) {
          const sort = sorts[n % sorts.length];
          const query = q({ filter: { v: 1, root }, ...(sort ? { sort } : {}), limit: 25 });
          const { counts } = await agree(plain, query, label, 2, limits);
          total = addCounts(total, ZERO, counts);
        }
      }
      for (const [n, [label, root]] of ranges.entries()) {
        if (n % 3 !== 0) continue;
        const query = q({ filter: { v: 1, root }, limit: 7 });
        await agree(storeOf(view, restricted), query, `${label}, restricted`, 3, SMALL);
      }
      expect(total.lookup, 'ranges answered by a lookup').toBeGreaterThan(0);
      expect(total.walk1 + total.walk2 + total.scan, 'ranges over lookupMax').toBeGreaterThan(0);

      // About 210 entries from 3 to 6: a lookup at the defaults, not with `lookupMax` 50.
      const closed = q({
        filter: { v: 1, root: and(cmp('number', 'gte', 3), cmp('number', 'lte', 6)) },
        limit: 40,
      });
      const under = await agree(plain, closed, 'closed range, under lookupMax', 3);
      expect(under.counts.lookup, 'closed range under lookupMax').toBe(3);
      const over = await agree(plain, closed, 'closed range, over lookupMax', 3, TINY);
      expect(over.counts.lookup, 'closed range over lookupMax').toBe(0);
      expect(over.counts.scan, 'closed range over lookupMax').toBe(3);
      // An open range over most of the records: over the lowered `lookupMax`, then the walk.
      const open = q({
        filter: { v: 1, root: cmp('date_time', 'gte', time(30)) },
        sort: [{ field: f('number'), dir: 'desc' }],
        limit: 20,
      });
      const walked = await agree(plain, open, 'open range, then the walk', 3, MID);
      expect(walked.counts.lookup, 'open range over lookupMax').toBe(0);
      expect(walked.counts.walk1 + walked.counts.walk2, 'open range, walk').toBe(3);
      const looked = await agree(plain, open, 'open range, defaults', 3);
      expect(looked.counts.lookup, 'open range under the default lookupMax').toBe(3);
    },
    LONG,
  );

  it(
    'a field un-flagged and flagged again keeps right entries',
    async () => {
      const unflagged = viewWith(
        type.id,
        FLAGGED.filter((k) => k !== 'date'),
      );
      const writer = storeOf(unflagged);
      const dateCases = (): Omit<ListQuery, 'typeId'>[] => [
        {
          filter: {
            v: 1,
            root: { op: 'eq', left: { field: f('date') }, right: { value: NEW_DATE } },
          },
        },
        {
          filter: {
            v: 1,
            root: {
              op: 'in',
              left: { field: f('date') },
              right: [{ value: DATES[2] as string }, { value: NEW_DATE }],
            },
          },
          limit: 40,
        },
        { sort: [{ field: f('date'), dir: 'asc' }], limit: 150 },
        { sort: [{ field: f('date'), dir: 'desc' }], limit: 7 },
        {
          filter: {
            v: 1,
            root: { op: 'gte', left: { field: f('date') }, right: { value: DATES[9] as string } },
          },
          sort: [{ field: f('date'), dir: 'desc' }],
          limit: 50,
        },
      ];

      // While the field is not flagged the store keeps writing its entries (its state row stays).
      const { rows } = await writer.list(
        q({ sort: [{ field: f('date'), dir: 'asc' }], limit: 60 }),
      );
      for (const [k, row] of rows.entries()) {
        if (k < 40) {
          await writer.update(type.id, row.id, {
            expectedVersion: row.version,
            values: { [f('date')]: k % 2 === 0 ? NEW_DATE : null },
          });
        } else {
          await writer.remove(type.id, row.id, { expectedVersion: row.version });
        }
      }
      for (let k = 0; k < 25; k++) {
        await writer.create(type.id, {
          values: {
            [f('date')]: k % 3 === 0 ? NEW_DATE : (DATES[k % 12] as string),
            [f('number')]: k,
          },
        });
      }
      for (const c of dateCases())
        await agree(writer, q(c), `unflagged ${JSON.stringify(c)}`, 4, SMALL);

      // Flagged again: its entries are used again and still agree.
      const flagged = fixed(storeOf(view));
      for (const limits of PRESETS) {
        for (const c of dateCases()) {
          await agree(flagged, q(c), `flagged again ${JSON.stringify(c)}`, 4, limits);
        }
      }
      for (const c of dateCases()) {
        await agree(storeOf(view, restricted), q(c), 'flagged again, restricted', 4, TINY);
      }
    },
    LONG,
  );
});

// ---------- text, email, phone and URL ----------

/** The text fields the index keeps (design part-02 2.18): their entries hold 200 characters. */
const TEXT_KEYS = ['text', 'email', 'phone', 'url'];
const TEXT_COUNT = 1500;
/** Exactly 200 characters, with characters of two bytes, so a byte cut would differ. */
const P = `${'Ärger '.repeat(33)}ab`;
const URL_HEAD = `https://example.test/${'u'.repeat(179)}`;
const MAIL_HEAD = 'm'.repeat(200);
const TEXTS = [
  'alpha',
  'Alpha',
  'Ärger',
  'beta',
  `${P}one`,
  `${P}two`,
  `${P}three`,
  P,
  P.slice(0, 199),
  `${P.slice(0, 199)}x`,
  '',
];
const EMAILS = ['a@example.test', `${MAIL_HEAD}1@example.test`, `${MAIL_HEAD}2@example.test`];
const PHONES = ['+4930123', '+4930124', '004930123', '+4930123456789'];
const URLS = ['https://example.test', `${URL_HEAD}/one`, `${URL_HEAD}/two`, URL_HEAD];

/** TEXT_COUNT records; about one in six without a value per field; `''` only in raw rows. */
function textSpecs(): Spec[] {
  const rnd = prng(SEED + 7);
  return Array.from({ length: TEXT_COUNT }, (): Spec => {
    const values: Record<string, unknown> = {
      text: maybe(rnd, 0.15, () => pick(rnd, TEXTS)),
      email: maybe(rnd, 0.15, () => pick(rnd, EMAILS)),
      phone: maybe(rnd, 0.15, () => pick(rnd, PHONES)),
      url: maybe(rnd, 0.15, () => pick(rnd, URLS)),
      number: maybe(rnd, 0.1, () => Math.floor(rnd() * 30)),
      date_time: new Date(BASE_TIME + Math.floor(rnd() * 500) * 60_000).toISOString(),
    };
    for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
    return { deleted: rnd() < 0.05, ownerId: rnd() < 0.5 ? USER : OTHER, values };
  });
}

describe.each(STORAGES)('text lookups agree on a seeded %s type', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const type = sampleOf(storage);
  const f = (key: string) => fieldOf(type, key).id;
  const view = viewWith(type.id, [...TEXT_KEYS, 'number', 'date_time']);
  const store = (): RecordStore =>
    createRecordStore({
      db,
      schema: view,
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.index-plan.text' },
      now: () => NOW,
    });
  const q = (query: Omit<ListQuery, 'typeId'>): ListQuery => ({ typeId: type.id, ...query });

  beforeAll(async () => {
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    await seedRecords(db, type, textSpecs());
    const table = await tableIn(db, type);
    await rawWrite(
      db,
      indexStatements(tenant.tenantId, type, table, [...TEXT_KEYS, 'number'], true),
    );
    await analyze();
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('entries hold the first 200 characters, values sharing them share one entry', async () => {
    const rows = await read<{ v: string; n: number }>(
      tenant.tenantId,
      `select v_text as v, count(*)::int as n from ${testIndexTable()}
        where type_id = $1 and field_id = $2 group by v_text`,
      [type.id, f('text')],
    );
    const values = rows.map((r) => r.v);
    expect(values).toContain(P);
    expect(values).toContain(P.slice(0, 199));
    expect(values).toContain('');
    expect(values.every((v) => [...v].length <= 200)).toBe(true);
    // `P` itself and the three longer values share the entry `P`.
    expect(rows.find((r) => r.v === P)?.n).toBeGreaterThan(300);
  });

  it(
    'eq and in on text, email, phone and URL return the rows of RECORD_INDEX=off',
    async () => {
      const eq = (key: string, value: string): ExprNode => ({
        op: 'eq',
        left: { field: f(key) },
        right: { value },
      });
      const isIn = (key: string, values: string[]): ExprNode => ({
        op: 'in',
        left: { field: f(key) },
        right: values.map((value) => ({ value })),
      });
      const filters: [string, ExprNode][] = [
        ...TEXTS.map((v, i): [string, ExprNode] => [`text eq #${i}`, eq('text', v)]),
        ['text eq a value sharing 200 characters', eq('text', `${P}four`)],
        ['text eq the upper case', eq('text', 'ALPHA')],
        ['text eq a trailing space', eq('text', 'alpha ')],
        ['text in long values', isIn('text', [`${P}one`, `${P}three`])],
        ['text in mixed values', isIn('text', ['alpha', P.slice(0, 199), `${P}none`, ''])],
        [
          'text eq, literal on the left',
          { op: 'eq', left: { value: `${P}two` }, right: { field: f('text') } },
        ],
        ...EMAILS.map((v, i): [string, ExprNode] => [`email eq #${i}`, eq('email', v)]),
        ['email eq a value sharing 200 characters', eq('email', `${MAIL_HEAD}3@example.test`)],
        ['email in', isIn('email', [EMAILS[1] as string, 'a@example.test'])],
        ...PHONES.map((v, i): [string, ExprNode] => [`phone eq #${i}`, eq('phone', v)]),
        ['phone in', isIn('phone', ['+4930123', '+4930999'])],
        ...URLS.map((v, i): [string, ExprNode] => [`url eq #${i}`, eq('url', v)]),
        ['url eq a value sharing 200 characters', eq('url', `${URL_HEAD}/three`)],
        ['url in', isIn('url', [`${URL_HEAD}/two`, URL_HEAD])],
        [
          'text and a number range',
          {
            op: 'and',
            args: [
              eq('text', `${P}one`),
              { op: 'gte', left: { field: f('number') }, right: { value: 10 } },
            ],
          },
        ],
        [
          'text in an or',
          { op: 'or', args: [eq('text', `${P}one`), eq('email', 'a@example.test')] },
        ],
      ];
      const sorts: (Sort[] | undefined)[] = [
        undefined,
        [{ field: f('text'), dir: 'asc' }],
        [{ field: f('email'), dir: 'desc' }],
        [{ field: f('number'), dir: 'asc' }],
        [
          { field: f('url'), dir: 'asc' },
          { field: f('date_time'), dir: 'desc' },
        ],
      ];
      // This case writes nothing: one store answers every query.
      const plain = fixed(store());
      let total = { ...ZERO };
      for (const [n, [label, root]] of filters.entries()) {
        for (const limits of [DEFAULTS, TINY]) {
          const sort = sorts[n % sorts.length];
          const query = q({ filter: { v: 1, root }, ...(sort ? { sort } : {}), limit: 40 });
          const { counts } = await agree(plain, query, label, 2, limits);
          total = addCounts(total, ZERO, counts);
        }
      }
      expect(total.lookup, 'text lookups').toBeGreaterThan(0);
      expect(total.scan, 'text lookups over lookupMax').toBeGreaterThan(0);

      // A long value: a lookup over the entries of its first 200 characters (more than 50).
      const long = q({ filter: { v: 1, root: eq('text', `${P}one`) }, limit: 30 });
      const under = await agree(plain, long, 'long text, defaults', 3);
      expect(under.counts.lookup, 'long text lookup').toBe(under.pages.length);
      const over = await agree(plain, long, 'long text, over lookupMax', 3, TINY);
      expect(over.counts.lookup, 'long text over lookupMax').toBe(0);
      // Each page holds only the value asked for, never another with the same first characters.
      for (const page of under.pages) {
        for (const row of page.rows) expect(row.values[f('text')]).toBe(`${P}one`);
      }
      // Text is never walked: a sort by a ready text field alone is the scan.
      const sorted = await agree(
        store(),
        q({ sort: [{ field: f('text'), dir: 'asc' }], limit: 20 }),
        'text sort',
        2,
      );
      expect(sorted.counts).toEqual({ ...ZERO, scan: 2 });
    },
    LONG,
  );
});

// ---------- the frozen read cases ----------

const forced = process.env.SAMPLE_FORCE_INDEXED === '1';
/** The lowest limits: a lookup of one entry, walks of one and two entries. */
const ONE: Partial<IndexPlanLimits> = { lookupMax: 1, walkSizes: [1, 2], spreadFactor: 1 };
interface FrozenCase {
  name: string;
  clause: string;
  query: { filter?: { root?: { op?: string; left?: { field?: string } } }; sort?: Sort[] };
}
const FROZEN = table.list as unknown as FrozenCase[];
const SUPPORTED_KEYS = ALL_KEYS.filter((k) => indexColumnOf(fieldOf(sampleOf('json'), k)) !== null);

describe.each(STORAGES)('the frozen read cases of store-cases.json on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  const type = sampleOf(storage);

  beforeAll(async () => {
    tenant = await createTestTenant({ placement: 'shared' });
    const db = getTenantDb(tenant.tenantId);
    // Rows as the file says: in its order, ascending ids, `createdAt` given, `deleted` deleted.
    const ids = table.rows.map(() => newId()).sort();
    for (const [i, row] of table.rows.entries()) {
      await insertRawRecord(db, type.id, valuesById(type, row.values), {
        id: ids[i] as string,
        createdAt: row.createdAt,
        ...(row.deleted ? { deletedAt: row.createdAt } : {}),
      });
    }
    // Under `pnpm test:contract:indexed` `insertRawRecord` wrote the ready entries itself.
    if (!forced) {
      const table = await tableIn(db, type);
      await rawWrite(db, indexStatements(tenant.tenantId, type, table, SUPPORTED_KEYS, true));
    }
    // Nothing writes to this tenant after this hook: its answers are kept (`fixed`).
    store = fixed(
      createRecordStore({
        db,
        schema: forced ? sampleSchema() : viewWith(type.id, ALL_KEYS),
        policy: systemPolicy(),
        actor: { userId: table.userId, staffId: null, requestId: 'test.index-plan.cases' },
        now: () => new Date(table.now),
      }),
    );
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('has ready entries for every supported field with a value of a live row', async () => {
    const expected = table.rows
      .filter((r) => !r.deleted)
      .reduce((n, r) => n + SUPPORTED_KEYS.filter((k) => Object.hasOwn(r.values, k)).length, 0);
    const [got] = await read<{ entries: number; ready: number }>(
      tenant.tenantId,
      `select (select count(*)::int from ${testIndexTable()} where type_id = $1) as entries,
              (select count(*)::int from tenant.record_index_fields
                where type_id = $1 and ready) as ready`,
      [type.id],
    );
    expect(got).toEqual({ entries: expected, ready: SUPPORTED_KEYS.length });
  });

  it.each(FROZEN)('$name: the same pages with the index ($clause)', async (c) => {
    const query = { typeId: type.id, ...withIds(type, c.query) } as ListQuery;
    for (const limit of [1, 2, 3, undefined]) {
      for (const limits of [DEFAULTS, ONE]) {
        await agree(store, limit ? { ...query, limit } : query, c.name, 20, limits);
      }
    }
  });

  it('lookup and walk answered cases', async () => {
    const choice = FROZEN.find(
      (c) => c.query.filter?.root?.op === 'eq' && c.query.filter.root.left?.field === '$choice',
    );
    const number = FROZEN.find((c) => !c.query.filter && c.query.sort?.[0]?.field === '$number');
    let total = { ...ZERO };
    for (const c of [choice, number]) {
      expect(c, 'the case is in store-cases.json').toBeDefined();
      const query = { typeId: type.id, ...withIds(type, c?.query ?? {}), limit: 2 } as ListQuery;
      total = addCounts(total, ZERO, (await agree(store, query, c?.name ?? '', 20)).counts);
    }
    expect(total.lookup, 'lookup').toBeGreaterThan(0);
    expect(total.walk1 + total.walk2, 'walk').toBeGreaterThan(0);
  });
});

// ---------- insertRawRecord under SAMPLE_FORCE_INDEXED ----------

describe.each(STORAGES)('insertRawRecord with SAMPLE_FORCE_INDEXED=1 on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const type = sampleOf(storage);
  const entriesOf = async (recordId: string) =>
    read<{ field_id: string; v: string }>(
      tenant.tenantId,
      `select field_id::text, coalesce(v_num::text, v_date::text, v_time::text, v_text, v_id::text) as v
         from ${testIndexTable()} where type_id = $1 and record_id = $2 order by field_id`,
      [type.id, recordId],
    );
  const stateRows = async () =>
    read<{ field_id: string; ready: boolean }>(
      tenant.tenantId,
      `select field_id::text, ready from tenant.record_index_fields where type_id = $1
        order by field_id`,
      [type.id],
    );

  beforeAll(async () => {
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.stubEnv('RECORD_INDEX', '');
    await purgeTenant(tenant.tenantId);
  });

  it('writes nothing to the index without the variable', async () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    const row = await insertRawRecord(db, type.id, valuesById(type, { number: 1, choice: 'todo' }));
    expect(await entriesOf(row.id)).toEqual([]);
    expect(await stateRows()).toEqual([]);
  });

  it('writes the entries of the supported fields and ready state rows in its commit', async () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    const values = {
      text: 'x',
      number: 12.5,
      date: '2026-03-04',
      date_time: '2026-03-04T05:06:07.000Z',
      choice: 'doing',
      user: USER,
      boolean: true,
    };
    const row = await insertRawRecord(db, type.id, valuesById(type, values));
    const want = [
      [idIn(type, 'text'), 'x'],
      [idIn(type, 'number'), '12.5'],
      [idIn(type, 'date'), '2026-03-04'],
      [idIn(type, 'choice'), 'doing'],
      [idIn(type, 'user'), USER],
    ];
    const got = await entriesOf(row.id);
    const time = got.find((e) => e.field_id === idIn(type, 'date_time'));
    expect(new Date(time?.v ?? '').toISOString()).toBe(values.date_time);
    expect(
      got.filter((e) => e.field_id !== idIn(type, 'date_time')).map((e) => [e.field_id, e.v]),
    ).toEqual([...want].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    expect(await stateRows()).toEqual(
      SUPPORTED_KEYS.map((k) => ({ field_id: idIn(type, k), ready: true })).sort((a, b) =>
        a.field_id.localeCompare(b.field_id),
      ),
    );

    const deleted = await insertRawRecord(db, type.id, valuesById(type, { number: 3 }), {
      deletedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await entriesOf(deleted.id)).toEqual([]);

    const given = await insertRawRecord(db, type.id, valuesById(type, { number: 4 }), {
      schema: sampleSchema(),
    });
    expect(await entriesOf(given.id)).toEqual([]);
  });
});

function idIn(type: RecordTypeDef, key: string): string {
  return fieldOf(type, key).id;
}
