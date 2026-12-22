// What the migrator does with an index an interrupted `create index concurrently` left invalid,
// looked at again (T09FS09): every way a file may write its names, a unique index, two runners, an
// index another session is still building, a lock timeout during the drop, and files that build no
// such index. The first cases (T09FS05) are in `migrate.test.ts`.
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/migrate.ts';
import { holdTableLock, scratch, url } from './support.ts';

let s: ReturnType<typeof scratch>;
beforeEach(async () => {
  s = scratch();
  await s.sql.unsafe(`create schema ${s.schema}`);
});
afterEach(() => s.cleanup());

const options = (more: object = {}) => ({
  target: 'test',
  migrationsDir: s.dir,
  schema: s.meta,
  log: () => {},
  retryPauseMs: 20,
  ...more,
});
const file = (statement: string, name = '0001_index.sql') =>
  s.write('tenant', name, `-- erp:no-transaction\n${statement};\n`);
const indexes = async () =>
  (
    await s.sql.unsafe(
      `select x.oid::text as oid, x.relname as name, i.indisvalid as valid from pg_index i
         join pg_class x on x.oid = i.indexrelid join pg_namespace n on n.oid = x.relnamespace
        where n.nspname = '${s.schema}' order by x.relname`,
    )
  ).map((r) => ({ oid: String(r.oid), name: String(r.name), valid: Boolean(r.valid) }));
const states = async () => (await indexes()).map(({ name, valid }) => [name, valid]);
const recorded = async () =>
  (await s.sql.unsafe(`select name from ${s.meta}.schema_migrations order by name`)).map((r) =>
    String(r.name),
  );

/** Runs the files against a table a writer holds, which leaves the index invalid. */
async function interrupted(table: string): Promise<void> {
  const lock = await holdTableLock(table, 'row exclusive');
  try {
    await expect(
      migrate(options({ lockTimeoutMs: 100, retries: 1, retryPauseMs: 10 })),
    ).rejects.toMatchObject({ code: '55P03' });
  } finally {
    await lock.release();
  }
}

describe('an invalid index is built again', () => {
  for (const [what, table, statement, name] of [
    [
      'names in capitals',
      't',
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS T_Upper ON $S.T (a)',
      't_upper',
    ],
    [
      'quoted names',
      '"T b"',
      'create index concurrently if not exists "T A" on "$S"."T b"(a)',
      'T A',
    ],
    [
      'a unique index',
      't',
      'create unique index concurrently if not exists t_u on $S.t using btree (a)',
      't_u',
    ],
    [
      'comments and line breaks',
      't',
      '/* why */ create index concurrently -- here\n  if not exists\n  t_c\n  on $S.t(a) where a is not null',
      't_c',
    ],
    [
      'a name longer than PostgreSQL keeps',
      't',
      `create index concurrently if not exists t_${'long_'.repeat(13)}idx on $S.t (a)`,
      `t_${'long_'.repeat(13)}`.slice(0, 63),
    ],
    [
      'the table after `only`',
      't',
      'create index concurrently if not exists t_o on only $S.t (a)',
      't_o',
    ],
  ] as const) {
    it(`written with ${what}`, async () => {
      await s.sql.unsafe(`create table ${s.schema}.${table} (a text)`);
      file(statement);
      await interrupted(`${s.schema}.${table}`);
      expect(await states()).toEqual([[name, false]]);
      expect(await recorded()).toEqual([]);
      await migrate(options());
      expect(await states()).toEqual([[name, true]]);
      expect(await recorded()).toEqual(['0001_index.sql']);
    });
  }

  it('a unique one that two equal rows broke: refused until they are gone, then built', async () => {
    await s.sql
      .unsafe(
        `create table ${s.schema}.t (n int, a text); insert into ${s.schema}.t values (1, 'x'), (2, 'x')`,
      )
      .simple();
    file('create unique index concurrently if not exists t_u on $S.t (a)');
    for (let i = 0; i < 2; i += 1) {
      await expect(migrate(options())).rejects.toMatchObject({ code: '23505' });
      expect(await states()).toEqual([['t_u', false]]);
      expect(await recorded()).toEqual([]);
    }
    await s.sql.unsafe(`delete from ${s.schema}.t where n = 2`);
    await migrate(options());
    expect(await states()).toEqual([['t_u', true]]);
  });

  it('by two runners at once: one builds it, the other finds it recorded', async () => {
    await s.sql.unsafe(`create table ${s.schema}.t (a text)`);
    file('create index concurrently if not exists t_a on $S.t (a)');
    await interrupted(`${s.schema}.t`);
    const runs = await Promise.all([migrate(options()), migrate(options())]);
    expect(runs.map((r) => r.applied.length).sort()).toEqual([0, 1]);
    expect(await states()).toEqual([['t_a', true]]);
    expect(await recorded()).toEqual(['0001_index.sql']);
  });

  it('a lock timeout during the drop itself is one more attempt, and nothing is recorded', async () => {
    await s.sql.unsafe(`create table ${s.schema}.t (a text)`);
    file('create index concurrently if not exists t_a on $S.t (a)');
    await interrupted(`${s.schema}.t`);
    // Now the drop is what waits: it needs the table's writers gone too.
    const lock = await holdTableLock(`${s.schema}.t`, 'row exclusive');
    const lines: string[] = [];
    const run = migrate(
      options({ lockTimeoutMs: 100, retries: 50, log: (l: string) => lines.push(l) }),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await recorded()).toEqual([]);
    await lock.release();
    expect((await run).retries).toBeGreaterThan(0);
    expect(lines.join('\n')).toContain('retrying');
    expect(await states()).toEqual([['t_a', true]]);
    expect(await recorded()).toEqual(['0001_index.sql']);
  });
});

