// KSB4 (docs/design/part-31.md 2.2 and 3.1): the standby copies every table it can copy safely
// and no other. The shared test databases are not scanned: other files create keyless scratch
// tables there at any time. The catalog cases run on a scratch database copied from the run's
// scratch template (fully migrated; one database for platform and tenant data, as at launch),
// and under `pnpm test:split` also on one database per kind of migration, migrated here: every
// table is listed or skipped with a reason, no partition is listed, and every listed table can be
// published. The synthetic cases, the digests, the bookkeeping of migrations 3100 and 3101 and the
// privileges of the application roles (Q31.1) run in the first scratch database.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commandEnv, loadDbEnv } from '../../../packages/db/src/env.ts';
import { databaseName, defaultMigrationsDir, migrate } from '../../../packages/db/src/migrate.ts';
import { createFromScratchTemplate, LOCAL_SUPERUSER } from '../../../packages/db/src/testing.ts';
import { tableCounts } from '../../backup/restore.mjs';
import { psql } from '../../db/lib.mjs';
import {
  checkPublishable,
  DIGEST_BUCKETS,
  STANDBY_EMPTIED,
  STANDBY_SKIP,
  skipEntryOf,
  standbyTables,
  tableDigests,
} from '../tables.mjs';

const SCRATCH_MS = 240_000;
const PREFIX = 'erp_ts7a_tables_';
const created: string[] = [];
const conns: postgres.Sql[] = [];

const run = loadDbEnv('migrator', commandEnv(undefined));
const split = databaseName(run.platformUrl) !== databaseName(run.tenantUrls.main as string);

/** The run's migrator URL pointed at `db`, optionally as the local superuser. */
function urlOf(db: string, superuser = false): string {
  const u = new URL(run.platformUrl);
  u.pathname = `/${db}`;
  if (superuser) {
    u.username = LOCAL_SUPERUSER.name;
    u.password = LOCAL_SUPERUSER.password;
  }
  return u.toString();
}

function connect(db: string, superuser = true): postgres.Sql {
  const sql = postgres(urlOf(db, superuser), {
    max: 1,
    connect_timeout: 2,
    prepare: false,
    onnotice: () => {},
  });
  conns.push(sql);
  return sql;
}

function newName(label: string): string {
  const name = `${PREFIX}${label}_${randomBytes(4).toString('hex')}`;
  created.push(name);
  return name;
}

/** The launch layout: a copy of the scratch template, else a new database migrated here. */
async function oneDatabase(): Promise<string> {
  const name = newName('one');
  if (createFromScratchTemplate(name, (s) => psql(s))) return name;
  psql(`create database "${name}" owner erp_migrator`);
  await migrate({
    env: { MIGRATOR_PLATFORM_DATABASE_URL: urlOf(name), MIGRATOR_TENANT_DATABASE_URL: urlOf(name) },
    migrationsDir: defaultMigrationsDir,
    log: () => {},
    retryPauseMs: 50,
  });
  return name;
}

/** One database per kind of migration (the split layout): `[platform, tenant]`. */
async function perKind(): Promise<[string, string]> {
  const platform = newName('platform');
  const tenant = newName('tenant');
  for (const name of [platform, tenant]) psql(`create database "${name}" owner erp_migrator`);
  await migrate({
    env: {
      MIGRATOR_PLATFORM_DATABASE_URL: urlOf(platform),
      MIGRATOR_TENANT_DATABASE_URL: urlOf(tenant),
    },
    migrationsDir: defaultMigrationsDir,
    log: () => {},
    retryPauseMs: 50,
  });
  return [platform, tenant];
}

interface CatalogTable {
  name: string;
  partition: boolean;
}

/** Every ordinary and partitioned table outside the system schemas, read independently. */
async function catalogTables(sql: postgres.Sql): Promise<CatalogTable[]> {
  return sql<CatalogTable[]>`
    select n.nspname || '.' || c.relname as name, c.relispartition as partition
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'
     order by 1`;
}

let one = '';
const kinds: { label: string; db: string }[] = [];

beforeAll(async () => {
  one = await oneDatabase();
  kinds.push({ label: 'the launch layout (one database)', db: one });
  if (split) {
    const [platform, tenant] = await perKind();
    kinds.push({ label: 'the platform database of the split layout', db: platform });
    kinds.push({ label: 'the tenant database of the split layout', db: tenant });
  }
}, SCRATCH_MS);

afterAll(async () => {
  await Promise.all(conns.map((c) => c.end({ timeout: 1 }).catch(() => {})));
  for (const name of created) psql(`drop database if exists "${name}" with (force)`);
}, SCRATCH_MS);

