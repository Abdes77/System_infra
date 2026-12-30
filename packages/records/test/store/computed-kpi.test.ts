// The speed targets KD1 and KD3 of computed fields, and "no cost without formulas" (step T07DS14a;
// docs/design/part-07.md 9, KD rows; autobuild/SPEC.md "KPIs of this track").
//
// - KD1: the p95 of `create` on a type with 10 `save` fields and 10 rules is at most 5 ms above
//   the p95 of `create` on the same type without them (the same fields, plain). Both are
//   measured in the same run, on the same tenant and type id, one call of each in turn, after a
//   warm-up that is not counted.
// - KD3: the p95 of a filtered, sorted list page on a type with 5 ready `save` fields is not
//   worse than on the same type without them (within 10 %): the same stored rows read through
//   two schemas, the computed one and the plain one, one call of each in turn.
// `pnpm test` (and so `pnpm verify`) runs a short form on small data that proves the measurement
// works and prints its readings; with `COMPUTED_KPI=1` the full measurement runs, fails over its
// target and appends its row to docs/KPI_LOG.md (`KD_STEP`, default T07DS14a).
//
// No cost without formulas (always run): on a schema with no formula at all, `get`, `list`,
// `create` and `update` send no statement on `tenant.computed_fields`, `tenant.formula_links` or
// `tenant.record_counter_scopes`, call neither `plansOf` nor the formula parser, and send exactly
// as many statements as the store sent before this track (`BEFORE`). The statements are recorded
// by a wrapper of the tenant handle: every statement of a read transaction, and of the stages
// `authorize`, `validate` and `apply` of `commitChange` (its own audit and outbox rows are the
// same for every write and not counted).
import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import type { Change, TenantDb, TenantReadTx, TenantWriteTx, TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  testRecordLayout,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formulaHash, formulaParses, plansOf } from '../../src/formula/plans.ts';
import {
  createRecordStore,
  type Expr,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema, testJsonColumn, testRecordTable } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const rec = vi.hoisted(() => ({
  /** True while statements are recorded. */
  on: false,
  texts: [] as string[],
  plansOf: 0,
  parses: 0,
  /** The handle of `getTenantDb` behind each recording handle. */
  real: new WeakMap<object, object>(),
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const recording = <T extends TenantWriteTx>(tx: T): T => ({
    ...tx,
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      if (rec.on) rec.texts.push(text);
      return tx.query(text, params as never);
    }) as T['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange((rec.real.get(db) as TenantDb | undefined) ?? db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(recording(tx)),
        validate: (tx: TenantWriteTx) => change.validate(recording(tx)),
        apply: (tx: TenantWriteTx) => change.apply(recording(tx)),
      }),
  };
});

vi.mock('../../src/formula/plans.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/formula/plans.ts')>();
  return {
    ...real,
    plansOf: (schema: SchemaView) => {
      rec.plansOf += 1;
      return real.plansOf(schema);
    },
  };
});

vi.mock('@erp/formula/parse', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/formula/parse')>();
  return {
    ...real,
    parseFormula: (...args: Parameters<typeof real.parseFormula>) => {
      rec.parses += 1;
      return real.parseFormula(...args);
    },
  };
});

/** A handle of the tenant of `db` whose read transactions record their statements. */
function recordingDb(db: TenantDb): TenantDb {
  const out: TenantDb = {
    tenantId: db.tenantId,
    read: (fn) =>
      db.read((tx) =>
        fn({
          ...tx,
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: ((text: string, params?: unknown[]) => {
            if (rec.on) rec.texts.push(text);
            return tx.query(text, params as never);
          }) as TenantReadTx['query'],
        }),
      ),
  };
  rec.real.set(out, db);
  return out;
}

const FULL = process.env.COMPUTED_KPI === '1';
const STEP = process.env.KD_STEP || 'T07DS14a';
/** KD1: creates of each kind measured (after the warm-up). */
const CREATES = FULL ? 300 : 20;
/** KD3: stored records of the type, and list calls of each kind measured. */
const RECORDS = FULL ? 5_000 : 200;
const LISTS = FULL ? 200 : 20;
const WARMUP = FULL ? 20 : 3;

export const KD1_TARGET_MS = 5;
/** KD3: the list p95 with the computed fields at most this factor of the p95 without. */
export const KD3_TARGET_FACTOR = 1.1;

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}
const ms = (n: number) => n.toFixed(2);

