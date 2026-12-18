// The tables of the customer portal (T20AS01, docs/design/part-20.md 3.1): the four tenant tables
// of migration 2000, written as erp_client inside a tenant context. Each check refuses a bad
// value, the email is unique per tenant, deleting a portal user deletes its codes and sessions,
// and one tenant's rows are invisible to another.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN = '23503';
const TABLES = ['portal_settings', 'portal_users', 'portal_codes', 'portal_sessions'];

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
/** A new portal user of `tenant` and its id. */
const user = (tenant: string, over: JsonObject = {}): JsonObject & { id: string } => {
  const row = rowOf('portal_users', tenant, over);
  return { ...row, id: String(row.id) };
};

describe('the checks of the portal tables', () => {
  const at = (n: number) => `${'a'.repeat(n - '@example.test'.length)}@example.test`;
  const rid = newId();
  const bad: [string, string, JsonObject][] = [
    ['portal_users', 'an email with an upper-case letter', { email: 'Person@example.test' }],
    ['portal_users', 'an email of 2 characters', { email: 'a@' }],
    ['portal_users', 'an email of 255 characters', { email: at(255) }],
    ['portal_users', 'an empty name', { name: '' }],
    ['portal_users', 'a name of 101 characters', { name: 'n'.repeat(101) }],
    ['portal_users', 'an unknown status', { status: 'removed' }],
    ['portal_users', 'a record_type_id without record_id', { record_type_id: rid }],
    ['portal_users', 'a record_id without record_type_id', { record_id: rid }],
    ['portal_settings', 'session_hours 0', { session_hours: 0 }],
    ['portal_settings', 'session_hours 721', { session_hours: 721 }],
    ['portal_settings', 'remember_days 0', { remember_days: 0 }],
    ['portal_settings', 'remember_days 91', { remember_days: 91 }],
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

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, over: JsonObject) =>
          out.push(await code(c, table, rowOf(table, tenant, over)));
        await ok('portal_users', { email: 'a@b' });
        await ok('portal_users', { email: at(254), name: 'n'.repeat(100) });
        await ok('portal_users', { name: 'n' });
        for (const status of ['invited', 'active', 'disabled'])
          await ok('portal_users', { status });
        await ok('portal_users', { record_type_id: newId(), record_id: newId() });
        // One settings row per tenant: each one is deleted before the next.
        for (const over of [
          { session_hours: 1, remember_days: 1 },
          { session_hours: 720, remember_days: 90 },
          { remember_days: null },
        ]) {
          await ok('portal_settings', over);
          await c.query('delete from tenant.portal_settings');
        }
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(10);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of TABLES) {
          const made = tenantRows[t]?.(tenant);
          for (const p of [...(made?.parents ?? []), { table: t, row: made?.row ?? {} }]) {
            const { text, params } = insertSql(p.table, p.row);
            await c.query(text, params);
          }
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          settings: await one(
            'select enabled, title, session_hours, remember_days, version from tenant.portal_settings',
          ),
          user: await one(
            `select status, record_type_id, record_id, role_ids, activated_at, last_signin_at,
                    version, invited_at is not null as invited
               from tenant.portal_users order by invited_at limit 1`,
          ),
          code: await one('select attempts, used_at from tenant.portal_codes'),
          session: await one('select remember, user_agent from tenant.portal_sessions'),
        };
      });
      expect(rows, id).toEqual({
        settings: { enabled: false, title: null, session_hours: 12, remember_days: 30, version: 1 },
        user: {
          status: 'invited',
          record_type_id: null,
          record_id: null,
          role_ids: [],
          activated_at: null,
          last_signin_at: null,
          version: 1,
          invited: true,
        },
        code: { attempts: 0, used_at: null },
        session: { remember: false, user_agent: null },
      });
    }
  });

  it('refuse a second user with one email in a tenant, not in another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const email = `same-${newId()}@example.test`;
      const own = await inTenant('client', target, a, async (c) => [
        await code(c, 'portal_users', rowOf('portal_users', a, { email })),
        await code(c, 'portal_users', rowOf('portal_users', a, { email })),
        await code(c, 'portal_users', rowOf('portal_users', a)),
      ]);
      const theirs = await inTenant('client', target, b, (c) =>
        code(c, 'portal_users', rowOf('portal_users', b, { email })),
      );
      expect([...own, theirs], id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('refuse a second session with one token hash in a tenant', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, tenant, async (c) => {
        const u = user(tenant);
        const out = [await code(c, 'portal_users', u)];
        const same = { portal_user_id: u.id, token_hash: 'hash-1' };
        out.push(await code(c, 'portal_sessions', rowOf('portal_sessions', tenant, same)));
        out.push(await code(c, 'portal_sessions', rowOf('portal_sessions', tenant, same)));
        return out;
      });
      expect(codes, id).toEqual([1, 1, UNIQUE]);
    }
  });
});

