// Readiness of stored computed fields (step T07DS04; docs/design/part-07.md 2.21, 2.22, 4.7
// "Reads"; records.md §2.4). On both storage settings (`pnpm test:legacy` runs the legacy
// layout): a `save` field whose row of `tenant.computed_fields` is `filling` (or `ready` with an
// old hash) shows the value computed from the row in `get`, `getMany` and `list`, and a filter,
// sort, grouping or measure on it is refused with `FieldNotReadyError` at the right path; `ready`
// with the current hash reads and filters the stored value; a `read` field is `unknown_field` in
// all four places; a hidden input stays hidden in the overlay; the rollback A to B to A is never
// answered from the first A's cached answer. The rows of `computed_fields` are written by the
// test as the system (no job writes them yet).
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type FieldDef,
  FieldNotReadyError,
  fieldReady,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import type { StoreContext } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];
const base = sampleSchema();

/** The ids of the fields this file adds to each sample type. */
const IDS = Object.fromEntries(
  STORAGES.map((s) => [
    s,
    {
      secret: newId(),
      double: newId(),
      plus: newId(),
      tsecret: newId(),
      stamp: newId(),
      yearly: newId(),
    },
  ]),
) as Record<Storage, Record<'secret' | 'double' | 'plus' | 'tsecret' | 'stamp' | 'yearly', string>>;

/**
 * The sample schema with `secret` (a plain number), and `double` (`number * factor`), `plus`
 * (`double + 1`) and `tsecret` (`secret * 3`) of mode `save`, `stamp` and `yearly` of mode `read`.
 * `formulas: false` gives the same fields without formulas (to write stale stored values).
 */
function schemaWith(opts: { factor?: number; formulas?: boolean } = {}): SchemaView {
  const formulas = opts.formulas !== false;
  const c = (formula: string) => (formulas ? { computed: { formula } } : {});
  return {
    types: base.types.map((t) => {
      const id = IDS[t.storage];
      const added: FieldDef[] = [
        { id: id.secret, key: 'secret', type: 'number' },
        { id: id.double, key: 'double', type: 'number', ...c(`number * ${opts.factor ?? 2}`) },
        { id: id.plus, key: 'plus', type: 'number', ...c('double + 1') },
        { id: id.tsecret, key: 'tsecret', type: 'number', ...c('secret * 3') },
        { id: id.stamp, key: 'stamp', type: 'dateTime', ...c('NOW()') },
        { id: id.yearly, key: 'yearly', type: 'number', ...c('number + YEAR(TODAY())') },
      ];
      return { ...t, fields: [...t.fields, ...added] };
    }),
  };
}

const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef =>
  schema.types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;

const actor = { userId: newId(), staffId: null, requestId: 'test.not-ready' };
const storeOf = (db: TenantDb, schema: SchemaView, policy: AccessPolicy = systemPolicy()) =>
  createRecordStore({ db, schema, policy, actor });

/** A policy that reads everything but hides `hidden` on the type `typeId`. */
function hiding(typeId: string, hidden: string[]): AccessPolicy {
  const all = systemPolicy().all as NonNullable<AccessPolicy['all']>;
  return { types: { [typeId]: { ...all, hidden } }, all };
}

/** Writes the state row of a computed field as the system (the job of T07DS08 does later). */
async function setState(
  tenant: TestTenant,
  type: RecordTypeDef,
  fieldId: string,
  hash: string,
  state: 'filling' | 'ready' | 'failed',
): Promise<void> {
  await withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    await c.query(
      `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5)
       on conflict (tenant_id, field_id) do update
         set formula_hash = excluded.formula_hash, state = excluded.state,
             started_at = now(), finished_at = null`,
      [tenant.tenantId, fieldId, type.id, hash, state],
    );
    await c.query('commit');
  });
}

const hashOf = (schema: SchemaView, fieldId: string): string =>
  formulaHash(plansOf(schema), fieldId) as string;

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

