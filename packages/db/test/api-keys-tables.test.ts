// The tables of API keys (T09AS01, docs/design/part-09.md section 3.1): the tenant table
// `api_keys` of migration 0900, written as erp_client inside a tenant context, and
// `platform.api_key_hours` with its three functions of platform migration 0901, called as
// erp_client. Each check refuses a bad value; the add counts every call, also two at the same
// moment, and keeps five addresses; a read answers one tenant only; the prune removes what is
// older than 100 days, at most 5,000 rows a call.
import { describe, expect, it } from 'vitest';
import { type DbRole, type JsonObject, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

/** The factory's valid row of `api_keys` for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows.api_keys;
  if (make === undefined) throw new Error('no row factory for api_keys');
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
  const { text, params } = insertSql('api_keys', row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};

describe('the table api_keys', () => {
  const hex = 'a1'.repeat(32);
  const bad: [string, JsonObject][] = [
    ['an empty name', { name: '' }],
    ['a name of 101 characters', { name: 'n'.repeat(101) }],
    ['an empty secret hash', { secret_hash: '' }],
    ['a secret hash of 63 characters', { secret_hash: hex.slice(1) }],
    ['a secret hash of 65 characters', { secret_hash: `${hex}a` }],
    ['a secret hash with capitals', { secret_hash: hex.toUpperCase() }],
    ['a secret hash that is not hex', { secret_hash: `${hex.slice(1)}g` }],
    ['an unknown status', { status: 'expired' }],
    ['an empty status', { status: '' }],
    ['version 0', { version: 0 }],
  ];
  it.each(bad)('refuses %s', async (_what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) => code(c, rowOf(tenant, over)));
      expect(got, id).toBe(CHECK);
    }
  });

  it('accepts every valid value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (over: JsonObject) => out.push(await code(c, rowOf(tenant, over)));
        await ok({ name: 'n' });
        await ok({ name: 'é'.repeat(100) });
        await ok({ status: 'revoked', revoked_at: new Date().toISOString(), revoked_by: newId() });
        await ok({ status: 'active', expires_at: new Date().toISOString() });
        await ok({ version: 1 });
        return out;
      });
      expect(done, id).toEqual([1, 1, 1, 1, 1]);
    }
  });

  it('gives the defaults of the design; audited_until is the UTC hour in any session time zone', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      // Kolkata is 5 h 30 ahead of UTC: the start of its hour is never the start of a UTC hour.
      const row = await inTenant('client', target, tenant, async (c) => {
        await c.query(`set local time zone 'Asia/Kolkata'`);
        const { text, params } = insertSql('api_keys', rowOf(tenant));
        return (
          await c.query(
            `${text} returning status, version, expires_at, revoked_at, revoked_by,
                     audited_until = date_trunc('hour', now(), 'UTC') as utc_hour,
                     created_at = now() as stamped`,
            params,
          )
        )[0];
      });
      expect(row, id).toEqual({
        status: 'active',
        version: 1,
        expires_at: null,
        revoked_at: null,
        revoked_by: null,
        utc_hour: true,
        stamped: true,
      });
    }
  });

  it('refuses a second key of one id in one tenant, not in another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const keyId = newId();
    for (const { id, target } of tenantDatabases()) {
      const first = await inTenant('client', target, a, async (c) => [
        await code(c, rowOf(a, { id: keyId })),
        await code(c, rowOf(a, { id: keyId })),
      ]);
      expect(first, id).toEqual([1, UNIQUE]);
      const other = await inTenant('client', target, b, (c) => code(c, rowOf(b, { id: keyId })));
      expect(other, id).toBe(1);
    }
  });

  it('has its primary key on tenant_id first, no foreign key, the list index and forced protection', async () => {
    for (const { id, target } of tenantDatabases()) {
      const [row] = await withConn('migrator', target, (c) =>
        c.query(
          `select (select array_agg(a.attname::text order by k.n) from pg_index i
                     cross join lateral unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  (select indexdef::text from pg_indexes
                    where schemaname = 'tenant' and indexname = 'api_keys_active_idx') as list,
                  c.relrowsecurity as rls, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'api_keys'`,
        ),
      );
      expect({ ...row, list: String(row?.list).replace(/^.* USING /, '') }, id).toEqual({
        key: ['tenant_id', 'id'],
        fks: 0,
        list: 'btree (tenant_id, status, created_at DESC)',
        rls: true,
        forced: true,
      });
    }
  });

  it('a key of tenant A is unseen and unchanged in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const keys = (tenant: string) =>
        inTenant('client', target, tenant, (c) =>
          c.query('select x::text as r from tenant.api_keys x order by 1'),
        );
      const row = rowOf(a);
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          const { text, params } = insertSql('api_keys', row);
          await c.query(text, params);
        },
        true,
      );
      try {
        const held = await keys(a);
        expect(held, id).toHaveLength(1);
        expect(await keys(b), id).toEqual([]);
        const writes = await inTenant(
          'client',
          target,
          b,
          async (c) => [
            (await c.query(`update tenant.api_keys set status = 'revoked' returning 1`)).length,
            (
              await c.query(
                'update tenant.api_keys set name = $2 where id = $1::uuid returning 1',
                [row.id, 'taken'],
              )
            ).length,
            (await c.query('delete from tenant.api_keys returning 1')).length,
          ],
          true,
        );
        expect(writes, id).toEqual([0, 0, 0]);
        expect(await inTenant('client', target, b, (c) => code(c, rowOf(a))), id).toBe('42501');
        expect(await keys(a), id).toEqual(held);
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

// ---------- platform.api_key_hours and platform_api.api_key_usage_* ----------

const NAMES = ['api_key_usage_add', 'api_key_usage_of', 'api_key_usage_prune'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
/** The start of the UTC hour `back` hours before now. */
const hourAgo = (back = 0): Date => new Date((Math.floor(Date.now() / HOUR) - back) * HOUR);
/** Every row of one tenant, as the migrator reads it, by key and hour. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      `select x::text as r from platform.api_key_hours x where x.tenant_id = $1::uuid
        order by x.key_id, x.hour`,
      [tenantId],
    )
  ).map((r) => String(r.r));
/** Writes a row of a given age as the migrator: no waiting. */
const seed = (tenantId: string, keyId: string, hour: Date) =>
  sql(
    `insert into platform.api_key_hours (tenant_id, key_id, hour, calls)
     values ($1::uuid, $2::uuid, $3::timestamptz, 1)`,
    [tenantId, keyId, hour.toISOString()],
  );
const all = (tenantId: string) =>
  pa().api_key_usage_of(tenantId, hourAgo(24 * 33), new Date(Date.now() + DAY));

describe('platform.api_key_hours and its functions, as erp_client', () => {
  it('has the columns and the primary key of the design and references the tenant', async () => {
    const columns = await sql(
      `select column_name::text as name, data_type::text as type, is_nullable::text as nullable,
              column_default::text as def
         from information_schema.columns
        where table_schema = 'platform' and table_name = 'api_key_hours' order by ordinal_position`,
    );
    const col = (name: string, type: string, def: string | null = null) => ({
      name,
      type,
      nullable: 'NO',
      def,
    });
    expect(columns).toEqual([
      col('tenant_id', 'uuid'),
      col('key_id', 'uuid'),
      col('hour', 'timestamp with time zone'),
      col('calls', 'integer', '0'),
      col('errors', 'integer', '0'),
      col('addresses', 'ARRAY', `'{}'::text[]`),
    ]);
    const constraints = await sql(
      `select pg_get_constraintdef(o.oid)::text as def from pg_constraint o
        where o.conrelid = 'platform.api_key_hours'::regclass and o.contype in ('p', 'f')
        order by o.contype desc`,
    );
    expect(constraints.map((r) => r.def)).toEqual([
      'PRIMARY KEY (tenant_id, key_id, hour)',
      'FOREIGN KEY (tenant_id) REFERENCES platform.tenants(id)',
    ]);
  });

  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'api\\_key\\_%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('run no SQL built from text, and each statement names the one tenant it was given', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosrc as src
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'api\\_key\\_%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      const src = String(r.src);
      expect(src, String(r.name)).not.toMatch(/\bexecute\b|\bformat\s*\(|\bquote_/i);
      // A read or a delete compares the tenant id for each use of the table; the insert writes it.
      const uses = src.match(/\bfrom platform\.api_key_hours\b/g)?.length ?? 0;
      const bound = src.match(/\btenant_id = p_tenant_id\b/g)?.length ?? 0;
      expect(bound, String(r.name)).toBe(uses);
      if (uses === 0) expect(src).toMatch(/values \(\s*p_tenant_id,/);
    }
  });

  it('erp_client has no privilege on platform.api_key_hours', async () => {
    const t = await createTestTenant();
    for (const text of [
      'select 1 from platform.api_key_hours',
      `insert into platform.api_key_hours (tenant_id, key_id, hour)
       values ('${t.tenantId}', '${newId()}', now())`,
      'update platform.api_key_hours set calls = calls',
      'delete from platform.api_key_hours',
      'truncate platform.api_key_hours',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe('42501');
    }
    const [grant] = await sql(
      `select bool_or(has_table_privilege('erp_client', 'platform.api_key_hours', p)) as any
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                           'TRIGGER']) p`,
    );
    expect(grant?.any).toBe(false);
  });

  it('add makes one row per key and hour and adds calls and errors to it', async () => {
    const t = await createTestTenant();
    const [key, other] = [newId(), newId()];
    const [now, before] = [hourAgo(0), hourAgo(1)];
    await pa().api_key_usage_add(t.tenantId, key, now, 1, 0, null);
    await pa().api_key_usage_add(t.tenantId, key, now, 4, 2, null);
    await pa().api_key_usage_add(t.tenantId, key, before, 0, 0, null);
    await pa().api_key_usage_add(t.tenantId, other, now, 7, 7, null);
    const found = await all(t.tenantId);
    expect(found).toHaveLength(3);
    expect(found).toEqual(
      expect.arrayContaining([
        { keyId: key, hour: before, calls: 0, errors: 0, addresses: [] },
        { keyId: key, hour: now, calls: 5, errors: 2, addresses: [] },
        { keyId: other, hour: now, calls: 7, errors: 7, addresses: [] },
      ]),
    );
  });

  it('INVALID_HOUR unless the hour is a whole UTC hour, in any session time zone', async () => {
    const t = await createTestTenant();
    const key = newId();
    for (const off of [1, 1000, 60_000, 30 * 60_000]) {
      const hour = new Date(hourAgo(1).getTime() + off);
      expect(
        await failure(pa().api_key_usage_add(t.tenantId, key, hour, 1, 0, null)),
        `${off}`,
      ).toBe('INVALID_HOUR');
    }
    const call = (hour: string | null) =>
      failure(
        withConn('client', 'platform', async (c) => {
          await c.query(`set time zone 'Asia/Kolkata'`);
          try {
            await c.query(
              'select platform_api.api_key_usage_add($1::uuid, $2::uuid, $3::timestamptz, 1, 0, null)',
              [t.tenantId, key, hour],
            );
          } finally {
            await c.query('reset time zone');
          }
        }),
      );
    expect(await call(null)).toBe('P0001');
    expect(await call('infinity')).toBe('P0001');
    // A whole hour of Kolkata is half a UTC hour; a whole UTC hour is accepted there.
    expect(await call('2026-01-01 10:00:00')).toBe('P0001');
    expect(await rowsOf(t.tenantId)).toEqual([]);
    expect(await call('2026-01-01T10:00:00Z')).toBe('resolved');
    expect(await rowsOf(t.tenantId)).toHaveLength(1);
  });

  it('INVALID_COUNT for a negative or missing count', async () => {
    const t = await createTestTenant();
    const key = newId();
    for (const [calls, errors] of [
      [-1, 0],
      [0, -1],
      [null, 0],
      [0, null],
    ] as [number, number][]) {
      expect(
        await failure(pa().api_key_usage_add(t.tenantId, key, hourAgo(), calls, errors, null)),
        `${calls}/${errors}`,
      ).toBe('INVALID_COUNT');
    }
    expect(await rowsOf(t.tenantId)).toEqual([]);
  });

  it('keeps at most five addresses per row, each once and cut to 64 characters', async () => {
    const t = await createTestTenant();
    const key = newId();
    const hour = hourAgo(); // read once: the UTC hour may turn between two adds
    const add = (address: string | null) =>
      pa().api_key_usage_add(t.tenantId, key, hour, 1, 0, address);
    const long = 'x'.repeat(64);
    await add(null);
    await add(`${long}-first`);
    await add(`${long}-second`); // the same after the cut
    await add('192.0.2.1');
    await add('192.0.2.1');
    await add('2001:db8::1');
    await add('192.0.2.2');
    await add('192.0.2.3');
    await add('192.0.2.4'); // the sixth is not kept
    await add('192.0.2.1');
    await add(null);
    const [row] = await all(t.tenantId);
    expect(row?.addresses).toEqual([long, '192.0.2.1', '2001:db8::1', '192.0.2.2', '192.0.2.3']);
    expect(row?.calls).toBe(11);
  });

  it('two adds at the same moment for one key and hour both count', async () => {
    const t = await createTestTenant();
    const key = newId();
    const hour = hourAgo();
    let second: Promise<unknown> | undefined;
    // The first add holds its new row uncommitted while the second arrives.
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query(
        `select platform_api.api_key_usage_add($1::uuid, $2::uuid, $3::timestamptz, 1, 1,
           '192.0.2.1')`,
        [t.tenantId, key, hour.toISOString()],
      );
      second = pa().api_key_usage_add(t.tenantId, key, hour, 1, 0, '192.0.2.2');
      // Long enough for the second call to reach the database before the first commits.
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
    });
    await second;
    expect(await all(t.tenantId)).toEqual([
      { keyId: key, hour, calls: 2, errors: 1, addresses: ['192.0.2.1', '192.0.2.2'] },
    ]);
    await Promise.all(
      Array.from({ length: 8 }, () => pa().api_key_usage_add(t.tenantId, key, hour, 1, 0, null)),
    );
    expect((await all(t.tenantId))[0]?.calls).toBe(10);
  });

  it('of answers the hours from p_from up to but not p_to, by key and hour', async () => {
    const t = await createTestTenant();
    const keys = [newId(), newId()].sort();
    const [low, high] = keys as [string, string];
    const hours = [hourAgo(3), hourAgo(2), hourAgo(1)];
    const [h3, h2, h1] = hours as [Date, Date, Date];
    for (const hour of [h1, h3, h2]) {
      await seed(t.tenantId, high, hour);
      await seed(t.tenantId, low, hour);
    }
    const found = await pa().api_key_usage_of(t.tenantId, h3, h1);
    expect(found.map((r) => [r.keyId, r.hour])).toEqual([
      [low, h3],
      [low, h2],
      [high, h3],
      [high, h2],
    ]);
    expect(await pa().api_key_usage_of(t.tenantId, h2, h2), 'an empty range').toEqual([]);
  });

  it('of answers no row of another tenant', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const key = newId();
    const hour = hourAgo();
    await pa().api_key_usage_add(a.tenantId, key, hour, 1, 0, 'of-a');
    await pa().api_key_usage_add(b.tenantId, key, hour, 9, 9, 'of-b');
    await pa().api_key_usage_add(b.tenantId, newId(), hour, 3, 0, 'of-b');
    expect(await all(a.tenantId)).toEqual([
      { keyId: key, hour, calls: 1, errors: 0, addresses: ['of-a'] },
    ]);
    expect(await all(b.tenantId)).toHaveLength(2);
    expect(await all(newTenantId())).toEqual([]);
  });

  it('INVALID_RANGE over 35 days or when p_to is before p_from', async () => {
    const t = await createTestTenant();
    const from = new Date('2026-03-01T00:00:00Z');
    const to = (ms: number) => new Date(from.getTime() + ms);
    const of = (end: Date) => failure(pa().api_key_usage_of(t.tenantId, from, end));
    expect(await of(to(35 * DAY))).toBe('resolved');
    expect(await of(to(35 * DAY + 1))).toBe('INVALID_RANGE');
    expect(await of(to(36 * DAY))).toBe('INVALID_RANGE');
    expect(await of(to(-1))).toBe('INVALID_RANGE');
    expect(await of(from)).toBe('resolved');
    expect(
      await failure(
        sql(
          'select * from platform_api.api_key_usage_of($1::uuid, null, now())',
          [t.tenantId],
          'client',
        ),
      ),
    ).toBe('P0001');
  });

  it('prune deletes only the tenant’s rows older than 100 days', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const key = newId();
    const old = hourAgo(100 * 24 + 1);
    const young = hourAgo(100 * 24 - 2);
    const current = hourAgo();
    for (const tenant of [a, b]) {
      await seed(tenant.tenantId, key, old);
      await seed(tenant.tenantId, key, hourAgo(101 * 24));
      await seed(tenant.tenantId, key, young);
      await seed(tenant.tenantId, key, current);
    }
    const ofB = await rowsOf(b.tenantId);
    expect(await pa().api_key_usage_prune(a.tenantId)).toBe(2);
    const left = await sql(
      `select hour from platform.api_key_hours where tenant_id = $1::uuid order by hour`,
      [a.tenantId],
    );
    expect(left.map((r) => r.hour)).toEqual([young, current]);
    expect(await rowsOf(b.tenantId)).toEqual(ofB);
    expect(await pa().api_key_usage_prune(a.tenantId)).toBe(0);
    expect(await pa().api_key_usage_prune(newTenantId())).toBe(0);
  });

  it('prune deletes at most 5,000 rows a call', async () => {
    const t = await createTestTenant();
    await sql(
      `insert into platform.api_key_hours (tenant_id, key_id, hour, calls)
       select $1::uuid, $2::uuid, $3::timestamptz - n * '1 hour'::interval, 1
         from generate_series(1, 5003) n`,
      [t.tenantId, newId(), hourAgo(101 * 24).toISOString()],
    );
    expect(await pa().api_key_usage_prune(t.tenantId)).toBe(5000);
    expect(await rowsOf(t.tenantId)).toHaveLength(3);
    expect(await pa().api_key_usage_prune(t.tenantId)).toBe(3);
    expect(await rowsOf(t.tenantId)).toEqual([]);
  });
});
