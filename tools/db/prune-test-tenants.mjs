// Closes the active tenants that earlier test runs left in the test platform database, so the
// tests that walk every active tenant (sweep_tenants) stay fast. Tenants are closed, not deleted.
import { psql } from './lib.mjs';

export const STALE_AFTER_MINUTES = 5;

/** The platform database of the test target: `erp_test`, or `erp_test_platform` under `split`. */
export function testPlatformDatabase() {
  return process.env.ERP_TEST_ENV === 'split' ? 'erp_test_platform' : 'erp_test';
}

/** Closes active tenants created more than `olderThanMinutes` ago; returns how many. */
export function pruneTestTenants(database, olderThanMinutes = STALE_AFTER_MINUTES) {
  if (!Number.isInteger(olderThanMinutes) || olderThanMinutes < 1) {
    throw new Error(`olderThanMinutes must be a positive whole number, got ${olderThanMinutes}`);
  }
  const out = psql(
    `with closed as (
       update platform.tenants
          set status = 'closed', closed_at = now()
        where status = 'active'
          and created_at < now() - make_interval(mins => ${olderThanMinutes})
        returning 1)
     select count(*) from closed`,
    { db: database },
  );
  return Number(out.split('\n').pop());
}
