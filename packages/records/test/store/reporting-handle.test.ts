// TS9A merge of main (design part-32 2.14 with part-07 4.7 and part-06 2.6): a store on a reporting
// handle (`getTenantDb(..., { copy: 'reporting' })`) reads a copy that may be behind the database,
// so it neither uses nor fills what this process keeps about the database itself: the cached
// "ready" of a stored computed field and the totals memory. The state of a field is read in the
// transaction that reads the rows. The copy that is behind is a handle over the test database whose
// answer from `tenant.computed_fields` is replaced.
import { getTenantDb, type TenantDb, type TenantReadTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  createRecordStore,
  createTotalsMemory,
  type Expr,
  FieldNotReadyError,
  type RecordStoreTotals,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy, systemReads } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const DOUBLE = newId();
/** The sample schema with the `save` field `double`; a new object each time: a published version. */
function schemaWith(formulas = true): SchemaView {
  return {
    types: sampleSchema().types.map((t) => ({
      ...t,
      fields:
        t.storage === 'json'
          ? [
              ...t.fields,
              {
                id: DOUBLE,
                key: 'double',
                type: 'number' as const,
                ...(formulas ? { computed: { formula: 'number * 2' } } : {}),
              },
            ]
          : t.fields,
    })),
  };
}
const typeIn = (schema: SchemaView) =>
  schema.types.find((t) => t.storage === 'json') as RecordTypeDef;
const actor = { userId: newId(), staffId: null, requestId: 'test.reporting-handle' };
const above = (value: number): Expr => ({
  v: 1,
  root: { op: 'gt', left: { field: DOUBLE }, right: { value } },
});