/** `field > value` as a filter. */
const gt = (field: string, value: number): Expr => ({
  v: 1,
  root: { op: 'gt', left: { field }, right: { value } },
});
const eq = (field: string, value: number): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

describe.each(STORAGES)('stored computed fields being recalculated, %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  const schema = schemaWith();
  const type = typeIn(schema, storage);
  const number = fieldOf(type, 'number');
  const id = IDS[storage];

  /** A tenant with two records whose computed fields hold stale values. */
  async function world() {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    const plain = schemaWith({ formulas: false });
    const stale = { [id.double]: 999, [id.plus]: 0, [id.tsecret]: 1 };
    const a = await insertRawRecord(
      db,
      type.id,
      { [number]: 5, [id.secret]: 7, ...stale },
      { schema: plain },
    );
    const b = await insertRawRecord(
      db,
      type.id,
      { [number]: 1, [id.secret]: 2, ...stale },
      { schema: plain },
    );
    return { tenant, db, a: a.id, b: b.id };
  }

  /** Every `save` field of the type `filling` with its current hash. */
  async function filling(tenant: TestTenant, s: SchemaView = schema) {
    for (const f of [id.double, id.plus, id.tsecret]) {
      await setState(tenant, type, f, hashOf(s, f), 'filling');
    }
  }

  /** The refusals of a filter, sort, grouping and measure on `field`. */
  async function refusals(store: RecordStore, field: string) {
    return [
      await errorOf(store.list({ typeId: type.id, filter: gt(field, 0) })),
      await errorOf(store.list({ typeId: type.id, sort: [{ field, dir: 'asc' }] })),
      await errorOf(
        store.totals({ typeId: type.id, measures: [{ fn: 'count' }], groupBy: { field } }),
      ),
      await errorOf(store.totals({ typeId: type.id, measures: [{ fn: 'sum', field }] })),
      await errorOf(
        store.totals({ typeId: type.id, measures: [{ fn: 'count' }], filter: gt(field, 0) }),
      ),
    ];
  }

  it('overlays the computed value in get, getMany and list while the field is filling', async () => {
    const { tenant, db, a, b } = await world();
    await filling(tenant);
    const store = storeOf(db, schema);
    const want = { [id.double]: 10, [id.plus]: 11, [id.tsecret]: 21 };
    expect((await store.get(type.id, a))?.values).toMatchObject(want);
    const many = await store.getMany(type.id, [b, a]);
    expect(many.map((r) => r.id)).toEqual([b, a]);
    expect(many[0]?.values).toMatchObject({ [id.double]: 2, [id.plus]: 3, [id.tsecret]: 6 });
    expect(many[1]?.values).toMatchObject(want);
    const page = await store.list({ typeId: type.id, sort: [{ field: number, dir: 'desc' }] });
    expect(page.rows.map((r) => r.id)).toEqual([a, b]);
    expect(page.rows[0]?.values).toMatchObject(want);
    expect(page.rows[1]?.values).toMatchObject({ [id.double]: 2, [id.plus]: 3 });
  });

  it('also overlays a field that has no row of computed_fields yet', async () => {
    const { db, a } = await world();
    const row = await storeOf(db, schema).get(type.id, a);
    expect(row?.values).toMatchObject({ [id.double]: 10, [id.plus]: 11 });
  });

  it('refuses a filter, sort, grouping and measure with field_not_ready at the right path', async () => {
    const { tenant, db } = await world();
    await filling(tenant);
    const errors = await refusals(storeOf(db, schema), id.double);
    for (const [i, path] of ['filter', 'sort', 'groupBy', 'measures', 'filter'].entries()) {
      const e = errors[i];
      expect(e, path).toBeInstanceOf(FieldNotReadyError);
      expect(e, path).toBeInstanceOf(ValidationError);
      expect((e as FieldNotReadyError).fieldId).toBe(id.double);
      expect((e as FieldNotReadyError).issues).toEqual([{ path, code: 'field_not_ready' }]);
    }
  });

  it('refuses a second grouping (thenBy) on a filling field with field_not_ready at thenBy', async () => {
    const { tenant, db } = await world();
    await filling(tenant);
    const e = await errorOf(
      storeOf(db, schema).totals({
        typeId: type.id,
        measures: [{ fn: 'count' }],
        groupBy: { field: id.secret },
        thenBy: { field: id.double },
      }),
    );
    expect(e).toBeInstanceOf(FieldNotReadyError);
    expect((e as FieldNotReadyError).fieldId).toBe(id.double);
    expect((e as FieldNotReadyError).issues).toEqual([{ path: 'thenBy', code: 'field_not_ready' }]);
  });

  it('counts ready with an old hash as not ready', async () => {
    const { tenant, db, a } = await world();
    await setState(tenant, type, id.double, hashOf(schemaWith({ factor: 3 }), id.double), 'ready');
    const store = storeOf(db, schema);
    const e = await errorOf(store.list({ typeId: type.id, filter: gt(id.double, 0) }));
    expect(e).toBeInstanceOf(FieldNotReadyError);
    expect((await store.get(type.id, a))?.values[id.double]).toBe(10);
  });

  it('counts a failed field as not ready', async () => {
    const { tenant, db } = await world();
    await setState(tenant, type, id.double, hashOf(schema, id.double), 'failed');
    const e = await errorOf(
      storeOf(db, schema).list({ typeId: type.id, filter: gt(id.double, 0) }),
    );
    expect(e).toBeInstanceOf(FieldNotReadyError);
  });

  it('reads and filters the stored value when ready with the current hash', async () => {
    const { tenant, db, a, b } = await world();
    for (const f of [id.double, id.plus, id.tsecret]) {
      await setState(tenant, type, f, hashOf(schema, f), 'ready');
    }
    const store = storeOf(db, schema);
    expect((await store.get(type.id, a))?.values).toMatchObject({ [id.double]: 999, [id.plus]: 0 });
    const page = await store.list({
      typeId: type.id,
      filter: eq(id.double, 999),
      sort: [{ field: id.double, dir: 'asc' }],
    });
    expect(page.rows.map((r) => r.id).sort()).toEqual([a, b].sort());
    const totals = await store.totals({
      typeId: type.id,
      measures: [{ fn: 'sum', field: id.double }],
      groupBy: { field: id.plus },
    });
    expect(totals.groups).toEqual([{ key: 0, values: [1998] }]);
  });

  it('answers a read field as unknown_field in all four places, like a field it does not have', async () => {
    const { db } = await world();
    const store = storeOf(db, schema);
    for (const field of [id.stamp, id.yearly]) {
      const errors = await refusals(store, field);
      const none = await refusals(store, newId());
      for (const [i, path] of ['filter', 'sort', 'groupBy', 'measures', 'filter'].entries()) {
        expect(errors[i], path).not.toBeInstanceOf(FieldNotReadyError);
        expect((errors[i] as ValidationError).issues, path).toEqual(
          (none[i] as ValidationError).issues,
        );
        expect((errors[i] as ValidationError).issues[0]?.code, path).toBe('unknown_field');
      }
    }
  });

  it('keeps a hidden input hidden in the overlay, and its computed field unknown', async () => {
    const { tenant, db, a } = await world();
    await filling(tenant);
    const store = storeOf(db, schema, hiding(type.id, [id.secret]));
    const row = await store.get(type.id, a);
    expect(row?.values[id.double]).toBe(10);
    expect(row?.values[id.plus]).toBe(11);
    expect(Object.keys(row?.values ?? {})).not.toContain(id.secret);
    expect(Object.keys(row?.values ?? {})).not.toContain(id.tsecret);
    const page = await store.list({ typeId: type.id });
    for (const r of page.rows) {
      expect(Object.keys(r.values)).not.toContain(id.secret);
      expect(Object.keys(r.values)).not.toContain(id.tsecret);
    }
    // A hidden computed field that is not ready is a field the type does not have, never
    // `field_not_ready`, which would tell that it exists.
    const e = await errorOf(store.list({ typeId: type.id, filter: gt(id.tsecret, 0) }));
    expect(e).not.toBeInstanceOf(FieldNotReadyError);
    expect((e as ValidationError).issues[0]?.code).toBe('unknown_field');
  });

  it('never answers a rollback A to B to A from the cached answer of the first A', async () => {
    const { tenant, db, a } = await world();
    const schemaA = schemaWith({ factor: 2 });
    const schemaB = schemaWith({ factor: 3 });
    const hashA = hashOf(schemaA, id.double);
    const hashB = hashOf(schemaB, id.double);
    expect(hashA).not.toBe(hashB);
    const filter = { typeId: type.id, filter: gt(id.double, 0) };

    await setState(tenant, type, id.double, hashA, 'ready');
    expect((await storeOf(db, schemaA).list(filter)).rows).toHaveLength(2);

    // B is published and recalculated.
    await setState(tenant, type, id.double, hashB, 'filling');
    expect(await errorOf(storeOf(db, schemaB).list(filter))).toBeInstanceOf(FieldNotReadyError);
    await setState(tenant, type, id.double, hashB, 'ready');
    expect((await storeOf(db, schemaB).list(filter)).rows).toHaveLength(2);

    // A again: a new published version, the same hash A, its row back to `filling`.
    const schemaA2 = structuredClone(schemaA);
    await setState(tenant, type, id.double, hashA, 'filling');
    expect(hashOf(schemaA2, id.double)).toBe(hashA);
    const store = storeOf(db, schemaA2);
    expect(await errorOf(store.list(filter))).toBeInstanceOf(FieldNotReadyError);
    expect((await store.get(type.id, a))?.values[id.double]).toBe(10);

    await setState(tenant, type, id.double, hashA, 'ready');
    expect((await storeOf(db, schemaA2).list(filter)).rows).toHaveLength(2);
  });

  it('costs no query for a type without stored computed fields, nor for a cached answer', async () => {
    const { tenant, db, a } = await world();
    let reads = 0;
    const counting: TenantDb = {
      tenantId: db.tenantId,
      read: (fn) => {
        reads += 1;
        return db.read(fn);
      },
    };
    const plain = schemaWith({ formulas: false });
    const plainStore = storeOf(counting, plain);
    await plainStore.list({ typeId: type.id, filter: gt(id.double, 0) });
    expect(reads).toBe(1);
    await plainStore.totals({ typeId: type.id, measures: [{ fn: 'sum', field: id.double }] });
    expect(reads).toBe(2);

    // A transaction that refuses every statement: `fieldReady` must not touch it.
    const noQuery = {
      tenantId: db.tenantId,
      query: async () => {
        throw new Error('no query expected');
      },
    };
    const ctxOf = (s: SchemaView): StoreContext => ({
      db,
      schema: s,
      policy: systemPolicy(),
      actor,
      now: () => new Date(),
    });
    const plainType = typeIn(plain, storage);
    expect(await fieldReady(ctxOf(plain), noQuery, plainType, id.double)).toBe(true);
    expect(await fieldReady(ctxOf(schema), noQuery, type, number)).toBe(true);
    expect(await fieldReady(ctxOf(schema), noQuery, type, id.stamp)).toBe(true);

    // Once ready, the answer is cached for this published version: no further query.
    const cached = schemaWith();
    for (const f of [id.double, id.plus, id.tsecret]) {
      await setState(tenant, type, f, hashOf(cached, f), 'ready');
    }
    const ctx = ctxOf(cached);
    expect(await db.read((tx) => fieldReady(ctx, tx, type, id.double))).toBe(true);
    expect(await fieldReady(ctx, noQuery, type, id.double)).toBe(true);
    const store = storeOf(counting, cached);
    await store.list({ typeId: type.id });
    reads = 0;
    await store.list({ typeId: type.id, filter: gt(id.double, 0) });
    await store.list({ typeId: type.id, filter: gt(id.double, 0) });
    await store.get(type.id, a);
    expect(reads).toBe(3);
  });
});