describe('the portal user of a code or session', () => {
  it('must exist in the tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const theirs = user(b);
      await inTenant('client', target, b, (c) => code(c, 'portal_users', theirs), true);
      try {
        const codes = await inTenant('client', target, a, async (c) => [
          await code(c, 'portal_codes', rowOf('portal_codes', a, { portal_user_id: newId() })),
          await code(
            c,
            'portal_sessions',
            rowOf('portal_sessions', a, { portal_user_id: newId() }),
          ),
          // Tenant B's user id does not name a user of tenant A.
          await code(c, 'portal_codes', rowOf('portal_codes', a, { portal_user_id: theirs.id })),
          await code(
            c,
            'portal_sessions',
            rowOf('portal_sessions', a, { portal_user_id: theirs.id }),
          ),
        ]);
        expect(codes, id).toEqual([FOREIGN, FOREIGN, FOREIGN, FOREIGN]);
      } finally {
        await inTenant(
          'migrator',
          target,
          b,
          (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [b]),
          true,
        );
      }
    }
  });

  it('deleting a portal user deletes its codes and sessions, not another user’s', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const counts = await inTenant('client', target, tenant, async (c) => {
        const [gone, stays] = [user(tenant), user(tenant)];
        for (const u of [gone, stays]) {
          await code(c, 'portal_users', u);
          for (let i = 0; i < 2; i += 1) {
            await code(c, 'portal_codes', rowOf('portal_codes', tenant, { portal_user_id: u.id }));
            await code(
              c,
              'portal_sessions',
              rowOf('portal_sessions', tenant, { portal_user_id: u.id }),
            );
          }
        }
        const count = async () =>
          (
            await c.query(
              `select (select count(*)::int from tenant.portal_users) as users,
                      (select count(*)::int from tenant.portal_codes) as codes,
                      (select count(*)::int from tenant.portal_sessions) as sessions,
                      (select count(*)::int from tenant.portal_codes
                        where portal_user_id = $1::uuid) as mine_codes,
                      (select count(*)::int from tenant.portal_sessions
                        where portal_user_id = $1::uuid) as mine_sessions`,
              [gone.id],
            )
          )[0];
        const before = await count();
        await c.query('delete from tenant.portal_users where id = $1::uuid', [gone.id]);
        return { before, after: await count() };
      });
      expect(counts, id).toEqual({
        before: { users: 2, codes: 4, sessions: 4, mine_codes: 2, mine_sessions: 2 },
        after: { users: 1, codes: 2, sessions: 2, mine_codes: 0, mine_sessions: 0 },
      });
    }
  });
});