describe('what is left alone', () => {
  it('an index another session is still building: nothing is recorded before there is a valid one', async () => {
    await s.sql.unsafe(`create table ${s.schema}.t (a text)`);
    const statement = 'create index concurrently if not exists t_a on $S.t (a)';
    file(statement);
    const writer = await holdTableLock(`${s.schema}.t`, 'row exclusive');
    const other = postgres(url, { max: 1, onnotice: () => {} });
    try {
      const building = other.unsafe(statement.replace('$S', s.schema)).simple();
      building.catch(() => {});
      while ((await indexes()).length === 0) await new Promise((r) => setTimeout(r, 20));
      expect(await states()).toEqual([['t_a', false]]);
      const run = migrate(options({ lockTimeoutMs: 20_000 }));
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(await recorded()).toEqual([]);
      await writer.release();
      // The two wait for each other: PostgreSQL ends one of them, and either way one index is left.
      await building.catch(() => {});
      await run;
      expect(await states()).toEqual([['t_a', true]]);
      expect(await recorded()).toEqual(['0001_index.sql']);
    } finally {
      await writer.release();
      await other.end({ timeout: 5 });
    }
  });

  it('files without a concurrent index, and one on a table that is not there', async () => {
    await s.sql
      .unsafe(`create table ${s.schema}.t (a text); create index t_a on ${s.schema}.t (a)`)
      .simple();
    const [before] = await indexes();
    file('drop index concurrently if exists $S.t_none', '0001_drop.sql');
    file('vacuum $S.t', '0002_vacuum.sql');
    file(
      "comment on index $S.t_a is 'create index concurrently if not exists t_a on t'",
      '0003_text.sql',
    );
    await migrate(options());
    expect(await indexes()).toEqual([before]);
    expect(await recorded()).toEqual(['0001_drop.sql', '0002_vacuum.sql', '0003_text.sql']);
    file('create index concurrently if not exists u_a on $S.u (a)', '0004_none.sql');
    await expect(migrate(options())).rejects.toMatchObject({ code: '42P01' });
    expect(await recorded()).toHaveLength(3);
  });
});