describe('the skip list', () => {
  it('names design 2.2, the change feed of part 6 and the stored totals of part 32 exactly, each entry with a reason', () => {
    expect(STANDBY_SKIP.map((s) => s.name)).toEqual([
      'meta.schema_migrations',
      'standby.state',
      'staff_reach.*',
      'pgboss.*',
      'jobs.due',
      'jobs.workers',
      'feed.ticks',
      'tenant.change_log',
      'tenant.totals_rollups',
      'tenant.totals_rollup_rows',
      'tenant.totals_rollup_members',
    ]);
    for (const s of STANDBY_SKIP) expect(s.reason.trim().length, s.name).toBeGreaterThan(10);
    expect(skipEntryOf('pgboss.job')?.name).toBe('pgboss.*');
    expect(skipEntryOf('pgboss_t_1_ab.job')).toBeUndefined();
    expect(skipEntryOf('standby.heartbeat')).toBeUndefined();
    expect(skipEntryOf('jobs.queue')).toBeUndefined();
    // The epoch that makes every browser read again after a switch is copied.
    expect(skipEntryOf('tenant.change_feed_epoch')).toBeUndefined();
    // Only what is not copied is emptied on a new standby beside the copied tables.
    expect([...STANDBY_EMPTIED]).toEqual([
      'feed.ticks',
      'tenant.change_log',
      'tenant.totals_rollups',
      'tenant.totals_rollup_rows',
      'tenant.totals_rollup_members',
    ]);
    for (const name of STANDBY_EMPTIED) expect(skipEntryOf(name)?.name).toBe(name);
  });
});

describe('the tables of a fully migrated database (KSB4)', () => {
  it('lists or skips every table with a reason, lists no partition, and can publish all', async () => {
    expect(kinds.length).toBe(split ? 3 : 1);
    for (const { label, db } of kinds) {
      const sql = connect(db);
      const listed = await standbyTables(sql);
      expect([...listed].sort(), label).toEqual(listed);
      expect(new Set(listed).size, label).toBe(listed.length);
      const catalog = await catalogTables(sql);
      const names = new Set(catalog.map((t) => t.name));
      for (const t of listed) expect(names.has(t), `${label}: ${t} exists`).toBe(true);
      for (const t of catalog) {
        if (t.partition) {
          expect(listed, `${label}: the partition ${t.name}`).not.toContain(t.name);
          continue;
        }
        const skip = skipEntryOf(t.name);
        expect(listed.includes(t.name) !== Boolean(skip), `${label}: ${t.name}`).toBe(true);
        if (skip) expect(skip.reason.trim(), `${label}: ${t.name}`).not.toBe('');
      }
      expect(await checkPublishable(sql), label).toEqual([]);
      expect(listed, label).not.toContain('meta.schema_migrations');
      expect(listed, label).not.toContain('standby.state');
      expect(listed, label).toContain('standby.heartbeat');
      expect(
        listed.filter((t) => t.startsWith('pgboss.') || t === 'jobs.due' || t === 'jobs.workers'),
        label,
      ).toEqual([]);
    }
  });

  it('copies the sessions and the bookkeeping of the online steps, and misses no other kind of data', async () => {
    for (const { label, db } of kinds) {
      const sql = connect(db);
      const listed = await standbyTables(sql);
      const catalog = await catalogTables(sql);
      // Nobody is signed out by a switch, and an online step that is done is not run again.
      const wanted = catalog.filter((t) => /^(auth|staff|platform)\.|^meta\.online_/.test(t.name));
      expect(listed, label).toEqual(expect.arrayContaining(wanted.map((t) => t.name)));
      // Logical replication copies no materialized view, foreign table or large object, silently.
      const others = await sql`
        select n.nspname || '.' || c.relname as name from pg_catalog.pg_class c
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
         where c.relkind in ('m', 'f') and n.nspname not in ('pg_catalog', 'information_schema')
         union all select 'large object ' || oid::text from pg_catalog.pg_largeobject_metadata`;
      expect(
        others.map((r) => r.name),
        label,
      ).toEqual([]);
    }
    expect(await standbyTables(connect(one))).toEqual(
      expect.arrayContaining(['auth.session', 'staff.session', 'meta.online_steps']),
    );
  });

  it('lists the parents of the hash parts of schema tenant_part, never the parts', async () => {
    const sql = connect(one);
    const listed = await standbyTables(sql);
    const catalog = await catalogTables(sql);
    const parts = catalog.filter((t) => t.name.startsWith('tenant_part.'));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((t) => t.partition)).toBe(true);
    expect(listed.filter((t) => t.startsWith('tenant_part.'))).toEqual([]);
    expect(listed).toContain('tenant.records_v2');
    expect(listed).toContain('tenant.record_index_v2');
    for (const t of ['tenant.records', 'platform.tenants', 'jobs.due']) {
      expect(names(catalog), t).toContain(t);
    }
  });
});