// The four tables of migration 2000 by name: later portal tables (2001 `portal_links`) have their
// own tests.
describe('the indexes and keys of the portal tables', () => {
  it('have the indexes of the design and primary keys starting with tenant_id', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = any($1::text[]) order by 1`,
          [TABLES],
        ),
      );
      const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
      expect(defs, id).toEqual({
        portal_settings_pkey: 'btree (tenant_id)',
        portal_users_pkey: 'btree (tenant_id, id)',
        portal_codes_pkey: 'btree (tenant_id, id)',
        portal_sessions_pkey: 'btree (tenant_id, id)',
        portal_users_email_key: 'btree (tenant_id, email)',
        portal_users_record_idx: 'btree (tenant_id, record_id) WHERE (record_id IS NOT NULL)',
        portal_codes_user_idx: 'btree (tenant_id, portal_user_id, created_at)',
        portal_codes_created_idx: 'btree (tenant_id, created_at)',
        portal_sessions_token_key: 'btree (tenant_id, token_hash)',
        portal_sessions_user_idx: 'btree (tenant_id, portal_user_id)',
      });
      expect(
        rows.filter((r) => r.def.startsWith('CREATE UNIQUE')).map((r) => r.name),
        id,
      ).toEqual([
        'portal_codes_pkey',
        'portal_sessions_pkey',
        'portal_sessions_token_key',
        'portal_settings_pkey',
        'portal_users_email_key',
        'portal_users_pkey',
      ]);
      const tables = await withConn('migrator', target, (c) =>
        c.query<{ table: string; rls: boolean; forced: boolean; policies: number }>(
          `select c.relname::text as table, c.relrowsecurity as rls,
                  c.relforcerowsecurity as forced,
                  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind = 'r' and c.relname = any($1::text[])
            order by 1`,
          [TABLES],
        ),
      );
      expect(
        tables.map((t) => t.table),
        id,
      ).toEqual([...TABLES].sort());
      for (const t of tables) {
        expect({ rls: t.rls, forced: t.forced }, `${id}: ${t.table}`).toEqual({
          rls: true,
          forced: true,
        });
        expect(t.policies, `${id}: ${t.table}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('isolation of the portal tables', () => {
  it('a row written in tenant A is invisible in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const seen = async (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: Record<string, number> = {};
          for (const t of TABLES) {
            const rows = await c.query(`select count(*)::int as n from tenant.${t}`);
            out[t] = Number(rows[0]?.n);
          }
          return out;
        });
      // One user with one code and one session (the factories' parents are left out).
      const u = user(a);
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          for (const [t, row] of [
            ['portal_settings', rowOf('portal_settings', a)],
            ['portal_users', u],
            ['portal_codes', rowOf('portal_codes', a, { portal_user_id: u.id })],
            ['portal_sessions', rowOf('portal_sessions', a, { portal_user_id: u.id })],
          ] as const) {
            const { text, params } = insertSql(t, row);
            await c.query(text, params);
          }
        },
        true,
      );
      try {
        expect(await seen(a), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
        expect(await seen(b), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
        // Tenant B neither changes nor deletes tenant A's rows.
        const touched = await inTenant('client', target, b, async (c) => {
          const out: number[] = [];
          for (const t of TABLES) {
            const up = await c.query(
              `with u as (update tenant.${t} set tenant_id = tenant_id returning 1)
               select count(*)::int as n from u`,
            );
            const del = await c.query(
              `with d as (delete from tenant.${t} returning 1) select count(*)::int as n from d`,
            );
            out.push(Number(up[0]?.n), Number(del[0]?.n));
          }
          return out;
        });
        expect(touched, id).toEqual(TABLES.flatMap(() => [0, 0]));
        // Another tenant's id in the row is refused outright, not stored.
        for (const t of TABLES) {
          const refused = await inTenant('client', target, b, (c) => code(c, t, rowOf(t, a)));
          expect(refused, `${id}: ${t}`).toBe('42501');
        }
      } finally {
        await inTenant(
          'migrator',
          target,
          a,
          async (c) => {
            await c.query('select tenant_fn.purge_tenant($1::uuid)', [a]);
          },
          true,
        );
      }
    }
  });
});
