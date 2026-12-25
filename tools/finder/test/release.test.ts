// A release read with DuckDB (tools/finder/release.mjs): the invented rows as Parquet come out as the
// places the rule keeps, the report counts the others, the files are those of the invented catalogue,
// and a country never lies whole in memory. Folders only; no network.
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { DuckDBConnection } from '@duckdb/node-api';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type CataloguePlace,
  compareText,
} from '../../../packages/server/src/finder/catalogue/format';
import { packCountry } from '../country-index.mjs';
import datasets from '../datasets.json';
import { INVENTED_RELEASE, writeInventedCatalogue } from '../invented/catalogue.mjs';
import { INVENTED_COUNTRIES, inventedRows } from '../invented/rows.mjs';
import { toPlace } from '../place.mjs';
import { missedBounds, probe } from '../probe.mjs';
import { FILE_TIME_MS, latestRelease, openRelease, parseReleaseList } from '../release.mjs';
import { cutSquares } from '../squares.mjs';
import { writeGenerated, writeParquet } from './parquet';

const PLACES = 1900; // and 95 rows that are dropped
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '../../..');
const root = mkdtempSync(join(tmpdir(), 'finder-release-test-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Options = Parameters<typeof openRelease>[0];
type Release = Awaited<ReturnType<typeof openRelease>>;
// biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
type Row = any;

let folders = 0;
const newFolder = (name: string) => {
  folders += 1;
  return join(root, `${name}-${folders}`);
};

/** Opens a folder, gives the release to `work`, closes it, and looks that nothing stayed. */
async function opened<T>(
  source: string,
  countries: string[],
  work: (release: Release) => Promise<T>,
  options: Partial<Options> = {},
): Promise<T> {
  const workDir = newFolder('work');
  const release = await openRelease({
    release: INVENTED_RELEASE,
    source,
    countries,
    workDir,
    ...options,
  });
  try {
    expect(readdirSync(workDir)).not.toEqual([]);
    return await work(release);
  } finally {
    release.close();
    expect(readdirSync(workDir)).toEqual([]);
  }
}

async function squaresOf(release: Release, country: string) {
  const squares: { square: string; places: CataloguePlace[] }[] = [];
  for await (const square of release.squares(country, cutSquares(await release.tiles(country))))
    squares.push(square);
  return squares;
}

async function filesOf(release: Release, country: string) {
  const files: { key: string; bytes: Buffer; sha256: string }[] = [];
  for await (const file of release.files(country)) files.push(file);
  return files;
}

const firstOf = <T>(list: T[]): T => {
  const [first] = list;
  if (first === undefined) throw new Error('the list is empty');
  return first;
};

/** A row the import keeps, with a name of its own. */
const goodRow = (id: string, fields: Row = {}): Row => ({
  ...structuredClone(firstOf([...inventedRows({ places: 10 })])),
  id,
  ...fields,
});

/** What a release of these rows gives for SE. */
const read = async (rows: Row[], options: { files?: 1 | 2; without?: string[] } = {}) =>
  opened(await writeParquet(newFolder('rows'), rows, options), ['SE'], async (release) => ({
    squares: await squaresOf(release, 'SE'),
    places: (await squaresOf(release, 'SE')).flatMap((s) => s.places),
    files: await filesOf(release, 'SE'),
    report: await release.report('SE'),
    whole: await release.report(),
  }));

const none = {
  country: 0,
  closed: 0,
  confidence: 0,
  removed: 0,
  dataset: 0,
  licence: 0,
  name: 0,
  position: 0,
  id: 0,
  twice: 0,
};

describe('the invented release as Parquet', () => {
  const invented = inventedRows({ places: PLACES });
  const rows: Row[] = [...invented];
  let source: string;
  beforeAll(async () => {
    source = await writeParquet(newFolder('invented'), rows, { files: 2 });
  });

  it('comes out as the places the rule keeps, by square and id, and packs to the same files', async () => {
    const dir = newFolder('catalogue');
    writeInventedCatalogue(dir, { places: PLACES });
    const kept = rows
      .filter((row) => !invented.expected.has(row.id))
      .map((row) => (toPlace(row, { countries: INVENTED_COUNTRIES, datasets }) as Row).place);
    expect(kept).toHaveLength(PLACES);

    await opened(source, INVENTED_COUNTRIES, async (release) => {
      const byId = (a: CataloguePlace, b: CataloguePlace) => compareText(a.id, b.id);
      for (const country of INVENTED_COUNTRIES) {
        const squares = await squaresOf(release, country);
        const names = squares.map((s) => s.square);
        expect(names).toEqual([...names].sort(compareText));
        for (const { places } of squares) expect(places).toEqual([...places].sort(byId));
        expect(squares.flatMap((s) => s.places).sort(byId)).toEqual(
          kept.filter((place) => place.country === country).sort(byId),
        );

        const files = await filesOf(release, country);
        const folder = join(dir, `p/finder/places/${INVENTED_RELEASE}/${country}`);
        expect(files.at(-1)?.key).toMatch(/\/index\.json\.gz$/);
        expect(files.map((f) => f.key.split('/').at(-1)).sort()).toEqual(
          readdirSync(folder).sort(),
        );
        for (const { key, bytes } of files)
          expect(bytes.equals(readFileSync(join(dir, key))), key).toBe(true);
      }
    });
  });

  it('is reported as expected, for every reason, and the sums are the rows', async () => {
    await opened(source, INVENTED_COUNTRIES, async (release) => {
      const all = { ...none };
      for (const { dropped } of invented.expected.values()) all[dropped as keyof typeof all] += 1;
      expect(all.country).toBeGreaterThan(0);
      const whole = await release.report();
      expect(whole).toMatchObject({ rows: rows.length, kept: PLACES, dropped: all });
      expect(whole.unknownDatasets).toEqual({
        'Never Heard Of': [...invented.expected.values()].filter(
          (e) => e.dataset === 'Never Heard Of',
        ).length,
      });

      for (const country of INVENTED_COUNTRIES) {
        const own = rows.filter((row) => row.addresses?.[0]?.country === country);
        const dropped = { ...none };
        for (const { id } of own) {
          const reason = invented.expected.get(id)?.dropped;
          if (reason) dropped[reason as keyof typeof dropped] += 1;
        }
        const good = own.filter((row) => !invented.expected.has(row.id));
        const report = await release.report(country);
        expect(report).toMatchObject({
          rows: own.length,
          kept: good.length,
          dropped,
          unmapped: { '(none)': good.filter((row) => !row.taxonomy).length },
          withPhone: good.filter((row) => row.phones).length,
        });
        expect(report.withSite).toBeGreaterThan(0);
        expect(report.kept + Object.values(report.dropped).reduce((a, b) => a + b, 0)).toBe(
          report.rows,
        );
      }
      await expect(release.report('DE')).rejects.toThrow('DE was not read');
    });
  });

  it('gives the probe its figures, and the probe keeps nothing', async () => {
    const workDir = newFolder('work');
    const figures = await probe({ release: INVENTED_RELEASE, source, countries: ['GB'], workDir });
    const dir = newFolder('catalogue');
    writeInventedCatalogue(dir, { places: PLACES });
    const names = readdirSync(join(dir, `p/finder/places/${INVENTED_RELEASE}/GB`));
    const sizes = names.map((name) => {
      const packed = readFileSync(join(dir, `p/finder/places/${INVENTED_RELEASE}/GB`, name));
      return [gunzipSync(packed).length, packed.length] as const;
    });
    const nowhere = rows.filter(
      ({ id, addresses }) =>
        addresses?.[0]?.country === 'GB' &&
        !invented.expected.has(id) &&
        addresses[0].locality !== null &&
        addresses[0].region === null,
    );
    expect(nowhere.length).toBeGreaterThan(0);
    expect(figures.countries.GB).toMatchObject({
      squares: names.filter((name) => /^\d/.test(name)).length,
      files: names.length,
      regionParts: 1,
      postalParts: 1,
      cityParts: 1,
      largestFileBytes: Math.max(...sizes.map(([unpacked]) => unpacked)),
      packedBytes: sizes.reduce((sum, [, packed]) => sum + packed, 0),
      cityWithoutRegion: nowhere.length,
    });
    expect(figures.workDirBytes).toBeGreaterThan(0);
    expect(readdirSync(workDir)).toEqual([]);
  });

  it('is the same without a network and with the rows and files in another order', async () => {
    const calls: string[] = [];
    const fail = (name: string) => () => {
      calls.push(name);
      throw new Error(`${name} was called`);
    };
    vi.stubGlobal('fetch', fail('fetch'));
    for (const [name, module] of Object.entries({ http, https }))
      vi.spyOn(module, 'request').mockImplementation(fail(name) as never);
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(fail('net') as never);

    const answer = (from: string) =>
      opened(from, ['GB', 'SE'], async (release) => ({
        files: [...(await filesOf(release, 'GB')), ...(await filesOf(release, 'SE'))].map(
          (f) => `${f.key} ${f.sha256}`,
        ),
        report: await release.report('GB'),
      }));
    const turned = await writeParquet(newFolder('turned'), [...rows].reverse(), { files: 2 });
    const first = await answer(source);
    expect(await answer(turned)).toEqual(first);
    // The same two files, the second one first.
    renameSync(join(turned, 'part-0.parquet'), join(turned, 'part-9.parquet'));
    expect(await answer(turned)).toEqual(first);
    expect(calls).toEqual([]);
  });
});

describe('the rows of a release', () => {
  it('names and counts a dataset that is new, also beside one that is left out', async () => {
    const from = (...names: (string | null)[]) => names.map((dataset) => ({ dataset }));
    const { report, places } = await read([
      goodRow('a'),
      goodRow('b', { sources: from('meta', "New 'one'") }),
      goodRow('c', { sources: from('AllThePlaces', "New 'one'", '__proto__') }),
      goodRow('d', { sources: from('AllThePlaces') }),
      goodRow('e', { sources: from(null) }),
      goodRow('f', { sources: [] }),
      goodRow('g', { sources: null }),
    ]);
    expect(places.map((p) => p.id)).toEqual(['a']);
    expect(report).toMatchObject({ rows: 7, kept: 1, dropped: { ...none, dataset: 6 } });
    // The most frequent first, whatever order the rows came in.
    expect(Object.entries(report.unknownDatasets)).toEqual([
      ['(none)', 3],
      ["New 'one'", 2],
      ['__proto__', 1],
    ]);
  });

  it('counts a row with several faults for the first the rule asks for', async () => {
    const elsewhere = [{ country: 'DE' }];
    const { report, whole } = await read([
      goodRow('closed-unsure', { operating_status: 'permanently_closed', confidence: 0.1 }),
      goodRow('closed', { operating_status: 'temporarily_closed' }),
      goodRow('unsure-nameless', { confidence: null, names: null }),
      goodRow('elsewhere-closed', { addresses: elsewhere, operating_status: 'closed' }),
      goodRow('nowhere', { addresses: null }),
      goodRow('outside', { latitude: 90.5 }),
      goodRow('nan', { longitude: Number.NaN }),
      goodRow('no-position', { latitude: null }),
      goodRow('', {}),
      { ...goodRow('x'), id: null },
      goodRow('good'),
    ]);
    const own = { ...none, closed: 2, confidence: 1, position: 3, id: 2 };
    expect(report).toMatchObject({ rows: 9, kept: 1, dropped: own });
    expect(whole).toMatchObject({ rows: 11, kept: 1, dropped: { ...own, country: 2 } });
  });

  it('takes an id that comes twice once: the higher confidence, then the smaller text', async () => {
    const named = (id: string, primary: string, confidence: number) =>
      goodRow(id, { names: { primary }, confidence });
    const twice = [
      named('a', 'Low', 0.7),
      named('a', 'High', 0.9),
      named('b', 'Zebra', 0.8),
      named('b', 'Apple', 0.8),
      named('b', 'Middle', 0.8),
      named('c', 'Same', 0.8),
      named('c', 'Same', 0.8),
      named('d', 'Once', 0.8),
      // In a tile of its own, so that the two are never in one square.
      { ...named('d', 'Far', 0.7), latitude: 65.5, longitude: 22.1 },
    ];
    for (const rows of [twice, [...twice].reverse()]) {
      const { places, report } = await read(rows, { files: 2 });
      expect(places.map((p) => `${p.id} ${p.name}`)).toEqual([
        'a High',
        'b Apple',
        'c Same',
        'd Once',
      ]);
      expect(report).toMatchObject({ rows: 9, kept: 4, dropped: { ...none, twice: 5 } });
    }
  });

  it('are of the folder that was named, whatever characters its name has', async () => {
    const parent = newFolder('named');
    // As a pattern the first is the folder `a`; as a column the last is the confidence of every row.
    await writeParquet(join(parent, 'a'), [goodRow('other')]);
    for (const name of ['[a]', '*', "it's", 'confidence=0.1']) {
      const source = join(parent, name);
      renameSync(await writeParquet(newFolder('rows'), [goodRow('own')]), source);
      const { places, report } = await opened(source, ['SE'], async (release) => ({
        places: (await squaresOf(release, 'SE')).flatMap((s) => s.places),
        report: await release.report('SE'),
      }));
      expect(
        places.map((p) => p.id),
        name,
      ).toEqual(['own']);
      expect(report, name).toMatchObject({ rows: 1, kept: 1 });
    }
  });

  it('gives a country without any place its index alone', async () => {
    const source = await writeParquet(newFolder('rows'), [goodRow('a')]);
    await opened(source, ['SE', 'NO'], async (release) => {
      expect(await release.tiles('NO')).toEqual([]);
      const files = await filesOf(release, 'NO');
      expect(files).toEqual(packCountry({ release: INVENTED_RELEASE, country: 'NO', places: [] }));
      expect(await release.report('NO')).toMatchObject({ rows: 0, kept: 0, dropped: none });
    });
  });

  it('lists the most frequent values that nothing maps', async () => {
    const of = (primary: string) => ({ taxonomy: { primary, hierarchy: null, alternates: null } });
    const rows = Array.from({ length: 60 }, (_, n) => [
      goodRow(`once-${n}`, of(`value-${String(n).padStart(2, '0')}`)),
    ]).flat();
    rows.push(goodRow('more-1', of('zz-lake')), goodRow('more-2', of('zz-lake')));
    const { unmapped } = (await read(rows)).report;
    const values = Object.entries(unmapped);
    expect(values).toHaveLength(50);
    expect(values.slice(0, 2)).toEqual([
      ['zz-lake', 2],
      ['value-00', 1],
    ]);
  });

  it('takes the position from geometry, not from bbox', async () => {
    const { places } = await read([goodRow('a', { longitude: 18.0686127, latitude: 59.3293456 })]);
    // bbox says 18.06861 to 18.06862 and 59.32934 to 59.32935.
    expect(firstOf(places)).toMatchObject({ lng: 18.068613, lat: 59.329346 });
  });

  it('packs places on the edges of tiles, of the map and of the world', async () => {
    const edges: Row[] = [];
    for (let n = 1; n <= 60; n += 1) {
      // Edges of zoom 14 tiles: exact, and a hair to both sides, north and south.
      const lng = (((n * 997) % 2 ** 14) * 360) / 2 ** 14 - 180;
      const y = Math.PI * (1 - (2 * ((n * 263) % 2 ** 14)) / 2 ** 14);
      const lat = (Math.atan(Math.sinh(y)) * 180) / Math.PI;
      for (const [d, off] of [-6e-7, 0, 6e-7].entries())
        edges.push(goodRow(`edge-${n}-${d}`, { longitude: lng + off, latitude: lat + off }));
    }
    const at = (id: string, longitude: number, latitude: number) =>
      goodRow(id, { longitude, latitude });
    const world = [at('a', 180, 90), at('b', -180, -90), at('c', 0, 0), at('d', -1e-7, 1e-7)];
    const { places, files } = await read([...edges, ...world]);
    expect(places).toHaveLength(edges.length + world.length);
    expect(files.at(-1)?.key).toMatch(/\/SE\/index\.json\.gz$/);
  });
});

describe('a release that cannot be read', () => {
  const rows = [goodRow('a'), goodRow('b')];

  it('is an error when a column is missing, but not for the two that may be', async () => {
    const workDir = newFolder('work');
    for (const column of ['confidence', 'geometry', 'taxonomy']) {
      const source = await writeParquet(newFolder('rows'), rows, { without: [column] });
      const lines: string[] = [];
      await expect(
        openRelease({
          release: INVENTED_RELEASE,
          source,
          countries: ['SE'],
          workDir,
          log: (line) => lines.push(line),
        }),
      ).rejects.toThrow(`part-0.parquet has no column ${column}`);
      expect(lines).toEqual([]); // It was not tried again.
      expect(readdirSync(workDir)).toEqual([]);
    }
    const { report } = await read(rows, { without: ['operating_status', 'emails'] });
    expect(report.kept).toBe(2);
  });

  /** A clock that gives up a file at once, a little after it was asked, `times` times. */
  const impatient = (times: number) => {
    let left = times;
    const asked: number[] = [];
    const after = (ms: number, fire: () => void) => {
      asked.push(ms);
      if (ms === FILE_TIME_MS) {
        if (left === 0) return () => {};
        left -= 1;
      }
      const timer = setTimeout(fire, 20);
      return () => clearTimeout(timer);
    };
    return { asked, after };
  };
  /** The first `times` copies are a statement that would take hours. */
  const hanging = (times: number) => {
    let left = times;
    return (connection: DuckDBConnection, sql: string) => {
      if (sql.startsWith('create or replace table raw') && left > 0) {
        left -= 1;
        return connection.runAndReadAll(
          'select count(*) from range(100000000000000) where range % 7 = 3',
        );
      }
      return connection.runAndReadAll(sql);
    };
  };

  it('gives up a file that hangs after ten minutes, and tries it again', async () => {
    expect(FILE_TIME_MS).toBe(600_000);
    const source = await writeParquet(newFolder('rows'), rows, { files: 2 });
    const { asked, after } = impatient(2);
    const lines: string[] = [];
    const report = await opened(source, ['SE'], (release) => release.report('SE'), {
      log: (line) => lines.push(line),
      seams: { after, run: hanging(2) },
    });
    expect(report).toMatchObject({ rows: 2, kept: 2 });
    expect(asked.filter((ms) => ms === FILE_TIME_MS)).toHaveLength(4);
    expect(lines).toEqual([
      'part-0.parquet: attempt 1 failed: no answer after 10 minutes',
      'part-0.parquet: attempt 2 failed: no answer after 10 minutes',
      'part-0.parquet: 1 rows',
      'part-1.parquet: 1 rows',
    ]);
  });

  it('ends after three times with an error that names the file, and leaves nothing', async () => {
    const source = await writeParquet(newFolder('rows'), rows, { files: 2 });
    const workDir = newFolder('work');
    const open = { release: INVENTED_RELEASE, source, countries: ['SE'], workDir };
    await expect(
      openRelease({ ...open, seams: { after: impatient(3).after, run: hanging(3) } }),
    ).rejects.toThrow(
      'part-0.parquet could not be read, tried 3 times: no answer after 10 minutes',
    );
    expect(readdirSync(workDir)).toEqual([]);

    writeFileSync(join(source, 'part-1.parquet'), 'not a parquet file');
    await expect(openRelease(open)).rejects.toThrow('part-1.parquet could not be read');
    expect(readdirSync(workDir)).toEqual([]);
  });

  it('takes no release and no country that is none, and no country twice', async () => {
    const workDir = newFolder('work');
    const open = (release: string, countries: string[]) =>
      openRelease({ release, source: root, countries, workDir });
    await expect(open('../x', ['SE'])).rejects.toThrow('not a release');
    await expect(open(INVENTED_RELEASE, ["S'"])).rejects.toThrow('not a country');
    await expect(open(INVENTED_RELEASE, ['SE', 'SE'])).rejects.toThrow('twice');
    await expect(open(INVENTED_RELEASE, [])).rejects.toThrow('no country');
    expect(existsSync(workDir)).toBe(false);
  });
});

describe('the releases in the bucket', () => {
  const stored = readFileSync(join(here, '../fixtures/release-list.xml'), 'utf8');

  it('are read from its list, newest first', async () => {
    expect(parseReleaseList(stored)).toEqual(['2026-12-16.0', '2026-11-18.0']);
    const named = (...names: string[]) =>
      names.map((n) => `<CommonPrefixes><Prefix>release/${n}/</Prefix></CommonPrefixes>`).join('');
    // By name `.10` would come before `.9`; and what is no release is passed over.
    expect(
      parseReleaseList(named('2026-01-21.0', '2026-02-16.0', '2026-02-16.10', '2026-02-16.9', 'x')),
    ).toEqual(['2026-02-16.10', '2026-02-16.9', '2026-02-16.0', '2026-01-21.0']);
    const asked: string[] = [];
    const answer =
      (xml: string, ok = true) =>
      async (url: string) => {
        asked.push(url);
        return { ok, status: ok ? 200 : 503, text: async () => xml };
      };
    expect(await latestRelease(answer(stored))).toBe('2026-12-16.0');
    expect(asked[0]).toMatch(
      /^https:\/\/overturemaps-us-west-2\.s3\.us-west-2\.amazonaws\.com\/\?/,
    );
    expect(asked[0]).toContain('delimiter=/');
    await expect(latestRelease(answer(stored, false))).rejects.toThrow('503');
    await expect(latestRelease(answer('<ListBucketResult/>'))).rejects.toThrow('no release');
    expect(() => parseReleaseList(stored.replace('>false<', '>true<'))).toThrow('not complete');
  });
});

describe('the memory of an import', () => {
  const HEAP = '--max-old-space-size=128';
  /** A child with the small heap; `status` is null when it was ended by a signal. */
  const node = (args: string[]) =>
    new Promise<{ status: unknown; stdout: string; stderr: string }>((done) => {
      execFile(
        process.execPath,
        [HEAP, ...args],
        { cwd: repoRoot, timeout: 55_000 },
        (error, stdout, stderr) =>
          done({ status: error === null ? 0 : (error.code ?? null), stdout, stderr }),
      );
    });

  it('is that of a square: 300,000 places go through a heap that cannot hold them', async () => {
    const source = await writeGenerated(newFolder('generated'), 300_000);
    const out = join(root, 'figures.json');
    const options = ['--release', INVENTED_RELEASE, '--source', source, '--countries', 'SE'];
    const packing = node([
      ...['--import', 'tsx', 'tools/finder/probe.mjs'],
      ...options,
      ...['--memory', '256MB', '--work', root, '--out', out],
    ]);

    // The same rows in one list.
    const holding = node([
      '--input-type=module',
      '--eval',
      `import { DuckDBInstance } from '@duckdb/node-api';
       const db = await DuckDBInstance.create(':memory:', { memory_limit: '256MB' });
       const connection = await db.connect();
       const rows = await connection.stream(
         'select to_json(r)::VARCHAR as body from (select * exclude (geometry) from read_parquet($1)) r',
         [process.argv[1]]);
       console.log('open');
       const all = [];
       for await (const some of rows.yieldRowObjectJs())
         for (const { body } of some) all.push(JSON.parse(body));
       console.log('held', all.length);`,
      join(source, 'part-0.parquet'),
    ]);
    const [packed, held] = await Promise.all([packing, holding]);
    expect(packed.status, packed.stderr).toBe(0);
    const figures = JSON.parse(readFileSync(out, 'utf8'));
    expect(figures.countries.SE.report).toMatchObject({ rows: 300_000, kept: 300_000 });
    expect(figures.countries.SE.squares).toBeGreaterThan(60);
    expect(missedBounds(figures)).toEqual([]);
    expect(missedBounds({ ...figures, workDirBytes: 2 ** 40 })).toHaveLength(1);

    expect(held.stdout).toBe('open\n');
    expect(held.stderr).toContain('heap out of memory');
  }, 60_000);
});
