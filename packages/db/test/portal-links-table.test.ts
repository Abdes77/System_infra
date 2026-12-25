// The table of public links (T20DS01, migration 2001, docs/design/part-20.md 3.2):
// `tenant.portal_links`, written as erp_client inside a tenant context. A link is a credential: one
// tenant's rows are out of reach of every other, a token hash is unique per tenant and found through
// its index, and a purge leaves nothing.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'portal_links';
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';

/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
/** Inserts `row`: 1, or the SQLSTATE it was refused with. */
const put = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
const COUNT = `select count(*)::int as n from tenant.${TABLE}`;
const count = async (c: SqlRunner) => Number((await c.query(COUNT))[0]?.n);
const purge = (target: DbTarget, tenant: string) =>
  inTenant(
    'migrator',
    target,
    tenant,
    (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
    true,
  );

describe('the columns of tenant.portal_links', () => {
  it('refuse a note of 201 characters and accept 200, an empty one and none', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await put(c, rowOf(tenant, { note: 'n'.repeat(201) })),
        // 200 characters, not bytes.
        await put(c, rowOf(tenant, { note: 'é'.repeat(200) })),
        await put(c, rowOf(tenant, { note: '' })),
        await put(c, rowOf(tenant, { note: null })),
      ]);
      expect(got, id).toEqual([CHECK, 1, 1, 1]);
    }
  });

  it('refuse a null in every required column', async () => {
    const tenant = newTenantId();
    const optional = ['note', 'revoked_at'];
    for (const { id, target } of tenantDatabases()) {
      const columns = await withConn('migrator', target, (c) =>
        c.query<{ name: string; nullable: boolean }>(
          `select attname::text as name, not attnotnull as nullable from pg_attribute
            where attrelid = 'tenant.portal_links'::regclass and attnum > 0 and not attisdropped
            order by attnum`,
        ),
      );
      expect(
        columns.map((c) => c.name),
        id,
      ).toEqual([
        'tenant_id',
        'id',
        'token_hash',
        'record_type_id',
        'record_id',
        'role_id',
        'page_id',
        'param_name',
        'note',
        'expires_at',
        'revoked_at',
        'created_by',
        'created_at',
      ]);
      expect(
        columns.filter((c) => c.nullable).map((c) => c.name),
        id,
      ).toEqual(optional);
      // A null tenant is refused by row security before the column is looked at.
      const required = columns.map((c) => c.name).filter((n) => !optional.includes(n));
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, number | string> = {};
        for (const name of required) out[name] = await put(c, rowOf(tenant, { [name]: null }));
        return out;
      });
      expect(got, id).toEqual(
        Object.fromEntries(required.map((n) => [n, n === 'tenant_id' ? DENIED : NOT_NULL])),
      );
    }
  });

  it('give a new link its creation time, not revoked and without a note', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        await put(c, rowOf(tenant));
        return c.query(
          `select note, revoked_at, created_at = now() as now, expires_at > now() as open
             from tenant.portal_links`,
        );
      });
      expect(rows, id).toEqual([{ note: null, revoked_at: null, now: true, open: true }]);
    }
  });
});

