// `tenant.period_locks` (migration 1511, docs/design/part-15.md 3.2) on the shared test databases:
// its defaults, one case per check, one row per entity and area, and no DELETE for either app
// role. The cross-tenant proof is the table-driven isolation suite (K1).
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, tenantDatabases } from '../../src/testing.ts';
import { DENIED, inTenant } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';
import { OK, outcome, put, putOutcome } from './support.ts';

const CHECK = '23514';
const UNIQUE = '23505';

for (const db of tenantDatabases()) {
  describe(`tenant.period_locks (${db.id})`, () => {
    const lock = (tenant: string, over: JsonObject = {}): JsonObject => ({
      ...(tenantRows.period_locks?.(tenant).row as JsonObject),
      ...over,
    });
    const asClient = (fn: (c: SqlRunner, tenant: string) => Promise<void>) => {
      const tenant = newTenantId();
      return inTenant('client', db.target, tenant, (c) => fn(c, tenant));
    };

    it('period locks: the defaults', () =>
      asClient(async (c, tenant) => {
        await put(c, 'period_locks', lock(tenant));
        const rows = await c.query(
          `select reason, version, updated_by, updated_at = now() as fresh from tenant.period_locks`,
        );
        expect(rows.map((r) => ({ ...r }))).toEqual([
          { reason: '', version: 1, updated_by: null, fresh: true },
        ]);
      }));

    it('period locks: the area is a short lower-case word', () =>
      asClient(async (c, tenant) => {
        for (const area of ['all', 'sales', 'general_ledger', 'a', 'a'.repeat(20)]) {
          expect(await putOutcome(c, 'period_locks', lock(tenant, { area })), area).toBe(OK);
        }
        for (const area of ['', 'Sales', '_a', '1a', 'a1', 'a-b', 'a'.repeat(21)]) {
          expect(await putOutcome(c, 'period_locks', lock(tenant, { area })), area).toBe(CHECK);
        }
      }));

    it('period locks: the reason has at most 500 characters', () =>
      asClient(async (c, tenant) => {
        const of = (n: number) => lock(tenant, { reason: 'x'.repeat(n) });
        expect(await putOutcome(c, 'period_locks', of(500))).toBe(OK);
        expect(await putOutcome(c, 'period_locks', of(501))).toBe(CHECK);
      }));

    it('period locks: the version is at least 1', () =>
      asClient(async (c, tenant) => {
        expect(await putOutcome(c, 'period_locks', lock(tenant, { version: 0 }))).toBe(CHECK);
      }));

    it('period locks: one row per entity and area, each with a day', () =>
      asClient(async (c, tenant) => {
        const row = lock(tenant);
        expect(await putOutcome(c, 'period_locks', row)).toBe(OK);
        expect(await putOutcome(c, 'period_locks', row)).toBe(UNIQUE);
        expect(await putOutcome(c, 'period_locks', { ...row, area: 'all' })).toBe(OK);
        expect(await putOutcome(c, 'period_locks', { ...row, legal_entity_id: newId() })).toBe(OK);
        expect(await putOutcome(c, 'period_locks', lock(tenant, { locked_through: null }))).toBe(
          '23502',
        );
      }));

    it.each(['client', 'admin'] as const)('period locks: no DELETE for erp_%s', async (role) => {
      const tenant = newTenantId();
      await inTenant(role, db.target, tenant, async (c) => {
        await put(c, 'period_locks', lock(tenant));
        const move = `update tenant.period_locks set locked_through = '2026-02-28', version = 2`;
        expect(await outcome(c, move)).toBe(OK);
        expect(await outcome(c, 'delete from tenant.period_locks')).toBe(DENIED);
        expect(await c.query('select version from tenant.period_locks')).toHaveLength(1);
      });
    });
  });
}
