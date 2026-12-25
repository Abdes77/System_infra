// The regions a tenant database may be registered in, and the warning when the last database of an
// open region stops taking new tenants (TS6BS13b, Q31.42): `addDatabase`, and `add` and `set` of
// `pnpm db:databases` in process, on a platform database of this file's own (`regionScratch`).
// The rows are rows only, nothing connects to them. Before each case only `eu` is open and only
// `main` is registered, accepting. The creation of a database is in add-database.slow.test.ts.
import type postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/databases.mjs';
import { newId } from '../../src/id.ts';
import { connect } from '../../src/migrate.ts';
import {
  addDatabase,
  DatabasesError,
  openRegionsWithoutDatabase,
} from '../../src/registry-write.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

const UNKNOWN = 'no region has that id; the regions are eu, ca, na';

let db: RegionScratch;
let sql: postgres.Sql;

beforeAll(async () => {
  db = await regionScratch();
  sql = connect(db.env.MIGRATOR_PLATFORM_DATABASE_URL ?? db.env.PLATFORM_DATABASE_URL ?? '');
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await sql?.end({ timeout: 5 });
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await db.sql(`delete from platform.databases where id <> 'main'`);
  await db.sql(`update platform.databases set state = 'active', accepts_new = true`);
  await db.sql(`update platform.regions set open = (id = 'eu')`);
});

const newDatabaseId = (): string => `d${newId().replaceAll('-', '').slice(-14)}`;
const row = async (id: string) =>
  (
    await db.sql('select region, state, accepts_new from platform.databases where id = $1', [id])
  )[0];
const count = async () => (await db.sql('select count(*)::int as n from platform.databases'))[0]?.n;

interface Ran {
  code: number;
  out: string[];
  err: string[];
}
/** `pnpm db:databases <argv>`. */
async function command(...argv: string[]): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const into = (list: string[]) => ({ write: (text: string) => void list.push(text.trimEnd()) });
  const code = await main(argv, { stdout: into(out), stderr: into(err) }, db.env);
  return { code, out, err };
}

/** A shared database of `region` that takes new tenants. */
async function accepting(region: string): Promise<string> {
  const id = newDatabaseId();
  await db.sql(`insert into platform.databases (id, region) values ($1, $2)`, [id, region]);
  return id;
}
const openNa = () => db.sql(`update platform.regions set open = true where id = 'na'`);
const updated = (id: string, ...err: string[]): Ran => ({
  code: 0,
  out: [`database ${id} updated`],
  err,
});
const LEFT = (region: string) =>
  `db:databases: warning: region ${region} is open, but no shared database of it takes new tenants any more`;
const NA_WARNING = `${LEFT('na')}; close it with pnpm regions:set --id na --open false`;

describe('the region of a new database', () => {
  it.each(['eu', 'na', 'ca'])('%s is taken, open or not', async (region) => {
    const id = newDatabaseId();
    expect(await addDatabase(sql, { id, kind: 'shared', region, host: 'local' })).toBe(id);
    expect(await row(id)).toEqual({ region, state: 'preparing', accepts_new: false });
  });

  it.each(['us', 'EU', 'eu-1'])(
    '%s is refused, not repeated, and leaves no row',
    async (region) => {
      const id = newDatabaseId();
      const before = await count();
      const error = await addDatabase(sql, { id, kind: 'shared', region, host: 'local' }).then(
        () => new Error('it was taken'),
        (e: unknown) => e as Error,
      );
      expect(error).toBeInstanceOf(DatabasesError);
      expect(error.cause).toBeUndefined();
      expect(error.message).toBe(UNKNOWN);
      expect(error.message).not.toContain(region);
      expect(await row(id)).toBeUndefined();
      expect(await count()).toBe(before);
    },
  );

  it('is refused by the command too, in one line', async () => {
    const id = newDatabaseId();
    const add = (region: string) =>
      command('add', '--id', id, '--kind', 'shared', '--region', region, '--host', 'local');
    expect(await add('us')).toEqual({ code: 1, out: [], err: [`db:databases: ${UNKNOWN}`] });
    expect(await row(id)).toBeUndefined();
    expect((await add('ca')).code).toBe(0);
  });

  it('is not asked of a platform database without the table, whose transaction goes on', async () => {
    class RolledBack extends Error {}
    const id = newDatabaseId();
    const args = { id, kind: 'shared', region: 'us', host: 'local' } as const;
    const transaction = sql.begin(async (tx) => {
      // Refused while the table is there; the refusal ends no transaction either.
      await expect(addDatabase(tx, args)).rejects.toThrow(UNKNOWN);
      await tx.unsafe('drop table platform.regions');
      expect(await addDatabase(tx, args)).toBe(id);
      expect(await openRegionsWithoutDatabase(tx)).toEqual([]);
      const [added] = await tx.unsafe('select region from platform.databases where id = $1', [id]);
      expect(added).toEqual({ region: 'us' });
      throw new RolledBack();
    });
    await expect(transaction).rejects.toBeInstanceOf(RolledBack);
    expect(await row(id)).toBeUndefined();
  });
});

describe('the warning of `set`', () => {
  it.each([
    ['closed to new tenants', ['--accepts-new', 'false']],
    ['drained', ['--state', 'draining']],
  ])(
    'the last accepting database of an open region %s warns, and is changed',
    async (_n, change) => {
      const id = await accepting('na');
      await openNa();
      expect(await command('set', '--id', id, ...change)).toEqual(updated(id, NA_WARNING));
      // A second change of the same database leaves nothing new without one.
      expect(await command('set', '--id', id, '--max-tenants', '5')).toEqual(updated(id));
    },
  );

  it('one of two does not warn, the second does', async () => {
    const [one, two] = [await accepting('na'), await accepting('na')];
    await openNa();
    expect(await command('set', '--id', one, '--accepts-new', 'false')).toEqual(updated(one));
    expect(await command('set', '--id', two, '--accepts-new', 'false')).toEqual(
      updated(two, NA_WARNING),
    );
  });

  it('a closed region does not warn', async () => {
    const id = await accepting('na');
    expect(await command('set', '--id', id, '--accepts-new', 'false')).toEqual(updated(id));
  });

  it('a changed limit does not warn', async () => {
    const id = await accepting('na');
    await openNa();
    expect(await command('set', '--id', id, '--max-tenants', '7')).toEqual(updated(id));
  });

  it('eu, which cannot be closed, gets its own sentence', async () => {
    const { code, out, err } = await command('set', '--id', 'main', '--accepts-new', 'false');
    expect({ code, out }).toEqual({ code: 0, out: ['database main updated'] });
    expect(err).toEqual([`${LEFT('eu')}: every sign-up there now ends in NO_DATABASE`]);
    expect(err[0]).not.toContain('regions:set');
  });

  it('a platform database without the table does not warn', async () => {
    await db.sql('alter table platform.regions rename to regions_later');
    try {
      expect(await command('set', '--id', 'main', '--accepts-new', 'false')).toEqual(
        updated('main'),
      );
    } finally {
      await db.sql('alter table platform.regions_later rename to regions');
    }
  });

  it('a refused change says why and nothing else', async () => {
    const r = await command('set', '--id', newDatabaseId(), '--accepts-new', 'false');
    expect(r).toMatchObject({ code: 1, out: [] });
    expect(r.err).toEqual([
      expect.stringMatching(/^db:databases: no database \w+ in the registry$/),
    ]);
  });
});