describe('the keys of tenant.portal_links', () => {
  it('refuse one token hash twice in a tenant and allow it in two', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { token_hash: String(rowOf(a).token_hash) };
      try {
        const own = await inTenant(
          'client',
          target,
          a,
          async (c) => [
            await put(c, rowOf(a, same)),
            await put(c, rowOf(a, same)),
            await put(c, rowOf(a)),
          ],
          true,
        );
        // Tenant A's row is stored by now, and tenant B may still hold the same hash.
        const theirs = await inTenant('client', target, b, (c) => put(c, rowOf(b, same)));
        expect([...own, theirs], id).toEqual([1, UNIQUE, 1, 1]);
      } finally {
        await purge(target, a);
      }
    }
  });

  it('are the indexes of the design, each starting with tenant_id, and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string; uniq: boolean }>(
          `select i.indexrelid::regclass::text as name, pg_get_indexdef(i.indexrelid) as def,
                  i.indisunique as uniq
             from pg_index i where i.indrelid = 'tenant.portal_links'::regclass`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.portal_links'::regclass in (conrelid, confrelid)`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [
          r.name.replace(/^tenant\./, ''),
          `${r.uniq ? 'unique ' : ''}${r.def.replace(/^.* USING /, '')}`,
        ]),
      );
      expect(defs, id).toEqual({
        portal_links_pkey: 'unique btree (tenant_id, id)',
        portal_links_token_key: 'unique btree (tenant_id, token_hash)',
        portal_links_record_idx: 'btree (tenant_id, record_type_id, record_id)',
        portal_links_creator_idx: 'btree (tenant_id, created_by, created_at)',
      });
      expect(fks, id).toEqual([]);
    }
  });

  // With a row or two every index that starts with tenant_id costs the same and the planner's
  // choice hangs on the statistics other files left. So the tenant has many links here, and the
  // statistics are taken with them in the table.
  it('serve the lookup by tenant and token hash from portal_links_token_key', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = rowOf(tenant);
      try {
        await inTenant(
          'client',
          target,
          tenant,
          async (c) => {
            await put(c, row);
            await c.query(
              `insert into tenant.portal_links
                 (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id,
                  param_name, expires_at, created_by)
               select tenant_id, gen_random_uuid(), md5(n::text), record_type_id, record_id,
                      role_id, page_id, param_name, expires_at, created_by
                 from tenant.portal_links, generate_series(1, 500) n`,
            );
          },
          true,
        );
        await withConn('migrator', target, (c) => c.query('analyze tenant.portal_links'));
        const { plan, found } = await inTenant('client', target, tenant, async (c) => {
          await c.query('set local enable_seqscan = off');
          const lookup = `select id::text as id from tenant.portal_links
                           where tenant_id = $1::uuid and token_hash = $2`;
          const params = [tenant, row.token_hash];
          return {
            plan: JSON.stringify(await c.query(`explain (format json) ${lookup}`, params)),
            found: await c.query(lookup, params),
          };
        });
        expect(plan, id).toContain('portal_links_token_key');
        expect(plan, id).not.toContain('Seq Scan');
        expect(found, id).toEqual([{ id: row.id }]);
      } finally {
        await purge(target, tenant);
      }
    }
  });
});

describe('isolation of tenant.portal_links', () => {
  it('has row security enabled and forced, with a policy', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ rls: boolean; forced: boolean; policies: number }>(
          `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
             from pg_class c where c.oid = 'tenant.portal_links'::regclass`,
        ),
      );
      expect(rows, id).toHaveLength(1);
      expect(rows[0], id).toMatchObject({ rls: true, forced: true });
      expect(rows[0]?.policies, id).toBeGreaterThan(0);
    }
  });

  it('tenant B neither reads, updates, deletes nor inserts a link of tenant A; without a tenant nobody does', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const row = rowOf(a);
      /** What a context reaches of A's row, by its id and with no condition at all. */
      const reach = (tenant: string | null) =>
        inTenant('client', target, tenant, async (c) => {
          const n = (text: string, params: unknown[] = []) => countOrCode(c, text, params);
          const changed = (what: string) => `with x as (${what} returning 1)
                                             select count(*)::int as n from x`;
          return {
            all: await n(COUNT),
            byHash: await n(`${COUNT} where tenant_id = $1::uuid and token_hash = $2`, [
              a,
              row.token_hash,
            ]),
            updated: await n(changed('update tenant.portal_links set revoked_at = now()')),
            deleted: await n(changed('delete from tenant.portal_links')),
            inserted: await put(c, rowOf(a)),
          };
        });
      try {
        expect(await inTenant('client', target, a, (c) => put(c, row), true), id).toBe(1);
        const nothing = { all: 0, byHash: 0, updated: 0, deleted: 0, inserted: DENIED };
        expect(await reach(b), `${id}: tenant B`).toEqual(nothing);
        expect(await reach(null), `${id}: no tenant`).toEqual(nothing);
        // The same statements do reach the row in its own context.
        expect(await reach(a), `${id}: tenant A`).toEqual({
          all: 1,
          byHash: 1,
          updated: 1,
          deleted: 1,
          inserted: 1,
        });
      } finally {
        await purge(target, a);
      }
    }
  });

  it('a purge of tenant A leaves no link of A and every link of B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      try {
        for (const tenant of [a, b]) {
          await inTenant(
            'client',
            target,
            tenant,
            async (c) => {
              for (let i = 0; i < 2; i += 1) await put(c, rowOf(tenant));
              await put(c, rowOf(tenant, { revoked_at: '2026-01-01T00:00:00Z' }));
            },
            true,
          );
          expect(await inTenant('client', target, tenant, count), id).toBe(3);
        }
        await purge(target, a);
        expect(await inTenant('client', target, a, count), id).toBe(0);
        expect(await inTenant('client', target, b, count), id).toBe(3);
      } finally {
        await purge(target, a);
        await purge(target, b);
      }
    }
  });
});

it('a restore keeps the live links: tenant.portal_links is a keep table', () => {
  expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
});
