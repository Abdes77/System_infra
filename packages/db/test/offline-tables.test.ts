// The tables of offline use (T21BS01, docs/design/part-21.md 3.1): `tenant.offline_settings`,
// `tenant.offline_working_sets` and `tenant.offline_devices` of tenant migration 2100, written as
// erp_client inside a tenant context. Each default holds, each check refuses a value out of range,
// delete is refused, the partial index exists, and `purge_tenant` clears the three tables of one
// tenant and leaves another's rows.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const TABLES = ['offline_settings', 'offline_working_sets', 'offline_devices'];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};

describe('the checks of the offline tables', () => {
  const bad: [string, string, JsonObject][] = [
    ['offline_settings', 'max_days 0', { max_days: 0 }],
    ['offline_settings', 'max_days 14', { max_days: 14 }],
    ['offline_settings', '101 role ids', { role_ids: Array.from({ length: 101 }, () => newId()) }],
    ['offline_working_sets', 'max_rows 0', { max_rows: 0 }],
    ['offline_working_sets', 'max_rows 2001', { max_rows: 2001 }],
    ['offline_devices', 'an empty label', { label: '' }],
    ['offline_devices', 'a label of 81 characters', { label: 'l'.repeat(81) }],
    ['offline_devices', "revoked_reason 'other'", { revoked_reason: 'other' }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  it('accept every valid value at its limit, and null where the design allows it', async () => {
    // `offline_settings` has one row per tenant (primary key `tenant_id`): each valid value is
    // inserted for a tenant of its own, so every one is proven accepted, not only refused by the key.
    const settings: JsonObject[] = [
      { max_days: 1 },
      { max_days: 13 },
      { role_ids: null },
      { role_ids: Array.from({ length: 100 }, () => newId()) },
      { role_ids: [] },
    ];
    for (const { id, target } of tenantDatabases()) {
      const own: (number | string)[] = [];
      for (const over of settings) {
        const tenant = newTenantId();
        own.push(
          await inTenant('client', target, tenant, (c) =>
            code(c, 'offline_settings', rowOf('offline_settings', tenant, over)),
          ),
        );
      }
      expect(own, id).toEqual([1, 1, 1, 1, 1]);
      const tenant = newTenantId();
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, over: JsonObject) =>
          out.push(await code(c, table, rowOf(table, tenant, over)));
        await ok('offline_settings', {});
        // The primary key is (tenant_id) for settings: a second row of the tenant is refused.
        await ok('offline_settings', {});
        await ok('offline_working_sets', { max_rows: 1 });
        await ok('offline_working_sets', { max_rows: 2000 });
        await ok('offline_working_sets', { filter: null });
        await ok('offline_devices', { label: 'l' });
        await ok('offline_devices', { label: 'l'.repeat(80) });
        for (const reason of ['user', 'admin', 'settings', null]) {
          await ok('offline_devices', { revoked_reason: reason });
        }
        return out;
      });
      expect(done, id).toEqual([1, '23505', 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    }
  });
});

describe('the defaults of the offline tables', () => {
  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const bare: Record<string, JsonObject> = {
          offline_settings: { tenant_id: tenant },
          offline_working_sets: { tenant_id: tenant, type_id: newId() },
          offline_devices: { tenant_id: tenant, id: newId(), user_id: newId(), label: 'Firefox' },
        };
        for (const [t, row] of Object.entries(bare)) {
          const { text, params } = insertSql(t, row);
          await c.query(text, params);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          settings: await one(
            `select allowed, max_days, role_ids, consent_at, consent_by, updated_by
               from tenant.offline_settings`,
          ),
          set: await one('select filter, max_rows, updated_by from tenant.offline_working_sets'),
          device: await one(
            `select last_check_at is not null as checked, last_check_at = created_at as same,
                    revoked_at, revoked_by, revoked_reason
               from tenant.offline_devices`,
          ),
        };
      });
      expect(rows, id).toEqual({
        settings: {
          allowed: false,
          max_days: 3,
          role_ids: null,
          consent_at: null,
          consent_by: null,
          updated_by: null,
        },
        set: { filter: null, max_rows: 500, updated_by: null },
        device: {
          checked: true,
          same: true,
          revoked_at: null,
          revoked_by: null,
          revoked_reason: null,
        },
      });
    }
  });
});

describe('the privileges on the offline tables', () => {
  it.each(TABLES)(
    '%s: erp_client reads, inserts and updates; delete is refused (42501)',
    async (table) => {
      const tenant = newTenantId();
      for (const { id, target } of tenantDatabases()) {
        const got = await inTenant('client', target, tenant, async (c) => {
          const out: (number | string)[] = [];
          out.push(await code(c, table, rowOf(table, tenant)));
          out.push(
            await countOrCode(
              c,
              `with u as (update tenant.${table} set ${table === 'offline_devices' ? 'revoked_by' : 'updated_by'} = null
               returning 1)
             select count(*)::int as n from u`,
            ),
          );
          out.push(
            await countOrCode(
              c,
              `with d as (delete from tenant.${table} returning 1) select count(*)::int as n from d`,
            ),
          );
          return out;
        });
        expect(got, id).toEqual([1, 1, DENIED]);
      }
    },
  );

  it.each(TABLES)('%s: erp_admin reads and writes nothing', async (table) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('admin', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        out.push(await countOrCode(c, `select count(*)::int as n from tenant.${table}`));
        out.push(await code(c, table, rowOf(table, tenant)));
        out.push(
          await countOrCode(
            c,
            `with d as (delete from tenant.${table} returning 1) select count(*)::int as n from d`,
          ),
        );
        return out;
      });
      expect(got, id).toEqual([0, DENIED, DENIED]);
    }
  });
});

describe('the partial index of offline_devices', () => {
  it('lists the live devices of a user: (tenant_id, user_id) where revoked_at is null', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, newTenantId(), (c) =>
        c.query(
          `select indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'offline_devices'
              and indexname = 'offline_devices_user_idx'`,
        ),
      );
      expect(rows.length, id).toBe(1);
      const def = String(rows[0]?.def);
      expect(def, id).toContain('(tenant_id, user_id)');
      expect(def, id).toContain('WHERE (revoked_at IS NULL)');
    }
  });
});

describe('tenant_fn.purge_tenant on the offline tables', () => {
  it('clears the three tables of one tenant and leaves another tenant its rows', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const seen = (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: Record<string, number> = {};
          for (const t of TABLES) {
            out[t] = Number((await c.query(`select count(*)::int as n from tenant.${t}`))[0]?.n);
          }
          return out;
        });
      for (const t of [a, b]) {
        await inTenant(
          'client',
          target,
          t,
          async (c) => {
            for (const table of TABLES) {
              const { text, params } = insertSql(table, rowOf(table, t));
              await c.query(text, params);
            }
          },
          true,
        );
      }
      try {
        expect(await seen(a), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
        await inTenant(
          'migrator',
          target,
          a,
          async (c) => {
            await c.query('select tenant_fn.purge_tenant($1::uuid)', [a]);
          },
          true,
        );
        expect(await seen(a), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
        expect(await seen(b), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
      } finally {
        for (const t of [a, b]) {
          await inTenant(
            'migrator',
            target,
            t,
            async (c) => {
              await c.query('select tenant_fn.purge_tenant($1::uuid)', [t]);
            },
            true,
          );
        }
      }
    }
  });
});
