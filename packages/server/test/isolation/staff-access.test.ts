// K1, staff access (item 1.13, docs/design/part-01.md section 5): `tenant.staff_access` is
// append-only for both app roles (an UPDATE or DELETE as erp_client or erp_admin is refused with
// 42501, even on the tenant's own row), the rows of tenant B are invisible to A through the table
// and the procedure, and `platform_api.handoff_staff` answers nothing for an unknown id. The
// generated suites cover the rest: tables.test.ts (row factory) and procedures.test.ts (registry).
import './faults.ts';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tenantRows } from './registry.ts';

const SET = `select set_config('app.tenant_id', $1, true)`;

let a = '';
let b = '';
const rows = new Map<string, { a: string; b: string }>();

/** Inserts a row of the factory for the tenant as the migrator; its id. */
async function seed(target: Parameters<typeof withConn>[1], tenant: string): Promise<string> {
  const { row } = (tenantRows.staff_access as (t: string) => { row: Record<string, unknown> })(
    tenant,
  );
  await withConn('migrator', target, async (c) => {
    await c.query('begin');
    await c.query(SET, [tenant]);
    await c.query(
      `insert into tenant.staff_access
         select * from jsonb_populate_record(null::tenant.staff_access, $1::jsonb)`,
      [JSON.stringify(row)],
    );
    await c.query('commit');
  });
  return String(row.id);
}

/** The SQLSTATE a statement fails with as the role with tenant `tenant` set, or the rows it reached. */
async function attempt(
  role: 'client' | 'admin',
  target: Parameters<typeof withConn>[1],
  tenant: string,
  sql: string,
  params: unknown[],
): Promise<string | number> {
  return withConn(role, target, async (c) => {
    await c.query('begin');
    await c.query(SET, [tenant]);
    try {
      const found = await c.query(sql, params);
      return found.length;
    } catch (error) {
      return String((error as { code?: string }).code ?? error);
    } finally {
      await c.query('rollback');
    }
  });
}

beforeAll(async () => {
  a = newTenantId();
  b = newTenantId();
  for (const { id, target } of tenantDatabases()) {
    rows.set(id, { a: await seed(target, a), b: await seed(target, b) });
  }
}, 60_000);
afterAll(async () => {
  for (const tenant of [a, b]) if (tenant) await purgeTenant(tenant);
});

describe('staff access, as the app roles', () => {
  for (const role of ['client', 'admin'] as const) {
    it(`tenant table staff_access: erp_${role} cannot update or delete a row, even its own tenant's (42501)`, async () => {
      for (const { id, target } of tenantDatabases()) {
        const own = rows.get(id)?.a as string;
        const theirs = rows.get(id)?.b as string;
        for (const row of [own, theirs]) {
          const update = await attempt(
            role,
            target,
            a,
            `update tenant.staff_access set staff_name = 'changed' where id = $1::uuid returning 1`,
            [row],
          );
          const remove = await attempt(
            role,
            target,
            a,
            'delete from tenant.staff_access where id = $1::uuid returning 1',
            [row],
          );
          expect([update, remove], `${id} ${row === own ? 'A' : 'B'}`).toEqual(['42501', '42501']);
        }
        // It may read and add its own tenant's rows.
        const read = await attempt(
          role,
          target,
          a,
          'select id from tenant.staff_access where id = $1::uuid',
          [own],
        );
        expect(read, id).toBe(1);
      }
    });
  }

  it("tenant table staff_access: with A's tenant set, B's row is not read", async () => {
    for (const { id, target } of tenantDatabases()) {
      const theirs = rows.get(id)?.b as string;
      const read = await attempt(
        'client',
        target,
        a,
        'select id from tenant.staff_access where id = $1::uuid',
        [theirs],
      );
      expect(read, id).toBe(0);
      const all = await attempt(
        'client',
        target,
        a,
        'select id from tenant.staff_access where tenant_id <> $1::uuid',
        [a],
      );
      expect(all, id).toBe(0);
    }
  });

  it('platform function handoff_staff: an unknown id returns nothing', async () => {
    const answer = await withConn('client', 'platform', (c) =>
      c.query('select * from platform_api.handoff_staff($1::uuid)', [newId()]),
    );
    expect(answer).toEqual([]);
    expect(await platformApi('client').handoff_staff(newId())).toBeNull();
  });
});
