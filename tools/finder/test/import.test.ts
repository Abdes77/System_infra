// The import of a release (TLFCS12): what it writes, what it skips, when a release becomes `ready`,
// what it refuses, two at once, a lost lock, and its memory. The kills are in import-crash.test.ts.
// On a database and folders of its own, beside a release that is in use.
import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { createLocalObjectStore } from '../../../packages/server/src/adapters/object-store.ts';
import {
  cityPartKey,
  indexFileKey,
  postalPartKey,
  regionPartKey,
} from '../../../packages/server/src/finder/catalogue/format.ts';
import { createCatalogueReader } from '../../../packages/server/src/finder/catalogue/index.ts';
import { packCountry } from '../country-index.mjs';
import { OPEN_COUNTRIES, runImport } from '../import.mjs';
import { inventedRows } from '../invented/rows.mjs';
import { FinderBusyError, FinderLockLostError } from '../lock.mjs';
import { NO_REMOVALS } from '../removals.mjs';
import { openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  cutLock,
  filesIn,
  IN_USE,
  lockIsFree,
  type Open,
  openInvented,
  type Process,
  processOn,
  RELEASE,
  ROWS,
  type Row,
  rowOf,
  type Sql,
} from './import-support.ts';
import { writeParquet } from './parquet.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const dir = mkdtempSync(join(tmpdir(), 'finder-import-test-'));
const open = openInvented();

let database: OwnDatabase | undefined;
let admin: Sql;
let inUse: { files: Record<string, string>; row: Row | null };
const connections: Sql[] = [];

interface Started extends Process {
  sql: Sql;
  result: ReturnType<typeof runImport>;
}

/** Starts an import of `RELEASE` by a process of its own. */
function start(options: Partial<Parameters<typeof runImport>[0]> = {}): Started {
  const sql = connect((database as OwnDatabase).url);
  connections.push(sql);
  const process = processOn(dir, sql);
  const result = runImport({
    release: RELEASE,
    openCountries: COUNTRIES,
    store: process.store,
    sql,
    workDir: dir,
    open,
    ...options,
  });
  result.catch(() => {}); // Some cases look at it later.
  return Object.assign(process, { sql, result });
}

/** Starts one and waits for its answer. */
async function run(options: Parameters<typeof start>[0] = {}) {
  const started = start(options);
  return { ...(await started.result), uploads: started.uploads };
}

/** A promise and the call that fulfils it. */
function gate() {
  let pass = () => {};
  const passed = new Promise<void>((resolve) => {
    pass = resolve;
  });
  return { pass, passed };
}

const stateOf = async (release = RELEASE) => (await rowOf(admin, release))?.state;
const pathOf = (key: string) => join(dir, key);
/** For the reader: the release with the hashes its row holds, and nobody taken out. */
async function inUseAs(release: string) {
  const { countries } = (await rowOf(admin, release)) as Row;
  const index = Object.fromEntries(
    Object.entries(countries).map(([country, entry]) => [country, entry.index]),
  );
  return { inUse: async () => ({ release, index }), removed: async () => [] };
}
const notReady = () =>
  expect(activate(admin, RELEASE, IN_USE)).rejects.toThrow('CATALOGUE_NOT_READY');

beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
  await run({ release: IN_USE });
  await activate(admin, IN_USE, null);
  inUse = { files: filesIn(dir, IN_USE), row: await rowOf(admin, IN_USE) };
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  await Promise.all(connections.splice(0).map((sql) => sql.end({ timeout: 0 })));
  await lockIsFree(admin);
  // The release in use is as it was, after every case.
  expect(filesIn(dir, IN_USE)).toEqual(inUse.files);
  expect(await rowOf(admin, IN_USE)).toEqual(inUse.row);
  await openFinderStore({ FILES_DIR: dir }).removeRelease(RELEASE);
  await admin.unsafe('delete from platform.finder_catalogues where release <> $1', [IN_USE]);
});
afterAll(async () => {
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe('a whole import', () => {
  it('leaves the files of the packer and a ready row that says what is in them', async () => {
    const { state, report, uploads } = await run();
    expect(state).toBe('ready');
    expect(report).toMatchObject({ release: RELEASE, missing: [], broken: [] });
    const files = filesIn(dir, RELEASE);
    expect([...uploads].sort()).toEqual(Object.keys(files));

    const row = await rowOf(admin, RELEASE);
    expect(Object.keys(row?.countries ?? {}).sort()).toEqual([...COUNTRIES].sort());
    let places = 0;
    for (const country of COUNTRIES) {
      const own = Object.keys(files).filter((key) => key.includes(`/${country}/`));
      const ran = report.countries[country];
      const entry = ran?.entry;
      expect(ran).toMatchObject({ uploaded: own.length, skipped: 0 });
      expect(entry).toEqual({
        places: ran?.read.kept,
        withSite: ran?.read.withSite,
        withPhone: ran?.read.withPhone,
        files: own.length,
        packedBytes: own.reduce((sum, key) => sum + readFileSync(pathOf(key)).length, 0),
        index: files[indexFileKey(RELEASE, country)],
        removals: NO_REMOVALS.digest,
      });
      // Its index comes last.
      expect(uploads.filter((key) => own.includes(key)).at(-1)).toBe(
        indexFileKey(RELEASE, country),
      );
      expect(row?.countries[country]).toEqual(entry);
      expect(row?.measured[country]).toEqual(ran?.read);
      places += entry?.places ?? 0;
    }
    expect(places).toBe(ROWS);
    expect(row?.places).toBe(ROWS);
    // It does not activate.
    expect(await stateOf(IN_USE)).toBe('active');
    await expect(activate(admin, RELEASE, null)).rejects.toThrow('CATALOGUE_CHANGED');
  });

  it('is what the reader of the app counts in the same folder', async () => {
    const { report } = await run();
    const reader = createCatalogueReader({
      store: createLocalObjectStore(dir),
      ...(await inUseAs(RELEASE)),
    });
    const whole = (country: string) => ({
      country,
      region: null,
      city: null,
      postalPrefix: null,
      radiusKm: null,
    });
    for (const country of COUNTRIES)
      expect(await reader.count({ categories: [], places: [whole(country)] })).toBe(
        report.countries[country]?.entry.places,
      );
    const search = { categories: [], places: COUNTRIES.map(whole) };
    expect(await reader.count(search)).toBe(ROWS);
    // And every place comes back out of the squares, once.
    const ids = new Set<string>();
    let cursor: string | null = null;
    let read = 0;
    do {
      const page = await reader.page(search, 'salt', cursor);
      for (const place of page.places) ids.add(place.id);
      read += page.places.length;
      cursor = page.next;
    } while (cursor !== null);
    expect([read, ids.size]).toEqual([ROWS, ROWS]);
  });

  it('gives the same files when DuckDB reads the rows from Parquet', async () => {
    await run();
    const files = filesIn(dir, RELEASE);
    const row = await rowOf(admin, RELEASE);
    await openFinderStore({ FILES_DIR: dir }).removeRelease(RELEASE);

    const source = await writeParquet(join(dir, 'parquet'), [...inventedRows({ places: ROWS })]);
    const workDir = join(dir, 'work');
    const { state } = await run({ source, workDir, open: undefined });
    expect(state).toBe('ready');
    expect(filesIn(dir, RELEASE)).toEqual(files);
    expect((await rowOf(admin, RELEASE))?.countries).toEqual(row?.countries);
    expect(readdirSync(workDir)).toEqual([]);
  });

  it('is of the eight countries of the spec unless told otherwise', () => {
    expect(OPEN_COUNTRIES).toEqual(['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA']);
  });
});

describe('a second import', () => {
  it('sends nothing that is there, and only what is cut short, other, too large or gone', async () => {
    const first = await run();
    const files = filesIn(dir, RELEASE);
    const again = await run();
    expect(again).toMatchObject({ state: 'ready', uploads: [] });
    for (const country of COUNTRIES)
      expect(again.report.countries[country]).toMatchObject({
        uploaded: 0,
        skipped: first.report.countries[country]?.uploaded,
        entry: first.report.countries[country]?.entry,
      });

    const [cut, other, large, gone] = [0, 3, 5, -1].map((n) => first.uploads.at(n)) as [
      string,
      string,
      string,
      string,
    ];
    // More than the store reads: it must not end the import.
    writeFileSync(pathOf(large), new Uint8Array(4 * 1024 * 1024 + 1));
    writeFileSync(pathOf(cut), readFileSync(pathOf(cut)).subarray(0, 40));
    const sameLength = readFileSync(pathOf(other));
    sameLength[20] = (sameLength[20] as number) ^ 1;
    writeFileSync(pathOf(other), sameLength);
    rmSync(pathOf(gone));
    const repaired = await run();
    expect(repaired.state).toBe('ready');
    expect([...repaired.uploads].sort()).toEqual([cut, other, large, gone].sort());
    expect(filesIn(dir, RELEASE)).toEqual(files);
  });

  it('sends a file again when the store does not know its hash', async () => {
    await run();
    const unsure = (process: Process): Process['store'] => ({
      ...process.store,
      head: async (key: string) => {
        const there = await process.store.head(key);
        return there && { ...there, sha256: null as unknown as string };
      },
    });
    const files = filesIn(dir, RELEASE);
    const { state, report } = await run({ store: unsure(processOn(dir, admin)) });
    // Nor is such a release ready: nobody can say what its files are.
    expect(state).toBe('importing');
    expect(report.broken).toEqual(
      COUNTRIES.map((country) => ({
        country,
        key: indexFileKey(RELEASE, country),
        found: 'changed',
      })),
    );
    expect(filesIn(dir, RELEASE)).toEqual(files);
  });
});

describe('ready', () => {
  it('needs every open country: two runs for some of them add up', async () => {
    const some = COUNTRIES.slice(0, 2);
    const others = COUNTRIES.slice(2);
    const first = await run({ countries: some });
    expect(first).toMatchObject({ state: 'importing', report: { missing: others, broken: [] } });
    const half = await rowOf(admin, RELEASE);
    expect(half?.state).toBe('importing');
    expect(Object.keys(half?.countries ?? {}).sort()).toEqual([...some].sort());
    await notReady();

    const second = await run({ countries: others });
    expect(second).toMatchObject({ state: 'ready', report: { missing: [], broken: [] } });
    expect(second.uploads.some((key) => key.includes(`/${some[0]}/`))).toBe(false);
    const row = await rowOf(admin, RELEASE);
    expect(row).toMatchObject({ state: 'ready', places: ROWS });
    expect(Object.keys(row?.countries ?? {}).sort()).toEqual([...COUNTRIES].sort());
    expect(Object.keys(row?.measured ?? {}).sort()).toEqual([...COUNTRIES].sort());
  });

  it('takes a country out while it is imported anew', async () => {
    await run();
    const [country] = COUNTRIES as [string];
    let during: Row | null = null;
    await run({
      countries: [country],
      onPoint: async (point: string) => {
        if (point === 'square-before') during ??= await rowOf(admin, RELEASE);
      },
    });
    expect(during).toMatchObject({ state: 'importing' });
    expect(Object.keys((during as unknown as Row).countries)).not.toContain(country);
    expect(await stateOf()).toBe('ready');
  });

  const [first] = COUNTRIES as [string];
  const square = async () =>
    Object.keys(filesIn(dir, RELEASE)).find((key) => /\/\d+-\d+-\d+\.json\.gz$/.test(key)) ?? '';
  it.each([
    ['a square', square],
    ['a region part', async () => regionPartKey(RELEASE, first, 1)],
    ['a postal part', async () => postalPartKey(RELEASE, first, 1)],
    ['a city part', async () => cityPartKey(RELEASE, first, 1)],
    ['an index', async () => indexFileKey(RELEASE, first)],
  ])('is refused when %s is gone or changed at the end, and names it', async (_kind, keyOf) => {
    let key = '';
    const spoiled = (spoil: (path: string) => void) =>
      run({
        onPoint: async (point: string) => {
          if (point !== 'checking') return;
          key = await keyOf();
          spoil(pathOf(key));
        },
      });
    const gone = await spoiled((path) => rmSync(path));
    const country = key.split('/').at(-2);
    expect(gone).toMatchObject({
      state: 'importing',
      report: { missing: [], broken: [{ country, key, found: 'missing' }] },
    });
    await notReady();
    const cut = await spoiled((path) => writeFileSync(path, readFileSync(path).subarray(1)));
    expect(cut).toMatchObject({
      state: 'importing',
      report: { broken: [{ country, key, found: 'changed' }] },
    });
    await notReady();
    const large = await spoiled((path) => writeFileSync(path, new Uint8Array(4 * 1024 * 1024 + 1)));
    expect(large).toMatchObject({
      state: 'importing',
      report: { broken: [{ country, key, found: 'changed' }] },
    });
    expect(await run()).toMatchObject({ state: 'ready', uploads: [key] });
  });

  it('also looks at the countries of earlier runs, and at whole files of another import', async () => {
    const [country, ...others] = COUNTRIES as [string, ...string[]];
    await run({ countries: [country] });
    // A good index, but not the one the row speaks of.
    const other = inventedRows({ places: ROWS, seed: 7 });
    const opened = await openInvented(other)({ release: RELEASE } as never);
    const key = indexFileKey(RELEASE, country);
    for await (const file of opened.files(country))
      if (file.key === key) writeFileSync(pathOf(key), file.bytes);
    expect(await run({ countries: others })).toMatchObject({
      state: 'importing',
      report: { missing: [], broken: [{ country, key, found: 'changed' }] },
    });
    await notReady();
  });

  it('asks about at most 16 files at once', async () => {
    let now = 0;
    let most = 0;
    const real = openFinderStore({ FILES_DIR: dir });
    const store = {
      ...real,
      head: async (key: string) => {
        now += 1;
        most = Math.max(most, now);
        await new Promise((resolve) => setImmediate(resolve));
        now -= 1;
        return real.head(key);
      },
    };
    expect((await run({ store })).state).toBe('ready');
    expect(most).toBeGreaterThan(4);
    expect(most).toBeLessThanOrEqual(16);
  });
});

describe('a release that is refused', () => {
  it('is the one in use, and one that was and has its files: nothing is written', async () => {
    const active = start({ release: IN_USE });
    await expect(active.result).rejects.toThrow('CATALOGUE_LOCKED');
    expect(active).toMatchObject({ uploads: [], heads: 0 });

    await run();
    await activate(admin, RELEASE, IN_USE);
    const files = filesIn(dir, RELEASE);
    await activate(admin, IN_USE, RELEASE);
    const row = await rowOf(admin, RELEASE);
    expect(row?.state).toBe('old');
    const old = start();
    await expect(old.result).rejects.toThrow('CATALOGUE_LOCKED');
    expect(old).toMatchObject({ uploads: [], heads: 0 });
    expect(await rowOf(admin, RELEASE)).toEqual(row);
    expect(filesIn(dir, RELEASE)).toEqual(files);
    // The switches changed the row of the release in use: put back what the hook compares.
    inUse.row = await rowOf(admin, IN_USE);
  });

  it('is not one whose files were removed; what its row said counts for nothing', async () => {
    await run();
    await admin.unsafe(
      `update platform.finder_catalogues set state = 'old', cleaned_at = now() where release = $1`,
      [RELEASE],
    );
    await openFinderStore({ FILES_DIR: dir }).removeRelease(RELEASE);
    const [country, ...others] = COUNTRIES as [string, ...string[]];
    const { state, report } = await run({ countries: [country] });
    expect(state).toBe('importing');
    expect(report.missing).toEqual(others);
    expect(Object.keys((await rowOf(admin, RELEASE))?.countries ?? {})).toEqual([country]);
  });

  it.each([
    ['no country', { countries: [] }, 'no country is wanted'],
    ['a country twice', { countries: ['SE', 'SE'] }, 'named twice'],
    ['a country that is not open', { countries: ['SE', 'DE'] }, 'not an open country: DE'],
    ['a wrong release', { release: 'latest' }, 'not a release'],
  ])('%s: before anything is done', async (_name, options, message) => {
    const { result, uploads } = start(options);
    await expect(result).rejects.toThrow(message);
    expect(uploads).toEqual([]);
    expect(await rowOf(admin, RELEASE)).toBeNull();
  });
});

describe('an import that cannot be finished stays importing', () => {
  const failing = async (changed: Open, message: string) => {
    const { result } = start({ open: changed });
    await expect(result).rejects.toThrow(message);
    expect(await stateOf()).toBe('importing');
    await notReady();
    const row = await rowOf(admin, RELEASE);
    expect(Object.keys(row?.countries ?? {})).not.toContain('SE');
  };
  const [first] = [...inventedRows({ places: 10 })];

  it('when a country has no place', async () => {
    await failing(openInvented([]), 'SE has no place');
  });

  it('when the index holds other places than were kept', async () => {
    const empty = packCountry({ release: RELEASE, country: 'SE', places: [] });
    expect(empty.at(-1)?.key).toBe(indexFileKey(RELEASE, 'SE'));
    await failing(
      openInvented(undefined, (files, country) => (country === 'SE' ? empty : files)),
      'has 0 places, not',
    );
  });

  it('when the index is missing or not the last', async () => {
    const without = openInvented(undefined, (files) => files.slice(0, -1));
    await failing(without, 'came without an index');
    const early = openInvented(
      undefined,
      (files) => [files.at(-1), ...files.slice(0, -1)] as never,
    );
    await failing(early, 'came after the index');
  });

  it('when a column is missing', async () => {
    const source = await writeParquet(join(dir, 'lacking'), [first], { without: ['phones'] });
    const { result, uploads } = start({ source, open: undefined, workDir: join(dir, 'work') });
    await expect(result).rejects.toThrow('has no column phones');
    expect(uploads).toEqual([]);
    expect(await stateOf()).toBe('importing');
  });

  it('when the store fails, and gives the lock back', async () => {
    const broken = processOn(dir, admin);
    let left = 5;
    const { result } = start({
      store: {
        ...broken.store,
        put: async (key: string, bytes: Uint8Array, hash: string) => {
          left -= 1;
          if (left === 0) throw new Error('the bucket is full');
          await broken.store.put(key, bytes, hash);
        },
      },
    });
    await expect(result).rejects.toThrow('the bucket is full');
    expect(await stateOf()).toBe('importing');
    expect((await run()).state).toBe('ready');
  });
});

describe('two imports, and a lost lock', () => {
  it('the second ends at once and has written nothing', async () => {
    const [reached, go] = [gate(), gate()];
    const first = start({
      onPoint: async (point: string) => {
        if (point !== 'region-middle') return;
        reached.pass();
        await go.passed;
      },
    });
    await reached.passed;
    // The file that is under way lands by itself.
    await expect
      .poll(() => first.uploads.at(-1), { timeout: 3_000 })
      .toContain('/regions-1.json.gz');
    const row = await rowOf(admin, RELEASE);
    const files = filesIn(dir, RELEASE);
    const second = start();
    await expect(second.result).rejects.toThrow(FinderBusyError);
    const other = start({ release: '2000-03-01.0' });
    await expect(other.result).rejects.toThrow(FinderBusyError);
    for (const refused of [second, other]) expect(refused).toMatchObject({ uploads: [], heads: 0 });
    expect(await rowOf(admin, RELEASE)).toEqual(row);
    expect(await rowOf(admin, '2000-03-01.0')).toBeNull();
    expect(filesIn(dir, RELEASE)).toEqual(files);
    go.pass();
    expect((await first.result).state).toBe('ready');
  });

  it('a run whose connection is cut stops within the country and leaves the release importing', async () => {
    const points: string[] = [];
    const { result } = start({
      onPoint: async (point: string) => {
        points.push(point);
        if (points.filter((told) => told === 'square-middle').length !== 1) return;
        if (point !== 'square-middle') return;
        await cutLock(admin);
        await lockIsFree(admin);
      },
    });
    await expect(result).rejects.toThrow(FinderLockLostError);
    // It did not have to come to the next statement of its own to notice.
    expect(points).not.toContain('entry-before');
    expect(await stateOf()).toBe('importing');
    await notReady();
    expect((await run()).state).toBe('ready');
  });

  it.each(['entry-before', 'ready-before'])(
    'a run cut at %s cannot write the row, also when another has begun since',
    async (point) => {
      const [begun, go] = [gate(), gate()];
      let second: Started | undefined;
      let told = false;
      const first = start({
        onPoint: async (at: string) => {
          if (at !== point || told) return;
          told = true;
          await cutLock(admin);
          await lockIsFree(admin);
          second = start({
            onPoint: async (now: string) => {
              if (now !== 'square-before') return;
              begun.pass();
              await go.passed;
            },
          });
          await begun.passed;
        },
      });
      // Which names no address: the driver's own message would.
      await expect(first.result).rejects.toThrow(
        /^finder: the connection that holds the lock is lost( \(\w+\))?$/,
      );
      // The second has begun with a country, so the row is its own, and not ready.
      const row = await rowOf(admin, RELEASE);
      expect(row?.state).toBe('importing');
      expect(Object.keys(row?.countries ?? {})).not.toContain(COUNTRIES[0]);
      await notReady();
      go.pass();
      expect((await second?.result)?.state).toBe('ready');
    },
  );
});

describe('a file on its way when the lock is lost, which lands after another run is done', () => {
  /** A run that is cut while it sends the first square of `seed` that `RELEASE` has as well. */
  const lateFile = async (seed?: number) => {
    const [sending, land] = [gate(), gate()];
    const process = processOn(dir, admin);
    let late = '';
    const first = start({
      open: seed === undefined ? open : openInvented(inventedRows({ places: ROWS, seed })),
      store: {
        ...process.store,
        put: async (key: string, bytes: Uint8Array, hash: string) => {
          const right = inUse.files[key.replace(RELEASE, IN_USE)];
          if (late === '' && right !== undefined && /\/\d+-\d+-\d+\.json\.gz$/.test(key)) {
            late = key;
            sending.pass();
            await land.passed;
          }
          await process.store.put(key, bytes, hash);
        },
      },
    });
    await sending.passed;
    await cutLock(admin);
    await lockIsFree(admin);
    expect((await run()).state).toBe('ready');
    const files = filesIn(dir, RELEASE);
    const row = await rowOf(admin, RELEASE);
    const sentBefore = process.uploads.length;
    land.pass();
    await expect(first.result).rejects.toThrow(FinderLockLostError);
    // That one file, and nothing after it: neither another file nor the row.
    expect(process.uploads.slice(sentBefore)).toEqual([late]);
    expect(await rowOf(admin, RELEASE)).toEqual(row);
    return { late, files };
  };

  it('is the same file when both runs pack alike', async () => {
    const { files } = await lateFile();
    expect(filesIn(dir, RELEASE)).toEqual(files);
  });

  it('is refused by the reader of the app when it is another one, never shown', async () => {
    const { late, files } = await lateFile(7);
    const now = filesIn(dir, RELEASE);
    expect(now[late]).not.toBe(files[late]);
    expect({ ...now, [late]: files[late] }).toEqual(files);
    const reader = createCatalogueReader({
      store: createLocalObjectStore(dir),
      ...(await inUseAs(RELEASE)),
    });
    const country = late.split('/').at(-2) as string;
    const place = { country, region: null, city: null, postalPrefix: null, radiusKm: null };
    const readAll = async () => {
      let cursor: string | null = null;
      do {
        const page = await reader.page({ categories: [], places: [place] }, 'salt', cursor);
        cursor = page.next;
      } while (cursor !== null);
    };
    await expect(readAll()).rejects.toThrow(`${late} is not the file of the index`);
  });
});

describe('memory', () => {
  it('300,000 places go through a heap of 128 MB, one file at a time', async () => {
    const script = `
      import { createHash } from 'node:crypto';
      import { connect } from './packages/db/src/migrate.ts';
      import { indexBuilder } from './tools/finder/country-index.mjs';
      import { runImport } from './tools/finder/import.mjs';
      import { DATABASE_FILE } from './tools/finder/store.mjs';
      import { cutSquares, packSquare, squareEntry, tileOf } from './tools/finder/squares.mjs';
      import { squareFileKey } from './packages/server/src/finder/catalogue/format.ts';

      const PLACES = 300_000;
      const IN_GROUP = 2_500;
      // Each group lies within one tile of zoom 8, so that a square is made without the others.
      function* group(g) {
        const lat = 56 + Math.floor(g / 12) * 1.1;
        const lng = 0.7 + (g % 12) * 1.40625;
        for (let n = 0; n < IN_GROUP; n += 1) {
          const id = createHash('md5').update(g + ' ' + n).digest('hex');
          yield {
            id, name: 'Place ' + id.slice(0, 12), category: 'cafe', otherCategories: ['bakery'],
            country: 'SE', region: 'SE-' + g % 21, city: 'Town ' + g, street: n + ' Street',
            postalCode: String(10000 + (g * 7 + n) % 80000), source: 'overture', confidence: 900,
            lat: lat + n % 50 / 1e4, lng: lng + n % 49 / 1e4,
            site: 'https://' + id + '.example/', phone: null,
          };
        }
      }
      function* tiles() {
        for (let g = 0; g < PLACES / IN_GROUP; g += 1)
          for (const { lat, lng } of group(g)) yield { ...tileOf(lat, lng, 14), places: 1 };
      }
      const groupOf = new Map();
      for (let g = 0; g < PLACES / IN_GROUP; g += 1) {
        const [{ lat, lng }] = group(g);
        const { x, y } = tileOf(lat, lng, 8);
        groupOf.set('8-' + x + '-' + y, g);
      }
      const open = async ({ release }) => ({
        close() {},
        report: async () => ({ rows: PLACES, kept: PLACES, withSite: PLACES, withPhone: 0 }),
        async *files(country) {
          const builder = indexBuilder({ release, country });
          const entries = [];
          for (const { square } of cutSquares(tiles())) {
            const places = [...group(groupOf.get(square))];
            for (const place of places) builder.add(place, square);
            for (const packed of packSquare(square, places)) {
              entries.push(squareEntry(packed));
              const { bytes, sha256 } = packed;
              yield { key: squareFileKey(release, country, packed.square), bytes, sha256 };
            }
          }
          yield* builder.finish(entries);
        },
      });

      // The store keeps length and hash of a file, and the bytes of the index alone. It counts how many
      // of the files it was given are still in memory: packed files lie outside the heap, so its limit
      // would not show a run that collects them.
      const facts = new Map();
      let index = null;
      let marker = null;
      let sent = 0;
      let held = 0;
      const given = [];
      const store = {
        head: async (key) => facts.get(key) ?? null,
        get: async (key) => (key === DATABASE_FILE ? marker : index),
        isEmpty: async () => true,
        proveLimits: async () => {},
        put: async (key, bytes, sha256) => {
          if (key === DATABASE_FILE) {
            marker = bytes;
            return;
          }
          facts.set(key, { size: bytes.length, sha256 });
          if (key.endsWith('/index.json.gz')) index = bytes;
          sent += bytes.length;
          given.push(new WeakRef(bytes));
          bytes = null;
          if (given.length % 10) return;
          await new Promise((resolve) => setImmediate(resolve));
          gc();
          held = Math.max(held, given.filter((file) => file.deref() !== undefined).length);
        },
      };
      const sql = connect(process.env.FINDER_TEST_URL);
      const { state, report } = await runImport({
        release: '${RELEASE}', openCountries: ['SE'], store, sql, workDir: '.', open,
      });
      await sql.end();
      console.log(JSON.stringify({ state, entry: report.countries.SE.entry, sent, held }));
    `;
    const child: SpawnSyncReturns<string> = spawnSync(
      process.execPath,
      [
        ...['--max-old-space-size=128', '--expose-gc', '--import', 'tsx'],
        ...['--input-type=module', '--eval', script],
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 55_000,
        env: { ...process.env, FINDER_TEST_URL: (database as OwnDatabase).url },
      },
    );
    expect(child.status, child.stderr).toBe(0);
    const { state, entry, sent, held } = JSON.parse(child.stdout);
    expect(state).toBe('ready');
    expect(entry).toMatchObject({ places: 300_000 });
    expect(entry.files).toBeGreaterThan(120);
    expect(entry.packedBytes).toBe(sent);
    expect(held).toBeLessThan(10);
  }, 60_000);
});
