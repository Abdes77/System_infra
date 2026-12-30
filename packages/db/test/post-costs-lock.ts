// `platform.post_cost_limits` holds one ceiling per purpose and month for the whole test database, and
// test files run side by side: a file that sets a ceiling, or reserves under one, takes this lock
// first, so that no two of them ever spend from each other's.
import { holdLock } from '@erp/db/testing';

/** The key of the lock (`holdLock`). */
const POST_COSTS_LOCK_KEY = '5804000001';

/**
 * Waits for the lock and empties `platform.post_cost_limits`, now and at the release it answers
 * (`holdLock`: how to call both). After a process that died the next holder empties it.
 *
 * It never touches `platform.post_costs`: other files plant rows of their tenants there without the
 * lock, so a file deletes the rows of its own tenants only.
 */
export const withPostCosts = (): Promise<() => Promise<void>> =>
  holdLock(POST_COSTS_LOCK_KEY, (c) => c.query('delete from platform.post_cost_limits'));
