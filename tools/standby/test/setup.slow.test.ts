// Setting up a standby on two private clusters (tools/standby/setup.mjs, docs/design/part-31.md 2.3,
// 2.9, 5.1), on a pair whose primary holds a tenant, a member and records (rows of the
// hash-partitioned `tenant.records_v2` among them): `standby:check` names an attribute removed from
// a role; a standby that holds a tenant row is refused and left exactly as it was; after `init`
// every listed table has equal digests on both sides and new rows stream; the fenced standby
// refuses the application roles at connect (42501) and none of them may read the subscription's
// connection string; a second `init` changes nothing; `--rebuild` copies every row again, and ends an
// application connection still open on the standby (TS7AS11a).
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadStandbyConfig } from '../config.mjs';
import { waitFor } from '../pg-local.mjs';
import { runCheck } from '../roles.mjs';
import { runInit, standbyInit } from '../setup.mjs';
import { subscriptionName } from '../sync.mjs';
import { standbyTables, tableDigests } from '../tables.mjs';
import { usePair } from './support.ts';

const CASE_MS = 180_000;
const SEED_MS = 60_000;
const COPY_MS = 120_000;
const pair = usePair();
const tenantId = randomUUID();
const otherTenants = [randomUUID(), randomUUID(), randomUUID()];
/** Two price lines of the primary (migration 4220): no line of theirs can be deleted or truncated. */
const prices = [randomUUID(), randomUUID()] as const;

function env(): Record<string, string> {
  const p = pair();
  return { ...p.primaryEnv, ...p.standbyVars };
}

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/** The digests of every listed table, read as erp_replicator (BYPASSRLS) on `side`. */
async function digests(side: 'a' | 'b', tables: string[]) {
  return withSql(pair()[side].url('erp', 'replicator'), (sql) => tableDigests(sql, tables));
}

async function listed(): Promise<string[]> {
  return withSql(pair().a.url('erp', 'replicator'), (sql) => standbyTables(sql));
}

/** What a refused or unchanged init must leave as it was on a cluster. */
async function snapshot(side: 'a' | 'b') {
  const c = pair()[side];
  const [state] = await c.query(
    'erp',
    'select role, pair, changed_at::text as at from standby.state',
  );
  const [db] = await c.query(
    'postgres',
    "select datacl::text as acl from pg_database where datname = 'erp'",
  );
  const subs = await c.query('erp', 'select oid::text, subname from pg_subscription order by 1');
  const pubs = await c.query('erp', 'select pubname from pg_publication order by 1');
  const slots = await c.query('erp', 'select slot_name from pg_replication_slots order by 1');
  const all = await withSql(c.url('erp', 'replicator'), (sql) => standbyTables(sql, []));
  return { state, acl: db?.acl, subs, pubs, slots, digests: await digests(side, all) };
}

beforeAll(async () => {
  const ids = (n: number) => Array.from({ length: n }, () => `'${randomUUID()}'`);
  const typeId = randomUUID();
  const v2 = [tenantId, ...otherTenants]
    .flatMap((t) => ids(5).map((id) => `('${t}', ${id}, '${typeId}', '{"n": 1}')`))
    .join(', ');
  await pair().a.query(
    'erp',
    `insert into platform.plans (key, name) values ('standby-test', 'Standby test')
       on conflict (key) do nothing;
     insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select '${tenantId}', 'Standby test', 'standby-test', 'active', d.region, d.id, 'standby-test'
         from platform.databases d where d.id = 'main';
     insert into tenant.user_roles (tenant_id, user_id, role_id)
       values ('${tenantId}', '${randomUUID()}', '${randomUUID()}');
     select platform_api.plan_price_add(p.id, 'standby-test', 'us', false, 'EUR', p.amount, 'month',
                                        'exclusive', null),
            platform_api.plan_price_ready(p.id, p.stripe)
       from (values ('${prices[0]}'::uuid, 900, 'price_standby_0'),
                    ('${prices[1]}'::uuid, 1200, 'price_standby_1')) p (id, amount, stripe);
     select platform_api.plan_price_use('${prices[0]}');
     -- Rows of the old records table, as a tenant that has not moved yet holds them (the storage
     -- guard of migration 0255 refuses them otherwise).
     set session_replication_role = replica;
     insert into tenant.records (tenant_id, id, type_id, data)
       select '${tenantId}', gen_random_uuid(), '${typeId}', jsonb_build_object('i', i)
         from generate_series(1, 25) i;
     set session_replication_role = origin;
     insert into tenant.records_v2 (tenant_id, id, type_id, data) values ${v2};`,
  );
}, SEED_MS);

