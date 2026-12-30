// What step S008 built and the frozen contract tests leave open (docs/contracts/tenancy.md):
// what `erp_admin` holds in a tenant database (§1.1, §1.7), who may run the functions of
// `tenant_fn` (§2.2, §2.5), what `purge_tenant` deletes (§2.5), the size limit of `files`
// (§2.3), and that the Drizzle definitions describe the tables the migrations made.
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import * as drizzleTenant from '../../src/schema/tenant.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const BASE = ['audit_log', 'files', 'outbox', 'user_roles'];
const TABLES = `
  select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by c.relname`;
const SET = `select set_config('app.tenant_id', $1, true)`;
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string }) => String(e.code),
  );

describe('the database role erp_admin in a tenant database', () => {
  // Effective table privileges, grants to PUBLIC included.
  const HELD = `
    select r::text as role, v || ' on tenant.' || c.relname as privilege
      from pg_class c join pg_namespace n on n.oid = c.relnamespace,
           unnest(array['erp_client', 'erp_admin']) r,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                        'TRUNCATE', 'REFERENCES', 'TRIGGER']) v
     where n.nspname = 'tenant' and c.relkind in ('r', 'p')
       and has_table_privilege(r, c.oid, v)`;
  const FUNCTIONS = `
    select p.proname::text as name, p.prosecdef as definer,
           coalesce(array_to_string(p.proconfig, ';'), '') as config,
           (select string_agg(r.rolname::text, ',' order by r.rolname) from pg_roles r
             where r.rolname like 'erp\\_%' and has_function_privilege(r.oid, p.oid, 'EXECUTE')
           ) as may_run
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'tenant_fn' and p.proname in ('protect', 'purge_tenant')
     order by p.proname`;
  const ROLE = `
    select r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
             or has_database_privilege(r.oid, current_database(), 'CREATE') as powerful,
           (select count(*)::int from pg_auth_members m where m.member = r.oid) as member_of,
           (select count(*)::int from pg_class c where c.relowner = r.oid)
             + (select count(*)::int from pg_proc p where p.proowner = r.oid)
             + (select count(*)::int from pg_namespace n where n.nspowner = r.oid) as owned
      from pg_roles r where r.rolname = current_user`;

  // The tables of the record index are derived: staff may read them, never write them
  // (docs/design/part-01.md §3.2, migration 0111). The tenant's device setting is the tenant's
  // own choice: staff only read it (docs/design/part-13.md §3, migration 1300); so are the three
  // tables of offline use (docs/design/part-21.md §3.1, migration 2100), its design pack (QDSN.3,
  // migration 0060) its sign-in policy (docs/design/part-05.md §3.4, tenant migration 0500) and its network
  // allow-list (docs/design/part-12.md §3.2, tenant migration 1215).
  const ADMIN_READ_ONLY = [
    'record_index',
    'record_index_v2',
    'record_index_fields',
    'device_settings',
    'signin_policy',
    'network_policy',
    'ai_conversations',
    'ai_messages',
    'ai_proposals',
    'design_settings',
    'offline_settings',
    'offline_working_sets',
    'offline_devices',
  ];
  const readOnlyForAdmin = (privilege: string) =>
    ADMIN_READ_ONLY.some((t) => privilege.endsWith(` on tenant.${t}`)) &&
    !privilege.startsWith('SELECT ');
  // Advertising (migrations 4112, 4114 and 4116): only erp_client deletes a plan, a version, a change
  // of the journal, a figure, a reading or a day of a platform's fee; staff never do.
  const ADMIN_NO_DELETE = [
    'ads_plans',
    'ads_plan_versions',
    'ads_changes',
    'ads_figures',
    'ads_reads',
    'ads_platform_fee_days',
  ].map((t) => `DELETE on tenant.${t}`);

  it('holds on tenant tables what erp_client holds, minus writes to the record index and deletes of the advertising journal and figures (§1.7)', async () => {
    for (const db of tenantDatabases()) {
      const rows = await withConn('migrator', db.target, (c) => c.query(HELD));
      const of = (role: string) =>
        rows.filter((r) => r.role === role).map((r) => String(r.privilege));
      const client = of('erp_client');
      expect(client, db.id).toContain('INSERT on tenant.audit_log');
      expect(client, db.id).toContain('SELECT on tenant.audit_log');
      expect(client, db.id).toContain('SELECT on tenant.audit_log_v2');
      expect(client, db.id).toContain('INSERT on tenant.record_index');
      expect(client, db.id).toEqual(expect.arrayContaining(ADMIN_NO_DELETE));
      expect(of('erp_admin').sort(), db.id).toEqual(
        client.filter((p) => !readOnlyForAdmin(p) && !ADMIN_NO_DELETE.includes(p)).sort(),
      );
      expect(
        of('erp_admin')
          .filter((p) => ADMIN_READ_ONLY.some((t) => p.endsWith(` on tenant.${t}`)))
          .sort(),
        db.id,
      ).toEqual([
        'SELECT on tenant.ai_conversations',
        'SELECT on tenant.ai_messages',
        'SELECT on tenant.ai_proposals',
        'SELECT on tenant.design_settings',
        'SELECT on tenant.device_settings',
        'SELECT on tenant.network_policy',
        'SELECT on tenant.offline_devices',
        'SELECT on tenant.offline_settings',
        'SELECT on tenant.offline_working_sets',
        'SELECT on tenant.record_index',
        'SELECT on tenant.record_index_fields',
        'SELECT on tenant.record_index_v2',
        'SELECT on tenant.signin_policy',
      ]);
      expect(
        of('erp_admin')
          .filter((p) => p.endsWith(' on tenant.audit_log'))
          .sort(),
        db.id,
      ).toEqual(['INSERT on tenant.audit_log', 'SELECT on tenant.audit_log']);
      // T11A: the dated twin is append-only in the same way (§1.4, §1.7).
      expect(
        of('erp_admin')
          .filter((p) => p.endsWith(' on tenant.audit_log_v2'))
          .sort(),
        db.id,
      ).toEqual(['INSERT on tenant.audit_log_v2', 'SELECT on tenant.audit_log_v2']);
      expect(client.filter((p) => p.endsWith(' on tenant.audit_log_v2')).sort(), db.id).toEqual([
        'INSERT on tenant.audit_log_v2',
        'SELECT on tenant.audit_log_v2',
      ]);
    }
  });

  it('has no special attribute, is a member of no role and owns nothing (§1.1)', async () => {
    const targets: DbTarget[] = ['platform', ...tenantDatabases().map((d) => d.target)];
    for (const target of targets) {
      const rows = await withConn('admin', target, (c) => c.query(ROLE));
      expect(rows, target).toEqual([{ powerful: false, member_of: 0, owned: 0 }]);
    }
  });

  it('may run purge_tenant and nobody but the owner may run protect (§2.2, §2.5)', async () => {
    for (const db of tenantDatabases()) {
      const rows = await withConn('migrator', db.target, (c) => c.query(FUNCTIONS));
      expect(rows, db.id).toEqual([
        {
          name: 'protect',
          definer: false,
          config: 'search_path=pg_catalog, pg_temp',
          may_run: 'erp_migrator',
        },
        {
          name: 'purge_tenant',
          // It runs as the owner for every caller, so its search path is fixed.
          definer: true,
          config: 'search_path=pg_catalog, pg_temp',
          may_run: 'erp_admin,erp_migrator',
        },
      ]);
      const refused = await withConn('admin', db.target, (c) =>
        codeOf(c.query(`select tenant_fn.protect('tenant.files')`)),
      );
      expect(refused, db.id).toBe(DENIED);
    }
  });
});

