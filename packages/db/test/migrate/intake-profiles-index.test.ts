// The two migrations of the shelf of learned import profiles that build an index outside a
// transaction (TIMPL1R1), run as they are written, in a scratch schema: a build that broke off
// leaves an invalid index of that name, and the migrator drops it and builds it again only for a
// file it recognises (`create index concurrently if not exists`). The general cases are in
// `invalid-index.test.ts`.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/migrate.ts';
import { dbEnv, holdTableLock, ownDatabase, scratch } from './support.ts';

ownDatabase();

const FOLDER = new URL('../../migrations/platform/', import.meta.url);
const TABLE = 'intake_profile_offers';

let s: ReturnType<typeof scratch>;
beforeEach(async () => {
  s = scratch();
  await s.sql.unsafe(`create schema ${s.schema}`);
  // Without the column that names the tenant: another test reads the catalog for tables that have it.
  await s.sql.unsafe(
    `create table ${s.schema}.${TABLE} as
       select id, offered_by, offered_at, state, profile_id from platform.${TABLE} with no data`,
  );
});
afterEach(() => s.cleanup());

const run = (more: object = {}) =>
  migrate({
    env: dbEnv(),
    migrationsDir: s.dir,
    schema: s.meta,
    log: () => {},
    retryPauseMs: 20,
    ...more,
  });
const states = async () =>
  (
    await s.sql.unsafe(
      `select x.relname as name, i.indisvalid as valid from pg_index i
         join pg_class x on x.oid = i.indexrelid
        where i.indrelid = '${s.schema}.${TABLE}'::regclass`,
    )
  ).map((r) => [String(r.name), Boolean(r.valid)]);

describe('an index of the shelf whose build broke off is built again, with no step by hand', () => {
  it.each([
    ['4032_intake_profile_offers_profile_idx.sql', 'intake_profile_offers_profile_idx'],
    ['4034_intake_profile_offers_state_idx.sql', 'intake_profile_offers_state_idx'],
  ])('%s', async (name, index) => {
    const text = readFileSync(new URL(name, FOLDER), 'utf8');
    expect(text).toContain(`platform.${TABLE}`);
    s.write('tenant', name, text.replaceAll(`platform.${TABLE}`, `$S.${TABLE}`));
    const writer = await holdTableLock(`${s.schema}.${TABLE}`, 'row exclusive');
    try {
      await expect(run({ lockTimeoutMs: 100, retries: 1 })).rejects.toMatchObject({
        code: '55P03',
      });
    } finally {
      await writer.release();
    }
    expect(await states()).toEqual([[index, false]]);
    expect((await run()).applied).toHaveLength(1);
    expect(await states()).toEqual([[index, true]]);
  });
});
