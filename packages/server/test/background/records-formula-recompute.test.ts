// The job `formula.recompute` (step T07DS10b; docs/design/part-07.md 2.21, 4.7 "Jobs"; Q7.64) and
// the `job` half of the recalculation (`formula.reconcile`, `formula.recalc`). Stored values from
// other records follow every change of their sources: an invoice total `SUM(invoice_line.amount)`
// follows a created, changed, moved and deleted line, a new invoice gets its total, an invoice
// whose customer is repointed gets the new `customer.country`, a change of a customer reaches 500
// invoices in three runs, and the dot path is found through `tenant.record_links` while the
// reference's record index is not ready. A `save` recalculation of the line's amount ends with the
// invoice totals right; a changed `job` formula is recalculated in slices of 100. The jobs write
// without a version, history row or `record.*` event. Every case runs on both storage settings
// (the invoices are the `json` or the `table` sample type; `pnpm test:legacy` runs the legacy
// layout) with a tenant of its own; the jobs take the schema from `schemaOf`.
import type { TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createRecordStore,
  type FieldDef,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema, testIndexTable, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FORMULA_RECALC_JOB, registerFormulaRecalcJob } from '../../src/jobs/formula-recalc.ts';
import {
  FORMULA_RECOMPUTE_JOB,
  recomputeFormulas,
  registerFormulaRecomputeJob,
} from '../../src/jobs/formula-recompute.ts';
import { registerFormulaReconcileJob } from '../../src/jobs/formula-reconcile.ts';
import {
  auditOf,
  type Case,
  contextOf,
  corePlan,
  dropTenants,
  eventsOf,
  inTenant,
  publishEvent,
  STORAGES,
  type Storage,
} from './records-formula-support.ts';

const eur = (amount: number) => ({ amount, currency: 'EUR' });

/** The invoices (`R`, the sample type of the storage), their customers (`C`) and lines (`L`). */
interface World {
  schema: SchemaView;
  R: RecordTypeDef;
  C: RecordTypeDef;
  L: RecordTypeDef;
}

/**
 * The schema of a case: `R` gains `customer` (an indexed reference to `C`), the `job` fields
 * `total = SUM(invoice_line.amount)` and `country = customer.country`, and the `save` field
 * `total_x2 = total + total`; `L` has `invoice` (an indexed reference to `R`), `net` and the `save`
 * field `amount` (`amountFormula`). `countryFormula` changes the formula of `country`.
 */
function worldOf(
  storage: Storage,
  ids: Record<string, string>,
  f: { amount?: string; country?: string } = {},
): World {
  const base = sampleSchema();
  const sample = base.types.find((t) => t.storage === storage) as RecordTypeDef;
  const C: RecordTypeDef = {
    id: ids.C as string,
    key: 'customer',
    storage: 'json',
    fields: [{ id: ids.cCountry as string, key: 'country', type: 'text' }],
    labelFieldId: ids.cCountry as string,
  };
  const added: FieldDef[] = [
    {
      id: ids.customer as string,
      key: 'customer',
      type: 'reference',
      targetTypeId: C.id,
      indexed: true,
    },
    {
      id: ids.total as string,
      key: 'total',
      type: 'money',
      computed: { formula: 'SUM(invoice_line.amount)', stored: true },
    },
    {
      id: ids.country as string,
      key: 'country',
      type: 'text',
      computed: { formula: f.country ?? 'customer.country', stored: true },
    },
    {
      id: ids.totalX2 as string,
      key: 'total_x2',
      type: 'money',
      computed: { formula: 'total + total' },
    },
  ];
  const R: RecordTypeDef = { ...sample, fields: [...sample.fields, ...added] };
  const L: RecordTypeDef = {
    id: ids.L as string,
    key: 'invoice_line',
    storage: 'json',
    fields: [
      {
        id: ids.invoice as string,
        key: 'invoice',
        type: 'reference',
        targetTypeId: R.id,
        indexed: true,
      },
      { id: ids.net as string, key: 'net', type: 'money' },
      {
        id: ids.amount as string,
        key: 'amount',
        type: 'money',
        computed: { formula: f.amount ?? 'net' },
      },
    ],
    labelFieldId: ids.net as string,
  };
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

let planKey: string;
const tenants: string[] = [];
const schemas = new Map<string, SchemaView>();
const schemaOf = async (tenantId: string): Promise<SchemaView> =>
  schemas.get(tenantId) ?? { types: [] };

beforeAll(async () => {
  resetJobs();
  registerFormulaReconcileJob({ schemaOf });
  registerFormulaRecalcJob({ schemaOf });
  registerFormulaRecomputeJob({ schemaOf });
  planKey = await corePlan();
}, 60_000);

afterAll(async () => {
  await dropTenants(tenants);
  await closeJobsHarness();
  resetJobs();
}, 120_000);

const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);

