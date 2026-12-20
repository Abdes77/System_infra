// The parallel workers of `totals` (step T02BS18, K3 in the split layout): a total's read
// transaction may use at least `TOTALS_PARALLEL_WORKERS` workers per gather, never fewer than the
// server allows on its own; the setting is local to that transaction, `list` keeps the server's,
// and the results are those of records.md §6.7.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecordStore, type RecordTypeDef } from '../src/index.ts';
import { TOTALS_PARALLEL_WORKERS } from '../src/store/totals.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.totals-parallel' };
const SETTING = 'max_parallel_workers_per_gather';

const jsonType = (): RecordTypeDef => {
  const type = sampleSchema().types.find((t) => t.storage === 'json');
  if (!type) throw new Error('no json sample type');
  return type;
};

/** A db whose read transactions report the workers per gather their statements ran with. */
function recording(db: TenantDb, seen: number[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read(async (tx) => {
        const result = await fn(tx);
        const [s] = await tx.query<{ n: string }>(`select current_setting('${SETTING}') as n`);
        seen.push(Number(s?.n));
        return result;
      }),
  };
}

let tenant: TestTenant;
let db: TenantDb;
let serverWorkers: number;
const type = jsonType();
const choice = type.fields.find((f) => f.key === 'choice')?.id as string;

beforeAll(async () => {
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
  for (const value of ['todo', 'todo', 'done']) {
    await insertRawRecord(db, type.id, { [choice]: value } as never);
  }
  const [row] = await db.read((tx) =>
    tx.query<{ n: string }>(`select current_setting('${SETTING}') as n`),
  );
  serverWorkers = Number(row?.n);
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

describe('totals and parallel workers', () => {
  it('runs a total with at least TOTALS_PARALLEL_WORKERS workers, list with the server setting', async () => {
    expect(TOTALS_PARALLEL_WORKERS).toBe(3);
    const seen: number[] = [];
    const store = createRecordStore({
      db: recording(db, seen),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
    await store.list({ typeId: type.id, limit: 2 });
    const result = await store.totals({
      typeId: type.id,
      groupBy: { field: choice },
      measures: [{ fn: 'count' }],
    });
    expect(seen).toEqual([serverWorkers, Math.max(serverWorkers, TOTALS_PARALLEL_WORKERS)]);
    // The same totals as without the setting.
    const counts = Object.fromEntries(result.groups.map((g) => [g.key, g.values[0]]));
    expect(counts).toEqual({ todo: 2, done: 1 });
  });

  it("keeps the setting local to the total's read transaction", async () => {
    const store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
    await store.totals({ typeId: type.id, measures: [{ fn: 'count' }] });
    const [after] = await db.read((tx) =>
      tx.query<{ n: string }>(`select current_setting('${SETTING}') as n`),
    );
    expect(Number(after?.n)).toBe(serverWorkers);
  });
});
