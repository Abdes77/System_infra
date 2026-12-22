// Values from other records, computed and stored (step T07DS10a; docs/design/part-07.md 2.21,
// 2.25, 3.3, 4.7, 10.3; records.md §1.9). `RecordStore.recompute` computes the `job` fields of the
// records the caller may read, as the system, in one change: an invoice total
// `SUM(invoice_line.amount)` and the dot path `customer.country`, both `stored: true`, and the
// `save` field `total_x2` that reads the total, in the same change. `tenant.formula_links` holds one
// row per line counted and loses the row of a line moved away. A source type the caller may not
// read still counts; ids the caller may not read are skipped; 201 ids are refused. No version, no
// history row, no `record.*` event; one `formula.values.changed` event per change that changed
// something, none for a change that changed nothing. On both storage settings: the invoices are of
// the `json` or of the `table` sample type; `pnpm test:legacy` runs the legacy layout.
import { commitChange, getTenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  computeJobValues,
  createRecordStore,
  type Expr,
  type FieldDef,
  FORMULA_VALUES_CHANGED,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import type { StoreContext } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];

const NOW = new Date('2026-05-06T07:08:09.000Z');
const actor = { userId: newId(), staffId: null, requestId: 'test.computed-job' };
const eur = (amount: number) => ({ amount, currency: 'EUR' });

interface World {
  schema: SchemaView;
  /** The invoices: the sample type of the storage with `customer`, `total`, `country`, `total_x2`. */
  R: RecordTypeDef;
  /** `customer` (`json`): field `country`. */
  C: RecordTypeDef;
  /** `invoice_line` (`json`): `invoice` (an indexed reference to R) and `amount` (money). */
  L: RecordTypeDef;
}

function worldOf(storage: Storage): World {
  const customerId = newId();
  const lineId = newId();
  const C: RecordTypeDef = {
    id: customerId,
    key: 'customer',
    storage: 'json',
    fields: [{ id: newId(), key: 'country', type: 'text' }],
  };
  C.labelFieldId = (C.fields[0] as FieldDef).id;
  const base = sampleSchema();
  const sample = base.types.find((t) => t.storage === storage) as RecordTypeDef;
  const added: FieldDef[] = [
    { id: newId(), key: 'customer', type: 'reference', targetTypeId: customerId, indexed: true },
    {
      id: newId(),
      key: 'total',
      type: 'money',
      computed: { formula: 'SUM(invoice_line.amount)', stored: true },
    },
    {
      id: newId(),
      key: 'country',
      type: 'text',
      computed: { formula: 'customer.country', stored: true },
    },
    { id: newId(), key: 'total_x2', type: 'money', computed: { formula: 'total + total' } },
  ];
  const R: RecordTypeDef = { ...sample, fields: [...sample.fields, ...added] };
  const L: RecordTypeDef = {
    id: lineId,
    key: 'invoice_line',
    storage: 'json',
    fields: [
      { id: newId(), key: 'invoice', type: 'reference', targetTypeId: R.id, indexed: true },
      { id: newId(), key: 'amount', type: 'money' },
    ],
  };
  L.labelFieldId = (L.fields[1] as FieldDef).id;
  const schema: SchemaView = { types: [...base.types.map((t) => (t.id === R.id ? R : t)), C, L] };
  return { schema, R, C, L };
}

