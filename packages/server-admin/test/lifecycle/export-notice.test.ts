// What the end of a staff export leaves in the tenant (T12HS13; autobuild/SPEC.md Q12.96): one row
// `tenant.exported` in its own log and one event of that name, written once the file is whole and before the
// operation is done, once however often the last slice repeats, and nothing of the file in either. An export
// that failed, was cancelled or that no staff member asked for writes none. The database is in state B, so the
// row is written by the reach. The mail: packages/server/test/staff-access/export-email.test.ts.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createExportRunner, exportKeyOf, liveSource } from '../../src/lifecycle/export.ts';
import {
  cancelOperation,
  createOperation,
  type LifecycleRunner,
} from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { createStaffUser } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { inTenant, newTenant, operationRow, quietly, stubStores } from './delete-support.ts';

useOwnDatabase('B');

let staffId = '';
beforeAll(async () => {
  stubStores();
  staffId = (await createStaffUser('owner')).staffId;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const MINUTE = 61_000;
const plain = createExportRunner();
/** One tick over this tenant, `later` milliseconds from now; how the export's slice ended. */
const tick = async (tenantId: string, runner: LifecycleRunner = plain, later = 0) => {
  const { operation } = await quietly(() =>
    runLifecycleTick({
      budgetMs: 60_000,
      now: new Date(Date.now() + later),
      seams: {
        cursorPrefix: newId(),
        tenantIds: [tenantId],
        runners: { export: runner },
        hourly: {},
        perTick: [],
      },
    }),
  );
  return operation?.outcome;
};
const asked = async (
  requestedBy: string | null = staffId,
  state: 'active' | 'closed' = 'active',
) => {
  const { tenantId, subdomain } = await newTenant('exnote', state);
  const operation = await createOperation(tenantId, 'export', { requestedBy });
  return { tenantId, subdomain, operation, id: operation.id };
};
const rowsOf = (tenantId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select actor_staff_id::text as staff, actor_user_id as member, object_kind as kind,
              object_id as object, detail
         from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'tenant.exported' order by at, id`,
      [tenantId],
    ),
  );
const eventsOf = async (tenantId: string) =>
  (
    await inTenant(tenantId, (q) =>
      q(
        `select payload from ${OUTBOX_SOURCE} o
          where tenant_id = $1::uuid and topic = 'tenant.exported'`,
        [tenantId],
      ),
    )
  ).map((row) => row.payload);
/** How many rows and events the tenant has. */
const told = async (tenantId: string) => [
  (await rowsOf(tenantId)).length,
  (await eventsOf(tenantId)).length,
];
const fileOf = (x: Awaited<ReturnType<typeof asked>>) => opsStore()?.stat(exportKeyOf(x.operation));

describe('the tenant is told of a staff export', () => {
  it('by one row and one event, by the staff member who asked, with nothing of the file', async () => {
    const mine = await asked();
    const other = await asked();
    expect(await tick(mine.tenantId)).toBe('done');
    expect(await rowsOf(mine.tenantId)).toEqual([
      {
        staff: staffId,
        member: null,
        kind: 'tenant',
        object: mine.tenantId,
        detail: { operationId: mine.id },
      },
    ]);
    const exportedAt = (await operationRow(mine.id))?.cursor.exportedAt;
    expect(exportedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await eventsOf(mine.tenantId)).toEqual([{ operationId: mine.id, exportedAt }]);
    expect(await told(other.tenantId)).toEqual([0, 0]);
  });

  it('once the file is whole, and not before the operation is asked a last time', async () => {
    const x = await asked();
    const seen: unknown[] = [];
    const runner = createExportRunner({
      source: {
        ...liveSource,
        // The last thing before the row.
        close: async (...args) => {
          seen.push(Boolean(await fileOf(x)), await told(x.tenantId));
          return liveSource.close(...args);
        },
      },
    });
    expect(await tick(x.tenantId, runner)).toBe('done');
    expect(seen.slice(0, 2)).toEqual([true, [0, 0]]);
    expect(await told(x.tenantId)).toEqual([1, 1]);
  });

  it('once when the last slice was killed after the file and before the row', async () => {
    const x = await asked();
    const dies = createExportRunner({
      source: { ...liveSource, close: () => Promise.reject(new Error('died')) },
    });
    expect(await tick(x.tenantId, dies)).toBe('retry');
    expect(await fileOf(x)).toBeTruthy();
    expect(await told(x.tenantId)).toEqual([0, 0]);
    expect(await tick(x.tenantId, plain, MINUTE)).toBe('done');
    expect(await told(x.tenantId)).toEqual([1, 1]);
  });

  it('once when it was killed after the row and before the end', async () => {
    const x = await asked();
    const dies: LifecycleRunner = {
      ...plain,
      run: async (operation, ctx) => {
        expect(await plain.run(operation, ctx)).toHaveProperty('done');
        throw new Error('died');
      },
    };
    expect(await tick(x.tenantId, dies)).toBe('retry');
    expect((await operationRow(x.id))?.state).toBe('running');
    expect(await told(x.tenantId)).toEqual([1, 1]);
    expect(await tick(x.tenantId, plain, MINUTE)).toBe('done');
    expect(await told(x.tenantId)).toEqual([1, 1]);
  });

  it('once when two hosts end it at once', async () => {
    const x = await asked();
    const dies = createExportRunner({
      source: { ...liveSource, close: () => Promise.reject(new Error('died')) },
    });
    expect(await tick(x.tenantId, dies)).toBe('retry');
    const cursor = (await operationRow(x.id))?.cursor;
    expect(cursor?.phase).toBe('finish');
    const operation = {
      ...x.operation,
      cursor: cursor as Record<string, unknown>,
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
    // Nobody writes a row until both wait, so that both have looked when nothing keeps them apart.
    const both = await inTenant(x.tenantId, async (q) => {
      await q('lock table tenant.audit_log, tenant.audit_log_v2 in share mode');
      const ends = [1, 2].map(() => plain.run(operation, slice));
      await vi.waitFor(
        async () => {
          const [waiting] = await q(
            `select count(distinct pid)::int as n from pg_locks
              where not granted
                and database = (select oid from pg_database where datname = current_database())`,
          );
          expect(waiting?.n).toBe(2);
        },
        { timeout: 10_000, interval: 50 },
      );
      return { ends };
    });
    for (const answer of await Promise.all(both.ends)) expect(answer).toHaveProperty('done');
    expect(await told(x.tenantId)).toEqual([1, 1]);
  });

  it('also a closed one, whose log has the row; its email waits (export-email.test.ts)', async () => {
    const x = await asked(staffId, 'closed');
    expect(await tick(x.tenantId)).toBe('done');
    expect(await told(x.tenantId)).toEqual([1, 1]);
  });

  it('a second export of the tenant has its own', async () => {
    const x = await asked();
    expect(await tick(x.tenantId)).toBe('done');
    const again = await createOperation(x.tenantId, 'export', { requestedBy: staffId });
    expect(await tick(x.tenantId)).toBe('done');
    expect((await rowsOf(x.tenantId)).map((row) => row.detail)).toEqual([
      { operationId: x.id },
      { operationId: again.id },
    ]);
  });

  it('not of one that failed, was cancelled at the last moment, or that nobody asked for', async () => {
    const failed = await asked();
    expect(await tick(failed.tenantId, createExportRunner({ store: () => null }))).toBe('failed');
    expect(await told(failed.tenantId)).toEqual([0, 0]);

    // The file was whole, and the end failed until the attempts were used.
    const late = await asked();
    const never = createExportRunner({
      source: { ...liveSource, close: () => Promise.reject(new Error('died')) },
    });
    let outcome: string | undefined;
    for (let n = 0; n < 9 && outcome !== 'failed'; n += 1) {
      outcome = await tick(late.tenantId, never, n * MINUTE);
      if (n === 0) expect(await fileOf(late)).toBeTruthy();
    }
    expect(outcome).toBe('failed');
    expect(await told(late.tenantId)).toEqual([0, 0]);

    const cancelled = await asked();
    const runner = createExportRunner({
      source: {
        ...liveSource,
        close: async (...args) => {
          // Of the two closings the first: the file is there, and staff cancel now.
          if ((await operationRow(cancelled.id))?.state === 'running') {
            expect(await fileOf(cancelled)).toBeTruthy();
            await cancelOperation(cancelled.id, 'staff');
          }
          return liveSource.close(...args);
        },
      },
    });
    expect(await tick(cancelled.tenantId, runner)).toBe('cancelled');
    expect(await fileOf(cancelled)).toBeFalsy();
    expect(await told(cancelled.tenantId)).toEqual([0, 0]);

    const nobody = await asked(null);
    expect(await tick(nobody.tenantId)).toBe('done');
    expect(await told(nobody.tenantId)).toEqual([0, 0]);
  });
});