describe('tenant_fn.purge_tenant (§2.5)', () => {
  const a = newTenantId();
  const b = newTenantId();
  // Rows per table that the connection reaches with `tenant` set.
  const counts = (target: DbTarget, tenant: string): Promise<Record<string, number>> =>
    inTenant('migrator', target, tenant, async (c) => {
      const out: Record<string, number> = {};
      for (const { name } of await c.query<{ name: string }>(TABLES)) {
        const [row] = await c.query<{ n: number }>(`select count(*)::int as n from ${tbl(name)}`);
        out[name] = row?.n ?? -1;
      }
      return out;
    });
  const seed = async (c: SqlRunner, tenant: string, only?: string[]): Promise<void> => {
    for (const [table, factory] of Object.entries(tenantRows)) {
      if (only !== undefined && !only.includes(table)) continue;
      const made = factory(tenant);
      for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
        const { text, params } = insertSql(p.table, p.row);
        await c.query(text, params);
      }
    }
  };

  beforeAll(async () => {
    for (const { target } of tenantDatabases()) {
      for (const t of [a, b]) await inTenant('migrator', target, t, (c) => seed(c, t), true);
    }
  });
  afterAll(async () => {
    for (const t of [a, b]) await purgeTenant(t);
  });

  it('deletes every row of that tenant in every table and no row of another tenant', async () => {
    const before: Record<string, Record<string, number>> = {};
    for (const { id, target } of tenantDatabases()) {
      const mine = await counts(target, a);
      expect(Object.keys(mine), id).toEqual(expect.arrayContaining(BASE));
      expect(
        Object.entries(mine).filter(([, n]) => n < 1),
        `${id}: tables without a seeded row`,
      ).toEqual([]);
      before[id] = await counts(target, b);
    }
    await purgeTenant(a);
    for (const { id, target } of tenantDatabases()) {
      const left = Object.entries(await counts(target, a)).filter(([, n]) => n !== 0);
      expect(left, `${id}: rows of the purged tenant`).toEqual([]);
      expect(await counts(target, b), `${id}: rows of the other tenant`).toEqual(before[id]);
    }
  });

  it('leaves the tenant of the calling transaction as it was', async () => {
    for (const { id, target } of tenantDatabases()) {
      const seen = await inTenant('admin', target, b, async (c) => {
        const rows = `select count(*)::int as n from ${tbl('user_roles')}`;
        const [before] = await c.query(rows);
        await c.query('select tenant_fn.purge_tenant($1::uuid)', [newTenantId()]);
        const [setting] = await c.query(`select current_setting('app.tenant_id', true) as value`);
        const [after] = await c.query(rows);
        return { setting: setting?.value, before: Number(before?.n), after: Number(after?.n) };
      });
      expect(seen.setting, id).toBe(b);
      expect(seen.before, id).toBeGreaterThan(0);
      expect(seen.after, id).toBe(seen.before);
    }
  });

  // T06AS01: the two tenant tables of the change feed (migration 0600). `change_log` is split
  // into parts of schema `feed_part`; the purge deletes through the parent.
  it('clears the change log and the feed epoch of that tenant, and of no other (T06A)', async () => {
    const FEED = ['change_log', 'change_feed_epoch'];
    const c = newTenantId();
    const d = newTenantId();
    const own = (conn: SqlRunner, tenant: string): Promise<number[]> =>
      Promise.all(
        FEED.map(async (table) => {
          const [row] = await conn.query(
            `select count(*)::int as n from ${tbl(table)} where tenant_id = $1::uuid`,
            [tenant],
          );
          return Number(row?.n);
        }),
      );
    try {
      for (const { id, target } of tenantDatabases()) {
        const seen = await withConn('migrator', target, async (conn) => {
          for (const t of [c, d]) {
            await conn.query('begin');
            await conn.query(SET, [t]);
            await seed(conn, t, FEED);
            await conn.query('commit');
          }
          const counts = async (t: string) => {
            await conn.query('begin');
            await conn.query(SET, [t]);
            const n = await own(conn, t);
            await conn.query('commit');
            return n;
          };
          const before = [await counts(c), await counts(d)];
          await conn.query('select tenant_fn.purge_tenant($1::uuid)', [c]);
          return { before, after: [await counts(c), await counts(d)] };
        });
        expect(seen.before, `${id}: seeded`).toEqual([
          [1, 1],
          [1, 1],
        ]);
        expect(seen.after, `${id}: after the purge of one tenant`).toEqual([
          [0, 0],
          [1, 1],
        ]);
      }
    } finally {
      for (const t of [c, d]) await purgeTenant(t);
    }
  });

  // Probe tables exist only inside the transaction, which is rolled back.
  it('deletes rows that reference each other, whatever the order of the table names', async () => {
    const tenant = newTenantId();
    const cols =
      'tenant_id uuid not null, id int not null, parent int, primary key (tenant_id, id)';
    const ref = (t: string) =>
      `foreign key (tenant_id, parent) references ${tbl(t)} (tenant_id, id)`;
    // [table, the table its rows reference]: a child after and before its parent, and a tree.
    const probes: [string, string | null][] = [
      ['s008_probe_a', null],
      ['s008_probe_a_child', 's008_probe_a'],
      ['s008_probe_z', null],
      ['s008_probe_b_child', 's008_probe_z'],
      ['s008_probe_tree', 's008_probe_tree'],
    ];
    for (const { id, target } of tenantDatabases()) {
      const left = await inTenant('migrator', target, tenant, async (c) => {
        for (const [table, parent] of probes) {
          await c.query(`create table ${tbl(table)} (${cols}${parent ? `, ${ref(parent)}` : ''})`);
          await c.query(`select tenant_fn.protect('${tbl(table)}')`);
          await c.query(`insert into ${tbl(table)} values ($1::uuid, 1, null)`, [tenant]);
          await c.query(`insert into ${tbl(table)} values ($1::uuid, 2, 1)`, [tenant]);
        }
        await c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
        await c.query(SET, [tenant]);
        const rows: number[] = [];
        for (const [table] of probes) {
          const [row] = await c.query(`select count(*)::int as n from ${tbl(table)}`);
          rows.push(Number(row?.n));
        }
        return rows;
      });
      expect(left, id).toEqual(probes.map(() => 0));
    }
  });
});

