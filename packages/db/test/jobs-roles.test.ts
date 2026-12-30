// T02AS02: the role `erp_dispatch`, schema `jobs` and its policies (docs/contracts/tenancy.md
// §1.4, §1.8; docs/design/part-02.md sections 3 and 5). Runs in every tenant database of the run
// (`pnpm test:split`: two tenant databases and a platform database of its own).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { DbTarget, SqlRunner } from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';
import { authDb, currentDbRole, getTenantDb, platformApi, setDbRole } from '../src/index.ts';
import { closeConnections, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  setDbRole('client');
  await closeConnections();
  vi.resetModules();
});

const DENIED = '42501';
const DBS = tenantDatabases();

/** Answers 'ok' or the SQLSTATE of `fn`, in one transaction that is rolled back unless `commit`. */
async function attempt(
  role: 'client' | 'admin' | 'migrator' | 'dispatch',
  target: DbTarget,
  tenantId: string | null,
  fn: (conn: SqlRunner) => Promise<unknown>,
  commit = false,
): Promise<string> {
  return withConn(role, target, async (conn) => {
    await conn.query('begin');
    if (tenantId !== null) {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    }
    const result = await fn(conn).then(
      () => 'ok',
      (e: { code?: string }) => e.code ?? String(e),
    );
    await conn.query(result === 'ok' && commit ? 'commit' : 'rollback');
    return result;
  });
}

const pointer = (tenantId: string, topic = 'test.created') =>
  `insert into jobs.due (tenant_id, outbox_id, topic)
   values ('${tenantId}', '${randomUUID()}', '${topic}')`;

// Everything granted to `who` (a role, or PUBLIC as 0) outside the system schemas and the
// scratch queue schemas of later tests: on schemas, tables, sequences, columns and functions.
const privilegesOf = (who: string): string => `
  with me as (select ${who === 'PUBLIC' ? '0::oid' : `(select oid from pg_roles where rolname = '${who}')`} as id),
       ns as (select oid, nspname::text as name from pg_namespace
               where nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
                 and nspname !~ '^pgboss_t_')
  select a.privilege_type || ' on schema ' || ns.name as privilege
    from me, ns join pg_namespace n on n.oid = ns.oid,
         aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
   where a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname
    from me, pg_class c join ns on ns.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault(
           (case c.relkind when 'S' then 'S' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname || '.' || t.attname
    from me, pg_attribute t join pg_class c on c.oid = t.attrelid
         join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || p.proname
    from me, pg_proc p join ns on ns.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = me.id
  union select 'default ' || d.defaclobjtype::text || ' ' || a.privilege_type
    from me, pg_default_acl d, aclexplode(d.defaclacl) a
   where a.grantee = me.id`;

// What the contract grants erp_dispatch in a tenant database, from the catalog.
const EXPECTED = `
  select 'USAGE on schema ' || s as privilege from unnest(array['jobs', 'pgboss']) s
  union select v || ' on ' || n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) v
   where n.nspname in ('jobs', 'pgboss') and c.relkind in ('r', 'p')
  union select 'USAGE on pgboss.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'pgboss' and c.relkind = 'S'
  union select 'EXECUTE on pgboss.' || p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pgboss'`;

const ROLE = `
  select r.rolsuper as superuser, r.rolbypassrls as bypassrls,
         r.rolcreaterole or r.rolcreatedb or r.rolreplication
           or has_database_privilege(r.oid, current_database(), 'CREATE') as powerful,
         (select count(*)::int from pg_auth_members m where m.member = r.oid) as member_of,
         (select count(*)::int from pg_auth_members m where m.roleid = r.oid) as members,
         (select count(*)::int from pg_class c where c.relowner = r.oid)
           + (select count(*)::int from pg_proc p where p.proowner = r.oid)
           + (select count(*)::int from pg_namespace n where n.nspowner = r.oid)
           + (select count(*)::int from pg_type t where t.typowner = r.oid) as owned
    from pg_roles r where r.rolname = current_user`;

const list = async (conn: SqlRunner, text: string): Promise<string[]> =>
  (await conn.query(text)).map((r) => String(r.privilege)).sort();

