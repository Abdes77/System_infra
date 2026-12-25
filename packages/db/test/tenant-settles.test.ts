// TWS9F1S01: `platform_api.tenant_settles` and `platform_api.settling_tenants` (platform migration
// 4534, docs/contracts/tenancy.md §3): their grants, and the closed tenants of one database in pages.
// The rows are written in a transaction that is rolled back. That "began to remove rows" means the
// deletion's own mark: packages/server-admin/test/lifecycle/settles.test.ts.
import { describe, expect, it } from 'vitest';
import { type DbRole, PlatformApiError, type SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { withConn } from '../src/testing.ts';

const DATABASE = `sta${newId().replaceAll('-', '').slice(-12)}`;

async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

async function tenant(c: SqlRunner, status: 'active' | 'closed', begun = false): Promise<string> {
  const id = newId();
  await c.query(
    `insert into platform.tenants
       (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     values ($1::uuid, 'settles', $2, $3, 'eu', $4, $4, case when $3 = 'closed' then now() end)`,
    [id, `t${id.replaceAll('-', '').slice(-14)}`, status, DATABASE],
  );
  if (begun) {
    await c.query(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
      [newId(), id],
    );
  }
  return id;
}

describe('platform_api.tenant_settles and settling_tenants', () => {
  it('are security definer with pg_temp last, owned by the migrator, granted by name to erp_client and erp_admin only', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer,
                pg_get_userbyid(p.proowner)::text as owner, array_to_string(p.proconfig, ';') as config,
                array(select case when a.grantee = 0 then 'public'
                                  else pg_get_userbyid(a.grantee)::text end
                        from aclexplode(p.proacl) a order by 1) as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname in ('tenant_settles', 'settling_tenants')
          order by 1`,
      ),
    );
    const same = {
      definer: true,
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
      grantees: ['erp_admin', 'erp_client', 'erp_migrator'],
    };
    expect(rows).toEqual([
      { name: 'settling_tenants', ...same },
      { name: 'tenant_settles', ...same },
    ]);
  });

  it('name the closed tenants whose rows may still be written, page by page', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.databases (id, region, note) values ($1, 'eu', 'test')`, [
        DATABASE,
      ]);
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [DATABASE]);
      const closed: string[] = [];
      for (let n = 0; n < 5; n += 1) closed.push(await tenant(c, 'closed'));
      closed.sort();
      const active = await tenant(c, 'active');
      const removed = await tenant(c, 'closed', true);
      const page = async (after: string | null, limit: number, database = DATABASE) =>
        (
          await c.query(
            'select id::text from platform_api.settling_tenants($1::text, $2::uuid, $3::int) as id',
            [database, after, limit],
          )
        ).map((r) => String(r.id));
      expect(await page(null, 1000)).toEqual(closed);
      expect(await page(null, 2)).toEqual(closed.slice(0, 2));
      expect(await page(closed[1] as string, 2)).toEqual(closed.slice(2, 4));
      expect(await page(closed[4] as string, 2)).toEqual([]);
      expect(await page(null, 1000, `${DATABASE}x`)).toEqual([]);

      const settles = async (id: string | null) =>
        (await c.query('select platform_api.tenant_settles($1::uuid) as yes', [id]))[0]?.yes;
      for (const id of [...closed, active]) expect(await settles(id)).toBe(true);
      for (const id of [removed, newId(), null]) expect(await settles(id)).toBe(false);
    });
  });

  it('both app roles call them; a limit of 0, 1001 or null raises INVALID_LIMIT', async () => {
    for (const role of ['client', 'admin'] satisfies DbRole[]) {
      const api = platformApi(role);
      expect(await api.tenant_settles(newId())).toBe(false);
      expect(await api.settling_tenants(DATABASE, null, 1000)).toEqual([]);
      for (const limit of [0, -1, 1001, null as unknown as number]) {
        const error = await api.settling_tenants(DATABASE, null, limit).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error, `${role} ${limit}`).toBeInstanceOf(PlatformApiError);
        expect((error as PlatformApiError).code).toBe('INVALID_LIMIT');
      }
    }
  });
});