describe('standby:check', () => {
  it(
    'names an attribute removed on either side, and says ok when all are back',
    async () => {
      const { a, b } = pair();
      const lines: string[] = [];
      const log = (l: string) => lines.push(l);
      expect(await runCheck({ env: env(), log })).toBe(0);
      expect(lines).toEqual(['standby:check ok main']);

      await b.query('postgres', 'revoke pg_monitor from erp_replicator');
      await a.query('postgres', 'alter role erp_replicator noreplication');
      await a.query('postgres', 'revoke pg_signal_backend from erp_migrator');
      lines.length = 0;
      try {
        expect(await runCheck({ env: env(), log })).toBe(1);
      } finally {
        await b.query('postgres', 'grant pg_monitor to erp_replicator');
        await a.query('postgres', 'alter role erp_replicator replication');
        await a.query('postgres', 'grant pg_signal_backend to erp_migrator');
      }
      expect(lines).toEqual([
        'main primary erp_replicator: REPLICATION',
        'main primary erp_migrator: member of pg_signal_backend',
        'main standby erp_replicator: member of pg_monitor',
      ]);

      // init refuses on the same check, before any change.
      const before = await snapshot('b');
      await b.query('erp', 'revoke create on database erp from erp_replicator');
      lines.length = 0;
      try {
        expect(await runInit({ env: env(), log })).toBe(1);
      } finally {
        await b.query('postgres', 'grant create on database erp to erp_replicator');
      }
      expect(lines.join('\n')).toContain('main standby erp_replicator: CREATE on the database');
      expect(await snapshot('b')).toEqual(before);
    },
    CASE_MS,
  );
});

