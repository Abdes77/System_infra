// The step `closing` (design part 43, 7.6): the open tests of a tenant without the feature
// `experiments.core`, or one that is closed, are ended. The index on the platform side only says
// where to look; which tests are open the tenant's own rows say.
import { type Actor, authDb, getTenantDb, type TenantDb, TenantNotFoundError } from '@erp/db';
import {
  ExperimentError,
  readTenantTest,
  resendIndexRows,
  stopTenantTest,
  tellBlocked,
  tenantWork,
  UNDO_BLOCKED,
} from '@erp/server/experiments';
import type { PlatformTickStep } from './tick.ts';
import { answerOf, reportFailure, walkTenants } from './walk.ts';

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'experiments.closing' };
const PAGE = 500;

/** Of a tenant that is gone nothing is left but index rows a late write may have made. */
export async function forgetTenant(tenantId: string): Promise<void> {
  await authDb('admin').query(
    `delete from platform.experiment_index i
      where i.tenant_id = $1::uuid
        and not exists (select 1 from platform.tenants t where t.id = $1::uuid)`,
    [tenantId],
  );
}

/**
 * Ends one open test; a winner that is still watched is taken back in the same change. It acts as the
 * watch: an undo that something else in use blocks is then left to staff, and not counted as made. No
 * `rev` is named, because every open test ends, whatever moved it. False: another call ended it first,
 * or this process does not know how its kind takes a winner back. That test stays open, so that its
 * winner does not stay in use unseen, and the next pass tries again; until then the guard counts
 * nobody, because the feature is off, and a page gives the version before.
 */
async function closeTest(tenantId: string, testId: string, now: Date): Promise<boolean> {
  try {
    const why = { outcome: 'stopped', code: 'feature_off' } as const;
    const opts = { now, by: 'watch' } as const;
    await stopTenantTest(getTenantDb(tenantId, 'admin'), SYSTEM, testId, why, opts);
    return true;
  } catch (error) {
    if (!(error instanceof ExperimentError)) throw error;
    if (error.code === 'wrong_state') return false;
    if (error.code !== 'no_apply') throw error;
    reportFailure(error, 'closing', ` for the test ${testId} of the tenant ${tenantId}`);
    return false;
  }
}

/**
 * Tells staff when the winner of a test that was closed could not be taken back: the tenant's own job, which tells
 * them else, does not run any more.
 */
async function tellIfBlocked(db: TenantDb, testId: string): Promise<void> {
  const test = await readTenantTest(db, testId);
  if (test?.outcomeCode !== UNDO_BLOCKED.code || test.endedAt === null) return;
  await tellBlocked(db.tenantId, test, test.endedAt.slice(0, 10));
}

/** `closeTenantTests`, which also answers whether the tenant has old units. */
export async function closeAndLook(
  tenantId: string,
  now: Date,
): Promise<{ closed: number; oldUnits: boolean }> {
  const db = getTenantDb(tenantId, 'admin');
  let closed = 0;
  const failures: unknown[] = [];
  try {
    const { open, oldUnits } = await answerOf(tenantWork(db, now));
    for (const testId of open) {
      try {
        if (!(await closeTest(tenantId, testId, now))) continue;
        closed += 1;
        await tellIfBlocked(db, testId);
      } catch (error) {
        // One test that cannot be ended does not keep the others open.
        failures.push(error);
      }
    }
    let after: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof resendIndexRows>> = await resendIndexRows(db, {
        since: new Date(0),
        limit: PAGE,
        ...(after === null ? {} : { after }),
      });
      after = page.next;
    } while (after !== null);
    if (failures.length > 0) throw failures[0];
    return { closed, oldUnits };
  } catch (error) {
    if (!(error instanceof TenantNotFoundError)) throw error;
    await forgetTenant(tenantId);
    return { closed, oldUnits: false };
  }
}

/**
 * Ends every open test of the tenant as `stopped`, code `feature_off`, then writes all its index
 * rows again. The caller knows that the tenant lost the feature or is closed or gone. Called again,
 * also after a kill half-way, it ends only what is still open.
 */
export async function closeTenantTests(tenantId: string, now: Date): Promise<{ closed: number }> {
  const { closed } = await closeAndLook(tenantId, now);
  return { closed };
}

/** Units: the tests that were ended. */
export const closingStep: PlatformTickStep = {
  name: 'closing',
  run: (ctx) =>
    walkTenants(ctx, {
      name: 'closing',
      everySeconds: 300,
      openOnly: true,
      visit: async (tenantId) => ({ units: (await closeTenantTests(tenantId, ctx.now)).closed }),
    }),
};
