// deleteClosedTestTenants loads the code that deletes a tenant (most of the server, seconds) only
// when it holds the lock and has a tenant to delete: every start of Vitest calls it, and most
// starts have nothing to delete.
import { describe, expect, it, vi } from 'vitest';
import { withConn } from '../../packages/db/src/testing.ts';
import { TEST_LOCKS } from './lib.mjs';
import { deleteClosedTestTenants } from './prune-test-tenants.mjs';

const HUNDRED_YEARS = 100 * 365 * 24 * 60;

describe('deleteClosedTestTenants: when the code of the delete is loaded', () => {
  it('not while another connection holds the delete lock', async () => {
    const loadDelete = vi.fn();
    const key = [TEST_LOCKS.namespace, TEST_LOCKS.delete];
    await withConn('migrator', 'platform', async (other) => {
      // Not got: a delete already running holds it, which serves as well (it may end just now; the
      // cutoff then keeps every tenant). The end of this connection releases the lock.
      const [lock] = await other.query('select pg_try_advisory_lock($1, $2) as got', key);
      const result = await deleteClosedTestTenants({
        closedMinutes: HUNDRED_YEARS,
        wait: false,
        loadDelete,
      });
      expect(result).toMatchObject({ deleted: 0, failed: 0 });
      if (lock?.got) expect(result.busy).toBe(true);
    });
    expect(loadDelete).not.toHaveBeenCalled();
  });

  it('not when no tenant is past the cutoffs', async () => {
    const loadDelete = vi.fn();
    const result = await deleteClosedTestTenants({
      closedMinutes: HUNDRED_YEARS,
      createdMinutes: HUNDRED_YEARS,
      wait: false,
      loadDelete,
    });
    expect(result).toMatchObject({ deleted: 0, failed: 0, left: 0 });
    expect(loadDelete).not.toHaveBeenCalled();
  });
});