/** erp_dispatch on the platform database, whose URL it never has: the migrator's, other user. */
async function asDispatchOnPlatform<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const own = new URL(loadDbEnv('dispatch', commandEnv(undefined)).tenantUrls.main ?? '');
  const url = new URL(loadDbEnv('migrator', commandEnv(undefined)).platformUrl);
  url.username = own.username;
  url.password = own.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const platformDbName = new URL(
  loadDbEnv('migrator', commandEnv(undefined)).platformUrl,
).pathname.replace(/^\//, '');

describe('the database role erp_dispatch (tenancy.md §1.8)', () => {
  it.each(DBS.map((d) => [d.id, d] as const))(
    'is not superuser, has no BYPASSRLS, is a member of no role and owns nothing (%s)',
    async (_id, db) => {
      const rows = await withConn('dispatch', db.target, (c) => c.query(ROLE));
      expect(rows, db.id).toEqual([
        { superuser: false, bypassrls: false, powerful: false, member_of: 0, members: 0, owned: 0 },
      ]);
    },
  );

  it.each(DBS.map((d) => [d.id, d] as const))(
    'holds exactly USAGE on jobs and pgboss and the queue privileges there (%s)',
    async (_id, db) => {
      await withConn('migrator', db.target, async (conn) => {
        const expected = await list(conn, EXPECTED);
        expect(expected).toContain('INSERT on jobs.due');
        expect(expected).toContain('DELETE on pgboss.job');
        expect(expected.filter((p) => p.startsWith('EXECUTE on pgboss.')).length).toBeGreaterThan(
          0,
        );
        expect(await list(conn, privilegesOf('erp_dispatch')), db.id).toEqual(expected);
        // Through PUBLIC: only PostgreSQL's default USAGE on schema public, as for every role.
        expect(await list(conn, privilegesOf('PUBLIC')), db.id).toEqual(['USAGE on schema public']);
      });
    },
  );

  it('holds nothing on the platform database', async () => {
    await withConn('migrator', 'platform', async (conn) => {
      if (DBS.some((d) => d.name === platformDbName)) return; // one database: covered above
      expect(await list(conn, privilegesOf('erp_dispatch'))).toEqual([]);
    });
  });

  it('gets 42501 on every table of tenant, tenant_part, platform, staff and auth, in every database', async () => {
    const TABLES = `
      select format('%I.%I', n.nspname, c.relname) as name
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('tenant', 'tenant_part', 'platform', 'staff', 'auth')
         and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`;
    let seen = 0;
    for (const db of DBS) {
      const tables = await withConn('migrator', db.target, (c) => c.query(TABLES));
      expect(tables.length, db.id).toBeGreaterThan(0);
      await withConn('dispatch', db.target, async (conn) => {
        for (const { name } of tables) {
          for (const text of [`select 1 from ${name} limit 1`, `delete from ${name}`]) {
            const code = await conn.query(text).then(
              () => 'ok',
              (e: { code?: string }) => e.code,
            );
            expect(code, `${db.id}: ${text}`).toBe(DENIED);
          }
          seen++;
        }
      });
    }
    if (!DBS.some((d) => d.name === platformDbName)) {
      const tables = await withConn('migrator', 'platform', (c) => c.query(TABLES));
      expect(tables.length).toBeGreaterThan(0);
      await asDispatchOnPlatform(async (sql) => {
        for (const { name } of tables) {
          const code = await sql.unsafe(`select 1 from ${String(name)} limit 1`).then(
            () => 'ok',
            (e: { code?: string }) => e.code,
          );
          expect(code, `platform: ${String(name)}`).toBe(DENIED);
          seen++;
        }
      });
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('holds EXECUTE on no function of tenant_fn or platform_api, and cannot purge a tenant', async () => {
    const FUNCTIONS = `
      select count(*)::int as all, count(*) filter (where
               has_function_privilege('erp_dispatch', p.oid, 'EXECUTE'))::int as runnable
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('tenant_fn', 'platform_api')`;
    const targets: DbTarget[] = [...DBS.map((d) => d.target), 'platform'];
    let all = 0;
    for (const target of targets) {
      const [row] = await withConn('migrator', target, (c) => c.query(FUNCTIONS));
      expect(row?.runnable, target).toBe(0);
      all += Number(row?.all);
    }
    expect(all).toBeGreaterThan(0);
    for (const db of DBS) {
      const code = await attempt('dispatch', db.target, null, (c) =>
        c.query('select tenant_fn.purge_tenant($1::uuid)', [newTenantId()]),
      );
      expect(code, db.id).toBe(DENIED);
    }
  });
});

describe('pointers in jobs.due (design section 3, tenancy.md §1.4)', () => {
  it.each(DBS.map((d) => [d.id, d] as const))(
    'the app roles insert only for the tenant set, and touch nothing else of the queue (%s)',
    async (_id, db) => {
      const a = newTenantId();
      const b = newTenantId();
      for (const role of ['client', 'admin'] as const) {
        const as = (tenant: string | null, fn: (c: SqlRunner) => Promise<unknown>) =>
          attempt(role, db.target, tenant, fn);
        expect(await as(a, (c) => c.query(pointer(a))), `${role} own tenant`).toBe('ok');
        expect(await as(a, (c) => c.query(pointer(b))), `${role} other tenant`).toBe(DENIED);
        expect(await as(null, (c) => c.query(pointer(a))), `${role} no tenant`).toBe(DENIED);
        expect(await as('', (c) => c.query(pointer(a))), `${role} empty tenant`).toBe(DENIED);
        expect(
          await as(a, (c) => c.query(`${pointer(a)} returning seq`)),
          `${role} returning`,
        ).toBe(DENIED);
        for (const text of [
          'select count(*) from jobs.due',
          'update jobs.due set run_at = now()',
          `update jobs.due set tenant_id = '${a}'`,
          'delete from jobs.due',
          'select count(*) from jobs.failures',
          'select count(*) from jobs.schedules',
          'select count(*) from jobs.workers',
          `insert into jobs.workers (id, kind, queues, started_at, seen_at)
           values ('${randomUUID()}', 'worker', '{}', now(), now())`,
          'select count(*) from pgboss.job',
          'select count(*) from pgboss.queue',
        ]) {
          expect(await as(a, (c) => c.query(text)), `${role}: ${text}`).toBe(DENIED);
        }
      }
      // A pointer of topic job.staff.* starts a job that runs as the admin role.
      expect(await attempt('client', db.target, a, (c) => c.query(pointer(a, 'job.staff.x')))).toBe(
        DENIED,
      );
      expect(await attempt('admin', db.target, a, (c) => c.query(pointer(a, 'job.staff.x')))).toBe(
        'ok',
      );
      expect(await attempt('admin', db.target, a, (c) => c.query(pointer(b, 'job.staff.x')))).toBe(
        DENIED,
      );
    },
  );

  it.each(DBS.map((d) => [d.id, d] as const))(
    'erp_migrator inserts a pointer only for the tenant set (%s)',
    async (_id, db) => {
      const a = newTenantId();
      const b = newTenantId();
      expect(await attempt('migrator', db.target, a, (c) => c.query(pointer(a)))).toBe('ok');
      expect(await attempt('migrator', db.target, a, (c) => c.query(pointer(b)))).toBe(DENIED);
      expect(await attempt('migrator', db.target, null, (c) => c.query(pointer(a)))).toBe(DENIED);
    },
  );

  it.each(DBS.map((d) => [d.id, d] as const))(
    'erp_dispatch reads and deletes the pointers of two tenants (%s)',
    async (_id, db) => {
      const a = newTenantId();
      const b = newTenantId();
      expect(await attempt('client', db.target, a, (c) => c.query(pointer(a)), true)).toBe('ok');
      expect(
        await attempt('admin', db.target, b, (c) => c.query(pointer(b, 'job.staff.x')), true),
      ).toBe('ok');
      await withConn('dispatch', db.target, async (conn) => {
        const read = await conn.query(
          'select tenant_id::text as tenant, topic from jobs.due where tenant_id = any($1::uuid[]) order by topic',
          [[a, b]],
        );
        expect(read).toEqual([
          { tenant: b, topic: 'job.staff.x' },
          { tenant: a, topic: 'test.created' },
        ]);
        const moved = await conn.query(
          'update jobs.due set tries = tries + 1 where tenant_id = any($1::uuid[]) returning seq',
          [[a, b]],
        );
        expect(moved).toHaveLength(2);
        const deleted = await conn.query(
          'delete from jobs.due where tenant_id = any($1::uuid[]) returning tenant_id',
          [[a, b]],
        );
        expect(deleted).toHaveLength(2);
      });
    },
  );
});

describe('the guard of migration 0201', () => {
  it('stops with "role <name> is missing: run pnpm db:setup" when the role does not exist', async () => {
    const file = readFileSync(
      new URL('../migrations/tenant/0201_jobs_tables.sql', import.meta.url),
      'utf8',
    );
    const body = file.replace(/^(\s*--[^\n]*\n)*/, '');
    const guard = /^do \$\$[\s\S]*?\$\$;/.exec(body)?.[0];
    expect(guard).toContain("raise exception 'role erp_dispatch is missing: run pnpm db:setup'");
    const name = `erp_absent_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const db = DBS[0];
    if (!db) throw new Error('no tenant database');
    const error = await withConn('migrator', db.target, (c) =>
      c.query(String(guard).replaceAll('erp_dispatch', name)),
    ).then(
      () => null,
      (e: Error) => e.message,
    );
    expect(error).toBe(`role ${name} is missing: run pnpm db:setup`);
    // With the real name the guard passes.
    await withConn('migrator', db.target, (c) => c.query(String(guard)));
  });
});

describe('the role "dispatch" in @erp/db', () => {
  afterEach(() => setDbRole('client'));

  it('is refused by every way to tenant, platform or sign-in data', () => {
    const tenantId = newTenantId();
    expect(() => getTenantDb(tenantId, 'dispatch')).toThrow(TypeError);
    expect(() => setDbRole('dispatch')).toThrow(TypeError);
    expect(currentDbRole()).toBe('client');
    expect(() => platformApi('dispatch')).toThrow(TypeError);
    expect(() => authDb('dispatch')).toThrow(TypeError);
  });

  it('connects to the tenant databases with withConn, never to the platform', async () => {
    for (const db of DBS) {
      const rows = await withConn('dispatch', db.target, (c) =>
        c.query('select current_user::text as me'),
      );
      expect(rows).toEqual([{ me: 'erp_dispatch' }]);
    }
    await expect(withConn('dispatch', 'platform', async () => 1)).rejects.toThrow(TypeError);
  });
});
