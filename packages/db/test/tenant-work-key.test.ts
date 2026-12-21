// T06C merge of main (T13C, T11A): `inTenantTransaction` makes one scope that carries both the
// place of the tenant's cap on database work (T06C, tenancy.md §4.1) and the key of the tenant's
// database (T11A, `transactionDatabaseKey`, which keys the flag of logs.ts). The key is set before
// `fn` can see the scope. These cases pin that, under an enforced cap of 1, a transaction, a
// wrapper of it, and a nested transaction of the same tenant all give the key of the tenant's own
// database while holding one place, and that a wrapper of another tenant's transaction gives none.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { tenantUrlOf } from '../src/env.ts';
import {
  getTenantDb,
  setTenantWorkLimit,
  takeTenantWorkOver,
  tenantWorkInUse,
} from '../src/index.ts';
import { transactionDatabaseKey } from '../src/tenant-db.ts';
import { createTestTenant, purgeTenant } from '../src/testing.ts';

/** The key of the database a client URL reaches: host, port and database name, no user. */
function keyOfMain(): string {
  const url = tenantUrlOf('client', 'main');
  if (!url) throw new Error('no main tenant database is configured');
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
}

describe('the scope of a tenant transaction carries the cap place and the database key', () => {
  let a: TestTenant;
  let b: TestTenant;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });
  afterEach(() => {
    for (const t of [a, b]) {
      setTenantWorkLimit(t.tenantId, { max: 4, enforce: false });
      takeTenantWorkOver(t.tenantId);
    }
  });

  it('gives the database key to a transaction, its wrapper and a nested one, under one place', async () => {
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: true });
    const key = keyOfMain();
    expect(key).not.toBe('');
    expect(key).not.toContain('@');
    const seen = await getTenantDb(a.tenantId).read(async (tx) => {
      const outer = {
        own: transactionDatabaseKey(tx),
        wrapper: transactionDatabaseKey({ ...tx }),
        inUse: tenantWorkInUse(a.tenantId),
      };
      // Nested, same tenant: it runs under the outer place (no deadlock at max 1) and has its own
      // scope, whose key must be set as well.
      const inner = await getTenantDb(a.tenantId).read(async (tx2) => ({
        own: transactionDatabaseKey(tx2),
        wrapper: transactionDatabaseKey({ ...tx2 }),
        outerWrapper: transactionDatabaseKey({ ...tx }),
        inUse: tenantWorkInUse(a.tenantId),
      }));
      return { outer, inner };
    });
    expect(seen).toEqual({
      outer: { own: key, wrapper: key, inUse: 1 },
      inner: { own: key, wrapper: key, outerWrapper: key, inUse: 1 },
    });
    expect(tenantWorkInUse(a.tenantId)).toBe(0);
  });

  it("gives no key to a wrapper of another tenant's transaction, nor after the transaction ended", async () => {
    let ended: { tenantId: string } | null = null;
    const inside = await getTenantDb(a.tenantId).read(async (txA) => {
      ended = { ...txA };
      return getTenantDb(b.tenantId).read(async (txB) => ({
        a: transactionDatabaseKey({ ...txA }),
        b: transactionDatabaseKey({ ...txB }),
        places: [tenantWorkInUse(a.tenantId), tenantWorkInUse(b.tenantId)],
      }));
    });
    expect(inside).toEqual({ a: undefined, b: keyOfMain(), places: [1, 1] });
    expect(ended).not.toBeNull();
    expect(transactionDatabaseKey(ended as unknown as { tenantId: string })).toBeUndefined();
  });
});
