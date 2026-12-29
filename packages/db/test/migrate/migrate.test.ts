import postgres from 'postgres';
import { afterEach, describe, expect, it } from 'vitest';
import { localDbEnv } from '../../src/env.ts';
import {
  databaseName,
  MigrationChangedError,
  migrate,
  PoolerUrlError,
  readMigrationFiles,
} from '../../src/migrate.ts';
import { cutHolder, dbEnv, dbUrl, holdTableLock, ownDatabase, scratch } from './support.ts';

ownDatabase();

const quiet = () => {};
let current: ReturnType<typeof scratch> | undefined;
const make = () => {
  current = scratch();
  return current;
};
afterEach(async () => {
  await current?.cleanup();
  current = undefined;
});

const options = (s: ReturnType<typeof scratch>) => ({
  env: dbEnv(),
  migrationsDir: s.dir,
  schema: s.meta,
  log: quiet,
  retryPauseMs: 50,
  // The files of a scratch folder alone: the generated phase is tested
  // with tenants of its own (packages/db/test/generated/apply.test.ts).
  generated: 'skip' as const,
});

describe('db:migrate', () => {
  it('runs the owner run of the dated parts after the tenant files, silent when nothing is to do (T11AS02a)', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S;');
    s.write('tenant', '0001_t.sql', 'create table $S.t (n int);');
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    await migrate({ ...options(s), log });
    expect(lines).toContain('migrate: ok, 2 file(s) applied');
    // The global setup's `db:migrate` made every part of today's horizon; a run in between can
    // only have made the next day's. The second run has nothing to make or drop (an outbox day
    // with a row still to deliver is reported `kept` at every run). The pass over the rights of
    // erp_ops may meet what another file of the tests just made. The last line is the state (T12H).
    lines.length = 0;
    await migrate({ ...options(s), log });
    const told = (l: string) => !/^migrate: (parts [a-z0-9_]+: kept|reach [a-z0-9_]+:) /.test(l);
    expect(lines.filter(told)).toEqual(['migrate: ok, 0 file(s) applied', 'env main: A']);
  });

  it('applies platform and tenant files in order and records them once', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.log (n text);');
    s.write('platform', '0002_a.sql', "insert into $S.log values ('platform 2');");
    s.write('tenant', '0001_b.sql', "insert into $S.log values ('tenant 1');");
    const first = await migrate(options(s));
    expect(first.applied.map((a) => `${a.kind}/${a.name}`)).toEqual([
      'platform/0001_schema.sql',
      'platform/0002_a.sql',
      'tenant/0001_b.sql',
    ]);
    const again = await migrate(options(s));
    expect(again.applied).toEqual([]);
    const rows = await s.sql.unsafe(`select n from ${s.schema}.log order by n`);
    expect(rows.map((r) => r.n)).toEqual(['platform 2', 'tenant 1']);
    const [count] = await s.sql.unsafe(
      `select count(*)::int as n from ${s.meta}.schema_migrations`,
    );
    expect(count?.n).toBe(3);
  });

  it('applies each file once when two runners start together', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.log (n text);');
    for (let i = 2; i <= 6; i++) {
      s.write(
        'platform',
        `000${i}_row.sql`,
        `select pg_sleep(0.05); insert into $S.log values ('${i}');`,
      );
    }
    s.write('tenant', '0001_t.sql', "insert into $S.log values ('t');");
    const [a, b] = await Promise.all([migrate(options(s)), migrate(options(s))]);
    expect(a.applied.length + b.applied.length).toBe(7);
    const rows = await s.sql.unsafe(`select n from ${s.schema}.log order by n`);
    expect(rows.map((r) => r.n)).toEqual(['2', '3', '4', '5', '6', 't']);
  });

  it('builds an index concurrently while a second runner waits, and both end without an error', async () => {
    const s = make();
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a text)`).simple();
    for (const n of [1, 2, 3]) {
      s.write(
        'tenant',
        `000${n}_index.sql`,
        `-- erp:no-transaction\ncreate index concurrently if not exists t_${n} on $S.t (a);\n`,
      );
    }
    const [a, b] = await Promise.all([migrate(options(s)), migrate(options(s))]);
    expect(a.applied.length + b.applied.length).toBe(3);
    expect(a.retries + b.retries, 'no runner stood in the way of the other').toBe(0);
    const made = await s.sql.unsafe(
      `select x.relname as name, i.indisvalid as valid from pg_index i
         join pg_class x on x.oid = i.indexrelid
        where i.indrelid = '${s.schema}.t'::regclass order by 1`,
    );
    expect(made.map((r) => [r.name, r.valid])).toEqual([
      ['t_1', true],
      ['t_2', true],
      ['t_3', true],
    ]);
  });

  it('waits for the migration lock as long as another session holds it, and says so once', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S;');
    const lock = `hashtextextended('erp:migrate:${s.meta}', 0)`;
    await s.sql.unsafe(`select pg_advisory_lock(${lock})`);
    const lines: string[] = [];
    let ended = false;
    const run = migrate({ ...options(s), log: (line) => lines.push(line) }).finally(() => {
      ended = true;
    });
    // Several tries of the runner.
    await new Promise((r) => setTimeout(r, 700));
    expect(ended).toBe(false);
    expect(lines).toEqual([
      `migrate: ${databaseName(dbUrl())}: another run holds the migration lock; waiting for it`,
    ]);
    await s.sql.unsafe(`select pg_advisory_unlock(${lock})`);
    expect((await run).applied).toHaveLength(1);
    expect(lines.filter((line) => line.includes('waiting'))).toHaveLength(1);
  });

  const until = async (what: string, holds: () => boolean) => {
    const end = Date.now() + 10_000;
    while (!holds()) {
      if (Date.now() > end) throw new Error(`never: ${what}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const recordedIn = async (s: ReturnType<typeof scratch>) =>
    (await s.sql.unsafe(`select name from ${s.meta}.schema_migrations order by name`)).map(
      (r) => r.name,
    );

  it.each([
    ['a file', 'alter table $S.t add column b text;'],
    [
      'a no-transaction file',
      '-- erp:no-transaction\ncreate index concurrently t_a on $S.t (a);\n',
    ],
  ])(
    'applies nothing without the lock: after a cut it waits for %s of another run and reads again what is applied',
    async (_what, body) => {
      const s = make();
      await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a int)`).simple();
      s.write('platform', '0001_first.sql', 'create table $S.first (a int);');
      s.write('platform', '0002_second.sql', body);
      s.write('platform', '0003_third.sql', 'create table $S.third (a int);');
      const table = await holdTableLock(`${s.schema}.t`);
      const lines: string[] = [];
      let ended = false;
      const run = migrate({
        ...options(s),
        lockTimeoutMs: 150,
        retryPauseMs: 700,
        log: (line) => lines.push(line),
      }).finally(() => {
        ended = true;
      });
      run.catch(() => {});
      await until('a retry', () => lines.some((l) => l.includes('retrying')));
      // The run sleeps: its connection is cut, and another run takes the lock.
      await cutHolder(s, `erp:migrate:${s.meta}`);
      const lock = `hashtextextended('erp:migrate:${s.meta}', 0)`;
      await s.sql.unsafe(`select pg_advisory_lock(${lock})`);
      await table.release();
      await until('the wait for the lock', () => ended || lines.some((l) => l.includes('waiting')));
      expect(await recordedIn(s)).toEqual(['0001_first.sql']);
      expect(ended).toBe(false);
      // The other run applies the file and ends; the first goes on with the next one.
      const other = readMigrationFiles(s.dir, 'platform')[1];
      await s.sql.unsafe(other?.sql ?? '').simple();
      await s.sql.unsafe(`insert into ${s.meta}.schema_migrations values ('platform', $1, $2)`, [
        other?.name ?? '',
        other?.checksum ?? '',
      ]);
      await s.sql.unsafe(`select pg_advisory_unlock(${lock})`);
      expect((await run).applied.map((a) => a.name)).toEqual(['0001_first.sql', '0003_third.sql']);
      expect(await recordedIn(s)).toHaveLength(3);
      expect(lines.filter((l) => l.includes('was lost'))).toHaveLength(1);
    },
  );

  it('a cut connection does not make a release red: the lock is taken again and every file applied once', async () => {
    const s = make();
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a int)`).simple();
    s.write('platform', '0001_alter.sql', 'alter table $S.t add column b text;');
    const table = await holdTableLock(`${s.schema}.t`);
    const lines: string[] = [];
    const run = migrate({
      ...options(s),
      lockTimeoutMs: 150,
      retryPauseMs: 500,
      log: (line) => lines.push(line),
    });
    await until('a retry', () => lines.some((l) => l.includes('retrying')));
    await cutHolder(s, `erp:migrate:${s.meta}`);
    await table.release();
    expect((await run).applied.map((a) => a.name)).toEqual(['0001_alter.sql']);
    expect(await recordedIn(s)).toEqual(['0001_alter.sql']);
    expect(lines.filter((l) => l.includes('was lost'))).toHaveLength(1);
  });

  it('retries a file that hits the lock timeout', async () => {
    const s = make();
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a int)`).simple();
    s.write('platform', '0001_alter.sql', 'alter table $S.t add column b text;');
    // Another session holds the table for a while; the file waits 150 ms, fails, and tries again.
    const lock = await holdTableLock(`${s.schema}.t`);
    const timer = setTimeout(lock.release, 700);
    const result = await migrate({ ...options(s), lockTimeoutMs: 150, retryPauseMs: 200 });
    clearTimeout(timer);
    await lock.release();
    expect(result.retries).toBeGreaterThanOrEqual(1);
    expect(result.applied).toHaveLength(1);
    const cols = await s.sql.unsafe(
      `select column_name from information_schema.columns where table_schema = '${s.schema}' and table_name = 't'`,
    );
    expect(cols.map((c) => c.column_name)).toContain('b');
  });

  it('gives up after the retries when the lock never frees', async () => {
    const s = make();
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a int)`).simple();
    s.write('platform', '0001_alter.sql', 'alter table $S.t add column b text;');
    const lock = await holdTableLock(`${s.schema}.t`);
    await expect(
      migrate({ ...options(s), lockTimeoutMs: 50, retries: 2, retryPauseMs: 10 }),
    ).rejects.toMatchObject({ code: '55P03' });
    await lock.release();
  });

  it('rolls a failing file back completely and does not retry a plain error', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.log (n text);');
    s.write(
      'platform',
      '0002_bad.sql',
      "insert into $S.log values ('half'); select * from nowhere;",
    );
    const started = Date.now();
    await expect(migrate({ ...options(s), retryPauseMs: 2000 })).rejects.toMatchObject({
      code: '42P01',
    });
    expect(Date.now() - started).toBeLessThan(1500);
    const rows = await s.sql.unsafe(`select n from ${s.schema}.log`);
    expect(rows).toHaveLength(0);
    const done = await s.sql.unsafe(`select name from ${s.meta}.schema_migrations`);
    expect(done.map((r) => r.name)).toEqual(['0001_schema.sql']);
  });

  it('refuses a file that changed after it was applied', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S;');
    await migrate(options(s));
    s.write('platform', '0001_schema.sql', 'create schema $S; -- edited');
    await expect(migrate(options(s))).rejects.toBeInstanceOf(MigrationChangedError);
  });

  it('runs a no-transaction file, which can build an index concurrently', async () => {
    const s = make();
    s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.t (a text);');
    s.write(
      'platform',
      '0002_index.sql',
      '-- erp:no-transaction\ncreate index concurrently if not exists t_a on $S.t (a);\n',
    );
    await migrate(options(s));
    const idx = await s.sql.unsafe(
      `select indexname from pg_indexes where schemaname = '${s.schema}'`,
    );
    expect(idx.map((r) => r.indexname)).toContain('t_a');
  });

  it('builds an index while another test holds a transaction open in the shared test database', async () => {
    const shared = postgres(localDbEnv('test').MIGRATOR_PLATFORM_DATABASE_URL ?? '', { max: 1 });
    try {
      // A snapshot older than the build, kept as long as the transaction is open.
      await shared.unsafe('begin isolation level repeatable read').simple();
      await shared.unsafe('select 1');
      const s = make();
      s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.t (a text);');
      s.write(
        'platform',
        '0002_index.sql',
        '-- erp:no-transaction\ncreate index concurrently if not exists t_a on $S.t (a);\n',
      );
      expect((await migrate(options(s))).applied).toHaveLength(2);
    } finally {
      await shared.end({ timeout: 5 });
    }
  });

  it('builds an index again that a lock timeout left invalid, instead of recording it (T09FS05)', async () => {
    const s = make();
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a text)`).simple();
    s.write(
      'tenant',
      '0001_index.sql',
      '-- erp:no-transaction\ncreate index concurrently if not exists t_a on $S.t (a);\n',
    );
    const indexes = async () =>
      (
        await s.sql.unsafe(
          `select x.relname as name, i.indisvalid as valid from pg_index i
             join pg_class x on x.oid = i.indexrelid
            where i.indrelid = '${s.schema}.t'::regclass`,
        )
      ).map((r) => ({ name: r.name, valid: r.valid }));
    const recorded = async () =>
      (await s.sql.unsafe(`select name from ${s.meta}.schema_migrations`)).map((r) => r.name);
    // The build waits for the writers of the table; one that stays ends every attempt.
    const lock = await holdTableLock(`${s.schema}.t`, 'row exclusive');
    try {
      await expect(
        migrate({ ...options(s), lockTimeoutMs: 100, retries: 2, retryPauseMs: 10 }),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await lock.release();
    }
    expect(await recorded()).toEqual([]);
    expect(await indexes()).toEqual([{ name: 't_a', valid: false }]);
    const again = await migrate(options(s));
    expect(again.applied.map((a) => a.name)).toEqual(['0001_index.sql']);
    expect(await indexes()).toEqual([{ name: 't_a', valid: true }]);
  });

  it('drops no valid index and no invalid one of another table or schema (T09FS05)', async () => {
    const s = make();
    await s.sql
      .unsafe(
        `create schema ${s.schema}; create schema ${s.meta};
         create table ${s.schema}.t (a text); create table ${s.schema}.u (a text);
         create table ${s.meta}.t (a text); create index t_a on ${s.schema}.t (a);`,
      )
      .simple();
    // Invalid ones: `t_a` of the other schema, `u_a` of the other table.
    const lock = await holdTableLock(`${s.schema}.u, ${s.meta}.t`, 'row exclusive');
    try {
      await s.sql.unsafe('set lock_timeout = 100');
      for (const [index, table] of [
        ['t_a', `${s.meta}.t`],
        ['u_a', `${s.schema}.u`],
      ]) {
        await expect(
          s.sql.unsafe(`create index concurrently ${index} on ${table} (a)`).simple(),
        ).rejects.toMatchObject({ code: '55P03' });
      }
    } finally {
      await s.sql.unsafe('reset lock_timeout');
      await lock.release();
    }
    const indexes = async () =>
      (
        await s.sql.unsafe(
          `select x.oid::text as oid, x.relname as name, i.indisvalid as valid from pg_index i
             join pg_class x on x.oid = i.indexrelid
            where i.indrelid = any(array['${s.schema}.t', '${s.schema}.u', '${s.meta}.t']::regclass[])
            order by x.oid`,
        )
      ).map((r) => ({ oid: r.oid, name: r.name, valid: r.valid }));
    const before = await indexes();
    expect(before.map((i) => i.valid).sort()).toEqual([false, false, true]);
    const build = (name: string) =>
      `-- erp:no-transaction\ncreate index concurrently if not exists ${name} on $S.t (a);\n`;
    s.write('tenant', '0001_valid.sql', build('t_a'));
    s.write('tenant', '0002_other_table.sql', build('u_a'));
    await migrate(options(s));
    expect(await indexes()).toEqual(before);
  });

  it('rejects a no-transaction file with two statements', async () => {
    const s = make();
    s.write('platform', '0001_two.sql', '-- erp:no-transaction\nselect 1; select 2;');
    await expect(migrate(options(s))).rejects.toThrow(/one statement/);
  });

  it('refuses a file name that is not numbered', async () => {
    const s = make();
    s.write('platform', 'first.sql', 'select 1;');
    await expect(migrate(options(s))).rejects.toThrow(/0001_what_it_does/);
  });

  it('refuses a pooler URL before connecting, and says why', async () => {
    const tenant = 'postgres://erp_migrator:x@db.example.invalid:5432/erp';
    for (const platform of [
      'postgres://erp_migrator:x@ep-cool-123-pooler.eu.example.invalid/erp',
      'postgres://erp_migrator:x@db.example.invalid:6432/erp?pgbouncer=true',
    ]) {
      const error = await migrate({
        env: { MIGRATOR_PLATFORM_DATABASE_URL: platform, MIGRATOR_TENANT_DATABASE_URL: tenant },
        log: quiet,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(PoolerUrlError);
      expect(error.message).toMatch(/pooler|pgbouncer/);
      expect(error.message).not.toContain('erp_migrator:x');
    }
    const viaTenant = await migrate({
      env: {
        MIGRATOR_PLATFORM_DATABASE_URL: tenant,
        MIGRATOR_TENANT_DATABASE_URL: 'postgres://u:p@a-pooler.example.invalid/erp',
      },
      log: quiet,
    }).catch((e) => e);
    expect(viaTenant).toBeInstanceOf(PoolerUrlError);
  });
});

/**
 * The admin role's privileges in a bookkeeping schema, and those of PUBLIC, one line each: the
 * schema, every relation, column and function in it.
 */
const META_GRANTS = `
  with ns as (select oid, nspname, nspacl, nspowner from pg_namespace where nspname = $1),
       who as (select oid as id, rolname as name from pg_roles where rolname = 'erp_admin'
               union all select 0, 'PUBLIC')
  select who.name || ' ' || g.line as line
    from who
    join (
      select a.grantee, 'schema ' || a.privilege_type as line
        from ns, aclexplode(coalesce(ns.nspacl, acldefault('n', ns.nspowner))) a
      union all
      select a.grantee, c.relname || ' ' || a.privilege_type
        from pg_class c join ns on ns.oid = c.relnamespace,
             aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      union all
      select a.grantee, c.relname || '.' || t.attname || ' ' || a.privilege_type
        from pg_attribute t join pg_class c on c.oid = t.attrelid
        join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
      union all
      select a.grantee, p.proname || '() ' || a.privilege_type
        from pg_proc p join ns on ns.oid = p.pronamespace,
             aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    ) g on g.grantee = who.id
   order by 1`;

describe('the admin role in the bookkeeping schema (tenancy §1.7)', () => {
  const ADMIN_READS = [
    'erp_admin online_steps SELECT',
    'erp_admin schema USAGE',
    'erp_admin schema_migrations SELECT',
  ];

  it('gets USAGE on the schema and SELECT on its two tables, nothing more, nothing for PUBLIC', async () => {
    const s = make();
    s.write('platform', '0001_noop.sql', 'select 1;');
    await migrate(options(s));
    const rows = await s.sql.unsafe(META_GRANTS, [s.meta]);
    expect(rows.map((r) => r.line)).toEqual(ADMIN_READS);
  });

  it('holds the same in the schema meta of the test database', async () => {
    const shared = postgres(localDbEnv('test').MIGRATOR_PLATFORM_DATABASE_URL ?? '', { max: 1 });
    const rows = await shared.unsafe(META_GRANTS, ['meta']).finally(() => shared.end());
    expect(rows.map((r) => r.line)).toEqual(ADMIN_READS);
  });
});