describe('tenant.files (§2.3)', () => {
  const INSERT = `
    insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
    values ($1::uuid, $2::uuid, 'test', 'application/octet-stream', $3::int,
            decode(repeat('00', $3::int), 'hex'))`;

  it('takes 524288 bytes and refuses one more', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, tenant, async (c) => [
        await codeOf(c.query(INSERT, [tenant, newId(), 524288])),
        await codeOf(c.query(INSERT, [tenant, newId(), 524289])),
      ]);
      // 23514: check_violation.
      expect(codes, id).toEqual(['accepted', '23514']);
    }
  });
});

describe('the Drizzle definitions of packages/db/src/schema/tenant.ts', () => {
  // [name, type, not null, has a default] per column, as JSON text. The type is spelled as
  // PostgreSQL prints it (`format_type`); a default is one the database fills in (a generated
  // column too: PostgreSQL keeps its expression as the column's default).
  const CATALOG = `
    select c.relname::text as name,
           (select json_agg(json_build_array(a.attname, format_type(a.atttypid, a.atttypmod),
                                             a.attnotnull, a.atthasdef) order by a.attname)
              from pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)::text as columns,
           (select string_agg(a.attname::text, ',' order by k.pos)
              from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
              join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
             where i.indrelid = c.oid and i.indisprimary) as key,
           coalesce((select string_agg(o.conname::text, ',' order by o.conname)
                       from pg_constraint o
                      where o.conrelid = c.oid and o.contype = 'c'), '') as checks
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'tenant' and c.relkind in ('r', 'p')`;
  const defined = Object.values(drizzleTenant)
    .filter((t): t is PgTable => is(t, PgTable))
    .map((t) => getTableConfig(t));

  it('cover the four base tables, all in schema tenant', () => {
    expect(defined.map((t) => t.name)).toEqual(expect.arrayContaining(BASE));
    expect(defined.filter((t) => t.schema !== 'tenant').map((t) => t.name)).toEqual([]);
  });

  it('match the columns, primary key and checks of the real tables', async () => {
    for (const db of tenantDatabases()) {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string; columns: string; key: string; checks: string }>(CATALOG),
      );
      for (const t of defined) {
        const real = rows.find((r) => r.name === t.name);
        expect(real, `${db.id}: tenant.${t.name} does not exist`).toBeDefined();
        const described = {
          columns: t.columns
            .map((c) => [
              c.name,
              c.getSQLType(),
              c.notNull,
              c.default !== undefined || c.generated !== undefined,
            ])
            .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
          key: t.primaryKeys.map((k) => k.columns.map((c) => c.name).join(',')).join(';'),
          checks: t.checks
            .map((c) => c.name)
            .sort()
            .join(','),
        };
        const found = {
          columns: (JSON.parse(real?.columns ?? '[]') as unknown[][]).sort((x, y) =>
            String(x[0]).localeCompare(String(y[0])),
          ),
          key: real?.key,
          checks: real?.checks,
        };
        expect(described, `${db.id}: tenant.${t.name}`).toEqual(found);
      }
    }
  });
});
