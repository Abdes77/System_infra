// TS6CS01: `platform_api.database_tenants` and its index (platform migrations 3021 and 3022,
// docs/contracts/tenancy.md §3): the active tenants of one database in pages. The rows of the page
// and index cases are written in a transaction that is rolled back: an active tenant of a database
// this run does not have must not be seen by the files that walk every tenant.
import { describe, expect, it } from 'vitest';
import { type DbRole, PlatformApiError, type SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { withConn } from '../src/testing.ts';

const DATABASE = `dbt${newId().replaceAll('-', '').slice(-12)}`;
const FN = 'platform_api.database_tenants($1::text, $2::uuid, $3::int)';

/** Runs `fn` as the migrator on the platform database, in a transaction that is rolled back. */
const rolledBack = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/** Writes database `DATABASE` with `n` active tenants, and one closed one; the active ids, sorted. */
async function seed(c: SqlRunner, n: number): Promise<string[]> {
  await c.query(`insert into platform.databases (id, region, note) values ($1, 'eu', 'test')`, [
    DATABASE,
  ]);
  await c.query('insert into platform.plans (key, name) values ($1, $1)', [DATABASE]);
  const active = Array.from({ length: n }, () => newId()).sort();
  const closed = newId();
  // Written from the last id to the first, so the order of the answer is not that of the rows.
  for (const id of [...active].reverse().concat(closed)) {
    await c.query(
      `insert into platform.tenants
         (id, name, subdomain, status, region, database_id, plan_key, closed_at)
       values ($1::uuid, 'database_tenants', $2, $3, 'eu', $4, $4, $5::timestamptz)`,
      [
        id,
        `t${id.replaceAll('-', '').slice(-14)}`,
        id === closed ? 'closed' : 'active',
        DATABASE,
        id === closed ? new Date().toISOString() : null,
      ],
    );
  }
  return active;
}

const call = async (c: SqlRunner, after: string | null, lim: number): Promise<string[]> =>
  (await c.query(`select id::text from ${FN} as id`, [DATABASE, after, lim])).map((r) =>
    String(r.id),
  );

describe('platform_api.database_tenants', () => {
  it('is security definer with pg_temp last, owned by the migrator, granted by name to erp_client and erp_admin only', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.prosecdef as definer, pg_get_userbyid(p.proowner)::text as owner,
                array_to_string(p.proconfig, ';') as config,
                array(select case when a.grantee = 0 then 'public'
                                  else pg_get_userbyid(a.grantee)::text end
                        from aclexplode(p.proacl) a order by 1) as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname = 'database_tenants'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      definer: true,
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
    });
    expect(rows[0]?.grantees).toEqual(['erp_admin', 'erp_client', 'erp_migrator']);
  });

  it('tenants-pages: ascending, `after` exclusive, at most `lim`, and the pages together name every active tenant once', async () => {
    await rolledBack(async (c) => {
      const ids = await seed(c, 5);
      expect(await call(c, null, 1000)).toEqual(ids);
      expect(await call(c, null, 5)).toEqual(ids);
      expect(await call(c, null, 2)).toEqual(ids.slice(0, 2));
      expect(await call(c, ids[1] as string, 2)).toEqual(ids.slice(2, 4));
      expect(await call(c, ids[3] as string, 2)).toEqual(ids.slice(4));
      expect(await call(c, ids[4] as string, 2)).toEqual([]);
      // `after` need not be a tenant of the database: the page starts above it all the same.
      expect(await call(c, '00000000-0000-7000-8000-000000000000', 1)).toEqual(ids.slice(0, 1));
      expect(await call(c, 'ffffffff-ffff-ffff-ffff-ffffffffffff', 1)).toEqual([]);
    });
  });

  it('tenants-limit: 0, 1001 and null raise INVALID_LIMIT; 1 and 1000 are taken', async () => {
    for (const role of ['client', 'admin'] satisfies DbRole[]) {
      const api = platformApi(role);
      for (const limit of [0, -1, 1001, null as unknown as number]) {
        const error = await api.database_tenants(DATABASE, null, limit).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error, `${role} ${limit}`).toBeInstanceOf(PlatformApiError);
        expect((error as PlatformApiError).code).toBe('INVALID_LIMIT');
      }
      for (const limit of [1, 1000]) {
        expect(await api.database_tenants(DATABASE, null, limit)).toEqual([]);
      }
    }
  });

  it('tenants-index: the index exists and is valid, and the query of the function is answered from it', async () => {
    const [index] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select i.indisvalid as valid, i.indisready as ready, pg_get_indexdef(i.indexrelid) as def
           from pg_index i where i.indexrelid = to_regclass('platform.tenants_database_idx')`,
      ),
    );
    expect(index).toEqual({
      valid: true,
      ready: true,
      def: 'CREATE INDEX tenants_database_idx ON platform.tenants USING btree (database_id, status, id)',
    });

    await rolledBack(async (c) => {
      await seed(c, 1);
      // Beside it 2,000 tenants of 20 further databases: in a table of a few rows every index costs
      // the same and the plan is chance. Counted by `analyze`; rolled back with the rest.
      const databases = Array.from({ length: 20 }, (_, i) => `${DATABASE}x${i}`);
      await c.query(
        `insert into platform.databases (id, region, note)
         select d, 'eu', 'test' from unnest($1::text[]) d`,
        [databases],
      );
      const ids = Array.from({ length: 2_000 }, () => newId());
      await c.query(
        `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
         select x.id, 'database_tenants', 'x' || right(replace(x.id::text, '-', ''), 14), 'eu',
                ($2::text[])[1 + x.n % 20], $3
           from unnest($1::uuid[]) with ordinality as x (id, n)`,
        [ids, databases, DATABASE],
      );
      await c.query('analyze platform.tenants');
      // The query as the function holds it, with its arguments as parameters.
      const [fn] = await c.query<{ body: string }>(
        `select prosrc as body from pg_proc
          where oid = 'platform_api.database_tenants(text, uuid, int)'::regprocedure`,
      );
      const query = /return query\s+(select[^;]+);/.exec(String(fn?.body))?.[1];
      expect(query, 'the query of the function').toBeDefined();
      const text = (query as string)
        .replaceAll('p_database_id', '$1')
        .replaceAll('p_after', '$2')
        .replaceAll('p_lim', '$3');
      await c.query('set local search_path = pg_catalog, platform');
      await c.query('set local enable_seqscan = off');
      // For so few rows a bitmap of the same index and a sort cost as much as the ordered scan.
      await c.query('set local enable_bitmapscan = off');
      const plan = await c.query(`explain (costs off) ${text}`, [DATABASE, null, 1000]);
      const lines = plan.map((r) => String(r['QUERY PLAN'])).join('\n');
      expect(lines).toMatch(/Index (Only )?Scan using tenants_database_idx on tenants/);
      // All three columns narrow the scan, and the index gives the order: nothing is sorted.
      const cond = /Index Cond: (.*)/.exec(lines)?.[1];
      for (const column of ['database_id =', 'status =', 'id >']) expect(cond).toContain(column);
      expect(lines).not.toContain('Sort');
    });
  });
});
