// The row an export that staff asked for leaves in the tenant's own log (T12HS09b; autobuild/SPEC.md Q12.119): whoever
// takes its first slice, here the lifecycle tick and no pass, writes `staff_access.export` before anything of
// the tenant is read, once for the operation however often the slice repeats; while it cannot be written
// nothing is read. The database is in state B, so the row is written by the reach.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createExportRunner, liveSource } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { startStaffTaskLoop } from '../../src/staff-tasks/index.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { createStaffUser } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { inTenant, newTenant, operationRow, quietly, stubStores } from './delete-support.ts';

useOwnDatabase('B');

let staffId = '';
/** What the source of the export was asked for, and how many log rows stood there then. */
const seen: string[] = [];
beforeAll(async () => {
  stubStores();
  staffId = (await createStaffUser('owner')).staffId;
});
afterEach(() => {
  setStaffTenantAccessForTests(null);
  seen.length = 0;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const logOf = (tenantId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select actor_staff_id::text as staff, request_id as request, object_id as object, detail
         from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'staff_access.export' order by at, id`,
      [tenantId],
    ),
  );
/** The live source, noting what is asked of it and the rows of the log that stand there then. */
const source: typeof liveSource = {
  ...liveSource,
  open: async (operation, ctx, state) => {
    seen.push(`open ${(await logOf(operation.tenantId)).length}`);
    return liveSource.open(operation, ctx, state);
  },
  tenantDb: (...args) => {
    seen.push('read');
    return liveSource.tenantDb(...args);
  },
};
const runner = createExportRunner({ source });
/** One tick over this tenant, `later` milliseconds from now. */
const tick = (tenantId: string, later = 0, use = runner) =>
  quietly(() =>
    runLifecycleTick({
      budgetMs: 60_000,
      now: new Date(Date.now() + later),
      seams: {
        cursorPrefix: newId(),
        tenantIds: [tenantId],
        runners: { export: use },
        hourly: {},
        perTick: [],
      },
    }),
  );
const asked = async (requestedBy: string | null = staffId) => {
  const { tenantId } = await newTenant('exlog', 'active');
  return { tenantId, id: (await createOperation(tenantId, 'export', { requestedBy })).id };
};
const MINUTE = 61_000;

describe('the log row of an export', () => {
  it('stands there before the lifecycle tick reads anything, by the staff member who asked', async () => {
    const { tenantId, id } = await asked();
    expect((await tick(tenantId)).operation).toEqual({ kind: 'export', outcome: 'done' });
    expect(seen.slice(0, 2)).toEqual(['open 1', 'read']);
    const rows = await logOf(tenantId);
    expect(rows).toEqual([
      {
        staff: staffId,
        request: id,
        object: tenantId,
        detail: { procedure: 'tenants.export', staffName: expect.any(String) },
      },
    ]);
  });

  it('cannot be written: nothing is read, and the slice is tried again by the rules of the operation', async () => {
    const { tenantId, id } = await asked();
    setStaffTenantAccessForTests({ write: () => Promise.reject(new Error('no row')) });
    expect((await tick(tenantId)).operation).toEqual({ kind: 'export', outcome: 'retry' });
    // Its lease keeps it until the next try.
    expect((await tick(tenantId)).operation).toBeNull();
    expect((await tick(tenantId, MINUTE)).operation?.outcome).toBe('retry');
    expect([seen, await logOf(tenantId)]).toEqual([[], []]);
    expect(await operationRow(id)).toMatchObject({ state: 'running', error_code: 'Error' });
    setStaffTenantAccessForTests(null);
    expect((await tick(tenantId, 2 * MINUTE)).operation?.outcome).toBe('done');
    expect(seen.slice(0, 2)).toEqual(['open 1', 'read']);
    expect(await logOf(tenantId)).toHaveLength(1);
  });

  it('is there once when the process died right after it, and when two hosts write it at once', async () => {
    const { tenantId, id } = await asked();
    const dies = createExportRunner({
      source: { ...source, open: () => Promise.reject(new Error('died')) },
    });
    expect((await tick(tenantId, 0, dies)).operation?.outcome).toBe('retry');
    // The platform knows nothing of the row.
    expect((await operationRow(id))?.cursor).toEqual({});
    expect(await logOf(tenantId)).toHaveLength(1);
    expect((await tick(tenantId, MINUTE)).operation?.outcome).toBe('done');
    expect(await logOf(tenantId)).toHaveLength(1);

    const two = await asked();
    const operation = {
      ...(await createOperation((await newTenant('exlog', 'active')).tenantId, 'export', {
        requestedBy: staffId,
      })),
      cursor: {},
      attempts: 1,
      leaseUntil: '',
      checkpointAt: null,
    };
    const slice = {
      now: new Date(),
      deadline: new Date(Date.now() + 60_000),
      left: () => 60_000,
      databaseNow: async () => new Date(),
      checkpoint: async () => {},
      checkpointOn: async () => () => {},
    };
    const both = await Promise.allSettled([dies.run(operation, slice), dies.run(operation, slice)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(await logOf(operation.tenantId)).toHaveLength(1);
    expect(await logOf(two.tenantId)).toEqual([]);
  });

  it('a second export has its own, and one that nobody asked for has none', async () => {
    const first = await asked();
    expect((await tick(first.tenantId)).operation?.outcome).toBe('done');
    const again = await createOperation(first.tenantId, 'export', { requestedBy: staffId });
    expect((await tick(first.tenantId)).operation?.outcome).toBe('done');
    expect((await logOf(first.tenantId)).map((row) => row.request)).toEqual([first.id, again.id]);

    const nobody = await asked(null);
    expect((await tick(nobody.tenantId)).operation?.outcome).toBe('done');
    expect(await logOf(nobody.tenantId)).toEqual([]);
  });

  it('a deletion claimed while the row was written: nothing is read', async () => {
    const { tenantId, id } = await asked();
    setStaffTenantAccessForTests({
      write: async () => {
        await inTenant(tenantId, (q) =>
          q(
            `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
             values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')
             on conflict do nothing`,
            [newId(), tenantId],
          ),
        );
      },
    });
    expect((await tick(tenantId)).operation?.outcome).toBe('failed');
    expect(await operationRow(id)).toMatchObject({ error_code: 'deletion_running' });
    expect(seen).toEqual([]);
  });

  it('with the scheduled ticks off an export that staff asked for still ends, by the loop of the worker', async () => {
    vi.stubEnv('LIFECYCLE_TICKS', 'off');
    vi.stubEnv('FLEET_TICKS', 'off');
    const { tenantId, id } = await asked();
    const nobody = await asked(null);
    const loop = startStaffTaskLoop({ everyMs: 50 });
    try {
      await vi.waitFor(async () => expect((await operationRow(id))?.state).toBe('done'), 20_000);
    } finally {
      await loop.stop();
    }
    expect(await logOf(tenantId)).toHaveLength(1);
    // What nobody asked for is the scheduled tick's.
    expect((await operationRow(nobody.id))?.state).toBe('queued');
    // The wait above may take its 20 s on a loaded machine; the case ended after 5.
  }, 30_000);
});
