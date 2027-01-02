// `tenants.list` with keyset paging (step T11BS01, docs/design/part-11.md 2.18 and 4.2): the two
// orders walked by cursor, bad cursors, offset paging, every filter, search by hostname, id and
// literal text, and the summary fields. Other test files make tenants at the same time, so every
// assertion is scoped by this file's own token or by a filter only its rows match.
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

const app = staffApp();

interface Summary {
  id: string;
  name: string;
  subdomain: string;
  status: string;
  planKey: string;
  createdAt?: string;
  region?: string;
  databaseId?: string;
  lastActiveDay?: string;
}
interface Page {
  tenants: Summary[];
  total: number;
  nextCursor: string | null;
}

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A tenant of the test database with the given name and, when given, `created_at`. */
async function tenant(
  name: string,
  createdAt?: string,
  opts: Parameters<typeof createTestTenant>[0] = {},
): Promise<string> {
  const made = await createTestTenant(opts);
  await sql(
    `update platform.tenants set name = $2, created_at = coalesce($3::timestamptz, created_at)
      where id = $1::uuid`,
    [made.tenantId, name, createdAt ?? null],
  );
  return made.tenantId;
}

/**
 * Takes databases a case registered out of the registry again, also when it failed: no connection leads
 * to them, and every other file of the run reads the list. Their tenants stay as closed ones of `main`.
 */
const removeDatabases = (ids: string[]) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query(
      `update platform.tenants set database_id = 'main' where database_id = any($1::text[])`,
      [ids],
    );
    await c.query('delete from platform.database_versions where database_id = any($1::text[])', [
      ids,
    ]);
    await c.query('delete from platform.databases where id = any($1::text[])', [ids]);
    await c.query('commit');
  });