/** Appends the KPI row of a full run to docs/KPI_LOG.md. */
function logRow(kpi: string, reading: string, met: boolean): void {
  const date = new Date().toISOString().slice(0, 10);
  const file = new URL('../../../../docs/KPI_LOG.md', import.meta.url);
  appendFileSync(
    file,
    `| ${date} | ${STEP} | ${kpi} | ${reading} | ${met ? 'target met' : 'target missed'} |\n`,
  );
}

/** Times `fn` once, in ms. */
async function timed(fn: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await fn();
  return performance.now() - started;
}

/** The sample schema with no field flagged `indexed`, whatever `SAMPLE_FORCE_INDEXED` says. */
const plainSchema = (): SchemaView => ({
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map(({ indexed: _indexed, ...f }) => f),
  })),
});

const jsonType = (schema: SchemaView): RecordTypeDef =>
  schema.types.find((t) => t.storage === 'json') as RecordTypeDef;

/**
 * Two schemas of the sample `json` type with a number field `qty` and the number fields `c0` to
 * `c<computed - 1>`: in `with`, `c0` = `qty * 2` and each next `c<i>` = `c<i - 1> + qty` are
 * `save` fields, and the type has `rules` rules (each holds for the values the tests write);
 * in `without` the same fields are plain and there is no rule.
 */
function pairOf(computed: number, rules: number) {
  const base = plainSchema();
  const type = jsonType(base);
  const qty = newId();
  const cs = Array.from({ length: computed }, () => newId());
  const build = (formulas: boolean): SchemaView => {
    const added: FieldDef[] = [
      { id: qty, key: 'qty', type: 'number' },
      ...cs.map(
        (id, i): FieldDef => ({
          id,
          key: `c${i}`,
          type: 'number',
          ...(formulas ? { computed: { formula: i === 0 ? 'qty * 2' : `c${i - 1} + qty` } } : {}),
        }),
      ),
    ];
    const ruleList = formulas
      ? Array.from({ length: rules }, (_, i) => ({
          id: newId(),
          check: `c${i % computed} >= qty`,
          message: { en: `Rule ${i}` },
        }))
      : [];
    return {
      types: base.types.map(
        (t): RecordTypeDef =>
          t.id === type.id
            ? {
                ...t,
                fields: [...t.fields, ...added],
                ...(ruleList.length > 0 ? { rules: ruleList } : {}),
              }
            : t,
      ),
    };
  };
  return { with: build(true), without: build(false), typeId: type.id, qty, cs };
}

