// Computed on read (step T07DS09; docs/design/part-07.md 2.18, 2.21, 4.4, 4.7; records.md §1.9).
// `RecordStore.computed` answers the `read` fields, and the `job` fields that are not ready (their
// stored value, `stale: true`), of the records the caller may read, under the caller's own
// permissions: volatile values come from the store's clock and the UTC day; a `via` path or a
// rollup whose records a read condition may leave out is `partial`; a field hidden from the
// caller (`effectivePolicy`) is never answered; ids the caller may not read (unknown, deleted,
// outside the read condition, of another tenant) are absent; more than 200 ids are refused; the
// number of store calls is the same for 5 and for 150 ids. On both storage settings: the records
// read are of the `json` or of the `table` sample type; `pnpm test:legacy` runs the legacy layout.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { effectivePolicy } from '../../src/formula/classify.ts';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type FieldDef,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { readComputed } from '../../src/store/computed.ts';
import type { StoreContext } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];

/** The fixed clock of every store here. */
const NOW = new Date('2026-03-04T05:06:07.000Z');
const actor = { userId: newId(), staffId: null, requestId: 'test.computed-read' };

const ALLOW = { allow: true };
const DENY = { allow: false };
const full = (more: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...more,
});
const gt = (field: string, value: number): Expr => ({
  v: 1,
  root: { op: 'gt', left: { field }, right: { value } },
});
const eqText = (field: string, value: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

interface World {
  schema: SchemaView;
  /** The type whose records are read: the sample type of the storage, with the added fields. */
  R: RecordTypeDef;
  /** `client`: the customers (`json`), field `country`. */
  C: RecordTypeDef;
  /** `child`: records pointing at R through `parent` (`json`), field `amount`. */
  K: RecordTypeDef;
}

/**
 * The sample schema where the sample type of `storage` gains `customer` (a reference to
 * `client`), `secret` (a plain number) and the computed fields `stamp` (`NOW()`), `day`
 * (`TODAY()`), `country` (`customer.country`), `kids` (`COUNT(child)`), `twice` (`kids * 2`, over
 * a `read` field), `hsecret` (`secret + YEAR(TODAY())`, all of mode `read`) and `jobkids`
 * (`COUNT(child)`, `stored: true`: mode `job`); plus the types `client` and `child`.
 */
function worldOf(storage: Storage): World {
  const clientId = newId();
  const childId = newId();
  const C: RecordTypeDef = {
    id: clientId,
    key: 'client',
    storage: 'json',
    fields: [{ id: newId(), key: 'country', type: 'text' }],
  };
  C.labelFieldId = (C.fields[0] as FieldDef).id;
  const base = sampleSchema();
  const sample = base.types.find((t) => t.storage === storage) as RecordTypeDef;
  const c = (formula: string, stored?: boolean) => ({
    computed: stored ? { formula, stored } : { formula },
  });
  const added: FieldDef[] = [
    { id: newId(), key: 'customer', type: 'reference', targetTypeId: clientId },
    { id: newId(), key: 'secret', type: 'number' },
    { id: newId(), key: 'stamp', type: 'dateTime', ...c('NOW()') },
    { id: newId(), key: 'day', type: 'date', ...c('TODAY()') },
    { id: newId(), key: 'country', type: 'text', ...c('customer.country') },
    { id: newId(), key: 'kids', type: 'number', ...c('COUNT(child)') },
    { id: newId(), key: 'twice', type: 'number', ...c('kids * 2') },
    { id: newId(), key: 'hsecret', type: 'number', ...c('secret + YEAR(TODAY())') },
    { id: newId(), key: 'jobkids', type: 'number', ...c('COUNT(child)', true) },
  ];
  const R: RecordTypeDef = { ...sample, fields: [...sample.fields, ...added] };
  const K: RecordTypeDef = {
    id: childId,
    key: 'child',
    storage: 'json',
    fields: [
      { id: newId(), key: 'parent', type: 'reference', targetTypeId: R.id },
      { id: newId(), key: 'amount', type: 'number' },
    ],
  };
  K.labelFieldId = (K.fields[1] as FieldDef).id;
  const schema: SchemaView = {
    types: [...base.types.map((t) => (t.id === R.id ? R : t)), C, K],
  };
  return { schema, R, C, K };
}

const fieldOf = (t: RecordTypeDef, key: string): string => {
  const f = t.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key} on ${t.key}`);
  return f.id;
};
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;

/** The store calls made through the wrapper, by method. */
function counting(store: RecordStore): { store: RecordStore; calls: Record<string, number> } {
  const calls: Record<string, number> = {};
  const wrapped: Record<string, unknown> = {};
  for (const name of Object.keys(store) as (keyof RecordStore)[]) {
    calls[name] = 0;
    const fn = store[name] as (...args: unknown[]) => unknown;
    wrapped[name] = (...args: unknown[]) => {
      calls[name] = (calls[name] ?? 0) + 1;
      return fn(...args);
    };
  }
  return { store: wrapped as unknown as RecordStore, calls };
}

/** Writes the state row of a computed field as the system (the jobs do in production). */
async function setState(
  tenant: TestTenant,
  typeId: string,
  fieldId: string,
  hash: string,
  state: 'filling' | 'ready',
): Promise<void> {
  await withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    await c.query(
      `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5)
       on conflict (tenant_id, field_id) do update
         set formula_hash = excluded.formula_hash, state = excluded.state`,
      [tenant.tenantId, fieldId, typeId, hash, state],
    );
    await c.query('commit');
  });
}

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

describe.each(STORAGES)('fields computed on read, records of the %s sample type', (storage) => {
  const { schema, R, C, K } = worldOf(storage);
  const id = (key: string) => fieldOf(R, key);
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  let fr: RecordRow;
  let de: RecordRow;
  /** Points at `fr`; two children (amounts 5 and -5). */
  let withFr: RecordRow;
  /** Points at `de`; one child (amount 3). */
  let withDe: RecordRow;
  /** No customer, no child; `number` -1. */
  let negative: RecordRow;
  let deleted: RecordRow;
  let foreign: RecordRow;
  /** 150 records with `number` 1 to 150, each pointing at `fr` and with one child. */
  let many: RecordRow[];

  const storeWith = (policy: AccessPolicy = systemPolicy()) =>
    createRecordStore({ db, schema, policy, actor, now: () => NOW });
  /** A role that may do everything, with `over` per type id. */
  const role = (over: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
    types: Object.fromEntries(schema.types.map((t) => [t.id, full(over[t.id] ?? {})])),
  });

  async function insertAll(typeId: string, list: Values[]): Promise<RecordRow[]> {
    const out: RecordRow[] = [];
    for (let i = 0; i < list.length; i += 25) {
      const part = list.slice(i, i + 25);
      out.push(...(await Promise.all(part.map((v) => insertRawRecord(db, typeId, v, { schema })))));
    }
    return out;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    [fr, de] = await insertAll(C.id, [byKey(C, { country: 'FR' }), byKey(C, { country: 'DE' })]);
    // `jobkids` holds a stored value, written as the system (the job of T07DS10a does later).
    [withFr, withDe, negative] = await insertAll(R.id, [
      byKey(R, { number: 1, customer: fr?.id, secret: 4, jobkids: 7 }),
      byKey(R, { number: 2, customer: de?.id }),
      byKey(R, { number: -1 }),
    ]);
    deleted = await insertRawRecord(db, R.id, byKey(R, { number: 5 }), {
      schema,
      deletedAt: new Date().toISOString(),
    });
    await insertAll(K.id, [
      byKey(K, { parent: withFr?.id, amount: 5 }),
      byKey(K, { parent: withFr?.id, amount: -5 }),
      byKey(K, { parent: withDe?.id, amount: 3 }),
    ]);
    many = await insertAll(
      R.id,
      Array.from({ length: 150 }, (_, i) => byKey(R, { number: i + 1, customer: fr?.id })),
    );
    await insertAll(
      K.id,
      many.map((r) => byKey(K, { parent: r.id, amount: 1 })),
    );
    // A record of the same type and with the same shape in another tenant.
    foreign = await insertRawRecord(getTenantDb(other.tenantId), R.id, byKey(R, { number: 9 }), {
      schema,
    });
  }, 120_000);

  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  it('NOW() and TODAY() use the store clock and its UTC day', async () => {
    const got = await storeWith().computed(R.id, [withFr.id], [id('stamp'), id('day')]);
    expect(got).toEqual({
      [withFr.id]: {
        [id('stamp')]: { value: NOW.toISOString(), partial: false },
        [id('day')]: { value: '2026-03-04', partial: false },
      },
    });
    const later = new Date('2026-12-31T23:59:59.000Z');
    const late = createRecordStore({ db, schema, policy: systemPolicy(), actor, now: () => later });
    const again = await late.computed(R.id, [withFr.id], [id('day')]);
    expect(again[withFr.id]?.[id('day')]).toEqual({ value: '2026-12-31', partial: false });
  });

  it('answers every read field without fieldIds, a read field over a read field included', async () => {
    const got = await storeWith().computed(R.id, [withFr.id, withDe.id, negative.id]);
    expect(Object.keys(got)).toEqual([withFr.id, withDe.id, negative.id]);
    expect(got[withFr.id]).toMatchObject({
      [id('country')]: { value: 'FR', partial: false },
      [id('kids')]: { value: 2, partial: false },
      [id('twice')]: { value: 4, partial: false },
      [id('hsecret')]: { value: 4 + 2026, partial: false },
    });
    expect(got[withDe.id]).toMatchObject({
      [id('country')]: { value: 'DE', partial: false },
      [id('kids')]: { value: 1, partial: false },
      [id('twice')]: { value: 2, partial: false },
    });
    // No customer: an empty value, not partial; no child: 0.
    expect(got[negative.id]).toMatchObject({
      [id('country')]: { value: null, partial: false },
      [id('kids')]: { value: 0, partial: false },
    });
    // Fields that are not computed on read are never answered.
    for (const answer of Object.values(got)) {
      expect(answer[id('number')]).toBeUndefined();
      expect(answer[id('secret')]).toBeUndefined();
    }
    // A field id that is not a read field, or of nothing, is ignored.
    const only = await storeWith().computed(R.id, [withFr.id], [id('number'), newId(), id('kids')]);
    expect(only).toEqual({ [withFr.id]: { [id('kids')]: { value: 2, partial: false } } });
  });

  it('a via field whose target records a read condition may leave out is partial; a customer the reader may not read gives empty', async () => {
    // The reader reads only customers of France.
    const store = storeWith(
      role({ [C.id]: { read: { allow: true, when: eqText(fieldOf(C, 'country'), 'FR') } } }),
    );
    const got = await store.computed(R.id, [withFr.id, withDe.id], [id('country')]);
    expect(got).toEqual({
      [withFr.id]: { [id('country')]: { value: 'FR', partial: true } },
      [withDe.id]: { [id('country')]: { value: null, partial: true } },
    });
    // The condition on customers cuts nothing a rollup over children reads.
    const kids = await store.computed(R.id, [withDe.id], [id('twice'), id('kids')]);
    expect(kids[withDe.id]?.[id('twice')]).toEqual({ value: 2, partial: false });
  });

  it('a via field whose target type the reader may not read is hidden (effectivePolicy): never computed nor answered', async () => {
    const store = storeWith(role({ [C.id]: { read: DENY } }));
    const got = await store.computed(R.id, [withFr.id, withDe.id]);
    expect(Object.keys(got)).toEqual([withFr.id, withDe.id]);
    for (const answer of Object.values(got)) {
      expect(answer[id('country')]).toBeUndefined();
      expect(answer[id('kids')]).toEqual(expect.objectContaining({ partial: false }));
    }
    const asked = await store.computed(R.id, [withDe.id], [id('country')]);
    expect(asked).toEqual({ [withDe.id]: {} });
  });

  it('a rollup with a read condition on the source type counts what the reader sees and is partial', async () => {
    const store = storeWith(
      role({ [K.id]: { read: { allow: true, when: gt(fieldOf(K, 'amount'), 0) } } }),
    );
    const got = await store.computed(
      R.id,
      [withFr.id, withDe.id, negative.id],
      [id('kids'), id('twice')],
    );
    expect(got).toEqual({
      [withFr.id]: {
        [id('kids')]: { value: 1, partial: true },
        [id('twice')]: { value: 2, partial: true },
      },
      [withDe.id]: {
        [id('kids')]: { value: 1, partial: true },
        [id('twice')]: { value: 2, partial: true },
      },
      [negative.id]: {
        [id('kids')]: { value: 0, partial: true },
        [id('twice')]: { value: 0, partial: true },
      },
    });
  });

  it('ids the caller may not read are absent: unknown, deleted, outside the read condition, of another tenant, not an id', async () => {
    const store = storeWith(role({ [R.id]: { read: { allow: true, when: gt(id('number'), 0) } } }));
    const ids = [newId(), deleted.id, negative.id, foreign.id, 'not-an-id', withFr.id];
    const got = await store.computed(R.id, ids, [id('kids')]);
    expect(got).toEqual({ [withFr.id]: { [id('kids')]: { value: 2, partial: false } } });
    // Under the system policy the record outside the condition answers, the others still not.
    const all = await storeWith().computed(R.id, ids, [id('kids')]);
    expect(Object.keys(all).sort()).toEqual([negative.id, withFr.id].sort());
    // A type the caller may not read answers nothing at all; an unknown type is NotFound.
    const none = storeWith(role({ [R.id]: { read: DENY } }));
    expect(await none.computed(R.id, [withFr.id])).toEqual({});
    expect(await errorOf(storeWith().computed(newId(), [withFr.id]))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('201 ids are refused, 200 are answered', async () => {
    const ids = [...many.map((r) => r.id), ...Array.from({ length: 51 }, () => newId())];
    expect(ids).toHaveLength(201);
    for (const store of [storeWith(), storeWith(role({ [R.id]: { read: DENY } }))]) {
      const e = await errorOf(store.computed(R.id, ids));
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).issues).toEqual([{ path: 'ids', code: 'out_of_range' }]);
    }
    const got = await storeWith().computed(R.id, ids.slice(0, 200), [id('kids')]);
    expect(Object.keys(got)).toHaveLength(150);
  });

  it('a hidden read field is not answered, also when asked for, and neither is one over a hidden input', async () => {
    const store = storeWith(role({ [R.id]: { hidden: [id('stamp'), id('secret')] } }));
    const got = await store.computed(R.id, [withFr.id], [id('stamp'), id('hsecret'), id('day')]);
    expect(got).toEqual({
      [withFr.id]: { [id('day')]: { value: '2026-03-04', partial: false } },
    });
    const every = await store.computed(R.id, [withFr.id]);
    expect(every[withFr.id]?.[id('stamp')]).toBeUndefined();
    expect(every[withFr.id]?.[id('hsecret')]).toBeUndefined();
    // Hiding `kids` hides `twice`, which reads it.
    const noKids = storeWith(role({ [R.id]: { hidden: [id('kids')] } }));
    expect(await noKids.computed(R.id, [withFr.id], [id('kids'), id('twice')])).toEqual({
      [withFr.id]: {},
    });
  });

  it('an unready job field answers its stored value with stale: true; a ready one is not answered', async () => {
    const plans = plansOf(schema);
    expect(plans.types.get(R.id)?.computed.get(id('jobkids'))?.mode).toBe('job');
    const hash = formulaHash(plans, id('jobkids')) as string;
    await setState(tenant, R.id, id('jobkids'), hash, 'filling');
    const got = await storeWith().computed(R.id, [withFr.id, withDe.id], [id('jobkids')]);
    expect(got).toEqual({
      [withFr.id]: { [id('jobkids')]: { value: 7, partial: false, stale: true } },
      [withDe.id]: { [id('jobkids')]: { value: null, partial: false, stale: true } },
    });
    // Hidden from the caller: not answered.
    const hidden = storeWith(role({ [R.id]: { hidden: [id('jobkids')] } }));
    expect(await hidden.computed(R.id, [withFr.id], [id('jobkids')])).toEqual({
      [withFr.id]: {},
    });
    // A role that may not read the source type does not see the field (effectivePolicy).
    const noSource = storeWith(role({ [K.id]: { read: DENY } }));
    expect(await noSource.computed(R.id, [withFr.id], [id('jobkids')])).toEqual({
      [withFr.id]: {},
    });
    await setState(tenant, R.id, id('jobkids'), hash, 'ready');
    expect(await storeWith().computed(R.id, [withFr.id], [id('jobkids')])).toEqual({
      [withFr.id]: {},
    });
  });

  it('the store calls are the same for 5 and for 150 ids', async () => {
    const policy = role({
      [K.id]: { read: { allow: true, when: gt(fieldOf(K, 'amount'), 0) } },
      [C.id]: { read: { allow: true, when: eqText(fieldOf(C, 'country'), 'FR') } },
    });
    const ctx: StoreContext = {
      db,
      schema,
      policy: effectivePolicy(policy, schema),
      actor,
      now: () => NOW,
    };
    const run = async (ids: string[]) => {
      const { store, calls } = counting(storeWith(policy));
      const got = await readComputed(ctx, store, R.id, ids);
      return { got, calls };
    };
    const few = await run(many.slice(0, 5).map((r) => r.id));
    const lots = await run(many.map((r) => r.id));
    expect(Object.keys(few.got)).toHaveLength(5);
    expect(Object.keys(lots.got)).toHaveLength(150);
    expect(lots.calls).toEqual(few.calls);
    // One getMany for the rows, one for the customers; one totals for the rollup `kids`.
    expect(few.calls.getMany).toBe(2);
    expect(few.calls.totals).toBe(1);
    for (const answer of Object.values(lots.got)) {
      expect(answer[id('country')]).toEqual({ value: 'FR', partial: true });
      expect(answer[id('kids')]).toEqual({ value: 1, partial: true });
    }
    // The member of the store answers the same.
    const member = await storeWith(policy).computed(
      R.id,
      many.slice(0, 5).map((r) => r.id),
    );
    expect(member).toEqual(few.got);
  });
});

describe('a read field over a read field of another record (review of T07DS09a)', () => {
  // `client.stamp` is computed on read (`NOW()`), so it is stored nowhere: the loader finds no
  // value for it on the customer it reads. `R.cstamp` (`customer.stamp`) therefore cannot be
  // complete and is marked `partial`; `R.own` (`number + 1`, its own record) is not.
  const clientId = newId();
  const C: RecordTypeDef = {
    id: clientId,
    key: 'client',
    storage: 'json',
    fields: [
      { id: newId(), key: 'country', type: 'text' },
      { id: newId(), key: 'stamp', type: 'dateTime', computed: { formula: 'NOW()' } },
    ],
  };
  C.labelFieldId = (C.fields[0] as FieldDef).id;
  const base = sampleSchema();
  const sample = base.types.find((t) => t.storage === 'json') as RecordTypeDef;
  const R: RecordTypeDef = {
    ...sample,
    fields: [
      ...sample.fields,
      { id: newId(), key: 'customer', type: 'reference', targetTypeId: clientId },
      { id: newId(), key: 'cstamp', type: 'dateTime', computed: { formula: 'customer.stamp' } },
      { id: newId(), key: 'ccountry', type: 'text', computed: { formula: 'customer.country' } },
      { id: newId(), key: 'chain', type: 'dateTime', computed: { formula: 'cstamp' } },
    ],
  };
  const schema: SchemaView = { types: [...base.types.map((t) => (t.id === R.id ? R : t)), C] };
  let tenant: TestTenant;
  let db: TenantDb;
  let row: RecordRow;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const client = await insertRawRecord(db, C.id, byKey(C, { country: 'FR' }), { schema });
    row = await insertRawRecord(db, R.id, byKey(R, { number: 1, customer: client.id }), {
      schema,
    });
  }, 60_000);

  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('marks partial a value that reads a read field through another record, and what reads it', async () => {
    const plans = plansOf(schema);
    expect(plans.types.get(C.id)?.computed.get(fieldOf(C, 'stamp'))?.mode).toBe('read');
    expect(plans.types.get(R.id)?.computed.get(fieldOf(R, 'cstamp'))?.mode).toBe('read');
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor, now: () => NOW });
    const got = await store.computed(R.id, [row.id]);
    expect(got[row.id]?.[fieldOf(R, 'cstamp')]).toMatchObject({ partial: true });
    expect(got[row.id]?.[fieldOf(R, 'chain')]).toMatchObject({ partial: true });
    expect(got[row.id]?.[fieldOf(R, 'ccountry')]).toEqual({ value: 'FR', partial: false });
  });
});
