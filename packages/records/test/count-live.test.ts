// T02BS11: `countLiveByType(tx)` (docs/design/part-02.md 2.17): the live records of each `json`
// type of the running tenant, in the record table of its layout, named through the seam. Deleted
// rows are left out, a type with no live row is absent, and another tenant's rows (also of a type
// with the same id) are never counted. In the split layout the statement reads the tenant's one
// part. The suite runs in the layout of the run (`RECORDS_TEST_LAYOUT=legacy` for the old one).
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, testRecordLayout } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  countLiveByType,
  countLiveUpTo,
  createRecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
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
    await a.read(async (tx) => {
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

  it('countLiveUpTo counts the types it is given, deleted rows left out, and stops at the bound', async () => {
    const live = (types: RecordTypeDef[], atMost: number, db = a) =>
      db.read((tx) => countLiveUpTo(tx, { types }, atMost));
    const counts = byType(await a.read((tx) => countLiveByType(tx)));
    const own = [SAMPLE, SECOND].map((type) => counts[type.id] ?? 0);
    const all = own.reduce((sum, n) => sum + n, 0);
    expect(all).toBeGreaterThanOrEqual(5);
    expect(await live([SAMPLE, SECOND, EMPTIED], 100)).toBe(all);
    expect(await live([SAMPLE], 100)).toBe(own[0]);
    expect(await live([EMPTIED], 100)).toBe(0);
    expect(await live([], 100)).toBe(0);
    expect(await live([SAMPLE, B_ONLY], 100, b)).toBe(9);
    for (const atMost of [0, 1, 4, 5]) expect(await live(SCHEMA.types, atMost)).toBe(atMost);
    for (const bad of [-1, 0.5, Number.NaN]) {
      await expect(live(SCHEMA.types, bad)).rejects.toThrow(RangeError);
    }
  });

  it('countLiveUpTo is the number the measure counts, typed tables included', async () => {
    const schema = { types: [...sampleSchema().types, SECOND, EMPTIED] };
    const typed = schema.types.filter((type) => type.storage === 'table');
    expect(typed.length).toBeGreaterThan(0);
    const store = createRecordStore({
      db: a,
      schema,
      policy: systemPolicy(),
      actor: { userId: null, staffId: null, requestId: 'count-live-test' },
    });
    const measured = async () => {
      let total = 0;
      for (const type of schema.types) {
        const { groups } = await store.totals({
          typeId: type.id,
          measures: [{ fn: 'count' }],
          exactCount: true,
        });
        total += Number(groups[0]?.values[0] ?? 0);
      }
      return total;
    };
    const before = await measured();
    await insertRawRecord(a, typed[0]?.id as string, {});
    expect(await measured()).toBe(before + 1);
    expect(await a.read((tx) => countLiveUpTo(tx, schema, 1_000))).toBe(before + 1);
    expect(await a.read((tx) => countLiveUpTo(tx, schema, before))).toBe(before);
  });

  it('countLiveUpTo is one statement whose plan reads the index of live records', async () => {
    const sent: { text: string; params: unknown[] }[] = [];
    const watched = {
      tenantId: a.tenantId,
      read: (fn: (tx: TenantReadTx) => Promise<unknown>) =>
        a.read((tx) =>
          fn({
            ...tx,
            tenantId: tx.tenantId,
            query: async (text: string, params: unknown[] = []) => {
              sent.push({ text, params });
              return tx.query(text, params);
            },
          } as TenantReadTx),
        ),
    } as unknown as TenantDb;
    expect(await watched.read((tx) => countLiveUpTo(tx, SCHEMA, 4))).toBe(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.params.slice(0, 2)).toEqual([a.tenantId, 4]);
    const plan = await a.read(async (tx) => {
      await tx.query('set local enable_seqscan = off');
      return tx.query(`explain (format json) ${sent[0]?.text}`, sent[0]?.params);
    });
    const text = JSON.stringify(plan);
    expect(text).not.toContain('Seq Scan');
    // With a handful of rows the type may be a filter on the index instead of a part of its condition.
    expect(text).toMatch(/"Index Name":"records\w*"/);
    expect(text).toMatch(/"Index Cond":"\(+tenant_id = /);
  });

  it('throws outside a tenant transaction', async () => {
    await expect(
      countLiveByType({
        tenantId: a.tenantId,
        storage: { records: 'split' },
        query: async () => [],
      }),
    ).rejects.toThrow(/no tenant transaction/);
  });
});
