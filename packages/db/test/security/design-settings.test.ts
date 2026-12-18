// Review of the design selection (TDSNS10, QDSN.7): `tenant.design_settings` (tenant migration
// 0060) at the database. Every row is the tenant's own (`tenant_fn.protect`): erp_client in tenant
// A's context reads, inserts and updates only A's row and never deletes one; a row naming B is
// refused; erp_admin only reads; the pattern check keeps the column a pack key; the purge of A
// removes A's row and leaves B's.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/index.ts';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '../../src/testing.ts';

let a: TestTenant;
let b: TestTenant;

/** Runs `fn` as `role` inside `tenantId`'s context (or none), then rolls back or commits. */
async function inTenant<T>(
  role: 'client' | 'admin' | 'migrator',
  tenantId: string | null,
  fn: (c: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> {
  return withConn(role, a.target, async (c) => {
    await c.query('begin');
    try {
      if (tenantId) await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const out = await fn(c);
      await c.query(commit ? 'commit' : 'rollback');
      return out;
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });
}

/** The SQLSTATE a statement is refused with, or null when it ran. */
const refusal = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (e: { code?: string }) => String(e.code ?? e),
  );

const rowsOf = (tenantId: string) =>
  inTenant('migrator', tenantId, (c) =>
    c.query<{ tenant_id: string; pack: string | null }>(
      'select tenant_id, pack from tenant.design_settings order by tenant_id',
    ),
  );

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  // B's own choice, written as the migrator inside B's context.
  await inTenant(
    'migrator',
    b.tenantId,
    (c) =>
      c.query(
        `insert into tenant.design_settings (tenant_id, pack) values ($1, 'compact-dark-topbar')`,
        [b.tenantId],
      ),
    true,
  );
});
afterAll(async () => {
  await purgeTenant(a.tenantId);
  await purgeTenant(b.tenantId);
});

describe('tenant.design_settings at the database', () => {
  it("erp_client in A's context writes A's row only, never B's, and deletes nothing", async () => {
    await inTenant('client', a.tenantId, async (c) => {
      await c.query(`insert into tenant.design_settings (tenant_id, pack) values ($1, 'default')`, [
        a.tenantId,
      ]);
      expect(await c.query('select tenant_id, pack from tenant.design_settings')).toEqual([
        { tenant_id: a.tenantId, pack: 'default' },
      ]);
      // B's row is not seen: an update naming it changes nothing.
      expect(
        await c.query(
          `update tenant.design_settings set pack = 'default' where tenant_id = $1 returning 1`,
          [b.tenantId],
        ),
      ).toEqual([]);
    });
    // A row naming B is refused by the policy, an update moving A's row to B too.
    expect(
      await refusal(
        inTenant('client', a.tenantId, (c) =>
          c.query(`insert into tenant.design_settings (tenant_id, pack) values ($1, 'default')`, [
            b.tenantId,
          ]),
        ),
      ),
    ).toBe('42501');
    expect(
      await refusal(
        inTenant('client', a.tenantId, async (c) => {
          await c.query(`insert into tenant.design_settings (tenant_id, pack) values ($1, null)`, [
            a.tenantId,
          ]);
          await c.query('update tenant.design_settings set tenant_id = $1', [b.tenantId]);
        }),
      ),
    ).toBe('42501');
    // No delete, not even of the tenant's own row: a reset stores null.
    expect(
      await refusal(
        inTenant('client', a.tenantId, (c) => c.query('delete from tenant.design_settings')),
      ),
    ).toBe('42501');
    // Without a tenant context nothing is seen.
    expect(
      await inTenant('client', null, (c) => c.query('select * from tenant.design_settings')),
    ).toEqual([]);
    expect(await rowsOf(b.tenantId)).toEqual([
      { tenant_id: b.tenantId, pack: 'compact-dark-topbar' },
    ]);
  });

  it('erp_admin only reads it', async () => {
    expect(
      await inTenant('admin', b.tenantId, (c) =>
        c.query('select pack from tenant.design_settings'),
      ),
    ).toEqual([{ pack: 'compact-dark-topbar' }]);
    for (const statement of [
      `insert into tenant.design_settings (tenant_id, pack) values ('${b.tenantId}', 'default')`,
      `update tenant.design_settings set pack = 'default'`,
      'delete from tenant.design_settings',
    ]) {
      expect(
        await refusal(inTenant('admin', b.tenantId, (c) => c.query(statement))),
        statement,
      ).toBe('42501');
    }
    expect(await rowsOf(b.tenantId)).toEqual([
      { tenant_id: b.tenantId, pack: 'compact-dark-topbar' },
    ]);
  });

  it('keeps the column a pack key: upper case, a path, 41 characters and markup are refused', async () => {
    for (const pack of ['Default', '../default', 'a'.repeat(41), '<style>', 'a', '-x', 'a b']) {
      expect(
        await refusal(
          inTenant('client', a.tenantId, (c) =>
            c.query('insert into tenant.design_settings (tenant_id, pack) values ($1, $2)', [
              a.tenantId,
              pack,
            ]),
          ),
        ),
        pack,
      ).toBe('23514');
    }
    // 40 characters of the pattern fit.
    expect(
      await refusal(
        inTenant('client', a.tenantId, (c) =>
          c.query('insert into tenant.design_settings (tenant_id, pack) values ($1, $2)', [
            a.tenantId,
            'a'.repeat(40),
          ]),
        ),
      ),
    ).toBeNull();
  });

  it("the purge of A removes A's row and leaves B's", async () => {
    const c = await createTestTenant();
    await inTenant(
      'client',
      c.tenantId,
      (q) =>
        q.query(`insert into tenant.design_settings (tenant_id, pack) values ($1, 'default')`, [
          c.tenantId,
        ]),
      true,
    );
    expect(await rowsOf(c.tenantId)).toEqual([{ tenant_id: c.tenantId, pack: 'default' }]);
    await purgeTenant(c.tenantId);
    expect(await rowsOf(c.tenantId)).toEqual([]);
    expect(await rowsOf(b.tenantId)).toEqual([
      { tenant_id: b.tenantId, pack: 'compact-dark-topbar' },
    ]);
  });
});
