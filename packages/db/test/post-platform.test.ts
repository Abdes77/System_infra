// Posting on social networks, what the platform keeps (TPO1S04, docs/design/part-58.md sections 4, 7.8
// and 9, cases 18 and 18b): the switches of staff (5800), the hour by which data of a tenant must be
// gone (5805) and which networks are set up (5806), each reached by a tenant's process through one
// function. Other files share the tables: a row of scope `all` or `network:*` and a row of
// `post_networks` are written in a transaction that is rolled back only; everything committed here
// belongs to a tenant of this file.
import { afterAll, describe, expect, it } from 'vitest';
import { NETWORKS } from '../../posts/src/rules.ts';
import {
  type DbRole,
  PlatformApiError,
  type PostExpiryKind,
  type PostNetworkKey,
  type SqlRunner,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';

const CHECK = '23514';
const NOT_NULL = '23502';
const DENIED = '42501';
const FUNCTIONS = ['post_expiry_put', 'post_network_note', 'post_switch'];
const TABLES = ['post_expiries', 'post_networks', 'post_switches'];
const TEN = new Date('2031-05-06T10:00:00.000Z');
const TWELVE = new Date('2031-05-06T12:00:00.000Z');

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

const made: string[] = [];
/** A tenant of this file: its rows in the three tables go at the end. */
async function tenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  return tenantId;
}
afterAll(async () => {
  for (const table of ['post_expiries', 'post_switches']) {
    await sql(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [made]);
  }
});

/** Runs `fn` on one connection of erp_migrator in a transaction that is always rolled back. */
const rolledBack = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
/** What a statement ends with inside such a transaction, which goes on after a refusal. */
async function attempt(c: SqlRunner, text: string, params: unknown[]): Promise<string> {
  await c.query('savepoint step');
  const out = await failure(c.query(text, params));
  await c.query(out === 'resolved' ? 'release savepoint step' : 'rollback to savepoint step');
  return out;
}
/** Waits until one connection waits for a lock that `pid` holds. */
const somebodyWaitsFor = (pid: unknown) =>
  expect
    .poll(
      async () =>
        (
          await sql('select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [
            pid,
          ])
        ).length,
      { timeout: 10_000, interval: 20 },
    )
    .toBeGreaterThan(0);