describe('tenants.list', () => {
  let owner: StaffTestSession;
  const list = async (input: Record<string, unknown>): Promise<Page> => {
    const res = await app.call('tenants.list', input, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Page;
  };

  beforeAll(async () => {
    owner = await signInStaff('owner');
  });

  it('has both indexes, valid, in the test database', async () => {
    const rows = await sql(
      `select c.relname, i.indisvalid from pg_index i
         join pg_class c on c.oid = i.indexrelid
        where c.relname in ('tenants_created_idx', 'tenants_name_idx') order by c.relname`,
    );
    expect(rows).toEqual([
      { relname: 'tenants_created_idx', indisvalid: true },
      { relname: 'tenants_name_idx', indisvalid: true },
    ]);
  });

  it('walks every tenant once by cursor, in each order', async () => {
    const token = unique('walk');
    // Two share one millisecond (they differ in microseconds), two share one lower(name), one
    // starts with a non-ASCII capital, one name holds the cursor's separator.
    const names: [string, string][] = [
      [`Émile ${token}`, '2021-03-04 05:06:07.123401+00'],
      [`émile ${token}`, '2021-03-04 05:06:07.123402+00'],
      [`alpha ${token}`, '2021-03-04 05:06:07.123403+00'],
      [`ALPHA ${token}`, '2021-03-04 05:06:07.123403+00'],
      [`beta|gamma ${token}`, '2021-03-04 05:06:08+00'],
      [`Zulu ${token}`, '2020-01-01 00:00:00+00'],
      [`mid ${token}`, '2022-06-01 12:00:00.5+00'],
    ];
    for (const [name, at] of names) await tenant(name, at);

    for (const sort of ['created_desc', 'name_asc'] as const) {
      const order = sort === 'created_desc' ? 'created_at desc, id desc' : 'lower(name), id';
      const expected = (
        await sql(
          `select id::text as id from platform.tenants where name like $1 order by ${order}`,
          [`%${token}%`],
        )
      ).map((r) => (r as { id: string }).id);
      expect(expected).toHaveLength(names.length);

      const seen: string[] = [];
      let cursor: string | null = null;
      let added: string | null = null;
      for (let i = 0; i < 20; i++) {
        const page = await list({ search: token, sort, limit: 2, ...(cursor ? { cursor } : {}) });
        expect(page.tenants.length).toBeLessThanOrEqual(2);
        expect(page.total).toBeGreaterThanOrEqual(names.length);
        seen.push(...page.tenants.map((t) => t.id));
        if (!added) {
          // A tenant made in the middle of the walk appears at most once.
          added = await tenant(`${sort === 'name_asc' ? 'nu' : 'new'} ${token}`);
        }
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect(cursor).toBeNull();
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.filter((id) => expected.includes(id))).toEqual(expected);
      expect(seen.filter((id) => id === added).length).toBeLessThanOrEqual(1);
      // Rename the walk's extra tenant out of the token so the next walk starts from the same set.
      await sql('update platform.tenants set name = $2 where id = $1::uuid', [added, 'gone']);
    }
  });

  it('refuses a cursor of another sort, one that is no base64 and one with a bad id', async () => {
    const token = unique('cur');
    for (let i = 0; i < 3; i++) await tenant(`cursor ${i} ${token}`);
    const first = await list({ search: token, limit: 1 });
    expect(first.nextCursor).toEqual(expect.any(String));
    const bad = [
      { search: token, sort: 'name_asc', cursor: first.nextCursor },
      { search: token, cursor: 'not base64!' },
      {
        search: token,
        cursor: Buffer.from('created_desc|2021-03-04 05:06:07.1234+00|not-an-id').toString(
          'base64url',
        ),
      },
      {
        search: token,
        cursor: Buffer.from(`created_desc|2021-02-30 05:06:07+00|${crypto.randomUUID()}`).toString(
          'base64url',
        ),
      },
      {
        search: token,
        cursor: Buffer.from(`by_size|x|${crypto.randomUUID()}`).toString('base64url'),
      },
      {
        // A NUL byte cannot be a PostgreSQL text value: refused, never a 500 from the query.
        search: token,
        sort: 'name_asc',
        cursor: Buffer.from(`name_asc|a\0b|${crypto.randomUUID()}`).toString('base64url'),
      },
    ];
    for (const input of bad) {
      const res = await app.call('tenants.list', input, owner.cookie);
      expect(res.status, JSON.stringify(input)).toBe(422);
      expect(JSON.stringify(res.data)).toContain('invalid_cursor');
      expect(JSON.stringify(res.data)).toContain('"cursor"');
    }
    // The cursor of its own sort is taken.
    const second = await list({ search: token, limit: 1, cursor: first.nextCursor });
    expect(second.tenants).toHaveLength(1);
    expect(second.tenants[0]?.id).not.toBe(first.tenants[0]?.id);
  });

  it('pages by offset without a cursor, and total counts the filter and search', async () => {
    const token = unique('off');
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await tenant(`offset ${i} ${token}`));
    await tenant(`offset closed ${token}`, undefined, { status: 'closed' });
    const pages = [
      await list({ search: token, status: 'active', limit: 2, offset: 0 }),
      await list({ search: token, status: 'active', limit: 2, offset: 2 }),
      await list({ search: token, status: 'active', limit: 2, offset: 4 }),
    ];
    expect(pages.map((p) => p.total)).toEqual([5, 5, 5]);
    expect(pages.map((p) => p.tenants.length)).toEqual([2, 2, 1]);
    expect(pages[0]?.nextCursor).toEqual(expect.any(String));
    expect(pages[2]?.nextCursor).toBeNull();
    const seen = pages.flatMap((p) => p.tenants.map((t) => t.id));
    expect(new Set(seen)).toEqual(new Set(ids));
    expect((await list({ search: token })).total).toBe(6);
    // `offset` is ignored when a cursor is given.
    const cursor = pages[0]?.nextCursor;
    const viaCursor = await list({ search: token, status: 'active', limit: 2, offset: 4, cursor });
    expect(viaCursor.tenants.map((t) => t.id)).toEqual(pages[1]?.tenants.map((t) => t.id));
  });

  it('narrows by status, plan, region and database, combined with the search', async () => {
    const token = unique('flt');
    const plain = await tenant(`plain ${token}`);
    const closed = await tenant(`closed ${token}`, undefined, { status: 'closed' });

    const planKey = `plan_${token}`;
    await sql(`insert into platform.plans (key, name) values ($1, 'Filter test')`, [planKey]);
    const planned = await tenant(`planned ${token}`, undefined, { planKey });

    const databaseId = `db${token}`;
    const regionDb = `rg${token}`;
    try {
      const inDatabase = await tenant(`database ${token}`, undefined, {
        database: databaseId,
        status: 'closed',
      });

      const region = `region-${token}`;
      await sql(`insert into platform.databases (id, region, note) values ($1, $2, 'list test')`, [
        regionDb,
        region,
      ]);
      const inRegion = await tenant(`region ${token}`, undefined, {
        database: regionDb,
        status: 'closed',
      });

      const ids = async (input: Record<string, unknown>) =>
        (await list({ search: token, ...input })).tenants.map((t) => t.id).sort();
      expect(await ids({})).toEqual([plain, closed, planned, inDatabase, inRegion].sort());
      expect(await ids({ status: 'closed' })).toEqual([closed, inDatabase, inRegion].sort());
      expect(await ids({ status: 'active' })).toEqual([plain, planned].sort());
      expect(await ids({ planKey })).toEqual([planned]);
      expect(await ids({ databaseId })).toEqual([inDatabase]);
      expect(await ids({ region })).toEqual([inRegion]);
      expect(await ids({ region, status: 'active' })).toEqual([]);
      expect((await list({ search: token, status: 'closed' })).total).toBe(3);
    } finally {
      await removeDatabases([databaseId, regionDb]);
    }
  });

  it('searches by an extra hostname, by the exact id and treats %, _ and \\ literally', async () => {
    const token = unique('srch');
    const hostTag = unique('h');
    const hosted = await tenant(`hosted ${token}`);
    await sql(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
       values ($1, $2::uuid, 'custom', 'pending')`,
      [`shop.${hostTag}.example.test`, hosted],
    );
    const byHost = await list({ search: hostTag.toUpperCase() });
    expect(byHost.tenants.map((t) => t.id)).toEqual([hosted]);
    expect(byHost.total).toBe(1);

    const byId = await list({ search: ` ${hosted} ` });
    expect(byId.tenants.map((t) => t.id)).toEqual([hosted]);

    const abc = await tenant(`${token}abc`);
    const underscore = await tenant(`${token}a_c`);
    const thousand = await tenant(`${token}1000`);
    // No name gets a `%`: tenants.test.ts expects a search for `%` to find nothing at all.
    const backslash = await tenant(`${token}a\\b`);
    const ids = async (search: string) => (await list({ search })).tenants.map((t) => t.id).sort();
    expect(await ids(`${token}a_c`)).toEqual([underscore]);
    expect(await ids(`${token}abc`)).toEqual([abc]);
    expect(await ids(`${token}100%`)).toEqual([]);
    expect(await ids(`${token}100`)).toEqual([thousand]);
    expect(await ids(`${token}1000`)).toEqual([thousand]);
    expect(await ids(`${token}a\\b`)).toEqual([backslash]);
    expect(await ids(`${token}a\\`)).toEqual([backslash]);
  });

  it('sets createdAt, region, databaseId and the last day with api_calls', async () => {
    const token = unique('sum');
    const active = await tenant(`active ${token}`, '2023-04-05 06:07:08.123456+00');
    const idle = await tenant(`idle ${token}`, '2023-04-05 06:07:09+00');
    await sql(
      `insert into platform.usage_daily (tenant_id, day, metric, value) values
         ($1::uuid, '2026-01-03', 'api_calls', 5),
         ($1::uuid, '2026-01-05', 'api_calls', 2),
         ($1::uuid, '2026-01-09', 'storage_bytes', 9),
         ($2::uuid, '2026-01-09', 'storage_bytes', 9)`,
      [active, idle],
    );
    const [region] = (await sql(`select region from platform.databases where id = 'main'`)) as {
      region: string;
    }[];
    const page = await list({ search: token });
    const byId = new Map(page.tenants.map((t) => [t.id, t]));
    expect(byId.get(active)).toMatchObject({
      createdAt: '2023-04-05T06:07:08.123Z',
      region: region?.region,
      databaseId: 'main',
      lastActiveDay: '2026-01-05',
    });
    expect(byId.get(idle)).toMatchObject({
      createdAt: '2023-04-05T06:07:09.000Z',
      region: region?.region,
      databaseId: 'main',
    });
    expect(byId.get(idle)).not.toHaveProperty('lastActiveDay');
  });
});