const fieldOf = (t: RecordTypeDef, key: string): string => {
  const f = t.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key} on ${t.key}`);
  return f.id;
};
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;
const pick = (t: RecordTypeDef, row: RecordRow | null, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, row?.values[fieldOf(t, k)] ?? null]));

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

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

describe.each(STORAGES)('values from other records, invoices of the %s sample type', (storage) => {
  const { schema, R, C, L } = worldOf(storage);
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  async function setup() {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    const storeWith = (policy: AccessPolicy = systemPolicy()) =>
      createRecordStore({ db, schema, policy, actor, now: () => NOW });
    const role = (over: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
      types: Object.fromEntries(schema.types.map((t) => [t.id, full(over[t.id] ?? {})])),
    });
    const insert = (t: RecordTypeDef, values: Record<string, unknown>) =>
      insertRawRecord(db, t.id, byKey(t, values), { schema });
    /** Statements as the owner role, in the tenant (test reads of the outbox and the logs). */
    const asOwner = <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
      withConn('admin', tenant.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        const rows = await c.query<T & Record<string, unknown>>(sql, params);
        await c.query('commit');
        return rows as T[];
      });
    const counts = async () =>
      (
        await asOwner<{
          events: number;
          changed: number;
          records: number;
          audit: number;
          versions: number;
        }>(
          `select (select count(*)::int from tenant.outbox) as events,
                  (select count(*)::int from tenant.outbox where topic = $1) as changed,
                  (select count(*)::int from tenant.outbox where topic like 'record.%') as records,
                  (select count(*)::int from tenant.audit_log where action = 'formula.recomputed')
                    as audit,
                  (select count(*)::int from tenant.record_versions) as versions`,
          [FORMULA_VALUES_CHANGED],
        )
      )[0];
    const changedEvents = () =>
      asOwner<{ payload: { typeId: string; ids: string[] } }>(
        `select payload from tenant.outbox where topic = $1 order by created_at, id`,
        [FORMULA_VALUES_CHANGED],
      );
    const links = async () =>
      (
        await asOwner<{ source: string; target: string }>(
          `select source_record_id::text as source, target_record_id::text as target
             from tenant.formula_links where field_id = $1::uuid order by 1`,
          [fieldOf(R, 'total')],
        )
      ).map((r) => [r.source, r.target]);
    return { tenant, db, storeWith, role, insert, counts, changedEvents, links };
  }

  it('plans total and country as job fields and total_x2 as a save field', () => {
    const plans = plansOf(schema).types.get(R.id);
    expect(plans?.computed.get(fieldOf(R, 'total'))?.mode).toBe('job');
    expect(plans?.computed.get(fieldOf(R, 'country'))?.mode).toBe('job');
    expect(plans?.order).toEqual([fieldOf(R, 'total_x2')]);
  });

  it('recompute stores the total, the dot path and the save field that reads the total, in one change without a version, history row or record event', async () => {
    const w = await setup();
    const fr = await w.insert(C, { country: 'FR' });
    const inv = await w.insert(R, { number: 1, customer: fr.id });
    await w.insert(L, { invoice: inv.id, amount: eur(1000) });
    await w.insert(L, { invoice: inv.id, amount: eur(550) });
    const store = w.storeWith();
    const before = await store.get(R.id, inv.id);
    expect(pick(R, before, ['total', 'country', 'total_x2'])).toEqual({
      total: null,
      country: null,
      total_x2: null,
    });
    const counted = await w.counts();
    const historyBefore = (await store.history(R.id, inv.id)).entries;

    await store.recompute(R.id, [inv.id]);

    const after = await store.get(R.id, inv.id);
    expect(pick(R, after, ['total', 'country', 'total_x2', 'number'])).toEqual({
      total: eur(1550),
      country: 'FR',
      total_x2: eur(3100),
      number: 1,
    });
    expect(after?.version).toBe(before?.version);
    expect(after?.updatedAt).toBe(before?.updatedAt);
    expect(after?.updatedBy).toBe(before?.updatedBy);
    const now = await w.counts();
    expect(now).toEqual({
      events: (counted?.events ?? 0) + 1,
      changed: (counted?.changed ?? 0) + 1,
      records: counted?.records,
      audit: (counted?.audit ?? 0) + 1,
      versions: counted?.versions,
    });
    expect((await w.changedEvents()).map((e) => e.payload)).toEqual([
      { typeId: R.id, ids: [inv.id] },
    ]);
    expect((await store.history(R.id, inv.id)).entries).toEqual(historyBefore);
  });

  it('a recompute that changes nothing writes no audit row and no event', async () => {
    const w = await setup();
    const inv = await w.insert(R, { number: 1 });
    await w.insert(L, { invoice: inv.id, amount: eur(200) });
    const store = w.storeWith();
    await store.recompute(R.id, [inv.id]);
    const once = await w.counts();
    await store.recompute(R.id, [inv.id]);
    expect(await w.counts()).toEqual(once);
    expect(once?.changed).toBe(1);
  });

  it('one formula.values.changed event for a change of several records, with the ids that changed', async () => {
    const w = await setup();
    const a = await w.insert(R, { number: 1 });
    const b = await w.insert(R, { number: 2 });
    const empty = await w.insert(R, { number: 3 });
    await w.insert(L, { invoice: a.id, amount: eur(100) });
    await w.insert(L, { invoice: b.id, amount: eur(300) });
    const store = w.storeWith();
    await store.recompute(R.id, [a.id, empty.id, b.id]);
    expect((await w.changedEvents()).map((e) => e.payload)).toEqual([
      { typeId: R.id, ids: [a.id, b.id] },
    ]);
    expect(pick(R, await store.get(R.id, empty.id), ['total', 'total_x2'])).toEqual({
      total: null,
      total_x2: null,
    });
  });

  it('formula_links holds one row per counted line and loses the row of a line moved away', async () => {
    const w = await setup();
    const a = await w.insert(R, { number: 1 });
    const b = await w.insert(R, { number: 2 });
    const l1 = await w.insert(L, { invoice: a.id, amount: eur(1000) });
    const l2 = await w.insert(L, { invoice: a.id, amount: eur(250) });
    const l3 = await w.insert(L, { invoice: b.id, amount: eur(5) });
    const store = w.storeWith();
    await store.recompute(R.id, [a.id]);
    const sorted = (pairs: string[][]) =>
      [...pairs].sort((x, y) => (x[0] as string).localeCompare(y[0] as string));
    expect(await w.links()).toEqual(
      sorted([
        [l1.id, a.id],
        [l2.id, a.id],
      ]),
    );

    // The line moves from A to B: recomputing A drops its row, recomputing B points it at B.
    await store.update(L.id, l2.id, {
      values: byKey(L, { invoice: b.id }),
      expectedVersion: l2.version,
    });
    await store.recompute(R.id, [a.id]);
    expect(pick(R, await store.get(R.id, a.id), ['total', 'total_x2'])).toEqual({
      total: eur(1000),
      total_x2: eur(2000),
    });
    expect(await w.links()).toEqual([[l1.id, a.id]]);
    await store.recompute(R.id, [b.id]);
    expect(pick(R, await store.get(R.id, b.id), ['total'])).toEqual({ total: eur(255) });
    expect(await w.links()).toEqual(
      sorted([
        [l1.id, a.id],
        [l2.id, b.id],
        [l3.id, b.id],
      ]),
    );

    // A deleted line is no longer counted.
    await store.remove(L.id, l1.id, { expectedVersion: l1.version });
    await store.recompute(R.id, [a.id]);
    expect(pick(R, await store.get(R.id, a.id), ['total', 'total_x2'])).toEqual({
      total: null,
      total_x2: null,
    });
    expect(await w.links()).toEqual(
      sorted([
        [l2.id, b.id],
        [l3.id, b.id],
      ]),
    );
  });

  it('a line moved in from another invoice: recomputing the new invoice also recomputes the old one, whose link it takes over', async () => {
    const w = await setup();
    const a = await w.insert(R, { number: 1 });
    const c = await w.insert(R, { number: 2 });
    const l1 = await w.insert(L, { invoice: c.id, amount: eur(100) });
    const l2 = await w.insert(L, { invoice: c.id, amount: eur(30) });
    const store = w.storeWith();
    await store.recompute(R.id, [c.id]);
    expect(pick(R, await store.get(R.id, c.id), ['total'])).toEqual({ total: eur(130) });

    // The line moves from C to A, and A is recomputed before C (part 15 posting A at once): C
    // must not keep counting it, or nothing would ever find C again (its link row is A's now).
    await store.update(L.id, l1.id, {
      values: byKey(L, { invoice: a.id }),
      expectedVersion: l1.version,
    });
    await store.recompute(R.id, [a.id]);
    expect(pick(R, await store.get(R.id, a.id), ['total'])).toEqual({ total: eur(100) });
    expect(pick(R, await store.get(R.id, c.id), ['total', 'total_x2'])).toEqual({
      total: eur(30),
      total_x2: eur(60),
    });
    const sorted = (pairs: string[][]) =>
      [...pairs].sort((x, y) => (x[0] as string).localeCompare(y[0] as string));
    expect(await w.links()).toEqual(
      sorted([
        [l1.id, a.id],
        [l2.id, c.id],
      ]),
    );
    expect((await w.changedEvents()).map((e) => e.payload)).toEqual([
      { typeId: R.id, ids: [c.id] },
      { typeId: R.id, ids: [a.id, c.id] },
    ]);
  });

  it('a source type the caller may not read still counts (computed as the system)', async () => {
    const w = await setup();
    const de = await w.insert(C, { country: 'DE' });
    const inv = await w.insert(R, { number: 1, customer: de.id });
    await w.insert(L, { invoice: inv.id, amount: eur(700) });
    await w.insert(L, { invoice: inv.id, amount: eur(-200) });
    const restricted = w.storeWith(w.role({ [L.id]: { read: DENY }, [C.id]: { read: DENY } }));
    await restricted.recompute(R.id, [inv.id]);
    expect(
      pick(R, await w.storeWith().get(R.id, inv.id), ['total', 'country', 'total_x2']),
    ).toEqual({ total: eur(500), country: 'DE', total_x2: eur(1000) });
    // The caller itself sees neither value: both read what it may not read (effectivePolicy).
    const seen = await restricted.get(R.id, inv.id);
    expect(pick(R, seen, ['total', 'country'])).toEqual({ total: null, country: null });
  });

  it('skips ids the caller may not read and refuses 201 ids', async () => {
    const w = await setup();
    const other = await createTestTenant();
    tenants.push(other);
    const hidden = await w.insert(R, { number: -1 });
    const shown = await w.insert(R, { number: 1 });
    await w.insert(L, { invoice: hidden.id, amount: eur(40) });
    await w.insert(L, { invoice: shown.id, amount: eur(60) });
    const foreign = await insertRawRecord(
      getTenantDb(other.tenantId),
      R.id,
      byKey(R, { number: 5 }),
      {
        schema,
      },
    );
    await insertRawRecord(
      getTenantDb(other.tenantId),
      L.id,
      byKey(L, { invoice: foreign.id, amount: eur(9) }),
      {
        schema,
      },
    );
    const store = w.storeWith(
      w.role({ [R.id]: { read: { allow: true, when: gt(fieldOf(R, 'number'), 0) } } }),
    );
    await store.recompute(R.id, [hidden.id, shown.id, foreign.id, newId()]);
    const sys = w.storeWith();
    expect(pick(R, await sys.get(R.id, hidden.id), ['total'])).toEqual({ total: null });
    expect(pick(R, await sys.get(R.id, shown.id), ['total'])).toEqual({ total: eur(60) });
    const otherStore = createRecordStore({
      db: getTenantDb(other.tenantId),
      schema,
      policy: systemPolicy(),
      actor,
    });
    expect(pick(R, await otherStore.get(R.id, foreign.id), ['total'])).toEqual({ total: null });
    expect((await w.changedEvents()).map((e) => e.payload)).toEqual([
      { typeId: R.id, ids: [shown.id] },
    ]);

    // Only unreadable ids: nothing is written, nothing is told.
    const quiet = await w.counts();
    await expect(store.recompute(R.id, [hidden.id])).resolves.toBeUndefined();
    expect(await w.counts()).toEqual(quiet);

    const many = Array.from({ length: 201 }, () => newId());
    const refused = await errorOf(store.recompute(R.id, many));
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([{ path: 'ids', code: 'out_of_range' }]);
    // Also for a caller that may not read the type at all.
    const blind = w.storeWith(w.role({ [R.id]: { read: DENY } }));
    expect(await errorOf(blind.recompute(R.id, many))).toBeInstanceOf(ValidationError);
    await expect(blind.recompute(R.id, [shown.id])).resolves.toBeUndefined();
    await expect(store.recompute(R.id, many.slice(0, 200))).resolves.toBeUndefined();
    expect(await w.counts()).toEqual(quiet);
  });

  it('computeJobValues computes only the fields asked for, inside the caller change', async () => {
    const w = await setup();
    const fr = await w.insert(C, { country: 'FR' });
    const inv = await w.insert(R, { number: 1, customer: fr.id });
    const line = await w.insert(L, { invoice: inv.id, amount: eur(80) });
    const ctx: StoreContext = {
      db: w.db,
      schema,
      policy: systemPolicy(),
      actor,
      now: () => NOW,
    };
    const type = schema.types.find((t) => t.id === R.id) as RecordTypeDef;
    const result = await commitChange(w.db, {
      actor,
      action: 'test.job',
      object: { kind: 'type', id: R.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => computeJobValues(ctx, tx, type, [inv.id], [fieldOf(R, 'country')]),
      audit: () => ({}),
      events: () => [{ topic: 'test.job', payload: {} }],
    });
    expect(result).toEqual({ changed: [inv.id], links: 0 });
    const row = await w.storeWith().get(R.id, inv.id);
    expect(pick(R, row, ['total', 'country', 'total_x2'])).toEqual({
      total: null,
      country: 'FR',
      total_x2: null,
    });
    expect(await w.links()).toEqual([]);
    const both = await commitChange(w.db, {
      actor,
      action: 'test.job',
      object: { kind: 'type', id: R.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => computeJobValues(ctx, tx, type, [inv.id]),
      audit: () => ({}),
      events: () => [{ topic: 'test.job', payload: {} }],
    });
    expect(both).toEqual({ changed: [inv.id], links: 1 });
    expect(await w.links()).toEqual([[line.id, inv.id]]);
  });
});