/** Writes `ready` rows of `tenant.computed_fields` for every `save` field of `schema`. */
async function markReady(tenant: TestTenant, schema: SchemaView): Promise<void> {
  const plans = plansOf(schema);
  await withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    for (const [typeId, p] of plans.types) {
      for (const fieldId of p.order) {
        await c.query(
          `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
          [tenant.tenantId, fieldId, typeId, formulaHash(plans, fieldId)],
        );
      }
    }
    await c.query('commit');
  });
}

const storeOf = (db: TenantDb, schema: SchemaView): RecordStore =>
  createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.computed-kpi' },
  });

const tenants: string[] = [];
async function tenant(placement?: 'shared'): Promise<TestTenant> {
  const t = await createTestTenant({ placement });
  tenants.push(t.tenantId);
  return t;
}

afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 120_000);

// ---------- No cost without formulas ----------

/**
 * The statements of each operation of the sample types without formulas (`plainSchema`, the
 * calls of `measure` below), measured with this file's recording handle on the code without
 * this track: commit 3f8d8bec (the second parent of merge 3ec5e1d0, the latest merge of `main`
 * into this branch), in a `git worktree` with this measurement copied in. Per layout of the run
 * (`RECORDS_TEST_LAYOUT`), equal on both storage settings. The store with this track sends the
 * same: get 2, list 2, create 4, update 5.
 */
const BEFORE = {
  split: { get: 2, list: 2, create: 4, update: 5 },
  legacy: { get: 2, list: 2, create: 4, update: 5 },
} as const;

/** Statements on these tables are formula work: none of them on a schema without formulas. */
const FORMULA_TABLES = [
  'tenant.computed_fields',
  'tenant.formula_links',
  'tenant.record_counter_scopes',
];

describe('no cost without formulas', () => {
  let t: TestTenant;
  beforeAll(async () => {
    // `BEFORE` was counted on the shared record table, with the writes of its index entries.
    t = await tenant('shared');
  }, 60_000);

  it.each(['json', 'table'] as const)(
    'get, list, create and update on the %s storage send what they sent before, no formula statement, no plansOf, no parse',
    async (storage) => {
      const schema = plainSchema();
      const type = schema.types.find((x) => x.storage === storage) as RecordTypeDef;
      const text = (type.fields.find((f) => f.key === 'text') as FieldDef).id;
      const store = storeOf(recordingDb(getTenantDb(t.tenantId)), schema);
      // One call of each before counting: caches of the process are warm, as in a running app.
      const first = await store.create(type.id, { values: { [text]: 'Warm' } });
      await store.get(type.id, first.id);
      await store.list({ typeId: type.id });

      const plansBefore = rec.plansOf;
      const parsesBefore = rec.parses;
      const formulaParsesBefore = formulaParses();
      const counts: Record<string, number> = {};
      const all: string[] = [];
      const measure = async (op: string, fn: () => Promise<unknown>) => {
        rec.texts = [];
        rec.on = true;
        try {
          await fn();
        } finally {
          rec.on = false;
        }
        counts[op] = rec.texts.length;
        all.push(...rec.texts);
      };
      let id = '';
      await measure('create', async () => {
        id = (await store.create(type.id, { values: { [text]: 'Counted' } })).id;
      });
      await measure('get', () => store.get(type.id, id));
      await measure('list', () => store.list({ typeId: type.id }));
      await measure('update', () =>
        store.update(type.id, id, { expectedVersion: 1, values: { [text]: 'Counted again' } }),
      );
      process.stdout.write(`no-formula statements (${storage}): ${JSON.stringify(counts)}\n`);

      expect(all.length).toBeGreaterThan(0);
      for (const s of all) for (const table of FORMULA_TABLES) expect(s).not.toContain(table);
      expect(rec.plansOf - plansBefore, 'plansOf calls').toBe(0);
      expect(rec.parses - parsesBefore, 'formula parses').toBe(0);
      expect(formulaParses() - formulaParsesBefore, 'formula parses').toBe(0);
      expect(counts).toEqual(BEFORE[testRecordLayout()]);
    },
    60_000,
  );

  it('the counters see formula work: a schema with one computed field calls plansOf and parses', async () => {
    const plansBefore = rec.plansOf;
    const parsesBefore = rec.parses;
    const pair = pairOf(1, 0);
    const store = storeOf(recordingDb(getTenantDb(t.tenantId)), pair.with);
    rec.texts = [];
    rec.on = true;
    try {
      await store.list({ typeId: pair.typeId });
    } finally {
      rec.on = false;
    }
    expect(rec.plansOf).toBeGreaterThan(plansBefore);
    expect(rec.parses).toBeGreaterThan(parsesBefore);
    // Its field is not ready (no row): the list asked `computed_fields`.
    expect(rec.texts.some((s) => s.includes('tenant.computed_fields'))).toBe(true);
  }, 60_000);
});

// ---------- KD1 ----------

describe(`KD1 (${FULL ? 'full' : 'short form'})`, () => {
  it('create with 10 save fields and 10 rules against the same type without, p95', async () => {
    const t = await tenant();
    const pair = pairOf(10, 10);
    await markReady(t, pair.with);
    const db = getTenantDb(t.tenantId);
    const withStore = storeOf(db, pair.with);
    const withoutStore = storeOf(db, pair.without);
    const createWith = (n: number) => withStore.create(pair.typeId, { values: { [pair.qty]: n } });
    const createWithout = (n: number) =>
      withoutStore.create(pair.typeId, { values: { [pair.qty]: n } });

    for (let i = 0; i < WARMUP; i += 1) {
      await createWith(i);
      await createWithout(i);
    }
    const withSamples: number[] = [];
    const withoutSamples: number[] = [];
    for (let i = 0; i < CREATES; i += 1) {
      // One of each in turn, the first one alternating, so drift falls on both alike.
      if (i % 2 === 0) {
        withSamples.push(await timed(() => createWith(i)));
        withoutSamples.push(await timed(() => createWithout(i)));
      } else {
        withoutSamples.push(await timed(() => createWithout(i)));
        withSamples.push(await timed(() => createWith(i)));
      }
    }
    // The measured creates did compute: the last field is qty * 11.
    const row = await createWith(7);
    expect(row.values[pair.cs[9] as string]).toBe(77);
    const plain = await createWithout(7);
    expect(plain.values[pair.cs[9] as string]).toBeUndefined();

    expect(withSamples).toHaveLength(CREATES);
    expect(withoutSamples).toHaveLength(CREATES);
    const a = p95(withSamples);
    const b = p95(withoutSamples);
    const extra = a - b;
    const reading = `create p95 ${ms(a)} ms with 10 save fields and 10 rules, ${ms(b)} ms without: ${ms(extra)} ms more (${CREATES} creates each)`;
    process.stdout.write(`KD1 ${reading}\n`);
    expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
    if (FULL) {
      logRow('KD1', reading, extra <= KD1_TARGET_MS);
      expect(extra, 'KD1 over its target').toBeLessThanOrEqual(KD1_TARGET_MS);
    }
  }, 600_000);
});

// ---------- KD3 ----------

/** `left >= value`. */
const atLeast = (field: string, value: number): Expr => ({
  v: 1,
  root: { op: 'gte', left: { field }, right: { value } },
});

describe(`KD3 (${FULL ? 'full' : 'short form'})`, () => {
  it('list p95 on a type with 5 ready save fields against the same type without', async () => {
    const t = await tenant();
    const pair = pairOf(5, 0);
    await markReady(t, pair.with);
    // The same stored rows for both schemas: `qty` = n and the values of the `save` fields
    // (c0 = 2n, c<i> = (i + 2) n), written with one statement as the migrator.
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into ${testRecordTable(pair.typeId)}
           (tenant_id, id, type_id, ${testJsonColumn(pair.typeId)})
         select $1::uuid, gen_random_uuid(), $2::uuid,
                jsonb_build_object($3::text, g.n) || (
                  select jsonb_object_agg(f.id, g.n * (f.i + 1))
                    from unnest($4::text[]) with ordinality as f(id, i))
           from generate_series(1, $5::int) as g(n)`,
        [t.tenantId, pair.typeId, pair.qty, pair.cs, RECORDS],
      );
      await c.query('commit');
      await c.query(`analyze ${testRecordTable()}`);
    });
    const db = getTenantDb(t.tenantId);
    const withStore = storeOf(db, pair.with);
    const withoutStore = storeOf(db, pair.without);
    const c0 = pair.cs[0] as string;
    const c4 = pair.cs[4] as string;
    const query = {
      typeId: pair.typeId,
      filter: atLeast(c0, RECORDS / 2),
      sort: [{ field: c4, dir: 'desc' as const }],
      limit: 50,
    };

    const first = await withStore.list(query);
    const plain = await withoutStore.list(query);
    expect(first.rows).toHaveLength(50);
    expect(first.rows.map((r) => r.id)).toEqual(plain.rows.map((r) => r.id));
    expect(first.rows[0]?.values[c4]).toBe(RECORDS * 6);
    expect(first.rows[0]?.values).toEqual(plain.rows[0]?.values);

    for (let i = 0; i < WARMUP; i += 1) {
      await withStore.list(query);
      await withoutStore.list(query);
    }
    const withSamples: number[] = [];
    const withoutSamples: number[] = [];
    for (let i = 0; i < LISTS; i += 1) {
      if (i % 2 === 0) {
        withSamples.push(await timed(() => withStore.list(query)));
        withoutSamples.push(await timed(() => withoutStore.list(query)));
      } else {
        withoutSamples.push(await timed(() => withoutStore.list(query)));
        withSamples.push(await timed(() => withStore.list(query)));
      }
    }
    expect(withSamples).toHaveLength(LISTS);
    const a = p95(withSamples);
    const b = p95(withoutSamples);
    const factor = a / b;
    const reading = `list p95 ${ms(a)} ms with 5 ready save fields, ${ms(b)} ms without: ${(factor * 100).toFixed(1)} % (${RECORDS} records, ${LISTS} lists each)`;
    process.stdout.write(`KD3 ${reading}\n`);
    expect(Number.isFinite(factor)).toBe(true);
    if (FULL) {
      logRow('KD3', reading, factor <= KD3_TARGET_FACTOR);
      expect(factor, 'KD3 over its target').toBeLessThanOrEqual(KD3_TARGET_FACTOR);
    }
  }, 600_000);
});
