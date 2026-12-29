// `closeTenantToChanges` and its owner function (chain F, repairs 22): the mark of a tenant whose
// deletion is past its line. It waits for the writes under way, it touches one tenant's row, it
// never replaces a state that refuses writes already, and only the admin role may call it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTenantToChanges } from '../../src/purge.ts';
import { getTenantDb } from '../../src/tenant-db.ts';
import { createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';

let a = '';
let b = '';
const setState = (tenantId: string, state: string | null, movedTo: string | null = null) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2, $3)', [tenantId, state, movedTo]),
  );
const row = (tenantId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [found] = await c.query<{ state: string; moved_to: string | null; at: string }>(
      `select state, moved_to, changed_at::text as at from hosting.tenants
        where tenant_id = $1::uuid`,
      [tenantId],
    );
    await c.query('commit');
    return found;
  });

beforeAll(async () => {
  a = (await createTestTenant()).tenantId;
  b = (await createTestTenant()).tenantId;
});
afterAll(async () => {
  for (const id of [a, b]) {
    await setState(id, null);
    await purgeTenant(id);
  }
});

describe('closeTenantToChanges', () => {
  it('closes an active tenant and one without a row, once, and no other tenant', async () => {
    await setState(b, 'active');
    const before = await row(b);
    for (const state of ['active', null]) {
      await setState(a, state);
      expect(await closeTenantToChanges(a)).toBe(true);
      const closed = await row(a);
      expect(closed?.state).toBe('read_only');
      expect(await closeTenantToChanges(a)).toBe(false);
      expect(await row(a)).toEqual(closed);
    }
    expect(await row(b)).toEqual(before);
    // Reads go on: the deletion still has to keep the audit log.
    expect(await getTenantDb(a, 'admin').read((tx) => tx.query('select 1 as one'))).toHaveLength(1);
  });

  it('leaves every other state as it is', async () => {
    for (const [state, movedTo] of [
      ['moved', 'elsewhere'],
      ['incoming', null],
      ['restored', null],
    ] as const) {
      await setState(a, state, movedTo);
      const before = await row(a);
      expect(await closeTenantToChanges(a)).toBe(false);
      expect(await row(a)).toEqual(before);
    }
  });

  it('waits for a write under way, not for ever, and marks nothing when it gives up', async () => {
    await setState(a, 'active');
    await withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [a]);
      await expect(closeTenantToChanges(a)).rejects.toMatchObject({ code: '55P03' });
      expect((await row(a))?.state).toBe('active');
      // Another tenant's write holds nothing up.
      expect(await closeTenantToChanges(b)).toBe(true);
      const closing = closeTenantToChanges(a);
      setTimeout(() => void c.query('commit'), 300);
      expect(await closing).toBe(true);
    });
    expect((await row(a))?.state).toBe('read_only');
  }, 20_000);

  it('is refused to the client role, and to a call without a tenant', async () => {
    await withConn('client', 'tenant', async (c) => {
      await expect(
        c.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]),
      ).rejects.toMatchObject({ code: '42501' });
    });
    await withConn('admin', 'tenant', async (c) => {
      await expect(c.query('select tenant_fn.close_tenant_writes(null)')).rejects.toThrow(
        'invalid_argument',
      );
      await expect(
        c.query(`select hosting.set_state($1::uuid, 'active', null)`, [a]),
      ).rejects.toMatchObject({ code: '42501' });
      // The session's own tenant setting is put back.
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
      await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]);
      const [setting] = await c.query(`select current_setting('app.tenant_id') as id`);
      expect(setting?.id).toBe(b);
      await c.query('rollback');
    });
    await expect(closeTenantToChanges('x')).rejects.toThrow(TypeError);
  });
});