describe('standby:init', () => {
  it(
    'refuses a standby that holds a tenant row and leaves both sides exactly as they were',
    async () => {
      const { b } = pair();
      const live = randomUUID();
      await b.query(
        'erp',
        `insert into platform.plans (key, name) values ('live', 'Live') on conflict (key) do nothing;
         insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           select '${live}', 'Live', 'live-one', 'active', d.region, d.id, 'live'
             from platform.databases d where d.id = 'main';`,
      );
      const before = { a: await snapshot('a'), b: await snapshot('b') };
      const lines: string[] = [];
      try {
        expect(await runInit({ env: env(), log: (l: string) => lines.push(l) })).toBe(1);
        expect(lines.join('\n')).toMatch(/holds data \(rows in platform\.tenants\)/);
        expect({ a: await snapshot('a'), b: await snapshot('b') }).toEqual(before);

        // A tenant row that only a role bypassing row security sees refuses it as well.
        await b.query('erp', `delete from platform.tenants where id = '${live}'`);
        await b.query(
          'erp',
          `insert into tenant.user_roles (tenant_id, user_id, role_id)
             values ('${live}', '${randomUUID()}', '${randomUUID()}')`,
        );
        lines.length = 0;
        expect(await runInit({ env: env(), log: (l: string) => lines.push(l) })).toBe(1);
        expect(lines.join('\n')).toMatch(/holds data \(rows in tenant\.user_roles\)/);
      } finally {
        await b.query(
          'erp',
          `delete from tenant.user_roles where tenant_id = '${live}';
           delete from platform.tenants where id = '${live}';
           delete from platform.plans where key = 'live';`,
        );
      }
    },
    CASE_MS,
  );

  it(
    'refuses a primary that is itself a standby (swapped URLs), changing nothing',
    async () => {
      const { a } = pair();
      await a.query('erp', "update standby.state set role = 'standby', pair = 'main'");
      const before = { a: await snapshot('a'), b: await snapshot('b') };
      const lines: string[] = [];
      try {
        expect(await runInit({ env: env(), log: (l: string) => lines.push(l) })).toBe(1);
        expect(lines.join('\n')).toMatch(/the primary of "main" is itself a standby/);
        expect({ a: await snapshot('a'), b: await snapshot('b') }).toEqual(before);
      } finally {
        await a.query('erp', "update standby.state set role = 'none', pair = null");
      }
    },
    CASE_MS,
  );

  it(
    'refuses when the replicator URL reaches another, empty database than the standby URL (review)',
    async () => {
      const { b } = pair();
      // An empty look-alike: it would pass the guard, while the truncate would hit the standby URL's
      // database, which here holds a tenant.
      await b.query('postgres', 'drop database if exists erp_other with (force)');
      await b.query('postgres', 'create database erp_other');
      await b.query(
        'erp_other',
        `create schema standby;
         create table standby.state (id smallint primary key, role text not null, pair text,
                                     changed_at timestamptz not null default now());
         insert into standby.state (id, role) values (1, 'none');
         create schema platform; create table platform.tenants (id uuid primary key);
         create schema tenant;`,
      );
      const live = randomUUID();
      await b.query(
        'erp',
        `insert into platform.plans (key, name) values ('live', 'Live') on conflict (key) do nothing;
         insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           select '${live}', 'Live', 'live-two', 'active', d.region, d.id, 'live'
             from platform.databases d where d.id = 'main';`,
      );
      try {
        const before = { a: await snapshot('a'), b: await snapshot('b') };
        const config = loadStandbyConfig(env());
        const wrong = {
          ...config,
          pairs: config.pairs.map((p) => ({
            ...p,
            replicatorUrl: b.url('erp_other', 'replicator'),
          })),
        };
        const lines: string[] = [];
        await expect(
          standbyInit(wrong, { log: (l: string) => lines.push(l), timeoutMs: COPY_MS }),
        ).rejects.toThrow(/do not reach the same database/);
        expect({ a: await snapshot('a'), b: await snapshot('b') }).toEqual(before);
      } finally {
        await b.query(
          'erp',
          `delete from platform.tenants where id = '${live}';
           delete from platform.plans where key = 'live';`,
        );
        await b.query('postgres', 'drop database if exists erp_other with (force)');
      }
    },
    CASE_MS,
  );

  it(
    'copies every listed table, then new rows stream',
    async () => {
      const { a, b } = pair();
      const lines: string[] = [];
      const config = loadStandbyConfig(env());
      const result = await standbyInit(config, {
        log: (l: string) => lines.push(l),
        timeoutMs: COPY_MS,
      });
      expect(result).toEqual([{ name: 'main', outcome: 'created' }]);
      expect(lines.some((l) => /tables copied/.test(l))).toBe(true);
      expect(lines.at(-1)).toMatch(/the standby streams/);

      const tables = await listed();
      expect(tables).toContain('tenant.records_v2');
      const [onA, onB] = [await digests('a', tables), await digests('b', tables)];
      expect(onB).toEqual(onA);
      expect(onA['platform.tenants']?.rows).toBeGreaterThan(0);
      expect(onA['tenant.user_roles']?.rows).toBe(1);
      expect(onA['tenant.records']?.rows).toBe(25);
      expect(onA['tenant.records_v2']?.rows).toBe(20);
      // The v2 rows sit in several parts on the standby, as on the primary.
      const parts = await b.query(
        'erp',
        'select count(distinct tableoid)::int as n from tenant.records_v2',
      );
      expect(parts[0]?.n).toBeGreaterThan(1);

      expect(await b.query('erp', 'select role, pair from standby.state')).toEqual([
        { role: 'standby', pair: 'main' },
      ]);
      expect(await a.query('erp', 'select role, pair from standby.state')).toEqual([
        { role: 'primary', pair: 'main' },
      ]);
      const [grant] = await a.query(
        'erp',
        "select has_function_privilege('erp_replicator', 'standby.beat()', 'execute') as ok",
      );
      expect(grant?.ok).toBe(true);
      const [pub] = await a.query(
        'erp',
        "select pubviaroot, pg_get_userbyid(pubowner) as owner from pg_publication where pubname = 'erp_standby'",
      );
      expect(pub).toEqual({ pubviaroot: true, owner: 'erp_migrator' });
      const [sub] = await b.query(
        'erp',
        `select pg_get_userbyid(subowner) as owner, subrunasowner, subdisableonerr, subslotname,
                subpasswordrequired
           from pg_subscription where subname = '${subscriptionName('main')}'`,
      );
      expect(sub).toEqual({
        owner: 'erp_replicator',
        subrunasowner: true,
        subdisableonerr: true,
        subslotname: 'erp_standby_main',
        subpasswordrequired: true,
      });

      const id = randomUUID();
      await a.query(
        'erp',
        `insert into tenant.records_v2 (tenant_id, id, type_id) values ('${tenantId}', '${id}', '${randomUUID()}')`,
      );
      await waitFor(
        async () =>
          (await b.query('erp', `select 1 from tenant.records_v2 where id = '${id}'`)).length === 1,
        { timeoutMs: COPY_MS, label: 'a new row on the standby' },
      );
    },
    CASE_MS,
  );

  it(
    'empties and copies a table that refuses TRUNCATE (migration 4220); the standby refuses it again after',
    async () => {
      const { a, b } = pair();
      const inUse = () =>
        b.query('erp', 'select id::text, in_use from platform.plan_prices order by amount_minor');
      expect(await inUse()).toEqual([
        { id: prices[0], in_use: true },
        { id: prices[1], in_use: false },
      ]);
      for (const text of [
        'truncate platform.plan_prices cascade',
        'delete from platform.plan_prices',
        'update platform.plan_prices set amount_minor = 1',
      ]) {
        await expect(b.query('erp', text), text).rejects.toMatchObject({ code: '23001' });
      }
      // A change of the price in use streams: the copy's worker fires no trigger of the table.
      await a.query('erp', `select platform_api.plan_price_use('${prices[1]}')`);
      await waitFor(async () => (await inUse())[1]?.in_use === true, {
        timeoutMs: COPY_MS,
        label: 'the new price in use on the standby',
      });
      expect((await inUse())[0]?.in_use).toBe(false);
    },
    CASE_MS,
  );

  it(
    'fences the standby: the application roles get 42501 at connect and cannot read the connection string',
    async () => {
      const { a, b } = pair();
      for (const role of ['client', 'admin', 'dispatch', 'ops']) {
        let code: string | undefined;
        try {
          await withSql(b.url('erp', role), (sql) => sql`select 1`);
        } catch (e) {
          code = (e as { code?: string }).code;
        }
        expect(code, role).toBe('42501');
        // The primary still lets them in.
        expect(
          await withSql(a.url('erp', role), async (sql) => (await sql`select 1 as one`)[0]?.one),
        ).toBe(1);
      }
      for (const role of ['migrator', 'replicator', 'backup']) {
        expect(
          await withSql(b.url('erp', role), async (sql) => (await sql`select 1 as one`)[0]?.one),
          role,
        ).toBe(1);
      }
      const rows = await b.query(
        'erp',
        `select r.rolname,
                has_column_privilege(r.oid, 'pg_catalog.pg_subscription', 'subconninfo', 'select') as reads
           from pg_roles r where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch', 'erp_ops', 'erp_backup')
          order by 1`,
      );
      // erp_backup reads it through pg_read_all_data (PostgreSQL 16; docs/DECISIONS.md, TS7AS03);
      // it is no application role and connects to the standby only to back it up.
      expect(rows.map((r) => [r.rolname, r.reads])).toEqual([
        ['erp_admin', false],
        ['erp_backup', true],
        ['erp_client', false],
        ['erp_dispatch', false],
        ['erp_ops', false],
      ]);
    },
    CASE_MS,
  );

  it(
    'changes nothing when run again on the streaming pair',
    async () => {
      const { b } = pair();
      const id = randomUUID();
      // A row written on the standby directly: a truncate would remove it.
      await b.query(
        'erp',
        `insert into tenant.user_roles (tenant_id, user_id, role_id) values ('${tenantId}', '${id}', '${randomUUID()}')`,
      );
      const before = { a: await snapshot('a'), b: await snapshot('b') };
      const lines: string[] = [];
      expect(await runInit({ env: env(), log: (l: string) => lines.push(l) })).toBe(0);
      expect(lines[0]).toBe(
        'standby:init main: already a standby with its subscription; nothing changed',
      );
      expect({ a: await snapshot('a'), b: await snapshot('b') }).toEqual(before);
      expect(
        (await b.query('erp', `select 1 from tenant.user_roles where user_id = '${id}'`)).length,
      ).toBe(1);
    },
    CASE_MS,
  );

  it(
    'PostgreSQL 16: no password_required = false for a non-superuser, the applying role must bypass row security, an error disables the copy',
    async () => {
      const { a, b } = pair();
      let code: string | undefined;
      try {
        await withSql(b.url('erp', 'replicator'), (sql) =>
          sql.unsafe(
            `create subscription erp_probe connection 'host=127.0.0.1 port=1 dbname=erp user=erp_replicator'
               publication erp_standby with (connect = false, password_required = false)`,
          ),
        );
      } catch (e) {
        code = (e as { code?: string }).code;
      }
      expect(code).toBe('42501');

      const sub = subscriptionName('main');
      const id = randomUUID();
      await b.query('postgres', 'alter role erp_replicator nobypassrls');
      try {
        await a.query(
          'erp',
          `insert into tenant.user_roles (tenant_id, user_id, role_id) values ('${tenantId}', '${id}', '${randomUUID()}')`,
        );
        await waitFor(
          async () =>
            (
              await b.query(
                'erp',
                `select subenabled from pg_subscription where subname = '${sub}'`,
              )
            )[0]?.subenabled === false,
          { timeoutMs: COPY_MS, label: 'the subscription to be disabled' },
        );
      } finally {
        await b.query('postgres', 'alter role erp_replicator bypassrls');
      }
      expect(
        (await b.query('erp', `select 1 from tenant.user_roles where user_id = '${id}'`)).length,
      ).toBe(0);
      await b.query('erp', `alter subscription ${sub} enable`);
      await waitFor(
        async () =>
          (await b.query('erp', `select 1 from tenant.user_roles where user_id = '${id}'`))
            .length === 1,
        { timeoutMs: COPY_MS, label: 'the row after enable' },
      );
    },
    CASE_MS,
  );

  it(
    'copies every row again with --rebuild',
    async () => {
      const { a, b } = pair();
      const [old] = await b.query('erp', 'select oid::text as oid from pg_subscription');
      expect((await b.query('erp', 'select 1 from tenant.user_roles')).length).toBe(3);
      // What an old primary wrote into its change feed and its stored totals: not copied, so no
      // delete of the primary (a tenant that was deleted) would ever reach it. The rebuild empties it.
      await b.query(
        'erp',
        `insert into tenant.change_log (tenant_id, id, subject, kind)
           values ('${tenantId}', gen_random_uuid(), 'feed.all', 'subject');
         insert into feed.ticks (tenant_id) values ('${tenantId}');
         insert into tenant.totals_rollups
             (tenant_id, id, type_id, grain, def_hash, source, state, cursor_txid)
           values ('${tenantId}', '${tenantId}', gen_random_uuid(), 'none', 'h', 'plan', 'live', 1);
         insert into tenant.totals_rollup_rows (tenant_id, rollup_id, bucket, n)
           values ('${tenantId}', '${tenantId}', '-infinity', 7);
         insert into tenant.totals_rollup_members (tenant_id, rollup_id, record_id, version, bucket)
           values ('${tenantId}', '${tenantId}', gen_random_uuid(), 1, '-infinity')`,
      );
      const feedRows = async () =>
        (
          await b.query(
            'erp',
            `select (select count(*)::int from tenant.change_log) as log,
                    (select count(*)::int from feed.ticks) as ticks,
                    (select count(*)::int from tenant.totals_rollups)
                      + (select count(*)::int from tenant.totals_rollup_rows)
                      + (select count(*)::int from tenant.totals_rollup_members) as totals`,
          )
        )[0];
      expect(await feedRows()).toEqual({ log: 1, ticks: 1, totals: 3 });
      const lines: string[] = [];
      expect(
        await runInit({
          argv: ['--names', 'main', '--rebuild'],
          env: env(),
          log: (l: string) => lines.push(l),
          timeoutMs: COPY_MS,
        }),
      ).toBe(0);
      expect(lines.join('\n')).toMatch(/dropped the old subscription/);
      const [now] = await b.query('erp', 'select oid::text as oid from pg_subscription');
      expect(now?.oid).not.toBe(old?.oid);
      const tables = await listed();
      const [onA, onB] = [await digests('a', tables), await digests('b', tables)];
      expect(onB).toEqual(onA);
      expect(onB['tenant.user_roles']?.rows).toBe(2);
      expect(await feedRows()).toEqual({ log: 0, ticks: 0, totals: 0 });
      // One slot on the primary: the old one went with its subscription.
      expect(await a.query('erp', 'select slot_name from pg_replication_slots')).toEqual([
        { slot_name: 'erp_standby_main' },
      ]);
    },
    CASE_MS,
  );

  it(
    'ends an application connection open on the standby, then empties the tables again (TS7AS11a)',
    async () => {
      const { b } = pair();
      const rebuild = async () => {
        const lines: string[] = [];
        const code = await runInit({
          argv: ['--names', 'main', '--rebuild'],
          env: env(),
          log: (l: string) => lines.push(l),
          timeoutMs: COPY_MS,
        });
        return { code, text: lines.join('\n') };
      };
      await b.query('postgres', 'grant connect on database erp to erp_client');
      const app = postgres(b.url('erp', 'client'), { max: 1, max_lifetime: null });
      await b.query('postgres', 'revoke pg_signal_backend from erp_migrator');
      try {
        const [{ pid }] = await app`select pg_backend_pid() as pid`;
        const open = () => b.query('erp', `select 1 from pg_stat_activity where pid = ${pid}`);
        // Without pg_signal_backend the standby stays fenced and empty, and the message says why.
        const refused = await rebuild();
        expect(refused.code).toBe(1);
        expect(refused.text).toMatch(
          /is fenced and empty but does not copy yet.*pg_signal_backend/,
        );
        expect(await open()).toHaveLength(1);
        // A row on the standby alone, as that connection could have written it.
        const id = randomUUID();
        await b.query(
          'erp',
          `insert into tenant.user_roles (tenant_id, user_id, role_id) values ('${tenantId}', '${id}', '${randomUUID()}')`,
        );
        await b.query('postgres', 'grant pg_signal_backend to erp_migrator');
        const done = await rebuild();
        expect(done.code, done.text).toBe(0);
        expect(done.text).toMatch(
          /1 application connection\(s\) ended on the standby, tables emptied again/,
        );
        expect(await open()).toHaveLength(0);
        await expect(app`select 1`).rejects.toMatchObject({ code: '42501' });
        const tables = await listed();
        const [onA, onB] = [await digests('a', tables), await digests('b', tables)];
        expect(onB).toEqual(onA);
      } finally {
        await b.query('postgres', 'grant pg_signal_backend to erp_migrator');
        await app.end({ timeout: 1 });
      }
      // With none open nothing is signalled, so erp_migrator needs no pg_signal_backend there.
      await b.query('postgres', 'revoke pg_signal_backend from erp_migrator');
      try {
        const quiet = await rebuild();
        expect(quiet.code, quiet.text).toBe(0);
        expect(quiet.text).not.toMatch(/connection\(s\) ended/);
      } finally {
        await b.query('postgres', 'grant pg_signal_backend to erp_migrator');
      }
    },
    CASE_MS,
  );
});
