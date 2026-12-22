import { afterEach, describe, expect, it } from 'vitest';
import { MigrationChangedError, migrate, PoolerUrlError } from '../../src/migrate.ts';
import { holdTableLock, scratch } from './support.ts';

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
  target: 'test',
  migrationsDir: s.dir,
  schema: s.meta,
  log: quiet,
  retryPauseMs: 50,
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
    // with a row still to deliver is reported `kept` at every run).
    lines.length = 0;
    await migrate({ ...options(s), log });
    expect(lines.filter((l) => !/^migrate: parts [a-z0-9_]+: kept /.test(l))).toEqual([
      'migrate: ok, 0 file(s) applied',
    ]);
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
    const s = make();
    const rows = await s.sql.unsafe(META_GRANTS, ['meta']);
    expect(rows.map((r) => r.line)).toEqual(ADMIN_READS);
  });
});
