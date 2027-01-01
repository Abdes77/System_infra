// `tenantRowsLeft` (chain F, repairs 21), the proof at the end of a deletion: it gives up on a writer
// that holds the tenant's records lock too long, and a foreign key that refuses the look means that
// rows are left, never that none are. No key of today can refuse it (each deletes with its parent),
// so that one answer is a stand-in for the server's.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { closeTenantToChanges, ROWS_LEFT_WAIT_MS, tenantRowsLeft } from '../../src/purge.ts';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const answer = vi.hoisted(() => ({ failure: null as Error | null }));
vi.mock('../../src/tenant-db.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/tenant-db.ts')>();
  return {
    ...real,
    // The look is one transaction, on the pool of the database's reach.
    reachTransaction: async (...args: Parameters<typeof real.reachTransaction>) => {
      if (answer.failure) throw answer.failure;
      return real.reachTransaction(...args);
    },
  };
});

afterEach(() => {
  answer.failure = null;
});

describe('tenantRowsLeft', () => {
  it('waits for a write under way, but not for ever', async () => {
    const { tenantId } = await createTestTenant();
    await closeTenantToChanges(tenantId);
    try {
      await withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(
          `select pg_advisory_xact_lock_shared(
             hashtextextended('erp.records:' || ($1::uuid)::text, 0))`,
          [tenantId],
        );
        const began = performance.now();
        await expect(tenantRowsLeft(tenantId, ['records'])).rejects.toMatchObject({
          code: '55P03',
        });
        expect(performance.now() - began).toBeGreaterThan(ROWS_LEFT_WAIT_MS - 100);
        await c.query('commit');
      });
      expect(await tenantRowsLeft(tenantId, ['records'])).toEqual([]);
    } finally {
      await purgeTenant(tenantId);
    }
  }, 20_000);

  it('names the table that still names a row, when a foreign key refuses the look', async () => {
    const { tenantId } = await createTestTenant();
    try {
      const refused = { code: '23503', table_name: 'portal_codes' };
      answer.failure = Object.assign(new Error('violates foreign key constraint'), refused);
      expect(await tenantRowsLeft(tenantId, ['portal_users'])).toEqual(['portal_codes']);
      answer.failure = Object.assign(new Error('deadlock detected'), { code: '40P01' });
      await expect(tenantRowsLeft(tenantId, ['portal_users'])).rejects.toThrow('deadlock');
    } finally {
      answer.failure = null;
      await purgeTenant(tenantId);
    }
  });
});