const names = (tables: CatalogTable[]): string[] => tables.map((t) => t.name);

describe('synthetic tables', () => {
  it('reports a keyless table until it has replica identity full, and unlogged ones', async () => {
    const sql = connect(one);
    await sql.unsafe(`
      create schema synth;
      create table synth.nokey (a int, b text);
      create table synth.nothing (id int primary key);
      alter table synth.nothing replica identity nothing;
      create unlogged table synth.unlogged (id int primary key);
      create table synth.keyed (id int primary key, v text, at timestamptz);
      create table synth.parted (id int primary key, v text) partition by range (id);
      create table synth.parted_low partition of synth.parted for values from (0) to (100);
      create table synth.parted_high partition of synth.parted for values from (100) to (200);`);
    const report = await checkPublishable(sql);
    expect(report.map((r: { table: string }) => r.table)).toEqual([
      'synth.nokey',
      'synth.nothing',
      'synth.unlogged',
    ]);
    expect(report[0].problem).toMatch(/no primary key/);
    expect(report[1].problem).toMatch(/replica identity nothing/);
    expect(report[2].problem).toMatch(/unlogged/);

    await sql.unsafe(`
      alter table synth.nokey replica identity full;
      alter table synth.nothing replica identity default;
      alter table synth.unlogged set logged;`);
    expect(await checkPublishable(sql)).toEqual([]);

    const listed = await standbyTables(sql);
    expect(listed.filter((t) => t.startsWith('synth.'))).toEqual([
      'synth.keyed',
      'synth.nokey',
      'synth.nothing',
      'synth.parted',
      'synth.unlogged',
    ]);
    // A skip name that does not exist is ignored; a schema entry skips every table of it.
    const absent = [...STANDBY_SKIP, { name: 'nowhere.absent', reason: 'not in this database' }];
    expect(await standbyTables(sql, absent)).toEqual(listed);
    const noSynth = await standbyTables(sql, [
      ...STANDBY_SKIP,
      { name: 'synth.*', reason: 'scratch' },
    ]);
    expect(noSynth).toEqual(listed.filter((t) => !t.startsWith('synth.')));
    // A skipped table is not checked.
    await sql.unsafe('create table synth.later_nokey (a int)');
    expect((await checkPublishable(sql)).map((r: { table: string }) => r.table)).toEqual([
      'synth.later_nokey',
    ]);
    expect(
      await checkPublishable(sql, [...STANDBY_SKIP, { name: 'synth.later_nokey', reason: 'x' }]),
    ).toEqual([]);
    await sql.unsafe('drop table synth.later_nokey');
  });

  it('digests count every row and change one bucket sum when one row changes', async () => {
    const sql = connect(one);
    await sql.unsafe(`
      insert into synth.keyed select i, 'v' || i, timestamptz '2026-01-01 00:00:00+00' + i * interval '1 hour'
        from generate_series(1, 200) i;
      insert into synth.nokey select i, 'b' || i from generate_series(1, 50) i;
      insert into synth.parted select i, 'p' || i from generate_series(0, 199) i;`);
    const tables = ['synth.keyed', 'synth.nokey', 'synth.parted', 'standby.heartbeat'];
    const first = await tableDigests(sql, tables);
    expect(Object.keys(first)).toEqual([...tables].sort());
    const counts = await tableCounts(sql);
    for (const t of tables) {
      expect(first[t].rows, t).toBe(counts[t]);
      expect(first[t].sums, t).toHaveLength(DIGEST_BUCKETS);
      for (const s of first[t].sums) expect(s, t).toMatch(/^-?[0-9]+$/);
    }
    expect(first['synth.keyed'].rows).toBe(200);
    expect(first['synth.parted'].rows).toBe(200);
    expect(first['standby.heartbeat'].rows).toBe(1);
    expect(first['synth.keyed'].sums.filter((s: string) => s !== '0').length).toBeGreaterThan(8);
    // The same data gives the same digest, whatever the session's time zone.
    await sql`set time zone 'America/New_York'`;
    expect(await tableDigests(sql, tables)).toEqual(first);
    await sql`set time zone 'UTC'`;

    await sql.unsafe(`update synth.keyed set v = 'changed' where id = 17`);
    const second = await tableDigests(sql, ['synth.keyed']);
    expect(second['synth.keyed'].rows).toBe(200);
    const changed = second['synth.keyed'].sums.filter(
      (s: string, i: number) => s !== first['synth.keyed'].sums[i],
    );
    expect(changed).toHaveLength(1);
    await expect(tableDigests(sql, ['synth.absent'])).rejects.toThrow(
      /no such table: synth.absent/,
    );
    expect(await tableDigests(sql, [])).toEqual({});
  });

  it('reads the tenant rows that forced row security hides from the table owner', async () => {
    const owner = connect(one, false);
    const superuser = connect(one);
    const tenant = '0190f0a0-0000-7000-8000-0000000000a1';
    // jobs.due forces row-level security, and its policy for erp_migrator (`due_figures`) holds only
    // inside a function that an app role called, never in a session of the owner itself.
    await superuser.unsafe(
      `insert into jobs.due (tenant_id, outbox_id, topic)
       values ('${tenant}', '0190f0a0-0000-7000-8000-0000000000a2', 'standby.digest')`,
    );
    const [seen] = await owner`select count(*)::int as n from jobs.due`;
    expect(seen?.n).toBe(0);
    const digest = await tableDigests(superuser, ['jobs.due']);
    expect(digest['jobs.due'].rows).toBe(1);
  });
});

