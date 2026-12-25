// The marker that says to which database the files belong (tools/finder/bucket-owner.mjs), for an import
// and a clean, in a folder and in a bucket. On a database and folder of its own.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { checkOwner } from '../bucket-owner.mjs';
import { cleanReleases } from '../clean.mjs';
import { runImport } from '../import.mjs';
import { DATABASE_FILE, openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  IN_USE,
  lockIsFree,
  openInvented,
  processOn,
  RELEASE,
  rowOf,
  type Sql,
} from './import-support.ts';

const dir = mkdtempSync(join(tmpdir(), 'finder-owner-test-'));
const marker = join(dir, DATABASE_FILE);
const store = openFinderStore({ FILES_DIR: dir });
const open = openInvented();

let database: OwnDatabase;
let admin: Sql;
let importer: Sql;
let id = '';
beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
  importer = connect(database.importUrl);
  const [row] = await admin.unsafe('select id::text from platform.finder_identity');
  id = row?.id;
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  await lockIsFree(admin);
  await admin.unsafe('delete from platform.finder_catalogues');
  rmSync(join(dir, 'p'), { recursive: true, force: true });
});
afterAll(async () => {
  await importer?.end({ timeout: 0 });
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

const run = (options: Partial<Parameters<typeof runImport>[0]> = {}) =>
  runImport({
    release: RELEASE,
    openCountries: COUNTRIES,
    store,
    sql: importer,
    workDir: dir,
    open,
    ...options,
  });
const clean = () => cleanReleases({ sql: importer, store });
const put = (text: string, path = marker) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
/** Every file and every row, to see that nothing was touched. */
const picture = async () => ({
  files: readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => [join(e.parentPath, e.name), readFileSync(join(e.parentPath, e.name), 'base64')])
    .sort(),
  rows: [
    ...(await admin.unsafe('select to_jsonb(t) as r from platform.finder_catalogues t order by 1')),
  ],
});
/** Two releases, the older one to be removed. */
async function workForAClean() {
  await run({ release: IN_USE });
  await run();
  await activate(admin, RELEASE, null);
}

describe('the marker', () => {
  it('is written by the first import, with the id of the database, before any file', async () => {
    let seen: unknown;
    await run({
      onPoint: async (point: string) => {
        if (point === 'marked') seen = await picture();
      },
    });
    expect(seen).toMatchObject({ files: [[marker, expect.any(String)]] });
    expect(JSON.parse(readFileSync(marker, 'utf8'))).toEqual({ database: id });
  });

  it('that is its own lets both go on, and stays when a clean removes a release', async () => {
    await workForAClean();
    const before = readFileSync(marker);
    expect((await clean()).map(({ release }) => release)).toEqual([IN_USE]);
    expect(readFileSync(marker)).toEqual(before);
    expect((await run({ release: '2000-03-01.0' })).state).toBe('ready');
  });

  it.each([
    ['of another database', JSON.stringify({ database: '00000000-0000-4000-8000-000000000000' })],
    ['that is no JSON', 'x'],
    ['without an id', '{}'],
    ['that is empty', ''],
    ['of null', 'null'],
  ])('%s ends an import and a clean before they touch anything', async (_, text) => {
    await workForAClean();
    put(text);
    const before = await picture();
    await expect(run({ release: '2000-03-01.0' })).rejects.toThrow('belong to another database');
    await expect(clean()).rejects.toThrow('belong to another database');
    expect(await picture()).toEqual(before);
    // Also where the database knows no release, so that a clean would have nothing to do.
    await admin.unsafe('delete from platform.finder_catalogues');
    await expect(clean()).rejects.toThrow('belong to another database');
  });

  it('that is missing beside files ends both, whatever file that is', async () => {
    await workForAClean();
    rmSync(marker);
    const before = await picture();
    await expect(run({ release: '2000-03-01.0' })).rejects.toThrow('no marker');
    await expect(clean()).rejects.toThrow('no marker');
    expect(await picture()).toEqual(before);
    rmSync(join(dir, 'p'), { recursive: true });
    put('x', join(dir, 'p/finder/other.txt'));
    await expect(run()).rejects.toThrow('no marker');
  });

  it('is never written by a clean, which removes nothing where nothing is', async () => {
    expect(await clean()).toEqual([]);
    expect((await picture()).files).toEqual([]);
    // The database knows releases, so this is the wrong place for it.
    await workForAClean();
    rmSync(join(dir, 'p'), { recursive: true });
    const before = await picture();
    await expect(clean()).rejects.toThrow('the database knows releases');
    expect(await picture()).toEqual(before);
    expect((await rowOf(admin, IN_USE)) as object).toMatchObject({ cleaned_at: null });
  });

  it.each(['row', 'marked', 'square-middle'])(
    'after a kill at %s of the very first import the next one goes on',
    async (at) => {
      const sql = connect(database.importUrl);
      const process = processOn(dir, sql);
      const killed = run({
        store: process.store,
        sql,
        onPoint: async (point: string) => {
          if (point !== at) return;
          await process.kill();
          throw new Error('killed');
        },
      });
      await expect(killed).rejects.toThrow();
      await lockIsFree(admin);
      expect((await run()).state).toBe('ready');
      expect(JSON.parse(readFileSync(marker, 'utf8'))).toEqual({ database: id });
    },
  );

  it('of another database that was quicker is kept, and ends the import', async () => {
    const files = new Map<string, Uint8Array>();
    const bucket = {
      get: async (key: string) => files.get(key) ?? null,
      isEmpty: async () => files.size === 0,
      // As the bucket: the first one stays.
      put: async (key: string, bytes: Uint8Array) => {
        if (!files.has(key)) files.set(key, bytes);
      },
    };
    const asking = (own: string) => async () => [{ id: own }];
    const [a, b] = [
      await checkOwner({ store: bucket, ask: asking('a') }),
      await checkOwner({ store: bucket, ask: asking('b') }),
    ];
    await a.mark();
    await expect(b.mark()).rejects.toThrow('belong to another database');
    expect((await checkOwner({ store: bucket, ask: asking('a') })).marked).toBe(true);
  });
});