const pidOf = async (c: SqlRunner) =>
  (await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid;

describe('the rights', () => {
  it('each function is security definer with pg_temp last, granted to erp_client alone', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              array(select a.grantee::regrole::text from aclexplode(p.proacl) a
                     where a.grantee <> p.proowner order by 1) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[])
        order by 1`,
      [FUNCTIONS],
    );
    expect(rows).toEqual(
      FUNCTIONS.map((name) => ({
        name,
        definer: true,
        volatile: name === 'post_switch' ? 's' : 'v',
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        grantees: ['erp_client'],
      })),
    );
  });

  it('erp_admin gets 42501 for each function', async () => {
    const tenantId = await tenant();
    const admin = pa('admin');
    expect(await failure(admin.post_switch(tenantId, 'x'))).toBe(DENIED);
    expect(await failure(admin.post_expiry_put(tenantId, 'comments', TEN))).toBe(DENIED);
    expect(await failure(admin.post_network_note('x', true))).toBe(DENIED);
  });

  it.each(TABLES)('erp_client gets 42501 for the four verbs on platform.%s', async (table) => {
    for (const text of [
      `select 1 from platform.${table}`,
      `insert into platform.${table} default values`,
      `update platform.${table} set ${table === 'post_expiries' ? 'due_at = now()' : 'at = now()'}`,
      `delete from platform.${table}`,
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it('erp_admin has the four verbs on the tables', async () => {
    const tenantId = await tenant();
    await withConn('admin', 'platform', async (c) => {
      await c.query(
        `insert into platform.post_switches (scope, tenant_id, off, reason, set_by)
         values ('tenant:' || $1::text, $1::uuid, true, 'asked by them', $2::uuid)`,
        [tenantId, newId()],
      );
      await c.query(
        `insert into platform.post_expiries (tenant_id, what, due_at, rev)
         values ($1::uuid, 'figures', now(), 1)`,
        [tenantId],
      );
      for (const table of ['post_switches', 'post_expiries']) {
        const set = table === 'post_switches' ? 'off = false' : 'looked_at = now()';
        for (const text of [
          `select tenant_id from platform.${table} where tenant_id = $1::uuid`,
          `update platform.${table} set ${set} where tenant_id = $1::uuid returning tenant_id`,
          `delete from platform.${table} where tenant_id = $1::uuid returning tenant_id`,
        ]) {
          expect(await c.query(text, [tenantId]), text).toEqual([{ tenant_id: tenantId }]);
        }
      }
      await c.query('select network from platform.post_networks');
    });
  });
});

describe('the closed list of networks', () => {
  it.each([
    ['post_switches', 'post_switches_scope_check', ['all', ...NETWORKS.map((n) => `network:${n}`)]],
    ['post_networks', 'post_networks_network_check', [...NETWORKS]],
  ])(
    'platform.%s names the networks of @erp/posts, no more and no fewer',
    async (table, name, list) => {
      const [row] = await sql(
        `select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = $1::regclass and conname = $2`,
        [`platform.${table}`, name],
      );
      const named = [...String(row?.def).matchAll(/'([a-z_:]+)'::text/g)].map((m) => String(m[1]));
      expect(named.sort()).toEqual([...list].sort());
    },
  );
});

describe('platform.post_switches', () => {
  const set = `insert into platform.post_switches (scope, tenant_id, off, reason, set_by)
    values ($1, $2::uuid, $3::boolean, $4, $5::uuid)
    on conflict (scope) do update set off = excluded.off`;
  const row = (scope: string, tenantId: string | null, reason = 'a reason nobody hears') => [
    scope,
    tenantId,
    true,
    reason,
    newId(),
  ];

  it('takes its three scopes and refuses every other shape with 23514', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    await rolledBack(async (c) => {
      for (const good of [
        row('all', null),
        ...NETWORKS.map((n) => row(`network:${n}`, null)),
        row(`tenant:${a}`, a),
        row(`tenant:${b}`, b, 'abc'),
        row(`tenant:${b}`, b, 'r'.repeat(500)),
      ]) {
        expect(await attempt(c, set, good), String(good[0])).toBe('resolved');
      }
      const other = newTenantId();
      for (const [why, bad] of Object.entries({
        "another tenant's id": row(`tenant:${other}`, b),
        'no id': row(`tenant:${other}`, null),
        capitals: row(`tenant:${other.toUpperCase()}`, other),
        'a word in capitals': row(`TENANT:${other}`, other),
        'no whole id': row(`tenant:${other.slice(0, 35)}`, other),
        'a line after the id': row(`tenant:${other}\n`, other),
        'all with a tenant': row('all', other),
        'a network with a tenant': row('network:x', other),
        'a misspelled network': row('network:facebok', null),
        'a network of advertising': row('network:google', null),
        'an empty network': row('network:', null),
        'a kind of another switch': row('kind:x', null),
        'an empty scope': row('', null),
        'a short reason': row(`tenant:${other}`, other, 'ab'),
        'a long reason': row(`tenant:${other}`, other, 'r'.repeat(501)),
      })) {
        expect(await attempt(c, set, bad), why).toBe(CHECK);
      }
      // Also when a row that stands is changed.
      for (const change of ['tenant_id = $2::uuid', 'tenant_id = null, reason = $2::text']) {
        const text = `update platform.post_switches set ${change} where scope = $1`;
        expect(await attempt(c, text, [`tenant:${a}`, b]), change).toBe(CHECK);
      }
    });
  });

  it('post_switch: every combination of the three scopes, for this and for another tenant and network', async () => {
    await rolledBack(async (c) => {
      const [a, b] = [newTenantId(), newTenantId()];
      const off = async (tenantId: string | null, network: string | null): Promise<unknown> => {
        const rows = await c.query('select * from platform_api.post_switch($1::uuid, $2::text)', [
          tenantId,
          network,
        ]);
        expect(rows).toHaveLength(1);
        expect(Object.keys(rows[0] ?? {})).toEqual(['post_switch']);
        return rows[0]?.post_switch;
      };
      // The rows of other files are of tenants of their own and name no network.
      for (let bits = 0; bits < 8; bits += 1) {
        const [all, network, one] = [(bits & 1) > 0, (bits & 2) > 0, (bits & 4) > 0];
        const turn = (scope: string, tenantId: string | null, value: boolean) =>
          c.query(set, [scope, tenantId, value, 'a reason nobody hears', newId()]);
        // Row by row with `off` false for a switch that is not thrown, and once without any row.
        await turn('all', null, all);
        await turn('network:instagram', null, network);
        await turn(`tenant:${a}`, a, one);
        for (const withoutRows of [false, true]) {
          if (withoutRows) await c.query('delete from platform.post_switches where not off');
          const label = JSON.stringify({ all, network, one, withoutRows });
          expect(await off(a, 'instagram'), label).toBe(all || network || one);
          expect(await off(a, 'facebook'), label).toBe(all || one);
          expect(await off(b, 'instagram'), label).toBe(all || network);
          expect(await off(b, 'facebook'), label).toBe(all);
          // Whatever stands there: what cannot be told is off.
          expect(await off(null, 'instagram'), label).toBe(true);
          expect(await off(a, null), label).toBe(true);
          expect(await off(null, null), label).toBe(true);
          for (const unknown of ['facebok', 'Facebook', '', 'all', 'x\n', `tenant:${a}`]) {
            expect(await off(a, unknown), `${label} ${unknown}`).toBe(true);
          }
        }
      }
    });
  });

  it('as erp_client: off for the one tenant on every network, on again, off for what cannot be told', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const all = (tenantId: string) =>
      Promise.all(NETWORKS.map((network) => pa().post_switch(tenantId, network)));
    const same = (value: boolean) => NETWORKS.map(() => value);
    expect(await all(a)).toEqual(same(false));
    await sql(set, row(`tenant:${a}`, a));
    expect(await all(a)).toEqual(same(true));
    expect(await all(b)).toEqual(same(false));
    await sql('update platform.post_switches set off = false where tenant_id = $1::uuid', [a]);
    expect(await all(a)).toEqual(same(false));
    expect(await pa().post_switch(b, 'facebok' as PostNetworkKey)).toBe(true);
    expect(await pa().post_switch(b, null as unknown as PostNetworkKey)).toBe(true);
    expect(await pa().post_switch(null as unknown as string, 'x')).toBe(true);
  });
});

describe('post_expiry_put', () => {
  const put = (tenantId: string, due: Date, what: PostExpiryKind = 'comments') =>
    pa().post_expiry_put(tenantId, what, due);
  /** The entries of a tenant; `rev` and the micro-seconds of `put_at` as numbers. */
  const entries = (tenantId: string, c?: SqlRunner) => {
    const text = `select what, due_at, rev::float8 as rev, looked_at,
                         (extract(epoch from put_at) * 1000000)::float8 as put
                    from platform.post_expiries where tenant_id = $1::uuid order by what`;
    return c ? c.query(text, [tenantId]) : sql(text, [tenantId]);
  };
  const only = async (tenantId: string) => {
    const rows = await entries(tenantId);
    expect(rows).toHaveLength(1);
    const [e] = rows;
    return { due: e?.due_at as Date, rev: Number(e?.rev), put: Number(e?.put) };
  };
  /** The micro-seconds of the database's clock. */
  const clock = async (c: SqlRunner): Promise<number> => {
    const text = 'select (extract(epoch from clock_timestamp()) * 1000000)::float8 as now';
    return Number((await c.query(text))[0]?.now);
  };

  it('keeps the earlier time and raises rev with each put, per tenant and kind', async () => {
    const [a, b] = [await tenant(), await tenant()];
    await put(a, TEN);
    const first = await only(a);
    expect(first.due).toEqual(TEN);
    expect(first.rev).toBeLessThan(2 ** 53);
    await put(a, TWELVE);
    const second = await only(a);
    expect(second.due).toEqual(TEN);
    expect(second.rev).toBeGreaterThan(first.rev);
    expect(second.put).toBeGreaterThan(first.put);

    await put(b, TWELVE);
    expect((await only(b)).due).toEqual(TWELVE);
    const ofB = await only(b);
    await put(a, TWELVE, 'figures');
    await put(a, TWELVE, 'renditions');
    expect((await entries(a)).map((e) => [e.what, e.due_at, e.looked_at])).toEqual([
      ['comments', TEN, null],
      ['figures', TWELVE, null],
      ['renditions', TWELVE, null],
    ]);
    expect(await only(b), 'an entry of another tenant').toEqual(ofB);
    await put(b, TEN);
    expect((await only(b)).due).toEqual(TEN);
  });

  it('leaves looked_at as it is and counts on from a rev ahead of the clock', async () => {
    const tenantId = await tenant();
    await put(tenantId, TEN);
    const ahead = 2 ** 52;
    await sql(
      `update platform.post_expiries set rev = $2::bigint, looked_at = $3::timestamptz
        where tenant_id = $1::uuid`,
      [tenantId, ahead, TWELVE.toISOString()],
    );
    await put(tenantId, TWELVE);
    expect(await entries(tenantId)).toMatchObject([
      { due_at: TEN, rev: ahead + 1, looked_at: TWELVE },
    ]);
  });

  it('twenty puts at once keep the earliest, and each raises rev', async () => {
    const tenantId = await tenant();
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        withConn('migrator', 'platform', async (c) => {
          await c.query('begin');
          await c.query(
            `select platform_api.post_expiry_put($1::uuid, 'comments', $2::timestamptz)`,
            [tenantId, new Date(TEN.getTime() + ((i * 7 + 3) % 20) * 60_000).toISOString()],
          );
          const [e] = await entries(tenantId, c);
          await c.query('commit');
          return { rev: Number(e?.rev), put: Number(e?.put) };
        }),
      ),
    );
    const last = await only(tenantId);
    expect(last.due).toEqual(TEN);
    // In the order of their revs the puts stand in the order of their times, and the last one stays.
    const byRev = answers.toSorted((x, y) => x.rev - y.rev);
    expect(new Set(byRev.map((e) => e.rev)).size).toBe(20);
    expect(byRev.map((e) => e.put)).toEqual(answers.map((e) => e.put).sort((x, y) => x - y));
    expect(byRev.at(-1)).toEqual({ rev: last.rev, put: last.put });
  });

  it('a put after the entry was deleted: a sweep that still holds the first rev changes nothing', async () => {
    const tenantId = await tenant();
    const drop = `delete from platform.post_expiries
                   where tenant_id = $1::uuid and what = 'comments' and rev = $2::bigint
                     and put_at < clock_timestamp() - interval '5 minutes' returning what`;
    const age = () =>
      sql(
        `update platform.post_expiries set put_at = put_at - interval '6 minutes'
          where tenant_id = $1::uuid`,
        [tenantId],
      );
    await put(tenantId, TEN);
    const first = await only(tenantId);
    expect(await sql(drop, [tenantId, first.rev]), 'a fresh entry').toEqual([]);
    await age();
    expect(await sql(drop, [tenantId, first.rev])).toEqual([{ what: 'comments' }]);
    await put(tenantId, TWELVE);
    const second = await only(tenantId);
    expect(second.rev).toBeGreaterThan(first.rev);
    expect(second.due).toEqual(TWELVE);
    await age();
    expect(await sql(drop, [tenantId, first.rev]), 'the rev of the first').toEqual([]);
    expect((await only(tenantId)).rev).toBe(second.rev);
  });

  const change = (text: string) => (c: SqlRunner, tenantId: string) =>
    c.query(`${text} where tenant_id = $1::uuid`, [tenantId]);
  const secondPut = (c: SqlRunner, tenantId: string) =>
    c.query(`select platform_api.post_expiry_put($1::uuid, 'comments', $2::timestamptz)`, [
      tenantId,
      TWELVE.toISOString(),
    ]);
  it.each([
    [
      'somebody who only locked the entry',
      true,
      change('update platform.post_expiries set due_at = due_at'),
      'rollback',
    ],
    [
      'the sweep, which raised the time',
      true,
      change("update platform.post_expiries set due_at = due_at + interval '1 hour'"),
      'commit',
    ],
    [
      'the sweep, which deleted the entry',
      true,
      change('delete from platform.post_expiries'),
      'commit',
    ],
    ['another put', true, secondPut, 'commit'],
    ['the first put of all', false, secondPut, 'commit'],
    ['the first put of all, which is undone', false, secondPut, 'rollback'],
  ] as const)(
    'a put that waited for %s stores the time and a rev from after the wait',
    async (_, stands, hold, end) => {
      const tenantId = await tenant();
      if (stands) await put(tenantId, TWELVE);
      let waiting: Promise<void> = Promise.resolve();
      const released = await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await hold(c, tenantId);
        waiting = put(tenantId, TEN);
        waiting.catch(() => {});
        await somebodyWaitsFor(await pidOf(c));
        const now = await clock(c);
        await c.query(end);
        return now;
      });
      await waiting;
      const e = await only(tenantId);
      expect(e.due).toEqual(TEN);
      expect(e.put).toBeGreaterThan(released);
      expect(e.rev).toBeGreaterThan(released);
    },
  );

  it('refuses an unknown kind, a null, an infinite time and an unknown tenant, and writes nothing', async () => {
    const tenantId = await tenant();
    const call = (...args: unknown[]) =>
      failure(
        sql(
          'select platform_api.post_expiry_put($1::uuid, $2::text, $3::timestamptz)',
          args,
          'client',
        ),
      );
    // Once without an entry and once beside one, where `least` would take a null for the other.
    for (const beside of [false, true]) {
      if (beside) await put(tenantId, TEN);
      const was = await entries(tenantId);
      const at = TEN.toISOString();
      expect(await call(tenantId, 'posts', at)).toBe(CHECK);
      expect(await call(tenantId, 'Comments', at)).toBe(CHECK);
      expect(await call(tenantId, null, at)).toBe(NOT_NULL);
      expect(await call(tenantId, 'comments', null)).toBe(NOT_NULL);
      expect(await call(tenantId, 'comments', 'infinity')).toBe(CHECK);
      expect(await call(tenantId, 'comments', '-infinity')).toBe(CHECK);
      expect(await entries(tenantId)).toEqual(was);
    }
    const unknown = newTenantId();
    expect(await failure(put(unknown, TEN))).toBe('TENANT_NOT_FOUND');
    expect(await failure(put(null as unknown as string, TEN))).toBe('TENANT_NOT_FOUND');
    expect(await failure(put(tenantId, new Date(Number.NaN)))).toContain('RangeError');
    expect(await entries(unknown)).toEqual([]);
  });

  it('knows a closed tenant: its rows have a life span too', async () => {
    const { tenantId } = await createTestTenant({ status: 'closed' });
    made.push(tenantId);
    await put(tenantId, TEN);
    expect((await only(tenantId)).due).toEqual(TEN);
  });

  it('leaves no row for a tenant deleted while it waits, and holds off a deletion that comes later', async () => {
    const tenantId = await tenant();
    let late: Promise<void> = Promise.resolve();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [tenantId]);
      await c.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
      late = put(tenantId, TEN);
      late.catch(() => {});
      await somebodyWaitsFor(await pidOf(c));
      await c.query('commit');
    });
    expect(await failure(late)).toBe('TENANT_NOT_FOUND');
    expect(await entries(tenantId)).toEqual([]);

    // The other way round: a put under way holds the tenant's row until its entry is there to see.
    const next = await tenant();
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query(`select platform_api.post_expiry_put($1::uuid, 'comments', now())`, [next]);
      const lock = 'select 1 from platform.tenants where id = $1::uuid for update nowait';
      expect(await failure(sql(lock, [next]))).toBe('55P03');
      // Staff's changes of the tenant and new rows that name it do not wait for it.
      const weaker = 'select 1 from platform.tenants where id = $1::uuid for no key update nowait';
      expect(await failure(sql(weaker, [next]))).toBe('resolved');
      await c.query('commit');
      expect(await failure(sql(lock, [next]))).toBe('resolved');
    });
    expect(await entries(next)).toHaveLength(1);
  });

  it('the table refuses an infinite time and a rev that JavaScript cannot hold', async () => {
    const tenantId = await tenant();
    const insert = `insert into platform.post_expiries (tenant_id, what, due_at, rev)
                    values ($1::uuid, $2, $3::timestamptz, $4::bigint)`;
    await rolledBack(async (c) => {
      for (const [bad, args] of Object.entries({
        'an unknown kind': ['posts', 'now', 1],
        'an infinite time': ['comments', 'infinity', 1],
        'rev 0': ['comments', 'now', 0],
        'rev 2^53': ['comments', 'now', '9007199254740992'],
      })) {
        expect(await attempt(c, insert, [tenantId, ...args]), bad).toBe(CHECK);
      }
      expect(await attempt(c, insert, [tenantId, 'comments', 'now', '9007199254740991'])).toBe(
        'resolved',
      );
    });
  });
});

describe('post_network_note', () => {
  it('stores one yes or no per network, the last one counts', async () => {
    await rolledBack(async (c) => {
      await c.query('delete from platform.post_networks');
      const note = 'select platform_api.post_network_note($1::text, $2::boolean)';
      for (const network of NETWORKS) await c.query(note, [network, network !== 'x']);
      const rows = () =>
        c.query('select network, configured, at = now() as fresh from platform.post_networks');
      expect(
        (await rows()).toSorted((a, b) => String(a.network).localeCompare(String(b.network))),
      ).toEqual(
        [...NETWORKS]
          .sort((a, b) => a.localeCompare(b))
          .map((network) => ({ network, configured: network !== 'x', fresh: true })),
      );
      await c.query(`update platform.post_networks set at = now() - interval '1 day'`);
      await c.query(note, ['x', true]);
      await c.query(note, ['facebook', false]);
      const changed = (await rows()).filter((r) => r.fresh);
      expect(changed.map((r) => [r.network, r.configured]).sort()).toEqual([
        ['facebook', false],
        ['x', true],
      ]);
      expect(await rows()).toHaveLength(NETWORKS.length);
    });
  });

  it('as erp_client: a network outside the list and a null are refused', async () => {
    const note = (network: unknown, configured: unknown) =>
      failure(pa().post_network_note(network as PostNetworkKey, configured as boolean));
    expect(await note('facebok', true)).toBe(CHECK);
    expect(await note('google', true)).toBe(CHECK);
    expect(await note('', false)).toBe(CHECK);
    expect(await note(null, true)).toBe(NOT_NULL);
    expect(await note('x', null)).toBe(NOT_NULL);
  });
});
