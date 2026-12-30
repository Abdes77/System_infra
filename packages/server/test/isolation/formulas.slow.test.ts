// K1, formulas, case 7 at volume (docs/design/part-07.md 5, T07D case 7; step T07DS15): a rollup
// over 100,000 records ends with its limit code within its deadline. The records of the source
// type are inserted with one SQL statement as the system (the migrator), with their live count,
// so the store's guard on large types applies (records.md §6.13): a rollup's `totals` runs with
// the guard's time limit, and a statement stopped by it is `QueryLimitError` `QUERY_TOO_SLOW`,
// never a wait; a `MIN` rollup reads records by a list, which the guard refuses before it runs
// (`FILTER_NOT_INDEXED`: the reference is not indexed). With the time limit lowered to one
// millisecond the rollup ends with `QUERY_TOO_SLOW` at once; with the real limits the `MIN` rollup
// ends with `FILTER_NOT_INDEXED`, and `COUNT` and `SUM` within the time limit (2 s) with the
// exact values or `QUERY_TOO_SLOW`.
// The other tenant's rows are never read: its parent counts nothing. A slow test: collected only
// with `ERP_SLOW_TESTS=1` (vitest.config.ts).
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import {
  type ComputedValues,
  createRecordStore,
  GUARD_TIME_LIMIT_MS,
  QueryLimitError,
  type RecordStore,
  type RecordTypeDef,
  resetGuardLimits,
  type SchemaView,
  setGuardLimits,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const RECORDS = 100_000;
/** What a call may take beyond the guard's time limit: the round trips of one read. */
const MARGIN_MS = 3_000;

const P: RecordTypeDef = { id: newId(), key: 'k7_parent', storage: 'json', fields: [] };
const parentRef = newId();
const amount = newId();
const C: RecordTypeDef = {
  id: newId(),
  key: 'k7_child',
  storage: 'json',
  fields: [
    { id: parentRef, key: 'parent', type: 'reference', targetTypeId: P.id },
    { id: amount, key: 'amount', type: 'number' },
  ],
};
const F = { count: newId(), sum: newId(), least: newId() };
P.fields = [
  { id: newId(), key: 'title', type: 'text' },
  { id: F.count, key: 'kids', type: 'number', computed: { formula: 'COUNT(k7_child)' } },
  { id: F.sum, key: 'total', type: 'number', computed: { formula: 'SUM(k7_child.amount)' } },
  { id: F.least, key: 'least', type: 'number', computed: { formula: 'MIN(k7_child.amount)' } },
];
const schema: SchemaView = { types: [P, C] };
const actor = { userId: null, staffId: null, requestId: 'k1-formulas-slow' };

let a: TestTenant;
let b: TestTenant;
const parentOf: Record<string, string> = {};

const storeOf = (db: TenantDb): RecordStore =>
  createRecordStore({ db, schema, policy: systemPolicy(), actor });

/** Inserts `count` children of `parent` in one statement as the migrator, with their count. */
async function insertChildren(t: TestTenant, parent: string, count: number): Promise<void> {
  const ids = Array.from({ length: count }, () => newId());
  const { records } = await recordTablesOf(getTenantDb(t.tenantId), C.id);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      `insert into ${records} (tenant_id, id, type_id, data)
       select $1::uuid, r.id, $2::uuid,
              jsonb_build_object($3::text, $4::text, $5::text, r.n % 1000)
         from unnest($6::uuid[]) with ordinality as r(id, n)`,
      [t.tenantId, C.id, parentRef, parent, amount, ids],
    );
    await c.query(
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [t.tenantId, C.id, count],
    );
    await c.query('commit');
  });
}

/** The answer of `computed`, or the code of the limit it ended with, and how long it took. */
async function timed(
  t: TestTenant,
  fieldIds?: string[],
): Promise<{ ms: number; out: ComputedValues | string }> {
  const started = performance.now();
  let out: ComputedValues | string;
  try {
    const store = storeOf(getTenantDb(t.tenantId));
    out = await store.computed(P.id, [parentOf[t.tenantId] as string], fieldIds);
  } catch (e) {
    if (!(e instanceof QueryLimitError)) throw e;
    out = e.code;
  }
  return { ms: performance.now() - started, out };
}

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  for (const t of [a, b]) {
    const parent = await storeOf(getTenantDb(t.tenantId)).create(P.id, {
      values: { [(P.fields[0] as { id: string }).id]: 'parent' },
    });
    parentOf[t.tenantId] = parent.id;
  }
  await insertChildren(a, parentOf[a.tenantId] as string, RECORDS);
}, 300_000);

afterAll(async () => {
  resetGuardLimits();
  for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
});

describe('a rollup over 100,000 records', () => {
  it('T07D attack 7: a rollup over 100,000 records ends with its limit code within the deadline', async () => {
    // The guard's time limit lowered to one millisecond: the rollup's statement is stopped.
    setGuardLimits({ timeLimitMs: 1 });
    try {
      const stopped = await timed(a);
      expect(stopped.out).toBe('QUERY_TOO_SLOW');
      expect(stopped.ms).toBeLessThan(MARGIN_MS);
    } finally {
      resetGuardLimits();
    }

    // The real limits: the `MIN` rollup reads records by a list, which the guard refuses before
    // it runs on a type this large without an index on the reference.
    const refused = await timed(a);
    expect(refused.out).toBe('FILTER_NOT_INDEXED');
    expect(refused.ms).toBeLessThan(MARGIN_MS);
    // `COUNT` and `SUM` are one `totals`: within the time limit, the exact values (or the code of
    // the time limit, never a longer wait).
    const real = await timed(a, [F.count, F.sum]);
    expect(real.ms).toBeLessThan(GUARD_TIME_LIMIT_MS + MARGIN_MS);
    if (real.out !== 'QUERY_TOO_SLOW') {
      let sum = 0;
      for (let n = 1; n <= RECORDS; n++) sum += n % 1000;
      expect(real.out).toEqual({
        [parentOf[a.tenantId] as string]: {
          [F.count]: { value: RECORDS, partial: false },
          [F.sum]: { value: sum, partial: false },
        },
      });
    }

    // Control: the other tenant's parent, over the same type ids, counts nothing of A's.
    expect((await timed(b)).out).toEqual({
      [parentOf[b.tenantId] as string]: {
        [F.count]: { value: 0, partial: false },
        [F.sum]: { value: 0, partial: false },
        [F.least]: { value: null, partial: false },
      },
    });
  }, 120_000);
});
