// Frozen contract test: docs/contracts/tenancy.md §4.1 (R29, R30). Tenant data is reached only
// through getTenantDb(tenantId).read: one read-only transaction that sets the tenant for itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import { getTenantDb, TenantNotFoundError } from '../../src/index.ts';
import * as testing from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import { insertSql, inTenant } from './support.ts';

const CONTEXT = `select current_setting('app.tenant_id', true) as tenant, current_user::text as role,
  current_setting('transaction_read_only') as read_only, current_database()::text as database`;
const PROBE = `select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant`;

describe('getTenantDb', () => {
  // One tenant in every tenant database, and a second one in the default database.
  const tenants: TestTenant[] = [];
  const first = () => tenants[0] as TestTenant;
  const newFile = (t: TestTenant) => insertSql('files', tenantRows.files?.(t.tenantId).row ?? {});
  beforeAll(async () => {
    const databases = [...testing.tenantDatabases().map((d) => d.id), 'main'];
    for (const database of databases) tenants.push(await testing.createTestTenant({ database }));
    for (const t of tenants) {
      const { text, params } = newFile(t);
      await inTenant('migrator', t.target, t.tenantId, (c) => c.query(text, params), true);
    }
  });
  afterAll(async () => {
    for (const t of tenants) await testing.purgeTenant(t.tenantId);
  });

  it.each([
    ['client', 'erp_client'],
    ['admin', 'erp_admin'],
  ] as const)(
    'read as %s: a read-only transaction of %s with the tenant set, in the database of tenants.database_id (§4.1, R30)',
    async (role, user) => {
      const names = Object.fromEntries(testing.tenantDatabases().map((d) => [d.id, d.name]));
      for (const t of tenants) {
        const db = getTenantDb(t.tenantId, role);
        expect(db.tenantId).toBe(t.tenantId);
        const context = {
          tenant: t.tenantId,
          role: user,
          read_only: 'on',
          database: names[t.databaseId],
        };
        expect(await db.read((tx) => tx.query(CONTEXT))).toEqual([context]);
      }
    },
  );

  it('read sees the rows of its tenant only and returns what fn returns (§4.1, R29)', async () => {
    for (const t of tenants) {
      const files = 'select distinct tenant_id::text as id from tenant.files';
      const seen = await getTenantDb(t.tenantId).read(async (tx) =>
        (await tx.query(files)).map((r) => r.id),
      );
      expect(seen).toEqual([t.tenantId]);
    }
  });

  it.each([
    ['a write', '25006', () => newFile(first())],
    ['a switch to read-write', '25001', () => ({ text: 'set transaction read write', params: [] })],
  ])('read refuses %s with SQLSTATE %s (§4.1, R33)', async (_what, sqlstate, statement) => {
    const { text, params } = statement();
    const done = getTenantDb(first().tenantId).read((tx) => tx.query(text, params));
    expect(
      await done.then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      ),
    ).toBe(sqlstate);
  });

  it('the setting ends with the transaction: a pooled connection keeps no tenant (§4.1, R30)', async () => {
    const db = getTenantDb(first().tenantId);
    const several = <T>(n: number, fn: () => Promise<T[]>) =>
      Promise.all(Array.from({ length: n }, fn));
    const used = (await several(8, () => db.read((tx) => tx.query(PROBE))))
      .flat()
      .map((r) => r.pid);
    const idle = (await several(16, () => testing.poolProbe(first().databaseId, PROBE))).flat();
    expect(idle.some((r) => used.includes(r.pid))).toBe(true); // a connection that served a read
    expect(idle.filter((r) => r.tenant)).toEqual([]); // '' or null
  });

  it('an unknown tenant and a malformed id are refused (§4.1)', async () => {
    const unknown = getTenantDb(testing.newTenantId());
    await expect(unknown.read(async () => 1)).rejects.toBeInstanceOf(TenantNotFoundError);
    expect(() => getTenantDb(`${first().tenantId}' or true --`)).toThrow(TypeError);
  });
});
