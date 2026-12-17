// The tables of OAuth connections (TOAUS01, docs/design/part-37.md section 3, autobuild/SPEC.md
// Q37.61): the tenant table `integration_oauth` of migration 3740, written as erp_client inside a
// tenant context, and `platform.oauth_states` with its three functions of platform migration 3741,
// called as erp_client. Each check refuses a bad value; a state is stored only for an active
// tenant, at most 20 live at once; peek answers a fresh state without consuming it; take answers
// it once, never when it is older than 10 minutes or its tenant is not active.
import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type DbRole, type JsonObject, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

/** The factory's valid row of `integration_oauth` for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows.integration_oauth;
  if (make === undefined) throw new Error('no row factory for integration_oauth');
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
  const { text, params } = insertSql('integration_oauth', row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};

describe('the table integration_oauth', () => {
  const scopes = (n: number): string[] => Array.from({ length: n }, (_, i) => `scope.${i}`);
  const bad: [string, JsonObject][] = [
    ['an unknown flow', { flow: 'implicit' }],
    ['an empty flow', { flow: '' }],
    ['a failed code with capitals', { refresh_failed_code: 'Invalid_grant' }],
    ['a failed code with a dash', { refresh_failed_code: 'invalid-grant' }],
    ['an empty failed code', { refresh_failed_code: '' }],
    ['a failed code of 61 characters', { refresh_failed_code: 'c'.repeat(61) }],
    ['101 scopes', { scopes: scopes(101) }],
    ['version 0', { version: 0 }],
  ];
  it.each(bad)('refuses %s', async (_what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) => code(c, rowOf(tenant, over)));
      expect(got, id).toBe(CHECK);
    }
  });

  it('accepts every valid value at its limit, and a null connected_at', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (over: JsonObject) => out.push(await code(c, rowOf(tenant, over)));
        await ok({ flow: 'code', connected_at: null, connected_by: null, expires_at: null });
        await ok({ flow: 'client_credentials', scopes: scopes(100) });
        await ok({
          refresh_failed_code: 'c'.repeat(60),
          refresh_failed_at: new Date().toISOString(),
        });
        await ok({ refresh_failed_code: 'invalid_grant_2' });
        await ok({ refresh_lease_id: newId(), refresh_lease_until: new Date().toISOString() });
        await ok({ version: 1 });
        return out;
      });
      expect(done, id).toEqual([1, 1, 1, 1, 1, 1]);
    }
  });

  it('gives the defaults of the design: a new row is not connected', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql('integration_oauth', rowOf(tenant));
        await c.query(text, params);
        return (
          await c.query(
            `select scopes, version, connected_at, connected_by, expires_at, refreshed_at,
                    refresh_failed_at, refresh_failed_code, refresh_lease_id, refresh_lease_until,
                    updated_at is not null as stamped
               from tenant.integration_oauth`,
          )
        )[0];
      });
      expect(row, id).toEqual({
        scopes: [],
        version: 1,
        connected_at: null,
        connected_by: null,
        expires_at: null,
        refreshed_at: null,
        refresh_failed_at: null,
        refresh_failed_code: null,
        refresh_lease_id: null,
        refresh_lease_until: null,
        stamped: true,
      });
    }
  });

  it('refuses a second row of one connection in one tenant, not in another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const connection = newId();
    for (const { id, target } of tenantDatabases()) {
      const first = await inTenant('client', target, a, async (c) => [
        await code(c, rowOf(a, { connection_id: connection })),
        await code(c, rowOf(a, { connection_id: connection })),
      ]);
      expect(first, id).toEqual([1, UNIQUE]);
      const other = await inTenant('client', target, b, (c) =>
        code(c, rowOf(b, { connection_id: connection })),
      );
      expect(other, id).toBe(1);
    }
  });

  it('has its primary key on tenant_id first, no foreign key, the expiry index and protection', async () => {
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
                    where schemaname = 'tenant' and indexname = 'integration_oauth_expiry_idx')
                    as expiry,
                  c.relrowsecurity as rls, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'integration_oauth'`,
        ),
      );
      expect(
        {
          ...row,
          expiry: String(row?.expiry).replace(/^.* USING /, ''),
        },
        id,
      ).toEqual({
        key: ['tenant_id', 'connection_id'],
        fks: 0,
        expiry: 'btree (tenant_id, expires_at)',
        rls: true,
        forced: true,
      });
    }
  });

  it('a row written in tenant A is invisible in the context of tenant B; B cannot write A’s id', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const count = (tenant: string) =>
        inTenant('client', target, tenant, async (c) =>
          Number((await c.query('select count(*)::int as n from tenant.integration_oauth'))[0]?.n),
        );
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          const { text, params } = insertSql('integration_oauth', rowOf(a));
          await c.query(text, params);
        },
        true,
      );
      try {
        expect(await count(a), id).toBe(1);
        expect(await count(b), id).toBe(0);
        expect(await inTenant('client', target, b, (c) => code(c, rowOf(a))), id).toBe('42501');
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

// ---------- platform.oauth_states and platform_api.oauth_state_* ----------

const NAMES = ['oauth_state_peek', 'oauth_state_put', 'oauth_state_take'];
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
/** The SHA-256 (hex) of a fresh 32-byte state, as the start of a flow makes it. */
const stateHash = (): string => createHash('sha256').update(randomBytes(32)).digest('hex');
/** A sealed box as the secret box makes it (the content is opaque to the database). */
const box = (): JsonObject => ({ v: 1, iv: randomBytes(12).toString('base64'), data: newId() });
/** Every state row of one tenant, as text, to prove what changed. */
const statesOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      'select x::text as r from platform.oauth_states x where x.tenant_id = $1::uuid order by 1',
      [tenantId],
    )
  ).map((r) => String(r.r));
const hashesOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      'select state_hash from platform.oauth_states where tenant_id = $1::uuid order by 1',
      [tenantId],
    )
  ).map((r) => String(r.state_hash));
/** Sets the row back in time, as the migrator: no sleep. */
const age = (hash: string, minutes: number) =>
  sql(
    `update platform.oauth_states set created_at = now() - $2::int * '1 minute'::interval
      where state_hash = $1`,
    [hash, minutes],
  );

describe('the OAuth state functions, as erp_client', () => {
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
        where n.nspname = 'platform_api' and p.proname like 'oauth\\_state%' order by 1`,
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

  it('erp_client gets 42501 on platform.oauth_states for every verb', async () => {
    const t = await createTestTenant();
    for (const text of [
      'select 1 from platform.oauth_states',
      `insert into platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box)
       values ('${stateHash()}', '${t.tenantId}', '${newId()}', '{}')`,
      'update platform.oauth_states set connection_id = connection_id',
      'delete from platform.oauth_states',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe('42501');
    }
  });

  it('the table has the index of the design and no column for a state or verifier in clear', async () => {
    const [index] = await sql(
      `select indexdef::text as def from pg_indexes
        where schemaname = 'platform' and indexname = 'oauth_states_tenant_idx'`,
    );
    expect(String(index?.def).replace(/^.* USING /, '')).toBe('btree (tenant_id, created_at)');
    const columns = await sql(
      `select column_name::text as name, data_type::text as type from information_schema.columns
        where table_schema = 'platform' and table_name = 'oauth_states' order by ordinal_position`,
    );
    expect(columns).toEqual([
      { name: 'state_hash', type: 'text' },
      { name: 'tenant_id', type: 'uuid' },
      { name: 'connection_id', type: 'uuid' },
      { name: 'code_verifier_box', type: 'jsonb' },
      { name: 'created_at', type: 'timestamp with time zone' },
    ]);
  });

  it('put stores a state; peek answers it and leaves it; take answers it once, then nothing', async () => {
    const t = await createTestTenant();
    const [hash, connection, sealed] = [stateHash(), newId(), box()];
    await pa().oauth_state_put(hash, t.tenantId, connection, sealed);
    const stored = await statesOf(t.tenantId);
    expect(stored).toHaveLength(1);
    const want = { tenantId: t.tenantId, connectionId: connection, codeVerifierBox: sealed };

    expect(await pa().oauth_state_peek(hash)).toEqual(want);
    expect(await pa().oauth_state_peek(hash)).toEqual(want);
    expect(await statesOf(t.tenantId), 'peek consumes nothing').toEqual(stored);
    expect(await pa().oauth_state_peek(stateHash()), 'an unknown hash').toBeNull();
    expect(await pa().oauth_state_take(stateHash()), 'an unknown hash').toBeNull();
    expect(await statesOf(t.tenantId)).toEqual(stored);

    expect(await pa().oauth_state_take(hash)).toEqual(want);
    expect(await statesOf(t.tenantId), 'the taken row is gone').toEqual([]);
    expect(await pa().oauth_state_take(hash)).toBeNull();
    expect(await pa().oauth_state_peek(hash)).toBeNull();
  });

  it('a stored hash is never overwritten: a repeated put raises the unique violation', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const hash = stateHash();
    await pa().oauth_state_put(hash, a.tenantId, newId(), box());
    const held = await statesOf(a.tenantId);
    expect(await failure(pa().oauth_state_put(hash, a.tenantId, newId(), box()))).toBe(UNIQUE);
    expect(await failure(pa().oauth_state_put(hash, b.tenantId, newId(), box()))).toBe(UNIQUE);
    expect(await statesOf(a.tenantId)).toEqual(held);
    expect(await statesOf(b.tenantId)).toEqual([]);
  });

  it('TENANT_NOT_FOUND for an unknown or closed tenant', async () => {
    expect(await failure(pa().oauth_state_put(stateHash(), newTenantId(), newId(), box()))).toBe(
      'TENANT_NOT_FOUND',
    );
    const closed = await createTestTenant({ status: 'closed' });
    expect(await failure(pa().oauth_state_put(stateHash(), closed.tenantId, newId(), box()))).toBe(
      'TENANT_NOT_FOUND',
    );
    expect(await statesOf(closed.tenantId)).toEqual([]);
  });

  it('the checks refuse a hash that is not 64 lower-case hex and a box that is not a small object', async () => {
    const t = await createTestTenant();
    const hash = stateHash();
    for (const bad of ['', hash.slice(1), `${hash}0`, hash.toUpperCase(), `${hash.slice(1)}g`]) {
      expect(await failure(pa().oauth_state_put(bad, t.tenantId, newId(), box())), bad).toBe(CHECK);
    }
    const call = (value: unknown) =>
      failure(
        sql(
          'select platform_api.oauth_state_put($1, $2::uuid, $3::uuid, $4::text::jsonb)',
          [stateHash(), t.tenantId, newId(), JSON.stringify(value)],
          'client',
        ),
      );
    // A JSON null is a jsonb value that is not an object; an SQL null is refused by `not null`.
    for (const bad of [[], 'sealed', 1, null, { text: 'x'.repeat(2048 - 11) }]) {
      expect(await call(bad), JSON.stringify(bad).slice(0, 20)).toBe(CHECK);
    }
    expect(
      await failure(
        sql(
          'select platform_api.oauth_state_put($1, $2::uuid, $3::uuid, null::jsonb)',
          [stateHash(), t.tenantId, newId()],
          'client',
        ),
      ),
    ).toBe('23502');
    expect(await statesOf(t.tenantId)).toEqual([]);
    // `{"text": "..."}` is 12 bytes besides the text: 2,048 bytes in all is the limit.
    expect(await call({ text: 'x'.repeat(2048 - 12) })).toBe('resolved');
    expect(await statesOf(t.tenantId)).toHaveLength(1);
  });

  it('a 21st live state of a tenant raises OAUTH_STATE_LIMIT; other tenants are not counted', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    for (let i = 0; i < 20; i += 1)
      await pa().oauth_state_put(stateHash(), a.tenantId, newId(), box());
    const held = await statesOf(a.tenantId);
    expect(held).toHaveLength(20);
    expect(await failure(pa().oauth_state_put(stateHash(), a.tenantId, newId(), box()))).toBe(
      'OAUTH_STATE_LIMIT',
    );
    expect(await statesOf(a.tenantId)).toEqual(held);
    await pa().oauth_state_put(stateHash(), b.tenantId, newId(), box());
    expect(await statesOf(b.tenantId)).toHaveLength(1);
    // An expired state no longer counts: the next put removes it and stores the new one.
    const [old] = await hashesOf(a.tenantId);
    await age(String(old), 11);
    const fresh = stateHash();
    await pa().oauth_state_put(fresh, a.tenantId, newId(), box());
    const now = await hashesOf(a.tenantId);
    expect(now).toHaveLength(20);
    expect(now).not.toContain(old);
    expect(now).toContain(fresh);
  });

  it('put removes only its own tenant’s states older than 10 minutes', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [oldA, liveA, oldB] = [stateHash(), stateHash(), stateHash()];
    await pa().oauth_state_put(oldA, a.tenantId, newId(), box());
    await pa().oauth_state_put(liveA, a.tenantId, newId(), box());
    await pa().oauth_state_put(oldB, b.tenantId, newId(), box());
    await age(oldA, 11);
    await age(liveA, 9);
    await age(oldB, 11);
    const beforeB = await statesOf(b.tenantId);
    const next = stateHash();
    await pa().oauth_state_put(next, a.tenantId, newId(), box());
    expect(await hashesOf(a.tenantId)).toEqual([liveA, next].sort());
    expect(await statesOf(b.tenantId), 'B’s expired row stays until B puts').toEqual(beforeB);
  });

  it('a state made 11 minutes ago: peek answers nothing; take deletes it and answers nothing', async () => {
    const t = await createTestTenant();
    const [hash, edge] = [stateHash(), stateHash()];
    await pa().oauth_state_put(hash, t.tenantId, newId(), box());
    await pa().oauth_state_put(edge, t.tenantId, newId(), box());
    await age(hash, 11);
    await age(edge, 10);
    expect(await pa().oauth_state_peek(hash)).toBeNull();
    expect(await pa().oauth_state_peek(edge), 'exactly 10 minutes is expired').toBeNull();
    expect(await hashesOf(t.tenantId), 'peek deletes nothing').toEqual([hash, edge].sort());
    expect(await pa().oauth_state_take(hash)).toBeNull();
    expect(await hashesOf(t.tenantId), 'the expired row is deleted all the same').toEqual([edge]);
    expect(await pa().oauth_state_take(edge)).toBeNull();
    expect(await hashesOf(t.tenantId)).toEqual([]);
    // Nine minutes old is still live.
    const live = stateHash();
    await pa().oauth_state_put(live, t.tenantId, newId(), box());
    await age(live, 9);
    expect((await pa().oauth_state_peek(live))?.tenantId).toBe(t.tenantId);
    expect((await pa().oauth_state_take(live))?.tenantId).toBe(t.tenantId);
  });

  it('peek and take answer nothing once the tenant is not active', async () => {
    const t = await createTestTenant();
    const [hash, connection, sealed] = [stateHash(), newId(), box()];
    await pa().oauth_state_put(hash, t.tenantId, connection, sealed);
    await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [t.tenantId]);
    expect(await pa().oauth_state_peek(hash)).toBeNull();
    expect(await hashesOf(t.tenantId)).toEqual([hash]);
    expect(await pa().oauth_state_take(hash)).toBeNull();
    expect(await hashesOf(t.tenantId), 'take consumed it all the same').toEqual([]);
    // Active again, the state stays used.
    await sql(`update platform.tenants set status = 'active' where id = $1::uuid`, [t.tenantId]);
    expect(await pa().oauth_state_take(hash)).toBeNull();
  });

  it('two takes of one hash at once: exactly one gets the row', async () => {
    const t = await createTestTenant();
    const hash = stateHash();
    await pa().oauth_state_put(hash, t.tenantId, newId(), box());
    let second: Promise<unknown> | undefined;
    const first = await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      const rows = await c.query('select * from platform_api.oauth_state_take($1)', [hash]);
      second = pa().oauth_state_take(hash);
      // Long enough for the second call to reach the database before the first commits.
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
      return rows;
    });
    expect(first).toHaveLength(1);
    expect(first[0]?.tenant_id).toBe(t.tenantId);
    expect(await second).toBeNull();

    // And many at once from separate connections: one row in all.
    const again = stateHash();
    await pa().oauth_state_put(again, t.tenantId, newId(), box());
    const answers = await Promise.all(
      Array.from({ length: 6 }, () =>
        withConn('client', 'platform', (c) =>
          c.query('select * from platform_api.oauth_state_take($1)', [again]),
        ),
      ),
    );
    expect(answers.flat()).toHaveLength(1);
    expect(await hashesOf(t.tenantId)).toEqual([]);
  });
});
