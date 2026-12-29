// getTenantDb beyond the frozen contract test (docs/contracts/tenancy.md §4.1): one statement
// per query inside `read`, and the process role of `setDbRole` as the default role.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SignupInput, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { getTenantDb, platformApi, setDbRole } from '../../src/index.ts';
import {
  closeConnections,
  closeTenantPool,
  createTestTenant,
  newTenantId,
  pollUntil,
  poolProbe,
  purgeTenant,
  withConn,
} from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  setDbRole('client');
  await closeConnections();
  vi.resetModules();
});

const PROBE = `select current_setting('app.tenant_id', true) as tenant`;
const ROLE = 'select current_user::text as role';

describe('getTenantDb', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });
  afterEach(() => setDbRole('client'));

  // `commit; ...` in one text would end the read-only transaction and run the rest outside it,
  // where a session-wide tenant could be left on the pooled connection.
  it.each([
    ['without parameters', []],
    ['with parameters', ['x']],
  ])('read refuses several statements in one query, %s (§4.1)', async (_what, params) => {
    const other = newTenantId();
    const text = `commit; select set_config('app.tenant_id', '${other}', false)${
      params.length > 0 ? ', $1::text' : ''
    }`;
    const done = getTenantDb(tenant.tenantId).read((tx) => tx.query(text, params));
    expect(
      await done.then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      ),
    ).toBe('42601');
    const idle = (
      await Promise.all(Array.from({ length: 16 }, () => poolProbe(tenant.databaseId, PROBE)))
    ).flat();
    expect(idle.filter((r) => r.tenant)).toEqual([]);
  });

  it('closeTenantPool closes every connection of the one pool, which opens new ones on demand (test seam)', async () => {
    const pids = async (role: 'client' | 'admin', count: number) => {
      const text = 'select pg_backend_pid() as pid, pg_sleep(0.05)';
      const probes = Array.from({ length: count }, () =>
        poolProbe<{ pid: number }>(tenant.databaseId, text, role),
      );
      return (await Promise.all(probes)).flat().map((r) => r.pid);
    };
    /** Those of `list` that still have a session on the server. */
    const open = (list: number[]) =>
      withConn('migrator', tenant.target, async (c) => {
        const rows = await c.query<{ pid: number }>(
          'select pid from pg_stat_activity where pid = any($1::int[]) order by pid',
          [`{${list.join(',')}}`],
        );
        return rows.map((r) => r.pid);
      });
    const [admin] = (await pids('admin', 1)) as [number];
    const client = [...new Set(await pids('client', 10))];
    expect(client).toHaveLength(10);
    expect(await open(client)).toHaveLength(10);

    await closeTenantPool(tenant.databaseId, 'client');
    // The server ends a session a moment after its connection closed.
    expect(await pollUntil(async () => (await open(client)).length === 0)).toBe(true);
    expect(await open([admin])).toEqual([admin]);
    const [again] = (await pids('client', 1)) as [number];
    expect(client).not.toContain(again);
  });

  it('a call that names no role uses the process role of setDbRole, read at each call (§4.1)', async () => {
    const who = (role?: 'client' | 'admin') =>
      getTenantDb(tenant.tenantId, role).read((tx) => tx.query(ROLE));
    const api = platformApi(); // made before the role is set, as a module would at import
    expect(await who()).toEqual([{ role: 'erp_client' }]);
    expect(await poolProbe(tenant.databaseId, ROLE)).toEqual([{ role: 'erp_client' }]);

    setDbRole('admin');
    expect(await who()).toEqual([{ role: 'erp_admin' }]);
    expect(await who('client')).toEqual([{ role: 'erp_client' }]); // a named role wins
    expect(await poolProbe(tenant.databaseId, ROLE)).toEqual([{ role: 'erp_admin' }]);
    // signup_create_staff is for erp_admin only: the object made earlier follows the role.
    const signup: SignupInput = {
      id: newId(),
      email: 'staff-made@example.test',
      userId: null,
      companyName: 'Process role',
      subdomain: `s${newId().replaceAll('-', '').slice(-14)}`,
      planKey: 'testing',
      seats: 1,
    };
    try {
      expect((await api.signup_create_staff(signup)).status).toBe('paid');
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.signups where id = $1::uuid', [signup.id]),
      );
    }

    setDbRole('client');
    expect(await who()).toEqual([{ role: 'erp_client' }]);
    expect(
      await api.signup_create_staff({ ...signup, id: newId() }).then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      ),
    ).toBe('42501');
  });
});
