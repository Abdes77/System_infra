// pruneTestTenants closes old active tenants only, once, and the global setup of this run pruned.
import { describe, expect, inject, it } from 'vitest';
import { createTestTenant, withConn } from '../../packages/db/src/testing.ts';
import { pruneTestTenants, testPlatformDatabase } from './prune-test-tenants.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    staleTenantsClosed: number;
  }
}

async function swept(): Promise<Set<string>> {
  return withConn('client', 'platform', async (conn) => {
    const ids = new Set<string>();
    let after: string | null = null;
    for (;;) {
      const rows: { sweep_tenants: string }[] = await conn.query(
        'select * from platform_api.sweep_tenants($1::uuid, 1000) as sweep_tenants',
        [after],
      );
      if (rows.length === 0) return ids;
      for (const r of rows) ids.add(r.sweep_tenants);
      after = rows[rows.length - 1]!.sweep_tenants;
    }
  });
}

async function closedAt(id: string): Promise<string | null> {
  return withConn('migrator', 'platform', async (conn) => {
    const rows = await conn.query(
      'select closed_at::text as c, status from platform.tenants where id = $1::uuid',
      [id],
    );
    return rows[0]!.c as string | null;
  });
}

describe('pruneTestTenants', () => {
  it('rejects a limit that is not a positive whole number', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, '5' as unknown as number]) {
      expect(() => pruneTestTenants(testPlatformDatabase(), bad)).toThrow();
    }
  });

  it('closes a tenant moved back three days, once, and leaves a new tenant active', async () => {
    const old = await createTestTenant();
    const fresh = await createTestTenant();
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `update platform.tenants set created_at = now() - interval '3 days' where id = $1::uuid`,
        [old.tenantId],
      ),
    );
    expect((await swept()).has(old.tenantId)).toBe(true);

    const db = testPlatformDatabase();
    expect(pruneTestTenants(db, 2 * 24 * 60)).toBeGreaterThanOrEqual(1);
    const first = await closedAt(old.tenantId);
    expect(first).not.toBeNull();
    const ids = await swept();
    expect(ids.has(old.tenantId)).toBe(false);
    expect(ids.has(fresh.tenantId)).toBe(true);
    expect(await closedAt(fresh.tenantId)).toBeNull();

    pruneTestTenants(db, 2 * 24 * 60);
    expect(await closedAt(old.tenantId)).toBe(first);
    expect(await closedAt(fresh.tenantId)).toBeNull();
  });

  it('was run by the global setup of this run', () => {
    const n = inject('staleTenantsClosed');
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(0);
  });
});
