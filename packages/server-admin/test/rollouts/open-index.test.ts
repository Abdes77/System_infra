// The two index files of the one-off upgrades (T12HS10), `1209` and `1210`, each run again after a first run that
// was cut off: the new index is built whole and the old one is gone. Their text as it stands, over a table of a
// scratch schema; the table and its first index are those of `1115_rollouts.sql`, as far as the indexes need them.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migrate } from '../../../db/src/migrate.ts';
import { dbEnv, holdTableLock, ownDatabase, scratch } from '../../../db/test/migrate/support.ts';

ownDatabase();

const FILES = ['1209_rollouts_open_waves_index.sql', '1210_rollouts_open_template_drop.sql'];
const WAVES = 'rollouts_open_waves_idx';
const TEMPLATE = 'rollouts_open_template_idx';

let s: ReturnType<typeof scratch>;
beforeEach(async () => {
  s = scratch();
  await s.sql.unsafe(`create schema ${s.schema}`);
  await s.sql.unsafe(
    `create table ${s.schema}.rollouts (template_id uuid not null, state text not null,
       one_off boolean not null default false)`,
  );
  await s.sql.unsafe(
    `create unique index ${TEMPLATE} on ${s.schema}.rollouts (template_id)
      where state in ('planning', 'ready', 'running', 'paused')`,
  );
});
afterEach(() => s.cleanup());

/** Puts the file where the migrator of the test finds it. */
function given(name: string): void {
  const text = readFileSync(
    new URL(`../../../db/migrations/platform/${name}`, import.meta.url),
    'utf8',
  );
  expect(text.split('\n')[0]).toBe('-- erp:no-transaction');
  s.write('tenant', name, text.replaceAll('platform.', `${s.schema}.`));
}
const run = (more: object = {}) =>
  migrate({
    env: dbEnv(),
    migrationsDir: s.dir,
    schema: s.meta,
    log: () => {},
    retryPauseMs: 20,
    generated: 'skip',
    ...more,
  });
/** Runs the files while another session writes to the table, until the lock takes too long. */
async function interrupted(): Promise<void> {
  const lock = await holdTableLock(`${s.schema}.rollouts`, 'row exclusive');
  try {
    await expect(run({ lockTimeoutMs: 100, retries: 1, retryPauseMs: 10 })).rejects.toMatchObject({
      code: '55P03',
    });
  } finally {
    await lock.release();
  }
}
const indexes = async () =>
  (
    await s.sql.unsafe(
      `select x.relname as name, i.indisvalid as valid, i.indisunique as one from pg_index i
         join pg_class x on x.oid = i.indexrelid join pg_namespace n on n.oid = x.relnamespace
        where n.nspname = '${s.schema}' order by x.relname`,
    )
  ).map((r) => [r.name, r.valid, r.one]);
const open = (oneOff: boolean) =>
  s.sql.unsafe(
    `insert into ${s.schema}.rollouts (template_id, state, one_off)
     values ('0190f901-0000-7000-8000-000000000001', 'running', $1)`,
    [oneOff],
  );

it('each cut off once and run again: one open rollout in waves per template, and any number of one-offs', async () => {
  given(FILES[0] as string);
  await interrupted();
  expect(await indexes()).toEqual([
    [TEMPLATE, true, true],
    [WAVES, false, true],
  ]);
  await run();
  expect(await indexes()).toEqual([
    [TEMPLATE, true, true],
    [WAVES, true, true],
  ]);

  given(FILES[1] as string);
  await interrupted();
  // The old one is not valid any more, and not gone either.
  expect((await indexes()).map(([name]) => name)).toEqual([TEMPLATE, WAVES]);
  await run();
  expect(await indexes()).toEqual([[WAVES, true, true]]);
  await run();
  expect(await indexes()).toEqual([[WAVES, true, true]]);

  for (const oneOff of [false, true, true]) await open(oneOff);
  await expect(open(false)).rejects.toMatchObject({ code: '23505' });
});
