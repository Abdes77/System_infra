// Pacing, stops and the staff alarm of the advertising transport (TADHS06, autobuild/SPEC.md
// Q41.407 and Q41.409): the four tables of platform migration 4100 and their five functions,
// called as erp_client, and the vendor keys migration 5801 lets in (TPO1S02, Q58.102). A bucket gives at most its maximum however many ask at once; a tenant
// gets its share, all or nothing; a stop holds for every caller, doubles, and is never shortened;
// an alarm is counted for a tenant that exists only.
// Other files share the tables: every bucket, account and tenant here is this file's own. The one
// case that needs the real platform-wide account `*` runs on `amazon`, on which nothing else sends.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AdsFundsAlarmCode,
  type AdsHold,
  type AdsPaceTake,
  type DbRole,
  type PaceVendorKey,
  PlatformApiError,
  type SqlRunner,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { connect, defaultMigrationsDir } from '../src/migrate.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, unsafeDbEnv, withConn } from '../src/testing.ts';
import {
  createScratch,
  dropScratch,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './registry/scratch.ts';

const CHECK = '23514';
const DENIED = '42501';
const RUN = newId().replaceAll('-', '').slice(-10);
const TABLES = ['ads_alarms', 'ads_holds', 'ads_pace', 'ads_pace_tenants'];
const NAMES = ['ads_alarm_note', 'ads_hold_clear', 'ads_hold_get', 'ads_hold_put', 'ads_pace_take'];
const SIX: PaceVendorKey[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const POSTING: PaceVendorKey[] = ['google_business', 'tiktok_social', 'youtube', 'x'];
const HOUR = 3_600_000;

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
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
let seq = 0;
/** A bucket or account name no other test uses. */
const own = (label: string): string => `${label}-${RUN}-${++seq}`;

/** A take of an hour's window, so that the end of a window is far away. */
const hourly = (over: Partial<AdsPaceTake> & { bucket: string }): AdsPaceTake => ({
  platform: 'meta',
  windowSeconds: 3600,
  max: 8,
  tenant: null,
  cost: 1,
  ...over,
});
const take = (over: Partial<AdsPaceTake> & { bucket: string }) => pa().ads_pace_take(hourly(over));
/** The same take on a connection of its own. */
const takeOn = async (c: SqlRunner, over: Partial<AdsPaceTake> & { bucket: string }) => {
  const t = hourly(over);
  const [row] = await c.query(
    'select platform_api.ads_pace_take($1, $2, $3, $4, $5, $6, $7) as w',
    [
      t.platform,
      t.bucket,
      t.windowSeconds,
      t.max,
      t.tenant?.id ?? null,
      t.tenant?.max ?? null,
      t.cost,
    ],
  );
  return Number(row?.w);
};
const usedOf = async (bucket: string): Promise<number> =>
  Number(
    (
      await sql(
        'select coalesce(sum(used), 0)::int as n from platform.ads_pace where bucket = $1',
        [bucket],
      )
    )[0]?.n,
  );
const usedBy = async (tenantId: string): Promise<number> =>
  Number(
    (
      await sql(
        `select coalesce(sum(used), 0)::int as n from platform.ads_pace_tenants
          where tenant_id = $1::uuid`,
        [tenantId],
      )
    )[0]?.n,
  );

/** The rows the open transaction has read of each table so far, by a scan or by an index. */
const rowsRead = async (c: SqlRunner, tables: string[]): Promise<number[]> => {
  const rows = await c.query(
    `select relname::text as name, (seq_tup_read + coalesce(idx_tup_fetch, 0))::int as n
       from pg_stat_xact_user_tables
      where schemaname = 'platform' and relname = any ($1::text[])
      order by 1`,
    [`{${tables.join(',')}}`],
  );
  return rows.map((r) => Number(r.n));
};

/** The two planner settings the functions switch off for themselves: the caller's stay as they were. */
const plannerSettings = async (c: SqlRunner) =>
  (
    await c.query(
      `select current_setting('enable_seqscan') as seqscan, current_setting('enable_sort') as sort`,
    )
  )[0];

describe('the advertising pacing tables and functions', () => {
  it('the functions are security definer with pg_temp last, granted by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any ($1::text[]) order by 1`,
      [`{${NAMES.join(',')}}`],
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

  it.each(TABLES)('erp_client gets 42501 on platform.%s for every verb', async (table) => {
    for (const text of [
      `select 1 from platform.${table}`,
      `insert into platform.${table} default values`,
      `update platform.${table} set platform = platform`,
      `delete from platform.${table}`,
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it.each(TABLES)('platform.%s has its key, both times and no foreign key', async (table) => {
    const keys: Record<string, string[]> = {
      ads_alarms: ['platform', 'tenant_id', 'day', 'code'],
      ads_holds: ['platform', 'account'],
      ads_pace: ['platform', 'bucket', 'window_start'],
      ads_pace_tenants: ['platform', 'window_start', 'tenant_id'],
    };
    const [row] = await sql(
      `select (select array_agg(a.attname::text order by k.n) from pg_index i
                 cross join lateral unnest(i.indkey) with ordinality k(attnum, n)
                 join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                where i.indrelid = c.oid and i.indisprimary) as key,
              (select count(*)::int from pg_constraint o
                where o.conrelid = c.oid and o.contype = 'f') as fks,
              (select count(*)::int from pg_attribute a
                where a.attrelid = c.oid and a.attname in ('created_at', 'updated_at')) as times
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'platform' and c.relname = $1`,
      [table],
    );
    expect(row).toEqual({ key: keys[table], fks: 0, times: 2 });
  });

  it('takes the six platforms and the four keys of posting', async () => {
    const t = await createTestTenant();
    for (const platform of [...SIX, ...POSTING]) {
      const [bucket, account] = [own('known'), own('known')];
      expect(await take({ platform, bucket }), platform).toBe(0);
      await pa().ads_hold_put(platform, account, 1000);
      await pa().ads_alarm_note(platform, t.tenantId, 'wrong_account');
      expect(await usedOf(bucket), platform).toBe(1);
      expect(
        await sql('select platform from platform.ads_holds where account = $1', [account]),
      ).toEqual([{ platform }]);
    }
    const noted = await sql(
      'select platform from platform.ads_alarms where tenant_id = $1::uuid order by 1',
      [t.tenantId],
    );
    expect(noted.map((r) => r.platform).sort()).toEqual([...SIX, ...POSTING].sort());
  });

  // A well-formed key of nobody passes here since migration 5801: the closed list is the table of
  // rates in `takeSlot` (packages/server/test/connectors/send/vendors.test.ts, `pinterest`).
  it.each(['', '*', 'Meta', 'a-b', 'a'.repeat(41), '1a', '_a', 'meta\n', ' meta', 'é'])(
    'refuses %j, which is no key, and writes nothing',
    async (key) => {
      const t = await createTestTenant();
      const bad = key as PaceVendorKey;
      const [bucket, account] = [own('unknown'), own('unknown')];
      expect(await failure(take({ platform: bad, bucket }))).toBe(CHECK);
      expect(
        await failure(take({ platform: bad, bucket, tenant: { id: t.tenantId, max: 1 } })),
      ).toBe(CHECK);
      expect(await failure(pa().ads_hold_put(bad, account, null))).toBe(CHECK);
      expect(await failure(pa().ads_alarm_note(bad, t.tenantId, 'wrong_account'))).toBe(CHECK);
      expect([await usedOf(bucket), await usedBy(t.tenantId)]).toEqual([0, 0]);
      const left = await sql(
        `select 1 from platform.ads_holds where account = $1
          union all select 1 from platform.ads_alarms where tenant_id = $2::uuid`,
        [account, t.tenantId],
      );
      expect(left).toEqual([]);
    },
  );
});

describe('migration 5801 on the tables of 4100', () => {
  const file = (name: string) => readFileSync(join(defaultMigrationsDir, 'platform', name), 'utf8');
  const TENANT = newTenantId();
  type Conn = ReturnType<typeof connect>;
  let database = '';
  let runner: Conn;
  let deletion: Conn;
  let watcher: Conn;

  beforeAll(async () => {
    database = await createScratch('erp_ts6a_vendor_');
    const url = platformUrlFor('migrator', database).toString();
    [runner, deletion, watcher] = [connect(url), connect(url), connect(url)];
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    await Promise.all([runner, deletion, watcher].map((c) => c?.end({ timeout: 5 })));
    dropScratch(database);
  }, SCRATCH_TIMEOUT_MS);

  /** The tables and functions as 4100 leaves them, by its own file. */
  beforeEach(async () => {
    const functions = NAMES.map((name) => `drop function platform_api.${name};`).join(' ');
    const tables = TABLES.map((name) => `platform.${name}`).join(', ');
    await runner.begin(async (tx) => {
      await tx.unsafe(`${functions} drop table ${tables};`).simple();
      await tx.unsafe(file('4100_ads_pace.sql')).simple();
    });
  });

  /** As the migrator runs a file: one transaction, with its limit for a lock. */
  const run5801 = () =>
    runner.begin(async (tx) => {
      await tx.unsafe('set local lock_timeout = 5000');
      await tx.unsafe(file('5801_vendor_keys.sql')).simple();
    });
  /** The checks of the four tables that name a platform or a code, and whether they are validated. */
  const checks = async () =>
    (
      await watcher.unsafe(
        `select conname::text as name, convalidated as valid, pg_get_constraintdef(oid) as def
           from pg_constraint
          where contype = 'c' and conrelid = any ($1::text[]::regclass[])
            and pg_get_constraintdef(oid) ~ '(platform|code)' order by conname::text collate "C"`,
        [`{${TABLES.map((name) => `platform.${name}`).join(',')}}`],
      )
    ).map((row) => ({ ...row }));
  const fill = () => {
    const keys = `unnest(array['${SIX.join("','")}']) p`;
    return runner
      .unsafe(`
      insert into platform.ads_alarms (platform, tenant_id, day, code)
        select p, '${TENANT}', current_date, 'wrong_account' from ${keys};
      insert into platform.ads_pace (platform, bucket, window_start)
        select p, 'app', now() from ${keys};
      insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
        select p, now(), '${TENANT}' from ${keys};
      insert into platform.ads_holds (platform, account, until, safety_until)
        select p, '*', now(), now() from ${keys};`)
      .simple();
  };
  /** The rows of each table, in the order of `TABLES`. */
  const rows = async () => {
    const all: unknown[][] = [];
    for (const name of TABLES) {
      const found = await watcher.unsafe(`select x::text as r from platform.${name} x order by 1`);
      all.push(found.map((row) => row.r));
    }
    return all;
  };
  const shape = "CHECK ((platform ~ '^[a-z][a-z0-9_]{0,39}$'::text))";
  const after = [
    { name: 'ads_alarms_code_check', valid: true, def: "CHECK ((code = 'wrong_account'::text))" },
    { name: 'ads_alarms_vendor_check', valid: true, def: shape },
    { name: 'ads_holds_vendor_check', valid: true, def: shape },
    { name: 'ads_pace_tenants_vendor_check', valid: true, def: shape },
    { name: 'ads_pace_vendor_check', valid: true, def: shape },
  ];

  it.each(['empty', 'with rows of 4100'])('runs twice, %s', async (state) => {
    expect((await checks()).map((c) => c.name)).toEqual([
      'ads_alarms_code_check',
      'ads_alarms_platform_check',
      'ads_holds_platform_check',
      'ads_pace_platform_check',
      'ads_pace_tenants_platform_check',
    ]);
    if (state !== 'empty') await fill();
    const before = await rows();
    expect(before.map((r) => r.length)).toEqual(TABLES.map(() => (state === 'empty' ? 0 : 6)));
    for (let time = 0; time < 2; time++) {
      await run5801();
      expect(await checks()).toEqual(after);
      expect(await rows()).toEqual(before);
    }
  });

  it('waits for a deletion of a tenant that holds its alarms, and both finish', async () => {
    await fill();
    const [me] = await runner.unsafe('select pg_backend_pid() as pid');
    let ran: Promise<unknown> = Promise.resolve();
    // The two statements of `deleteTenant` (packages/server-admin/src/lifecycle/delete.ts).
    await deletion.begin(async (tx) => {
      await tx.unsafe('delete from platform.ads_alarms where tenant_id = $1::uuid', [TENANT]);
      ran = run5801().then(
        () => 'done',
        (e: { code?: string }) => e.code,
      );
      const waitsFor = async () => {
        const locks = await watcher.unsafe(
          `select relation::regclass::text as t from pg_locks
            where pid = $1 and not granted and locktype = 'relation'`,
          [me?.pid],
        );
        return locks.map((row) => row.t);
      };
      await expect.poll(waitsFor, { timeout: 4000, interval: 20 }).toEqual(['platform.ads_alarms']);
      await tx.unsafe('delete from platform.ads_pace_tenants where tenant_id = $1::uuid', [TENANT]);
    });
    expect(await ran).toBe('done');
    expect(await checks()).toEqual(after);
    // TABLES: alarms, holds, pace, pace_tenants.
    expect((await rows()).map((r) => r.length)).toEqual([0, 6, 6, 0]);
  });
});

describe('ads_pace_take', () => {
  // The windows here are hours: a test that began just before a full hour would see two of them.
  beforeEach(async () => {
    const left = HOUR - (Date.now() % HOUR);
    if (left < 15_000) await sleep(left + 500);
  }, 30_000);

  it('50 takers of a bucket of 8 at once get exactly 8; the others wait to the window’s end', async () => {
    const bucket = own('parallel');
    const answers = (
      await Promise.all(
        Array.from({ length: 10 }, () =>
          withConn('client', 'platform', (c) =>
            Promise.all(Array.from({ length: 5 }, () => takeOn(c, { bucket }))),
          ),
        ),
      )
    ).flat();
    expect(answers).toHaveLength(50);
    expect(answers.filter((w) => w === 0)).toHaveLength(8);
    const left = HOUR - (Date.now() % HOUR);
    for (const wait of answers.filter((w) => w !== 0)) {
      expect(wait).toBeGreaterThanOrEqual(1);
      expect(Math.abs(wait - left)).toBeLessThan(15_000);
    }
    expect(await usedOf(bucket)).toBe(8);
  });

  it('starts the window at the multiple of its length, by the database’s clock', async () => {
    const bucket = own('window');
    await take({ bucket, windowSeconds: 30 });
    const [row] = await sql(
      `select extract(epoch from window_start)::int % 30 as rest,
              window_start <= created_at and created_at < window_start + interval '31 s' as holds
         from platform.ads_pace where bucket = $1`,
      [bucket],
    );
    expect(row).toEqual({ rest: 0, holds: true });
  });

  it('counts the cost, and refuses a cost the bucket has no room for', async () => {
    const bucket = own('cost');
    expect(await take({ bucket, cost: 5 })).toBe(0);
    expect(await take({ bucket, cost: 4 })).toBeGreaterThan(0);
    expect(await usedOf(bucket)).toBe(5);
    expect(await take({ bucket, cost: 3 })).toBe(0);
    expect(await take({ bucket })).toBeGreaterThan(0);
    expect(await usedOf(bucket)).toBe(8);
  });

  it('a tenant gets its share, over all buckets of the platform; another tenant and platform are free', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const [one, two] = [own('share'), own('share')];
    const of = (id: string) => ({ id, max: 2 });
    expect(await take({ bucket: one, tenant: of(a) })).toBe(0);
    expect(await take({ bucket: two, tenant: of(a) })).toBe(0);
    // All or nothing: the refused take leaves the bucket as it was.
    expect(await take({ bucket: one, tenant: of(a) })).toBeGreaterThan(0);
    expect(await take({ bucket: two, tenant: of(a) })).toBeGreaterThan(0);
    expect([await usedOf(one), await usedOf(two), await usedBy(a)]).toEqual([1, 1, 2]);
    expect(await take({ bucket: one, tenant: of(b) })).toBe(0);
    expect(await take({ bucket: one, platform: 'google', tenant: of(a) })).toBe(0);
  });

  it('a bucket without room takes nothing from the tenant’s share', async () => {
    const tenant = { id: newTenantId(), max: 5 };
    const bucket = own('full');
    expect(await take({ bucket, cost: 8 })).toBe(0);
    expect(await take({ bucket, tenant })).toBeGreaterThan(0);
    expect(await usedBy(tenant.id)).toBe(0);
  });

  it('a cost above the share passes only for a tenant with nothing used in the window', async () => {
    const [first, second] = [newTenantId(), newTenantId()].map((id) => ({ id, max: 1 }));
    const bucket = own('above');
    expect(await take({ bucket, tenant: first, cost: 2 }), 'nothing used').toBe(0);
    expect(await take({ bucket, tenant: first, cost: 2 }), 'used 2').toBeGreaterThan(0);
    expect(await take({ bucket, tenant: second, cost: 1 })).toBe(0);
    expect(await take({ bucket, tenant: second, cost: 2 }), 'used 1').toBeGreaterThan(0);
    expect(await usedOf(bucket)).toBe(3);

    // Decided under the lock of the tenant's row: of many at once exactly one passes.
    const third = { id: newTenantId(), max: 1 };
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        withConn('client', 'platform', (c) =>
          takeOn(c, { bucket: `${bucket}-${i}`, tenant: third, cost: 2 }),
        ),
      ),
    );
    expect(answers.filter((w) => w === 0)).toHaveLength(1);
    expect(await usedBy(third.id)).toBe(2);
  });

  it('a null tenant skips the share and leaves the tenant rows alone', async () => {
    const tenant = { id: newTenantId(), max: 1 };
    const bucket = own('safety');
    expect(await take({ bucket, tenant })).toBe(0);
    expect(await take({ bucket, tenant })).toBeGreaterThan(0);
    expect(await take({ bucket, cost: 3 })).toBe(0);
    expect([await usedOf(bucket), await usedBy(tenant.id)]).toEqual([4, 1]);
  });

  it('ADS_PACE_INPUT for a cost, window or share out of range; the limits themselves pass', async () => {
    const id = newTenantId();
    const bucket = own('input');
    const none = null as unknown as number;
    const bad: Partial<AdsPaceTake>[] = [
      { cost: 0 },
      { cost: -1 },
      { cost: 9 },
      { cost: none },
      { max: 0 },
      { max: none },
      { windowSeconds: 0 },
      { windowSeconds: 3601 },
      { windowSeconds: none },
      { tenant: { id, max: 0 } },
      { tenant: { id, max: none } },
    ];
    for (const over of bad) {
      expect(await failure(take({ bucket, ...over })), JSON.stringify(over)).toBe('ADS_PACE_INPUT');
    }
    expect(await usedOf(bucket)).toBe(0);
    expect(await take({ bucket, cost: 8 })).toBe(0);
    expect(await take({ bucket: own('input'), windowSeconds: 1 })).toBe(0);
    expect(await failure(take({ bucket: 'b'.repeat(121) }))).toBe(CHECK);
    expect(await failure(take({ bucket: '' }))).toBe(CHECK);
    expect(await take({ bucket: own('b').padEnd(120, 'x') })).toBe(0);
  });

  it('two connections that take in opposite order do not deadlock', async () => {
    const buckets = [own('order'), own('order')];
    const tenants = [newTenantId(), newTenantId()];
    const pairs = buckets.flatMap((bucket) =>
      tenants.map((id) => ({ bucket, tenant: { id, max: 1000 }, max: 1000 })),
    );
    const run = (order: typeof pairs) =>
      withConn('client', 'platform', async (c) => {
        const out: number[] = [];
        for (let i = 0; i < 40; i += 1) {
          for (const pair of order) out.push(await takeOn(c, pair));
        }
        return out;
      });
    const answers = (await Promise.all([run(pairs), run([...pairs].reverse())])).flat();
    expect(answers).toHaveLength(320);
    expect(answers.every((w) => w === 0)).toBe(true);
    expect(await Promise.all(buckets.map(usedOf))).toEqual([160, 160]);
    expect(await Promise.all(tenants.map(usedBy))).toEqual([160, 160]);
  });

  it('a take that waited for a lock beyond the end of its window takes nothing and asks again', async () => {
    const bucket = own('late');
    const WINDOW = 3000;
    await sleep(WINDOW - (Date.now() % WINDOW) + 50);
    let late: Promise<number> | undefined;
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      expect(await takeOn(c, { bucket, windowSeconds: 3 })).toBe(0);
      late = withConn('client', 'platform', (d) => takeOn(d, { bucket, windowSeconds: 3 }));
      await sleep(WINDOW - (Date.now() % WINDOW) + 200);
      await c.query('commit');
    });
    expect(await late).toBe(1);
    expect(await usedOf(bucket)).toBe(1);
  }, 20_000);

  it('removes at most 100 windows older than one hour a call, the oldest first, in both tables', async () => {
    const bucket = own('old');
    const tenant = newTenantId();
    // One transaction, rolled back: no other file sees the old rows or removes them.
    await withConn('migrator', 'platform', async (c) => {
      const left = async () => {
        const [row] = await c.query(
          `select (select count(*)::int from platform.ads_pace where bucket like $1 || '%') as p,
                  (select count(*)::int from platform.ads_pace_tenants where tenant_id = $2) as t`,
          [bucket, tenant],
        );
        return [row?.p, row?.t];
      };
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.ads_pace (platform, bucket, window_start)
           select 'meta', $1 || i, '2000-01-01T00:00:00Z'::timestamptz + i * interval '1 s'
             from generate_series(1, 130) i`,
          [bucket],
        );
        await c.query(
          `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
           select 'meta', '2000-01-01T00:00:00Z'::timestamptz + i * interval '1 s', $1
             from generate_series(1, 130) i`,
          [tenant],
        );
        const other = own('cleaner');
        await takeOn(c, { bucket: other });
        expect(await left()).toEqual([30, 130]);
        await takeOn(c, { bucket: other });
        expect(await left()).toEqual([0, 60]);
        await takeOn(c, { bucket: other });
        expect(await left()).toEqual([0, 0]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('does not read the windows of the last hour to find the old ones', async () => {
    const ROWS = 5000;
    // One transaction, rolled back: no other file sees the rows, and the counts are its own.
    await withConn('migrator', 'platform', async (c) => {
      const read = () => rowsRead(c, ['ads_pace', 'ads_pace_tenants']);
      await c.query('begin');
      try {
        const bucket = own('recent');
        await c.query(
          `insert into platform.ads_pace (platform, bucket, window_start)
           select 'meta', $1 || i, now() from generate_series(1, ${ROWS}) i`,
          [bucket],
        );
        await c.query(
          `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
           select 'meta', now(), gen_random_uuid() from generate_series(1, ${ROWS}) i`,
        );
        const before = await read();
        expect(before).toHaveLength(2);
        expect(await takeOn(c, { bucket, tenant: { id: newTenantId(), max: 1 } })).toBe(0);
        const after = await read();
        for (const [i, n] of after.entries()) expect(n - (before[i] ?? 0)).toBeLessThan(ROWS / 2);
      } finally {
        await c.query('rollback');
      }
    });
  });

  // The statistics of a table are from the past: here from a time when it held old windows only. A
  // clean-up that joins the old windows to the table is then planned as a scan of all of it. With
  // the nested loop switched off as well that holds however many rows other files left: the size
  // of the table can no longer talk the planner out of the scan. An index far larger than its few
  // rows (deleted windows leave its pages behind) looks dearer than the whole table; the last case
  // makes every index look so, because a transaction cannot leave a swollen one behind.
  it.each([
    ['the statistics are from a time of old windows only', 'on', '4'],
    ['the planner takes no nested loop either', 'off', '4'],
    ['the index looks dearer than the table', 'on', '100000'],
  ])('reads the old windows alone when %s', async (_, nestloop, pageCost) => {
    const ROWS = 5000;
    const OLD = 40;
    // One transaction, rolled back: no other file sees the rows, and the counts are its own.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const [bucket, old] = [own('recent'), own('old')];
        const oldBy = newTenantId();
        // The old windows other files left go first: they would use up the 100 of the call.
        for (const table of ['ads_pace', 'ads_pace_tenants']) {
          await c.query(
            `delete from platform.${table} where ctid = any (array(
               select ctid from platform.${table} where window_start < now() - interval '50 min'
                  for update skip locked))`,
          );
        }
        // Older than any other file's, so that they go first; `tiktok` is the last key of the
        // primary key's order, so that a merge in that order reads the recent ones too.
        const day = `'1990-01-01T00:00:00Z'::timestamptz + i * interval '1 s'`;
        await c.query(
          `insert into platform.ads_pace (platform, bucket, window_start)
           select 'tiktok', $1, ${day} from generate_series(1, ${ROWS}) i`,
          [old],
        );
        await c.query(
          `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
           select 'tiktok', ${day}, $1::uuid from generate_series(1, ${ROWS}) i`,
          [oldBy],
        );
        await c.query('analyze platform.ads_pace, platform.ads_pace_tenants');
        const after = `window_start > '1990-01-01T00:00:00Z'::timestamptz + interval '${OLD} s'`;
        await c.query(`delete from platform.ads_pace where bucket = $1 and ${after}`, [old]);
        await c.query(`delete from platform.ads_pace_tenants where tenant_id = $1 and ${after}`, [
          oldBy,
        ]);
        await c.query(
          `insert into platform.ads_pace (platform, bucket, window_start)
           select 'meta', $1 || i, now() from generate_series(1, ${ROWS}) i`,
          [bucket],
        );
        await c.query(
          `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
           select 'meta', now(), gen_random_uuid() from generate_series(1, ${ROWS}) i`,
        );
        await c.query(`set local enable_nestloop = ${nestloop}`);
        await c.query(`set local random_page_cost = ${pageCost}`);
        const before = await rowsRead(c, ['ads_pace', 'ads_pace_tenants']);
        expect(await takeOn(c, { bucket, tenant: { id: newTenantId(), max: 1 } })).toBe(0);
        const read = await rowsRead(c, ['ads_pace', 'ads_pace_tenants']);
        for (const [i, n] of read.entries()) expect(n - (before[i] ?? 0)).toBeLessThan(ROWS / 2);
        // The old windows were there to be found, and went.
        const [left] = await c.query(
          `select (select count(*)::int from platform.ads_pace where bucket = $1) as p,
                  (select count(*)::int from platform.ads_pace_tenants where tenant_id = $2) as t`,
          [old, oldBy],
        );
        expect(left).toEqual({ p: 0, t: 0 });
        expect(await plannerSettings(c)).toEqual({ seqscan: 'on', sort: 'on' });
      } finally {
        await c.query('rollback');
      }
    });
  });

  // The calls that name their row have the choice too: an index on the window alone serves
  // `window_start = ...`, and looks as good as the primary key when the statistics know each window
  // once. It then reads every bucket, and every tenant, of the window to find one. Long names make
  // the primary key the taller, so the dearer, of the two.
  it.each(['force_custom_plan', 'force_generic_plan'])(
    'reads its own rows alone when many share the window and the statistics know each window once (%s)',
    async (mode) => {
      const ROWS = 5000;
      // One transaction, rolled back: no other file sees the rows, and the counts are its own.
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        try {
          const [bucket, tenant] = [own('mine'), { id: newTenantId(), max: 8 }];
          const crowd = async (at: string, label: string) => {
            await c.query(
              `insert into platform.ads_pace (platform, bucket, window_start)
               select 'meta', rpad($1 || i || '-', 120, 'x'), ${at} from generate_series(1, ${ROWS}) i`,
              [own(label)],
            );
            await c.query(
              `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
               select 'meta', ${at}, gen_random_uuid() from generate_series(1, ${ROWS}) i`,
            );
          };
          await crowd(`now() + i * interval '1 s'`, 'once');
          await c.query('analyze platform.ads_pace, platform.ads_pace_tenants');
          await c.query(`set local plan_cache_mode = ${mode}`);
          // The hour's window, as the function counts it.
          await crowd(
            `to_timestamp(floor(extract(epoch from clock_timestamp()) / 3600) * 3600)`,
            'crowd',
          );
          const before = await rowsRead(c, ['ads_pace', 'ads_pace_tenants']);
          expect(await takeOn(c, { bucket, tenant })).toBe(0);
          const read = await rowsRead(c, ['ads_pace', 'ads_pace_tenants']);
          for (const [i, n] of read.entries()) expect(n - (before[i] ?? 0)).toBeLessThan(ROWS / 2);
        } finally {
          await c.query('rollback');
        }
      });
    },
  );

  it('keeps a window that is not an hour old, and never waits for an old one that is locked', async () => {
    const [young, old] = [own('young'), own('old')];
    const [youngBy, oldBy] = [newTenantId(), newTenantId()];
    const seed = async (bucket: string, tenant: string, at: string) => {
      await sql(
        `insert into platform.ads_pace (platform, bucket, window_start) values ('meta', $1, ${at})`,
        [bucket],
      );
      await sql(
        `insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
         values ('meta', ${at}, $1)`,
        [tenant],
      );
    };
    const there = async () => {
      const rows = await sql(
        `select bucket as x from platform.ads_pace where bucket in ($1, $2)
          union all
         select tenant_id::text from platform.ads_pace_tenants
          where tenant_id in ($3::uuid, $4::uuid)`,
        [young, old, youngBy, oldBy],
      );
      return rows.map((r) => String(r.x)).sort();
    };
    await seed(young, youngBy, `now() - interval '55 min'`);
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(
        `insert into platform.ads_pace (platform, bucket, window_start)
         values ('meta', $1, '1999-01-01T00:00:00Z')`,
        [old],
      );
      await c.query('commit');
      await c.query('begin');
      const held = await c.query('select 1 from platform.ads_pace where bucket = $1 for update', [
        old,
      ]);
      const answer = await withConn('client', 'platform', async (d) => {
        await d.query(`set statement_timeout = '10s'`);
        return takeOn(d, { bucket: own('cleaner') });
      });
      expect(answer).toBe(0);
      // Held: still there. (Another file's call can have removed it just before the lock.)
      const now = await c.query('select 1 from platform.ads_pace where bucket = $1', [old]);
      expect(now).toHaveLength(held.length);
      await c.query('commit');
    });
    await seed(own('old'), oldBy, `'1999-01-02T00:00:00Z'::timestamptz`);
    await take({ bucket: own('cleaner') });
    expect(await there()).toEqual([young, youngBy].sort());
  });
});

describe('ads_hold_get, ads_hold_put and ads_hold_clear', () => {
  /** At most `ms`, and no more than ten seconds of a slow machine below it. */
  const near = (got: number, ms: number, what: string) => {
    expect(got, what).toBeLessThanOrEqual(ms);
    expect(got, what).toBeGreaterThan(ms - 10_000);
  };
  const FREE: AdsHold = { normalMs: 0, safetyMs: 0, streak: 0, platformStreak: 0 };
  /** The stop of the account ends now, by the migrator: no sleep. */
  const end = (account: string) =>
    sql(
      `update platform.ads_holds set until = now() - interval '1 ms',
              safety_until = now() - interval '1 ms' where account = $1`,
      [account],
    );

  it('doubles from 60 seconds to 30 minutes, for safety callers at most 60 seconds', async () => {
    const account = own('double');
    expect(await pa().ads_hold_get('meta', account)).toEqual(FREE);
    for (const [i, seconds] of [60, 120, 240, 480, 960, 1800, 1800].entries()) {
      await pa().ads_hold_put('meta', account, null);
      const hold = await pa().ads_hold_get('meta', account);
      near(hold.normalMs, seconds * 1000, `stop ${i + 1}`);
      near(hold.safetyMs, 60_000, `safety of stop ${i + 1}`);
      expect(hold.streak).toBe(i + 1);
      await end(account);
    }
  });

  it('the streak ends at 100, and the stop stays 30 minutes', async () => {
    const account = own('many');
    await pa().ads_hold_put('meta', account, null);
    await sql('update platform.ads_holds set streak = 100 where account = $1', [account]);
    await end(account);
    await pa().ads_hold_put('meta', account, null);
    const hold = await pa().ads_hold_get('meta', account);
    near(hold.normalMs, 1_800_000, 'normal');
    expect(hold.streak).toBe(100);
  });

  it('ten answers at once are one stop', async () => {
    const account = own('once');
    await Promise.all(
      Array.from({ length: 10 }, () =>
        withConn('client', 'platform', (c) =>
          c.query('select platform_api.ads_hold_put($1, $2, null)', ['meta', account]),
        ),
      ),
    );
    const hold = await pa().ads_hold_get('meta', account);
    near(hold.normalMs, 60_000, 'one stop of 60 seconds');
    expect(hold.streak).toBe(1);
  });

  it('answers the streak after the stop has ended, and no streak after a clear', async () => {
    const account = own('streak');
    await pa().ads_hold_put('meta', account, null);
    await end(account);
    await pa().ads_hold_put('meta', account, null);
    await end(account);
    expect(await pa().ads_hold_get('meta', account)).toEqual({ ...FREE, streak: 2 });
    await pa().ads_hold_clear('meta', account);
    expect(await pa().ads_hold_get('meta', account)).toEqual(FREE);
    await pa().ads_hold_put('meta', account, null);
    near((await pa().ads_hold_get('meta', account)).normalMs, 60_000, 'from the start again');
    // A clear while the stop runs resets the streak and leaves the stop.
    await pa().ads_hold_clear('meta', account);
    const hold = await pa().ads_hold_get('meta', account);
    near(hold.normalMs, 60_000, 'the running stop');
    expect(hold.streak).toBe(0);
    // Nothing to clear: no row appears.
    const unknown = own('nothing');
    await pa().ads_hold_clear('meta', unknown);
    expect(await sql('select 1 from platform.ads_holds where account = $1', [unknown])).toEqual([]);
  });

  it('a wait the platform named holds for both, at most 24 hours; a stop is never shortened', async () => {
    const account = own('named');
    const hold = () => pa().ads_hold_get('meta', account);
    await pa().ads_hold_put('meta', account, 300_000);
    near((await hold()).normalMs, 300_000, 'normal');
    near((await hold()).safetyMs, 300_000, 'safety');
    await pa().ads_hold_put('meta', account, 1000);
    await pa().ads_hold_put('meta', account, null);
    near((await hold()).normalMs, 300_000, 'not shortened');
    near((await hold()).safetyMs, 300_000, 'safety not shortened');
    await pa().ads_hold_put('meta', account, 7 * 24 * HOUR);
    near((await hold()).normalMs, 24 * HOUR, 'a day at most');
    near((await hold()).safetyMs, 24 * HOUR, 'a day at most, safety');
    expect((await hold()).streak).toBe(1);
    // The function cuts it itself, and a wait too long for an int is cut before the call.
    const [direct, long] = [own('direct'), own('long')];
    await sql(
      'select platform_api.ads_hold_put($1, $2, $3)',
      ['meta', direct, 7 * 24 * HOUR],
      'client',
    );
    near((await pa().ads_hold_get('meta', direct)).normalMs, 24 * HOUR, 'cut by the function');
    await pa().ads_hold_put('meta', long, Number.MAX_SAFE_INTEGER);
    near((await pa().ads_hold_get('meta', long)).normalMs, 24 * HOUR, 'a wait of ages');
    // A wait below 1 ms is no wait.
    for (const none of [0, -5]) {
      const other = own('none');
      await pa().ads_hold_put('meta', other, none);
      near((await pa().ads_hold_get('meta', other)).normalMs, 60_000, String(none));
    }
  });

  it('a stopped account stops no other account and no other platform', async () => {
    const [stopped, free] = [own('stopped'), own('free')];
    await pa().ads_hold_put('meta', stopped, null);
    expect(await pa().ads_hold_get('meta', free)).toEqual(FREE);
    expect(await pa().ads_hold_get('google', stopped)).toEqual(FREE);
  });

  it('the platform-wide account stops every account; the longer stop counts', async () => {
    const [one, two] = [own('wide'), own('wide')];
    const reset = () =>
      sql(`delete from platform.ads_holds where platform = 'amazon' and account = '*'`);
    await reset();
    try {
      await pa().ads_hold_put('amazon', '*', null);
      const hold = await pa().ads_hold_get('amazon', one);
      near(hold.normalMs, 60_000, 'normal');
      near(hold.safetyMs, 60_000, 'safety');
      expect([hold.streak, hold.platformStreak]).toEqual([0, 1]);
      await pa().ads_hold_put('amazon', two, 600_000);
      const longer = await pa().ads_hold_get('amazon', two);
      near(longer.normalMs, 600_000, 'the account’s own stop is longer');
      expect([longer.streak, longer.platformStreak]).toEqual([1, 1]);
      expect(await pa().ads_hold_get('meta', one)).toEqual(FREE);
      // Its stop has ended: the streak is still answered, and gone after a clear.
      await sql(
        `update platform.ads_holds set until = now(), safety_until = now()
          where platform = 'amazon' and account = '*'`,
      );
      expect(await pa().ads_hold_get('amazon', one)).toEqual({ ...FREE, platformStreak: 1 });
      await pa().ads_hold_clear('amazon', '*');
      expect(await pa().ads_hold_get('amazon', one)).toEqual(FREE);
    } finally {
      await reset();
    }
  });

  it('a test’s own platform-wide account stops the callers that name it, and no other', async () => {
    const account = own('scoped');
    const wide = `${own('scope')}*`;
    await pa().ads_hold_put('meta', wide, null);
    const hold = await pa().ads_hold_get('meta', account, wide);
    near(hold.normalMs, 60_000, 'normal');
    expect([hold.streak, hold.platformStreak]).toEqual([0, 1]);
    expect(await pa().ads_hold_get('meta', account)).toEqual(FREE);
  });

  it('does not read the stops of other accounts while it holds its own, also when the index looks dearer than the table', async () => {
    const ROWS = 5000;
    // One transaction, rolled back: no other file sees the rows, and the counts are its own.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.ads_holds (platform, account, until, safety_until)
           select 'meta', $1 || i, now(), now() from generate_series(1, ${ROWS}) i`,
          [own('crowd')],
        );
        await c.query('set local random_page_cost = 100000');
        const [before] = await rowsRead(c, ['ads_holds']);
        await c.query(`select platform_api.ads_hold_put('meta', $1, null)`, [own('mine')]);
        const [after] = await rowsRead(c, ['ads_holds']);
        expect(Number(after) - Number(before)).toBeLessThan(ROWS / 2);
        expect(await plannerSettings(c)).toEqual({ seqscan: 'on', sort: 'on' });
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('ads_hold_get and ads_hold_clear find their rows by the whole key, also with old statistics', async () => {
    const ROWS = 5000;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        // The planner's figures are from a time when the table was nearly empty. The lock this takes is
        // held for the few milliseconds until the rollback.
        await c.query('truncate platform.ads_holds');
        const mine = own('mine');
        await c.query(`select platform_api.ads_hold_put('amazon', $1, 60000)`, [mine]);
        await c.query('analyze platform.ads_holds');
        await c.query(
          `insert into platform.ads_holds (platform, account, until, safety_until)
           select 'amazon', $1 || i, now(), now() from generate_series(1, ${ROWS}) i`,
          [own('crowd')],
        );
        const [before] = await rowsRead(c, ['ads_holds']);
        const [hold] = await c.query(`select * from platform_api.ads_hold_get('amazon', $1)`, [
          mine,
        ]);
        expect(Number(hold?.normal_ms)).toBeGreaterThan(0);
        expect([hold?.streak, hold?.platform_streak]).toEqual([1, 0]);
        await c.query(`select platform_api.ads_hold_clear('amazon', $1)`, [mine]);
        const [after] = await rowsRead(c, ['ads_holds']);
        expect(Number(after) - Number(before)).toBeLessThan(10);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('refuses an empty account and one of more than 100 characters', async () => {
    expect(await failure(pa().ads_hold_put('meta', '', null))).toBe(CHECK);
    expect(await failure(pa().ads_hold_put('meta', 'a'.repeat(101), null))).toBe(CHECK);
    expect(await failure(pa().ads_hold_put('meta', own('a').padEnd(100, 'x'), 1))).toBe('resolved');
  });
});

describe('ads_alarm_note', () => {
  const alarmsOf = (tenantId: string) =>
    sql(
      `select platform, code, count,
              (now() at time zone 'UTC')::date - day as days
         from platform.ads_alarms where tenant_id = $1::uuid order by days, platform`,
      [tenantId],
    );

  it('adds one per tenant, platform and day (UTC)', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    await Promise.all(
      Array.from({ length: 5 }, () => pa().ads_alarm_note('meta', a.tenantId, 'wrong_account')),
    );
    await pa().ads_alarm_note('google', a.tenantId, 'wrong_account');
    await pa().ads_alarm_note('meta', b.tenantId, 'wrong_account');
    const row = (platform: string, count: number) => ({
      platform,
      code: 'wrong_account',
      count,
      days: 0,
    });
    expect(await alarmsOf(a.tenantId)).toEqual([row('google', 1), row('meta', 5)]);
    expect(await alarmsOf(b.tenantId)).toEqual([row('meta', 1)]);
  });

  it('refuses a code outside the closed list', async () => {
    const t = await createTestTenant();
    expect(await failure(pa().ads_alarm_note('meta', t.tenantId, 'other' as 'wrong_account'))).toBe(
      CHECK,
    );
    expect(await alarmsOf(t.tenantId)).toEqual([]);
  });

  it('counts the alarms of prepaid advertising money under stripe, and only those', async () => {
    const t = await createTestTenant();
    const codes: AdsFundsAlarmCode[] = [
      'invoice_mismatch',
      'paid_without_money',
      'refund_failed',
      'dispute',
      'fee_missing',
      'share_open',
    ];
    for (const code of codes) await pa().ads_alarm_note('stripe', t.tenantId, code);
    expect((await alarmsOf(t.tenantId)).map((r) => r.code).sort()).toEqual([...codes].sort());
    const crossed = (platform: string, code: string) =>
      failure(pa().ads_alarm_note(platform as 'stripe', t.tenantId, code as 'dispute'));
    expect(await crossed('stripe', 'wrong_account')).toBe(CHECK);
    expect(await crossed('meta', 'dispute')).toBe(CHECK);
    // That `stripe` gets no pace and no stop is held by the table of rates since migration 5801
    // (packages/server/test/connectors/send/vendors.test.ts).
  });

  it('counts what leads to no tenant under the nil id, for stripe alone', async () => {
    const NOBODY = '00000000-0000-0000-0000-000000000000';
    const count = async () =>
      (await alarmsOf(NOBODY)).filter((r) => r.days === 0).reduce((n, r) => n + Number(r.count), 0);
    const before = await count();
    await pa().ads_alarm_note('stripe', null, 'invoice_mismatch');
    expect(await count()).toBeGreaterThan(before);
    await pa().ads_alarm_note('meta', null as unknown as string, 'wrong_account');
    expect((await alarmsOf(NOBODY)).filter((r) => r.platform === 'meta')).toEqual([]);
    const unknown = newTenantId();
    await pa().ads_alarm_note('stripe', unknown, 'dispute');
    expect(await alarmsOf(unknown)).toEqual([]);
  });

  it('writes nothing for an id that names no tenant, nor for a tenant deleted while it waits', async () => {
    const unknown = newTenantId();
    await pa().ads_alarm_note('meta', unknown, 'wrong_account');
    expect(await alarmsOf(unknown)).toEqual([]);

    const { tenantId } = await createTestTenant();
    let note: Promise<void> | undefined;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [tenantId]);
      await c.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
      note = pa().ads_alarm_note('meta', tenantId, 'wrong_account');
      // Long enough for the note to reach the tenant's row before the deletion commits.
      await sleep(300);
      await c.query('commit');
    });
    await note;
    expect(await alarmsOf(tenantId)).toEqual([]);
  });

  it('removes only this tenant’s rows older than 30 days', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const seed = (tenantId: string, days: number) =>
      sql(
        `insert into platform.ads_alarms (platform, tenant_id, day, code)
         values ('tiktok', $1::uuid, (now() at time zone 'UTC')::date - $2::int, 'wrong_account')`,
        [tenantId, days],
      );
    for (const t of [a, b]) for (const days of [30, 31, 90]) await seed(t.tenantId, days);
    await pa().ads_alarm_note('meta', a.tenantId, 'wrong_account');
    expect((await alarmsOf(a.tenantId)).map((r) => r.days)).toEqual([0, 30]);
    expect((await alarmsOf(b.tenantId)).map((r) => r.days)).toEqual([30, 31, 90]);
  });

  it.each([
    ['', '4'],
    [', also when the index looks dearer than the table', '100000'],
  ])('does not read the rows of other tenants to find its old ones%s', async (_, pageCost) => {
    const ROWS = 5000;
    const { tenantId } = await createTestTenant();
    // One transaction, rolled back. The statistics are from a time when the table held this
    // tenant's old rows only.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.ads_alarms (platform, tenant_id, day, code)
           select 'tiktok', $1::uuid, '1990-01-01'::date + i, 'wrong_account'
             from generate_series(1, ${ROWS}) i`,
          [tenantId],
        );
        await c.query('analyze platform.ads_alarms');
        await c.query(
          `delete from platform.ads_alarms where tenant_id = $1::uuid and day > '1990-01-21'`,
          [tenantId],
        );
        await c.query(
          `insert into platform.ads_alarms (platform, tenant_id, day, code)
           select 'meta', gen_random_uuid(), '1990-01-01', 'wrong_account'
             from generate_series(1, ${ROWS}) i`,
        );
        await c.query(`set local random_page_cost = ${pageCost}`);
        const [before] = await rowsRead(c, ['ads_alarms']);
        await c.query(`select platform_api.ads_alarm_note('meta', $1::uuid, 'wrong_account')`, [
          tenantId,
        ]);
        const [after] = await rowsRead(c, ['ads_alarms']);
        expect(Number(after) - Number(before)).toBeLessThan(ROWS / 2);
        const left = await c.query(
          'select platform from platform.ads_alarms where tenant_id = $1::uuid',
          [tenantId],
        );
        expect(left).toEqual([{ platform: 'meta' }]);
        expect(await plannerSettings(c)).toEqual({ seqscan: 'on', sort: 'on' });
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('does not read the other tenants to lock its own, also when the index looks dearer than the table', async () => {
    const ROWS = 5000;
    const { tenantId } = await createTestTenant();
    // One transaction, rolled back: no other file sees the rows, and the counts are its own. As the
    // local superuser, who alone may seed without the table's triggers; the rest runs as the migrator.
    const asSuperuser = { ...process.env, ...unsafeDbEnv('superuser') };
    const seededAndMeasured = async (c: SqlRunner) => {
      await c.query('begin');
      try {
        // For the seed alone, in this session alone: a trigger of the meter (0670) looks each new
        // tenant up, which is nothing for one and seconds for thousands in one statement.
        await c.query('set local session_replication_role = replica');
        await c.query(
          `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
           select gen_random_uuid(), 'Crowd', 'crowd-' || $2 || '-' || i, t.region, t.database_id,
                  t.plan_key
             from platform.tenants t cross join generate_series(1, ${ROWS}) i
            where t.id = $1::uuid`,
          [tenantId, RUN],
        );
        await c.query('set local session_replication_role = origin');
        await c.query('set local role erp_migrator');
        await c.query('set local random_page_cost = 100000');
        // An id that names no tenant ends early: the caller's settings are back then too.
        for (const id of [tenantId, newTenantId()]) {
          const [before] = await rowsRead(c, ['tenants']);
          await c.query(`select platform_api.ads_alarm_note('meta', $1::uuid, 'wrong_account')`, [
            id,
          ]);
          const [after] = await rowsRead(c, ['tenants']);
          expect(Number(after) - Number(before)).toBeLessThan(ROWS / 2);
          expect(await plannerSettings(c)).toEqual({ seqscan: 'on', sort: 'on' });
        }
      } finally {
        await c.query('rollback');
      }
    };
    await withConn('admin', 'platform', seededAndMeasured, asSuperuser);
  });
});