describe('a store on a reporting handle', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let record: string;
  const sample = schemaWith();
  const hash = formulaHash(plansOf(sample), DOUBLE) as string;

  /** The state of the field in the database itself. */
  const setState = (state: 'filling' | 'ready') =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5)
         on conflict (tenant_id, field_id) do update set state = excluded.state`,
        [tenant.tenantId, DOUBLE, typeIn(sample).id, hash, state],
      );
      await c.query('commit');
    });
  /** A copy whose row of `computed_fields` says `state()` whatever the database itself has. */
  const copyOf = (state: () => 'filling' | 'ready'): TenantDb => ({
    tenantId: tenant.tenantId,
    copy: 'reporting',
    read: (fn) =>
      db.read((tx) =>
        fn({
          ...tx,
          source: 'reporting',
          asOf: new Date(),
          query: async (text: string, params?: readonly unknown[]) =>
            text.includes('tenant.computed_fields')
              ? [{ field_id: DOUBLE, formula_hash: hash, state: state() }]
              : tx.query(text, params),
        } as TenantReadTx),
      ),
  });
  const storeOf = (handle: TenantDb, schema: SchemaView, totals?: RecordStoreTotals) =>
    createRecordStore({
      db: handle,
      schema,
      policy: systemPolicy(),
      actor,
      ...(totals ? { totals } : {}),
    });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const plain = schemaWith(false);
    const type = typeIn(plain);
    const number = type.fields.find((f) => f.key === 'number')?.id as string;
    // The stored value is stale: 999 where the formula gives 10.
    record = (await insertRawRecord(db, type.id, { [number]: 5, [DOUBLE]: 999 }, { schema: plain }))
      .id;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('does not take "ready" of the database itself for a copy that is behind', async () => {
    const schema = schemaWith();
    const typeId = typeIn(schema).id;
    await setState('ready');
    // The database itself is asked first: its answer is kept for the process.
    const main = await storeOf(db, schema).list({ typeId, filter: above(100) });
    expect(main.rows.map((r) => r.id)).toEqual([record]);

    const behind = storeOf(
      copyOf(() => 'filling'),
      schema,
    );
    await expect(behind.list({ typeId, filter: above(100) })).rejects.toBeInstanceOf(
      FieldNotReadyError,
    );
    await expect(
      behind.list({ typeId, sort: [{ field: DOUBLE, dir: 'asc' }] }),
    ).rejects.toBeInstanceOf(FieldNotReadyError);
    await expect(
      behind.totals({ typeId, measures: [{ fn: 'sum', field: DOUBLE }] }),
    ).rejects.toBeInstanceOf(FieldNotReadyError);
    // Without the field in the query the rows come, with the value computed from the row.
    const listed = await behind.list({ typeId });
    expect(listed.rows[0]?.values[DOUBLE]).toBe(10);
    expect((await behind.get(typeId, record))?.values[DOUBLE]).toBe(10);
    // The database itself goes on as before.
    expect((await storeOf(db, schema).get(typeId, record))?.values[DOUBLE]).toBe(999);
  });

  it('never keeps "ready" of a copy for reads of the database itself', async () => {
    const schema = schemaWith();
    const typeId = typeIn(schema).id;
    await setState('filling');
    const old = storeOf(
      copyOf(() => 'ready'),
      schema,
    );
    expect((await old.list({ typeId, filter: above(100) })).rows).toHaveLength(1);
    expect((await old.get(typeId, record))?.values[DOUBLE]).toBe(999);
    await expect(storeOf(db, schema).list({ typeId, filter: above(100) })).rejects.toBeInstanceOf(
      FieldNotReadyError,
    );
    expect((await storeOf(db, schema).get(typeId, record))?.values[DOUBLE]).toBe(10);
  });

  it('decides in the transaction that reads the rows', async () => {
    const schema = schemaWith();
    const typeId = typeIn(schema).id;
    await setState('ready');
    let reads = 0;
    const copy = copyOf(() => 'ready');
    const counted: TenantDb = {
      ...copy,
      read: (fn) => {
        reads += 1;
        return copy.read(fn);
      },
    };
    await storeOf(counted, schema).list({ typeId, filter: above(100) });
    expect(reads).toBe(1);
  });

  it('system reads in a transaction of the copy keep to the same two rules', async () => {
    const taken = schemaWith();
    const typeId = typeIn(taken).id;
    const measures = [{ fn: 'sum' as const, field: DOUBLE }];
    // "Ready" of the database itself is not taken for a copy that is behind.
    await setState('ready');
    await storeOf(db, taken).list({ typeId, filter: above(100) });
    await copyOf(() => 'filling').read(async (tx) => {
      const reads = systemReads({ tx, schema: taken });
      await expect(reads.list({ typeId, filter: above(100) })).rejects.toBeInstanceOf(
        FieldNotReadyError,
      );
      await expect(reads.totals({ typeId, measures })).rejects.toBeInstanceOf(FieldNotReadyError);
      expect((await reads.getMany(typeId, [record]))[0]?.values[DOUBLE]).toBe(10);
    });
    // "Ready" of the copy is not kept for the database itself.
    const kept = schemaWith();
    await setState('filling');
    await copyOf(() => 'ready').read(async (tx) => {
      const reads = systemReads({ tx, schema: kept });
      expect((await reads.list({ typeId, filter: above(100) })).rows).toHaveLength(1);
      expect((await reads.totals({ typeId, measures })).groups[0]?.values).toEqual([999]);
      expect((await reads.getMany(typeId, [record]))[0]?.values[DOUBLE]).toBe(999);
    });
    await expect(storeOf(db, kept).list({ typeId, filter: above(100) })).rejects.toBeInstanceOf(
      FieldNotReadyError,
    );
  });

  it('neither takes a total from the totals memory nor puts one in it, whatever deps it is given', async () => {
    const schema = schemaWith();
    const typeId = typeIn(schema).id;
    const memory = createTotalsMemory();
    const totals: RecordStoreTotals = { memory, head: () => 1n, version: 1 };
    const query = { typeId, measures: [{ fn: 'count' as const }] };
    const copy = storeOf(
      copyOf(() => 'ready'),
      schema,
      totals,
    );
    expect((await copy.totals(query)).groups[0]?.values).toEqual([1]);
    expect(memory.size).toBe(0);

    // The database itself keeps its total; a changed one is what a store on the copy must not see.
    await storeOf(db, schema, totals).totals(query);
    expect(memory.size).toBe(1);
    const run = memory.run;
    let asked = 0;
    memory.run = (...args) => {
      asked += 1;
      return run(...args);
    };
    await copy.totals(query);
    expect(asked).toBe(0);
    expect(memory.size).toBe(1);
  });
});
