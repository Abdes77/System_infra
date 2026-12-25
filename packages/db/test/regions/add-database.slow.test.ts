// The region of a database that `createDatabase` makes (TS6BS13b, Q31.42), with host `local`: the
// refusal leaves nothing behind, and an accepted region is seen at stage `registered`, where the
// run is stopped. A slow test (ERP_SLOW_TESTS=1): the platform database and the ids are the file's
// own (../hosts/support.ts). The `erp_*` roles belong to the whole server; they are only read.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreateStage } from '../../src/create.ts';
import { DatabasesError } from '../../src/registry-write.ts';
import { databasesLike, openScene, type Scene } from '../hosts/support.ts';
import { superuserSql } from '../registry/scratch.ts';

const CASE_MS = 120_000;
let s: Scene;

beforeAll(async () => {
  s = await openScene('erp_ts6a_addregion_');
}, CASE_MS);
afterAll(async () => {
  await s?.close();
}, CASE_MS);

/** The login roles of the product with their stored passwords and rights. */
const roles = () =>
  superuserSql(`select r::text from pg_authid r where rolname ~ '^erp_' order by rolname`);
/** What a run for `id` left: its row and its database. */
const traces = async (id: string) => ({
  row: await s.row(id),
  databases: databasesLike(new RegExp(`^erp_db_${id}$`)),
});

class Stop extends Error {}
/** Runs until stage `registered` is done; the error that ended the run. */
async function untilRegistered(id: string, region: string) {
  const reached: CreateStage[] = [];
  const error = await s
    .create(
      { id, region },
      {
        onStage: (stage) => {
          reached.push(stage);
          throw new Stop(stage);
        },
      },
    )
    .then(
      () => new Error('it went through'),
      (e: unknown) => e as Error,
    );
  return { reached, error };
}

describe('createDatabase in a region', { timeout: CASE_MS }, () => {
  it.each(['us', 'EU'])(
    '%s, which no row names, leaves no row, database or role',
    async (region) => {
      const id = s.id();
      const before = roles();
      const { reached, error } = await untilRegistered(id, region);
      expect(error).toBeInstanceOf(DatabasesError);
      expect(error.message).toBe('no region has that id; the regions are eu, ca, na');
      expect(error.cause).toBeUndefined();
      expect(reached).toEqual([]);
      expect(await traces(id)).toEqual({ row: undefined, databases: [] });
      expect(roles() === before, 'a login role was changed').toBe(true);
    },
  );

  it.each(['na', 'ca'])('%s, which is closed, is registered', async (region) => {
    const id = s.id();
    const { reached, error } = await untilRegistered(id, region);
    expect(error).toBeInstanceOf(Stop);
    expect(reached).toEqual(['registered']);
    expect(await traces(id)).toMatchObject({
      row: { region, host: 'local', state: 'preparing', accepts_new: false },
      databases: [],
    });
  });

  it('goes on with a row from before the rule without asking its region again', async () => {
    const id = s.id();
    await s.sql`
      insert into platform.databases (id, region, kind, host, state, accepts_new)
      values (${id}, 'us', 'dedicated', 'local', 'preparing', false)`;
    const { reached, error } = await untilRegistered(id, 'us');
    expect(error).toBeInstanceOf(Stop);
    expect(reached).toEqual(['registered']);
    expect(await s.row(id)).toMatchObject({ region: 'us', state: 'preparing' });
  });
});
