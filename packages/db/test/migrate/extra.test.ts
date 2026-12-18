// `--extra <kind>=<file>`: one more migration file from outside the folder (the rehearsal
// migration of `pnpm rehearse:upgrade`), applied after the folder's files and recorded once.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extraFilesFromArgs, migrate } from '../../src/migrate.ts';
import { scratch } from './support.ts';

let current: ReturnType<typeof scratch> | undefined;
afterEach(async () => {
  await current?.cleanup();
  current = undefined;
});

describe('db:migrate --extra', () => {
  it('reads the kind and the file of each --extra', () => {
    expect(extraFilesFromArgs(['--target', 'dev'])).toEqual([]);
    expect(
      extraFilesFromArgs(['--extra', 'tenant=a/9999_x.sql', '--extra=platform=/b/9998_y.sql']),
    ).toEqual([
      { kind: 'tenant', path: resolve('a/9999_x.sql') },
      { kind: 'platform', path: '/b/9998_y.sql' },
    ]);
    expect(() => extraFilesFromArgs(['--extra', 'other=x.sql'])).toThrow(/--extra needs/);
    expect(() => extraFilesFromArgs(['--extra'])).toThrow(/--extra needs/);
  });

  it('applies the extra file after the folder, once', async () => {
    const s = scratch();
    current = s;
    s.write('platform', '0001_schema.sql', 'create schema $S; create table $S.t (n int);');
    s.write('tenant', '0001_row.sql', 'insert into $S.t values (1);');
    const extra = join(s.dir, '9999_rehearsal.sql');
    writeFileSync(extra, `alter table ${s.schema}.t add column if not exists note text;`);
    const options = {
      target: 'test',
      migrationsDir: s.dir,
      schema: s.meta,
      log: () => {},
      extraFiles: [{ kind: 'tenant' as const, path: extra }],
      // The files alone: the generated phase is tested with its own tenants (generated/apply.test.ts).
      generated: 'skip' as const,
    };
    const first = await migrate(options);
    expect(first.applied.map((a) => `${a.kind}/${a.name}`)).toEqual([
      'platform/0001_schema.sql',
      'tenant/0001_row.sql',
      'tenant/9999_rehearsal.sql',
    ]);
    expect((await migrate(options)).applied).toEqual([]);
    const columns = await s.sql.unsafe(
      `select column_name from information_schema.columns where table_schema = $1 order by 1`,
      [s.schema],
    );
    expect(columns.map((c) => c.column_name)).toEqual(['n', 'note']);
  });

  it('refuses an extra file whose name the folder has already', async () => {
    const s = scratch();
    current = s;
    s.write('tenant', '0001_row.sql', 'select 1;');
    const extra = join(s.dir, 'tenant', '0001_row.sql');
    await expect(
      migrate({
        target: 'test',
        migrationsDir: s.dir,
        schema: s.meta,
        log: () => {},
        extraFiles: [{ kind: 'tenant', path: extra }],
      }),
    ).rejects.toThrow(/in the folder already/);
  });
});