describe.each(STORAGES)('formula.recompute, invoices of the %s sample type', (storage) => {
  const ids: Record<string, string> = Object.fromEntries(
    [
      'C',
      'L',
      'cCountry',
      'customer',
      'total',
      'country',
      'totalX2',
      'invoice',
      'net',
      'amount',
    ].map((k) => [k, newId()]),
  );

  /** A tenant whose published schema is the world's, published and recalculated (no record yet). */
  async function setup(f: { amount?: string; country?: string } = {}) {
    const tenant: TestTenant = await createTestTenant({ planKey });
    tenants.push(tenant.tenantId);
    const db = getTenantDb(tenant.tenantId);
    let world = worldOf(storage, ids, f);
    schemas.set(tenant.tenantId, world.schema);
    const k = { tenant, db, storage, type: world.R, current: world.schema } as unknown as Case;
    const run = () => runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    /** A publish of `next` formulas: the jobs see the new schema and `config.published`. */
    const publish = async (g: { amount?: string; country?: string }) => {
      world = worldOf(storage, ids, g);
      schemas.set(tenant.tenantId, world.schema);
      await publishEvent(k, 3);
    };
    await publishEvent(k);
    await run();
    const store = (): RecordStore =>
      createRecordStore({
        db,
        schema: world.schema,
        policy: systemPolicy(),
        actor: { userId: newId(), staffId: null, requestId: 'test.formula-recompute' },
      });
    const { R, C, L } = world;
    const create = (t: RecordTypeDef, values: Record<string, unknown>, id?: string) =>
      store().create(t.id, { values: byKey(t, values), ...(id ? { id } : {}) });
    const update = async (t: RecordTypeDef, id: string, values: Record<string, unknown>) => {
      const row = (await store().get(t.id, id)) as RecordRow;
      return store().update(t.id, id, { values: byKey(t, values), expectedVersion: row.version });
    };
    const remove = async (t: RecordTypeDef, id: string) => {
      const row = (await store().get(t.id, id)) as RecordRow;
      await store().remove(t.id, id, { expectedVersion: row.version });
    };
    /** The stored values of `keys` of invoice `id`, read through the store. */
    const invoice = async (id: string, keys = ['total', 'country', 'total_x2']) => {
      const row = await store().get(R.id, id);
      return Object.fromEntries(keys.map((key) => [key, row?.values[fieldOf(R, key)] ?? null]));
    };
    const links = async () =>
      (
        await inTenant<{ source: string; target: string }>(
          tenant,
          `select source_record_id::text as source, target_record_id::text as target
             from tenant.formula_links where field_id = $1::uuid order by 1`,
          [ids.total],
        )
      ).map((r) => [r.source, r.target]);
    /** `<id>|<version>` of every live invoice, in id order. */
    const versions = async () =>
      (
        await inTenant<{ m: string }>(
          tenant,
          `select r.id::text || '|' || r.version as m
             from ${storage === 'json' ? testRecordTable() : 'tenant.rt_sample'} r
            where r.type_id = $1::uuid and r.deleted_at is null order by r.id`,
          [R.id],
        )
      ).map((r) => r.m);
    /**
     * `count` invoices of customer `customerId` written by plain SQL as the migrator with their
     * link rows (as the store's save writes them), no computed value and no event; in id order.
     */
    const insertInvoices = async (count: number, customerId: string): Promise<string[]> => {
      const made = Array.from({ length: count }, () => newId()).sort();
      const bag = JSON.stringify({ [ids.customer as string]: customerId });
      const table = storage === 'json' ? testRecordTable() : 'tenant.rt_sample';
      const column = storage === 'json' ? 'data' : 'extra';
      await inTenant(
        tenant,
        `insert into ${table} (tenant_id, id, type_id, ${column})
         select $1::uuid, r.id, $2::uuid, $3::jsonb from unnest($4::uuid[]) as r(id)`,
        [tenant.tenantId, R.id, bag, made],
        'migrator',
      );
      await inTenant(
        tenant,
        `insert into tenant.record_links (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
         select $1::uuid, $2::uuid, r.id, $3::uuid, $4::uuid from unnest($5::uuid[]) as r(id)`,
        [tenant.tenantId, R.id, ids.customer, customerId, made],
        'migrator',
      );
      return made;
    };
    /** The stored `country` of every live invoice, in id order, read without the store. */
    const countries = async () =>
      (
        await inTenant<{ v: string | null }>(
          tenant,
          `select r.${storage === 'json' ? 'data' : 'extra'} ->> $2 as v
             from ${storage === 'json' ? testRecordTable() : 'tenant.rt_sample'} r
            where r.type_id = $1::uuid and r.deleted_at is null order by r.id`,
          [R.id, ids.country],
        )
      ).map((r) => r.v);
    const states = async () =>
      new Map(
        (
          await inTenant<{ field_id: string; state: string }>(
            tenant,
            'select field_id::text as field_id, state from tenant.computed_fields',
          )
        ).map((r) => [r.field_id, r.state]),
      );
    return {
      tenant,
      k,
      R,
      C,
      L,
      run,
      publish,
      store,
      create,
      update,
      remove,
      invoice,
      links,
      versions,
      insertInvoices,
      countries,
      states,
    };
  }

  it('publishing the world makes every stored formula ready, job fields included', async () => {
    const w = await setup();
    const states = await w.states();
    for (const key of ['total', 'country', 'totalX2', 'amount']) {
      expect(states.get(ids[key] as string)).toBe('ready');
    }
  });

  it('an invoice total follows a created, changed, moved (both invoices) and deleted line, without a version, history row or record event of the invoices', async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    const a = await w.create(w.R, { number: 1, customer: fr.id });
    const b = await w.create(w.R, { number: 2, customer: fr.id });
    await w.run();
    const versions = await w.versions();
    const recordEvents = (await eventsOf(w.k, 'record.%')).length;
    const history = async () =>
      (
        await inTenant<{ n: number }>(
          w.tenant,
          'select count(*)::int as n from tenant.record_versions where record_id = any($1::uuid[])',
          [[a.id, b.id]],
        )
      )[0]?.n;
    const historyBefore = await history();

    // Created.
    const l1 = await w.create(w.L, { invoice: a.id, net: eur(100) });
    await w.run();
    expect(await w.invoice(a.id)).toEqual({ total: eur(100), country: 'FR', total_x2: eur(200) });
    expect(await w.links()).toEqual([[l1.id, a.id]]);

    // Changed, and a second line.
    await w.update(w.L, l1.id, { net: eur(150) });
    const l2 = await w.create(w.L, { invoice: a.id, net: eur(50) });
    await w.run();
    expect(await w.invoice(a.id, ['total', 'total_x2'])).toEqual({
      total: eur(200),
      total_x2: eur(400),
    });

    // Moved: both invoices are recomputed.
    await w.update(w.L, l1.id, { invoice: b.id });
    const ran = await w.run();
    expect(outcomes(ran, FORMULA_RECOMPUTE_JOB).every((o) => o === 'done')).toBe(true);
    expect(await w.invoice(a.id, ['total'])).toEqual({ total: eur(50) });
    expect(await w.invoice(b.id, ['total', 'total_x2'])).toEqual({
      total: eur(150),
      total_x2: eur(300),
    });
    expect(await w.links()).toEqual(
      [
        [l1.id, b.id],
        [l2.id, a.id],
      ].sort((x, y) => (x[0] < y[0] ? -1 : 1)),
    );

    // Deleted: the old invoice loses the line and its link row.
    await w.remove(w.L, l2.id);
    await w.run();
    expect(await w.invoice(a.id, ['total', 'total_x2'])).toEqual({ total: null, total_x2: null });
    expect(await w.links()).toEqual([[l1.id, b.id]]);

    // Not an edit of the invoices: versions, history and record events unchanged.
    expect(await w.versions()).toEqual(versions);
    expect(await history()).toBe(historyBefore);
    const invoiceEvents = (await eventsOf(w.k, 'record.%')).slice(recordEvents);
    expect(invoiceEvents.filter((e) => e.payload.typeId === w.R.id)).toEqual([]);
    // The changes of the job are audited without a value.
    const audits = await auditOf(w.k, 'formula.recomputed');
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain('"amount"');
  });

  it('a new invoice gets its total and its customer country', async () => {
    const w = await setup();
    const de = await w.create(w.C, { country: 'DE' });
    // A line written first for the invoice about to be created (the client makes the id).
    const id = newId();
    await w.create(w.L, { invoice: id, net: eur(70) });
    await w.run();
    await w.create(w.R, { number: 3, customer: de.id }, id);
    await w.run();
    expect(await w.invoice(id)).toEqual({ total: eur(70), country: 'DE', total_x2: eur(140) });
  });

  it("repointing an invoice's customer updates the stored customer.country; a change of the customer reaches it", async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    const de = await w.create(w.C, { country: 'DE' });
    const inv = await w.create(w.R, { number: 4, customer: fr.id });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'FR' });
    await w.update(w.R, inv.id, { customer: de.id });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'DE' });
    await w.update(w.C, de.id, { country: 'AT' });
    await w.update(w.C, fr.id, { country: 'BE' });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'AT' });
  });

  it('a change of a customer reaches 500 invoices in three runs of 200, 200 and 100', async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    await w.run();
    const made = await w.insertInvoices(500, fr.id);
    expect(new Set(await w.countries())).toEqual(new Set([null]));
    const before = (await auditOf(w.k, 'formula.recomputed')).length;

    await w.update(w.C, fr.id, { country: 'NL' });
    const ran = await w.run();
    expect(outcomes(ran, FORMULA_RECOMPUTE_JOB).every((o) => o === 'done')).toBe(true);
    expect(await w.countries()).toEqual(made.map(() => 'NL'));
    // Three runs computed the invoices: the event's own and two continuations with a cursor.
    const runs = (await auditOf(w.k, 'formula.recomputed'))
      .slice(before)
      .filter((a) => a.detail.typeId === w.C.id);
    expect(runs.map((a) => a.detail)).toEqual([
      { typeId: w.C.id, count: 200, changed: 200 },
      { typeId: w.C.id, count: 200, changed: 200 },
      { typeId: w.C.id, count: 100, changed: 100 },
    ]);
    const continued = await eventsOf(w.k, `job.${FORMULA_RECOMPUTE_JOB}`);
    expect(continued.map((e) => e.payload)).toEqual([
      { typeId: w.C.id, ids: [fr.id], cause: 'saved', stage: 0, cursor: made[199] },
      { typeId: w.C.id, ids: [fr.id], cause: 'saved', stage: 0, cursor: made[399] },
    ]);
    // One `formula.values.changed` per run, naming the invoices it changed.
    const changed = (await eventsOf(w.k, 'formula.values.changed')).filter(
      (e) => e.payload.typeId === w.R.id,
    );
    expect(changed.slice(-3).flatMap((e) => e.payload.ids as string[])).toEqual(made);
  }, 120_000);

  it("the dot path works while the reference's record index is not ready", async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    const inv = await w.create(w.R, { number: 5, customer: fr.id });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'FR' });
    // The index of `customer` is being filled: its state row is not ready and it has no entry.
    await inTenant(
      w.tenant,
      `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
       values ($1::uuid, $2::uuid, $3::uuid, false, null)
       on conflict (tenant_id, type_id, field_id) do update set ready = false, ready_at = null`,
      [w.tenant.tenantId, w.R.id, ids.customer],
      'migrator',
    );
    await inTenant(
      w.tenant,
      `delete from ${testIndexTable()} where type_id = $1::uuid and field_id = $2::uuid`,
      [w.R.id, ids.customer],
      'migrator',
    );
    await w.update(w.C, fr.id, { country: 'PT' });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'PT' });
  });

  it('a save recalculation on the line type ends with the invoice totals right', async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    const a = await w.create(w.R, { number: 6, customer: fr.id });
    const b = await w.create(w.R, { number: 7, customer: fr.id });
    await w.create(w.L, { invoice: a.id, net: eur(10) });
    await w.create(w.L, { invoice: a.id, net: eur(20) });
    await w.create(w.L, { invoice: b.id, net: eur(40) });
    await w.run();
    expect(await w.invoice(a.id, ['total'])).toEqual({ total: eur(30) });

    // The amount of a line doubles: the lines are recalculated, then the totals that read them.
    await w.publish({ amount: 'net + net' });
    const ran = await w.run();
    expect(outcomes(ran, FORMULA_RECALC_JOB).every((o) => o === 'done' || o === 'again')).toBe(
      true,
    );
    expect(await w.invoice(a.id, ['total', 'total_x2'])).toEqual({
      total: eur(60),
      total_x2: eur(120),
    });
    expect(await w.invoice(b.id, ['total'])).toEqual({ total: eur(80) });
    const states = await w.states();
    for (const key of ['amount', 'total', 'totalX2']) {
      expect(states.get(ids[key] as string)).toBe('ready');
    }
  });

  it('a job formula change recalculates in slices of 100 records', async () => {
    const w = await setup();
    const fr = await w.create(w.C, { country: 'FR' });
    await w.run();
    const made = await w.insertInvoices(250, fr.id);
    const before = (await auditOf(w.k, 'formula.recalculated')).length;

    await w.publish({ country: 'customer.country & "!"' });
    const ran = await w.run();
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['again', 'again', 'done']);
    const slices = (await auditOf(w.k, 'formula.recalculated'))
      .slice(before)
      .filter((s) => s.detail.typeId === w.R.id);
    expect(slices.map((s) => s.detail)).toEqual(
      [100, 100, 50].map((count) => ({ typeId: w.R.id, fieldIds: [ids.country], count })),
    );
    expect(await w.countries()).toEqual(made.map(() => 'FR!'));
    expect((await w.states()).get(ids.country as string)).toBe('ready');
  }, 120_000);

  it('a formula.values.changed naming more than 500 records reaches the readers of the last one too', async () => {
    const w = await setup();
    // 600 ids sort before the customer created after them (ids are ordered by time).
    const others = Array.from({ length: 600 }, () => newId());
    const fr = await w.create(w.C, { country: 'FR' });
    const inv = await w.create(w.R, { number: 8, customer: fr.id });
    await w.run();
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'FR' });
    // The customer's country changes without an event; the event below names it last of 601.
    await inTenant(
      w.tenant,
      `update ${testRecordTable()} set data = data || jsonb_build_object($2::text, 'SE')
        where id = $1::uuid`,
      [fr.id, ids.cCountry],
      'migrator',
    );
    await recomputeFormulas(
      contextOf(w.k, FORMULA_RECOMPUTE_JOB, 'formula.values.changed', {
        typeId: w.C.id,
        ids: [...others, fr.id],
      }),
      { schemaOf },
    );
    expect(await w.invoice(inv.id, ['country'])).toEqual({ country: 'SE' });
  });

  it('a direct run for an event of a type no job field reads returns at once', async () => {
    const w = await setup();
    const other = sampleSchema().types.find((t) => t.storage !== storage) as RecordTypeDef;
    const before = (await auditOf(w.k, 'formula.recomputed')).length;
    await recomputeFormulas(
      contextOf(w.k, FORMULA_RECOMPUTE_JOB, 'record.updated', { typeId: other.id, id: newId() }),
      { schemaOf },
    );
    expect((await auditOf(w.k, 'formula.recomputed')).length).toBe(before);
  });
});