describe('migrations 3100 and 3101', () => {
  it('hold one heartbeat and one state row, and beat() counts up', async () => {
    const sql = connect(one);
    expect(await sql`select id, role, pair from standby.state`).toEqual([
      { id: 1, role: 'none', pair: null },
    ]);
    const before = await sql`select seq from standby.heartbeat`;
    expect(before).toHaveLength(1);
    const beat = async (): Promise<{ seq: number; at: number }> => {
      const [row] = await sql`select seq, beat_at from standby.beat()`;
      if (!row) throw new Error('beat() returned no row');
      return { seq: Number(row.seq), at: (row.beat_at as Date).getTime() };
    };
    const a = await beat();
    const b = await beat();
    expect(b.seq).toBe(a.seq + 1);
    expect(b.at).toBeGreaterThanOrEqual(a.at);
    const [config] = await sql`
      select p.prosecdef as definer, p.proconfig as config, pg_catalog.pg_get_userbyid(p.proowner) as owner
        from pg_catalog.pg_proc p where p.oid = 'standby.beat()'::pg_catalog.regprocedure`;
    expect(config).toEqual({
      definer: true,
      config: ['search_path=pg_catalog, standby, pg_temp'],
      owner: 'erp_migrator',
    });
  });

  it('are the same statements and run again without a change (one database at launch)', async () => {
    const dir = defaultMigrationsDir;
    const body = (file: string) =>
      readFileSync(join(dir, file), 'utf8')
        .split('\n')
        .filter((l) => !l.startsWith('--'))
        .join('\n');
    const platform = body('platform/3100_standby.sql');
    expect(body('tenant/3101_standby.sql')).toBe(platform);
    const owner = connect(one, false);
    await owner.unsafe(platform);
    await owner.unsafe(platform);
    const sql = connect(one);
    const [rows] = await sql`
      select (select count(*)::int from standby.heartbeat) as heartbeat,
             (select count(*)::int from standby.state) as state`;
    expect(rows).toEqual({ heartbeat: 1, state: 1 });
  });

  it('grant nothing to erp_client, erp_admin, erp_dispatch or erp_ops (Q31.1)', async () => {
    const sql = connect(one);
    for (const role of ['erp_client', 'erp_admin', 'erp_dispatch', 'erp_ops']) {
      const [row] = await sql`
        select pg_catalog.has_schema_privilege(${role}, 'standby', 'USAGE, CREATE') as schema,
               pg_catalog.has_table_privilege(${role}, 'standby.heartbeat',
                 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as heartbeat,
               pg_catalog.has_table_privilege(${role}, 'standby.state',
                 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as state,
               pg_catalog.has_function_privilege(${role}, 'standby.beat()', 'EXECUTE') as beat`;
      expect(row, role).toEqual({ schema: false, heartbeat: false, state: false, beat: false });
    }
    const [pub] = await sql`
      select pg_catalog.has_function_privilege('public', 'standby.beat()', 'EXECUTE') as beat`;
    expect(pub?.beat).toBe(false);
  });
});
