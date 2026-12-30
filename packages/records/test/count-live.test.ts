// T02BS11: `countLiveByType(tx)` (docs/design/part-02.md 2.17): the live records of each `json`
// type of the running tenant, in the record table of its layout, named through the seam. Deleted
// rows are left out, a type with no live row is absent, and another tenant's rows (also of a type
// with the same id) are never counted. In the split layout the statement reads the tenant's one
// part. The suite runs in the layout of the run (`RECORDS_TEST_LAYOUT=legacy` for the old one).
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, testRecordLayout } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countLiveByType, type RecordTypeDef, type SchemaView } from '../src/index.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const SAMPLE = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
/** A second and a third `json` type of tenant A, and a type of tenant B alone. */
const typeLike = (key: string): RecordTypeDef => ({ ...SAMPLE, id: newId(), key });
const SECOND = typeLike('count_second');
const EMPTIED = typeLike('count_emptied');
const B_ONLY = typeLike('count_b_only');
const SCHEMA: SchemaView = { types: [SAMPLE, SECOND, EMPTIED, B_ONLY] };

const tenants: string[] = [];
let a: TenantDb;
let b: TenantDb;

const put = (db: TenantDb, typeId: string, n: number, deleted = false) =>
  Promise.all(
    Array.from({ length: n }, () =>
      insertRawRecord(
        db,
        typeId,
        {},
        {
          schema: SCHEMA,
          ...(deleted ? { deletedAt: new Date().toISOString() } : {}),
        },
      ),
    ),
  );

const byType = (counts: { typeId: string; count: number }[]) =>
  Object.fromEntries(counts.map((c) => [c.typeId, c.count]));

beforeAll(async () => {
  const ta = await createTestTenant();
  const tb = await createTestTenant();
  tenants.push(ta.tenantId, tb.tenantId);
  a = getTenantDb(ta.tenantId);
  b = getTenantDb(tb.tenantId);
  await put(a, SAMPLE.id, 3);
  await put(a, SAMPLE.id, 2, true);
  await put(a, SECOND.id, 2);
  await put(a, SECOND.id, 1, true);
  await put(a, EMPTIED.id, 2, true);
  // B holds records of the type with the same id as A's, and of a type of its own.
  await put(b, SAMPLE.id, 5);
  await put(b, B_ONLY.id, 4);
}, 60_000);

afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe(`countLiveByType (${testRecordLayout()} layout)`, () => {
  it('counts the live records per type; deleted rows are left out, a type with none is absent', async () => {
    const counts = await a.read((tx) => countLiveByType(tx));
    expect(byType(counts)).toEqual({ [SAMPLE.id]: 3, [SECOND.id]: 2 });
    expect(counts.map((c) => c.typeId)).toEqual([SAMPLE.id, SECOND.id].sort());
    expect(counts.every((c) => typeof c.count === 'number')).toBe(true);
  });

  it("never counts another tenant's rows, also of a type with the same id", async () => {
    // Control: B's rows are there, and B's own count holds them.
    expect(byType(await b.read((tx) => countLiveByType(tx)))).toEqual({
      [SAMPLE.id]: 5,
      [B_ONLY.id]: 4,
    });
    const counts = byType(await a.read((tx) => countLiveByType(tx)));
    expect(counts[SAMPLE.id]).toBe(3);
    expect(counts[B_ONLY.id]).toBeUndefined();
  });

  it('follows a new live record, and leaves a new deleted one out', async () => {
    await put(a, SECOND.id, 1);
    expect(byType(await a.read((tx) => countLiveByType(tx)))[SECOND.id]).toBe(3);
    await insertRawRecord(
      a,
      SECOND.id,
      {},
      {
        schema: SCHEMA,
        id: newId(),
        deletedAt: new Date().toISOString(),
      },
    );
    expect(byType(await a.read((tx) => countLiveByType(tx)))[SECOND.id]).toBe(3);
  });

  it('sends one statement on the table of the layout, and reads one part in the split layout', async () => {
    const sent: { text: string; params: readonly unknown[] }[] = [];
    let plan: unknown;
    // The shared record table is the subject: no type of this tenant has a table of its own.
    const { tenantId } = await createTestTenant({ placement: 'shared' });
    tenants.push(tenantId);
    const own = getTenantDb(tenantId);
    await put(own, SAMPLE.id, 1);
    await own.read(async (tx) => {
      const recording: TenantReadTx = {
        tenantId: tx.tenantId,
        storage: tx.storage,
        query: (text, params = []) => {
          sent.push({ text, params });
          return tx.query(text, params);
        },
      };
      await countLiveByType(recording);
      const [row] = await tx.query<{ 'QUERY PLAN': unknown }>(
        `explain (format json) ${sent[0]?.text}`,
        sent[0]?.params,
      );
      plan = row?.['QUERY PLAN'];
    });
    expect(sent).toHaveLength(1);
    const table = testRecordLayout() === 'split' ? 'tenant.records_v2' : 'tenant.records';
    expect(sent[0]?.text).toContain(`from ${table} r`);
    const relations = [...JSON.stringify(plan).matchAll(/"Relation Name":"([^"]+)"/g)].map(
      (m) => m[1],
    );
    if (testRecordLayout() === 'split') {
      expect(relations).toHaveLength(1);
      expect(relations[0]).toMatch(/^records_v2_p\d\d$/);
    } else {
      expect(relations).toEqual(['records']);
    }
  });

  it('throws outside a tenant transaction', async () => {
    await expect(
      countLiveByType({
        tenantId: a.tenantId,
        storage: { records: 'split', types: {} },
        query: async () => [],
      }),
    ).rejects.toThrow(/no tenant transaction/);
  });
});
