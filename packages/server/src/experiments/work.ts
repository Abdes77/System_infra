// What the ticks have to do for the tests of one tenant (design part 43, 7.6), found in one
// statement: a tenant with nothing to do costs the hourly job one query.
import type { TenantDb } from '@erp/db';

const DAY = 86_400_000;
/** The index rows of tests moved in the last so many days are written again. */
const RESEND_DAYS = 31;
/** The units of a test are deleted when it ended more than this many days ago. */
const OLD_UNITS_DAYS = 30;
/** The most units one slice deletes. */
const UNITS_SLICE = 5_000;
/** The most tests one slice looks at. */
export const TESTS_SLICE = 100;

/** The index row of a test that was not moved since then is not written again. */
export const resendSince = (now: Date): Date => new Date(now.getTime() - RESEND_DAYS * DAY);

/** The units of a test that ended before this moment are old, in either home. */
export const oldUnitsBefore = (now: Date): Date => new Date(now.getTime() - OLD_UNITS_DAYS * DAY);

/**
 * One slice of old units, in either home: `tests` are at most `TESTS_SLICE` ids of tests that have
 * such units, the oldest first; `remove` deletes at most `limit` units of one of them and answers
 * how many. `again`: there may be more. Test by test and not in one statement over all: how that
 * one runs depends on what the database believes of a table that grew by thousands of rows a moment
 * ago, and joined the wrong way a slice takes longer than a transaction may.
 */
export async function removeUnits(
  tests: readonly string[],
  remove: (testId: string, limit: number) => Promise<number>,
): Promise<{ deleted: number; again: boolean }> {
  let deleted = 0;
  for (const testId of tests) {
    if (deleted >= UNITS_SLICE) break;
    deleted += await remove(testId, UNITS_SLICE - deleted);
  }
  return { deleted, again: deleted >= UNITS_SLICE || tests.length >= TESTS_SLICE };
}

export interface TenantWork {
  /** The ids of the open tests, as the tenant's own rows say it now. */
  open: string[];
  /** Whether a test was moved in the days `resendSince` goes back. */
  moved: boolean;
  /** Whether a test that ended long enough ago still has units (`purgeTenantUnits`). */
  oldUnits: boolean;
}

export async function tenantWork(db: TenantDb, now: Date): Promise<TenantWork> {
  const [work] = await db.read((tx) =>
    tx.query<{ open: string[]; moved: boolean; oldUnits: boolean }>(
      `select
         array(select e.id::text from tenant.experiments e
                where e.tenant_id = $1::uuid and e.state in ('running', 'waits', 'watching')
                order by e.id) as open,
         exists (select 1 from tenant.experiments e
                  where e.tenant_id = $1::uuid and e.updated_at >= $2::timestamptz) as moved,
         exists (select 1 from tenant.experiments e
                  cross join lateral (
                    select 1 from tenant.experiment_units u
                     where u.tenant_id = $1::uuid and u.test_id = e.id
                     order by u.unit limit 1) one_unit
                  where e.tenant_id = $1::uuid and e.ended_at < $3::timestamptz) as "oldUnits"`,
      [db.tenantId, resendSince(now).toISOString(), oldUnitsBefore(now).toISOString()],
    ),
  );
  return work as TenantWork;
}
