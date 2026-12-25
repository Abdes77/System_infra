// The import killed at every one of its named points (TLFCS12). A kill is more than an error: from
// that moment the store and the database are out of reach, so no clean-up code can help, and a file
// that was being written stays half written. Then the import is started again. On a database and a
// folder of its own, beside a release that is in use. Every run signs in as `erp_finder_import`, the
// role of the hosted import, so all it does it can do with that role's rights.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { IMPORT_POINTS, runImport } from '../import.mjs';
import { openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  filesIn,
  IN_USE,
  lockIsFree,
  openInvented,
  type Process,
  processOn,
  RELEASE,
  type Row,
  rowOf,
  type Sql,
} from './import-support.ts';

const dir = mkdtempSync(join(tmpdir(), 'finder-import-crash-'));
const open = openInvented();
const LAST = COUNTRIES.at(-1) as string;
/** Points of the whole run: told once, without a country. */
const ONCE = ['locked', 'row', 'marked', 'opened', 'checking', 'ready-before'];

let database: OwnDatabase | undefined;
let admin: Sql;
/** What a run without a crash leaves, and the points it told. */
let whole: { files: Record<string, string>; row: Row | null; points: string[] };
let inUse: { files: Record<string, string>; row: Row | null };

type At = { point: string; country?: string };

/** One process that imports `RELEASE`, signed in as a hosted one is; killed when it comes to `at`. */
async function run(at?: At, points: string[] = []) {
  const sql = connect((database as OwnDatabase).importUrl);
  const process: Process = processOn(dir, sql);
  try {
    const answer = await runImport({
      release: RELEASE,
      openCountries: COUNTRIES,
      store: process.store,
      sql,
      workDir: dir,
      open,
      onPoint: async (point: string, country?: string) => {
        points.push(point);
        if (at?.point !== point || (at.country && at.country !== country)) return;
        await process.kill();
        throw new Error(`killed at ${point}`);
      },
    });
    return { ...answer, uploads: process.uploads };
  } finally {
    await sql.end({ timeout: 0 });
    await lockIsFree(admin);
  }
}

const forget = async () => {
  await openFinderStore({ FILES_DIR: dir }).removeRelease(RELEASE);
  await admin.unsafe('delete from platform.finder_catalogues where release = $1', [RELEASE]);
};

/** Without the times, which differ between two runs. */
const imported = (row: Row | null) =>
  row && {
    state: row.state,
    places: row.places,
    countries: row.countries,
    measured: row.measured,
  };

beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
  const { store } = processOn(dir, admin);
  await runImport({
    release: IN_USE,
    openCountries: COUNTRIES,
    store,
    sql: admin,
    workDir: dir,
    open,
  });
  await activate(admin, IN_USE, null);
  inUse = { files: filesIn(dir, IN_USE), row: await rowOf(admin, IN_USE) };

  const points: string[] = [];
  expect((await run(undefined, points)).state).toBe('ready');
  whole = { files: filesIn(dir, RELEASE), row: await rowOf(admin, RELEASE), points };
}, DATABASE_TIMEOUT_MS);
beforeEach(forget);
afterEach(async () => {
  expect(filesIn(dir, IN_USE)).toEqual(inUse.files);
  expect(await rowOf(admin, IN_USE)).toEqual(inUse.row);
});
afterAll(async () => {
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

/** Not usable after a crash: `importing`, or no row when it died before the first statement. */
async function expectNotUsable(point: string) {
  const row = await rowOf(admin, RELEASE);
  if (point === 'locked' && row === null) {
    await expect(activate(admin, RELEASE, IN_USE)).rejects.toThrow('CATALOGUE_NOT_FOUND');
    return;
  }
  expect(row?.state).toBe('importing');
  await expect(activate(admin, RELEASE, IN_USE)).rejects.toThrow('CATALOGUE_NOT_READY');
}

/** The keys whose file is there with the bytes of the run without a crash. */
const rightFiles = () =>
  Object.entries(filesIn(dir, RELEASE))
    .filter(([key, hash]) => whole.files[key] === hash)
    .map(([key]) => key);

/** The last run: it sends exactly what was not there, and leaves what a run without a crash does. */
async function expectFinished() {
  const right = rightFiles();
  const { state, uploads } = await run();
  expect(state).toBe('ready');
  const lacking = Object.keys(whole.files).filter((key) => !right.includes(key));
  expect([...uploads].sort()).toEqual(lacking.sort());
  expect(filesIn(dir, RELEASE)).toEqual(whole.files);
  expect(imported(await rowOf(admin, RELEASE))).toEqual(imported(whole.row));
}

describe('an import that is killed', () => {
  it('has at least 20 points, and an undisturbed run comes by each of them', () => {
    expect(IMPORT_POINTS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(whole.points)).toEqual(new Set(IMPORT_POINTS));
    expect(new Set(IMPORT_POINTS).size).toBe(IMPORT_POINTS.length);
    for (const point of ONCE) expect(whole.points.filter((told) => told === point)).toHaveLength(1);
  });

  it.each(IMPORT_POINTS)(
    'at %s, in the first country and again in the last, ends the same',
    async (point) => {
      await expect(run({ point })).rejects.toThrow();
      await expectNotUsable(point);
      const last: At = ONCE.includes(point) ? { point } : { point, country: LAST };
      await expect(run(last)).rejects.toThrow();
      await expectNotUsable(point);
      await expectFinished();
    },
  );

  it('in the middle of a file leaves it cut short, and the next run replaces it', async () => {
    await expect(run({ point: 'square-middle', country: LAST })).rejects.toThrow();
    const left = filesIn(dir, RELEASE);
    const cut = Object.keys(left).filter((key) => left[key] !== whole.files[key]);
    expect(cut).toHaveLength(1);
    expect(cut[0]).toContain(`/${LAST}/`);
    const { uploads } = await run();
    expect(uploads).toContain(cut[0]);
    expect(filesIn(dir, RELEASE)).toEqual(whole.files);
  });

  it.each(['row', 'entry-removed', 'index-before', 'entry-before', 'checking', 'ready-before'])(
    'at %s while it imports a ready release anew takes it back to importing',
    async (point) => {
      await run();
      await expect(run({ point })).rejects.toThrow();
      await expectNotUsable(point);
      await expectFinished();
    },
  );

  it('before the first statement leaves a ready release as it was', async () => {
    await run();
    const before = await rowOf(admin, RELEASE);
    await expect(run({ point: 'locked' })).rejects.toThrow();
    expect(await rowOf(admin, RELEASE)).toEqual(before);
    expect(filesIn(dir, RELEASE)).toEqual(whole.files);
  });
});
