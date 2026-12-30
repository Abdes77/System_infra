// The parallel workers of `totals` (step T02BS18, K3 in the split layout): a total's read
// transaction may use at least `TOTALS_PARALLEL_WORKERS` workers per gather, never fewer than the
// server allows on its own; the setting is local to that transaction, `list` keeps the server's,
// and the results are those of records.md §6.7.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, poolProbe, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecordStore, type RecordTypeDef } from '../src/index.ts';
import { TOTALS_PARALLEL_WORKERS } from '../src/store/totals.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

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

// ---------- the settings end with the transaction of the total (TK3.3, step T12DS03d) ----------

/** The backend process of a connection and the planner settings a total changes. */
const SESSION =
  `select pg_backend_pid() as pid, current_setting('jit') as jit, ` +
  `current_setting('enable_sort') as enable_sort, ` +
  `current_setting('${SETTING}') as workers, ` +
  `current_setting('parallel_tuple_cost') as tuple_cost`;
interface Session {
  pid: number;
  jit: string;
  enable_sort: string;
  workers: string;
  tuple_cost: string;
}

/** A db whose read transactions note the backend process and workers per gather they ran with. */
function notingBackend(db: TenantDb, pids: number[], workers: number[] = []): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read(async (tx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        pids.push(Number(row?.pid));
        const result = await fn(tx);
        const [s] = await tx.query<{ n: string }>(`select current_setting('${SETTING}') as n`);
        workers.push(Number(s?.n));
        return result;
      }),
  };
}

/**
 * The session of backend `pid` once its transaction has ended: probes one at a time on the pool of
 * the tenant database (no transaction, no tenant) until one runs on that very connection. The
 * pool hands a freed connection to the next statement, so this is the first or an early probe;
 * it fails when none runs there, which would make the check say nothing about that connection.
 */
async function sessionOn(databaseId: string, pid: number): Promise<Session> {
  for (let i = 0; i < 50; i++) {
    const [session] = await poolProbe<Session>(databaseId, SESSION);
    if (session?.pid === pid) return session;
  }
  throw new Error(`no probe of the pool ran on backend ${pid}`);
}

describe('the workers per gather of a total end with its transaction, on its connection', () => {
  let probeTenant: TestTenant;
  let probeDb: TenantDb;
  let server: Session;
  const date = type.fields.find((f) => f.key === 'date')?.id as string;

  beforeAll(async () => {
    // An indexed field cannot hold a stored date that is no date (as in `totals-k3-repair`).
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    // Only `data` of the shared record table can hold such a date; a date column refuses it.
    probeTenant = await createTestTenant({ placement: 'shared' });
    probeDb = getTenantDb(probeTenant.tenantId);
    await insertRawRecord(probeDb, type.id, { [choice]: 'todo', [date]: '2024-01-05' } as never);
    await insertRawRecord(probeDb, type.id, { [choice]: 'todo', [date]: 'soon' } as never);
    [server] = await poolProbe<Session>(probeTenant.databaseId, SESSION);
  });
  afterAll(async () => {
    await purgeTenant(probeTenant.tenantId);
    vi.unstubAllEnvs();
  });

  const storeOver = (db: TenantDb) =>
    createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });

  it("are the server's again on the same connection after a commit", async () => {
    expect(server.enable_sort).toBe('on');
    const pids: number[] = [];
    const workers: number[] = [];
    await storeOver(notingBackend(probeDb, pids, workers)).totals({
      typeId: type.id,
      groupBy: { field: choice },
      measures: [{ fn: 'count' }],
    });
    // The total ran with its own settings, so that "back" means something.
    expect(workers).toEqual([Math.max(Number(server.workers), TOTALS_PARALLEL_WORKERS)]);
    const after = await sessionOn(probeTenant.databaseId, pids[0] as number);
    expect(after).toEqual({ ...server, pid: pids[0] });
  });

  it("are the server's again on the same connection after the error 22007", async () => {
    const pids: number[] = [];
    await expect(
      storeOver(notingBackend(probeDb, pids)).totals({
        typeId: type.id,
        groupBy: { field: date, period: 'month' },
        measures: [{ fn: 'count' }],
      }),
    ).rejects.toMatchObject({ code: '22007' });
    expect(pids).toHaveLength(1);
    const after = await sessionOn(probeTenant.databaseId, pids[0] as number);
    expect(after).toEqual({ ...server, pid: pids[0] });
  });
});
