// The businesses staff took out (tools/finder/removals.mjs): none enters a release, by its id or by the
// record of any source, also when a run goes on with a longer list. And the licence of each source.
// The count of DuckDB's SQL is compared with that of `toPlace`. On a database and folder of its own,
// signed in as `erp_finder_import`.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import datasets from '../datasets.json';
import { runImport } from '../import.mjs';
import { inventedRows } from '../invented/rows.mjs';
import { toPlace } from '../place.mjs';
import { openRelease } from '../release.mjs';
import { NO_REMOVALS, readRemovals, removalsOf } from '../removals.mjs';
import { openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  filesIn,
  openInvented,
  processOn,
  RELEASE,
  ROWS,
  rowOf,
  type Sql,
} from './import-support.ts';
import { writeParquet } from './parquet.ts';

// biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
type Row = any;
type Listed = { place_id: string | null; source: string | null; record_id: string | null };

const dir = mkdtempSync(join(tmpdir(), 'finder-removals-test-'));
const byId = (place_id: string): Listed => ({ place_id, source: null, record_id: null });
const byRecord = (source: string, record_id: string): Listed => ({
  place_id: null,
  source,
  record_id,
});
const CDLA = 'CDLA-Permissive-2.0';

/** The invented rows with what a release says of each source. */
const rows: Row[] = [...inventedRows({ places: ROWS })].map((row: Row, n) => ({
  ...row,
  sources: row.sources?.map((source: Row, at: number) => ({
    ...source,
    license: datasets.find((d) => d.dataset === source.dataset)?.licence ?? 'its own',
    record_id: source.dataset === 'Overture' ? null : `${n}-${at}`,
  })),
}));
const RULES = { countries: COUNTRIES, datasets };
const kept = rows.filter((row) => 'place' in toPlace(row, RULES));
const [first, second, third] = kept as [Row, Row, Row];

let database: OwnDatabase;
let admin: Sql;
let importer: Sql;
beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
  importer = connect(database.importUrl);
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  await admin.unsafe('delete from platform.finder_catalogues');
  await admin.unsafe('delete from platform.finder_removals');
  rmSync(join(dir, 'p'), { recursive: true, force: true });
});
afterAll(async () => {
  await importer?.end({ timeout: 0 });
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

const list = (...listed: Listed[]) =>
  Promise.all(
    listed.map(({ place_id, source, record_id }) =>
      admin.unsafe(
        `select platform_api.finder_removal_add($1::uuid, $2::text, $3::text, $4::text, 'asked', $5::uuid)`,
        [newId(), place_id, source, record_id, newId()],
      ),
    ),
  );
const run = (options: Partial<Parameters<typeof runImport>[0]> = {}) =>
  runImport({
    release: RELEASE,
    openCountries: COUNTRIES,
    store: openFinderStore({ FILES_DIR: dir }),
    sql: importer,
    workDir: join(dir, 'work'),
    open: openInvented(rows),
    ...options,
  });
/** The text of every file of the release, unpacked. */
const written = () =>
  Object.keys(filesIn(dir, RELEASE))
    .map((key) => gunzipSync(readFileSync(join(dir, key))).toString('utf8'))
    .join('\n');

describe('a business that was taken out', () => {
  it('is left out by its id, and by the record of its first and of any later source', () => {
    const [, later] = [0, 2].map((at) => kept.find((row) => row.sources.length > 2)?.sources[at]);
    const row = kept.find((one) => one.sources.length > 2);
    const cases: [Listed, Row][] = [
      [byId(first.id), first],
      [byRecord(first.sources[0].dataset, first.sources[0].record_id), first],
      [byRecord(later.dataset, later.record_id), row],
      // The page of the publisher writes "Meta", the rows "meta".
      [byRecord(first.sources[0].dataset.toUpperCase(), first.sources[0].record_id), first],
    ];
    for (const [listed, gone] of cases) {
      const removed = removalsOf([listed]);
      const out = kept.filter((one) => 'dropped' in toPlace(one, { ...RULES, removed }));
      expect(out).toEqual([gone]);
      expect(toPlace(gone, { ...RULES, removed })).toEqual({ dropped: 'removed' });
      // Under another id, as a later release may have it, the record still tells.
      if (listed.place_id === null)
        expect(toPlace({ ...gone, id: 'new' }, { ...RULES, removed })).toEqual({
          dropped: 'removed',
        });
    }
    // The id as the catalogue has it: without the characters `toPlace` takes out.
    const marked = { ...first, id: `\u0000${first.id} ` };
    expect(toPlace(marked, { ...RULES, removed: removalsOf([byId(first.id)]) })).toEqual({
      dropped: 'removed',
    });
    // The same record number of another dataset is another business.
    const other = removalsOf([byRecord('Krick', first.sources[0].record_id)]);
    if (first.sources[0].dataset !== 'Krick')
      expect(toPlace(first, { ...RULES, removed: other })).toHaveProperty('place');
  });

  it('is known by a digest that tells the lists apart, not their order', () => {
    const [a, b] = [byId('a'), byRecord('meta', 'b')];
    expect(removalsOf([a, b]).digest).toBe(removalsOf([b, a]).digest);
    const digests = [[], [a], [b], [a, b], [byId('b')], [byRecord('b', 'meta')]].map(
      (listed) => removalsOf(listed).digest,
    );
    expect(new Set(digests).size).toBe(digests.length);
    expect(digests[0]).toBe(NO_REMOVALS.digest);
  });

  it('is in no file of a release, and is counted with a reason of its own', async () => {
    const record = second.sources[0];
    await list(byId(first.id), byRecord(record.dataset, record.record_id));
    const { state, report } = await run();
    expect(state).toBe('ready');
    const reads = Object.values(report.countries).map(({ read }) => read);
    expect(reads.reduce((sum, read) => sum + read.dropped.removed, 0)).toBe(2);
    for (const read of reads)
      expect(read.kept + Object.values(read.dropped).reduce((a, b) => a + b)).toBe(read.rows);
    expect((await rowOf(admin, RELEASE))?.places).toBe(ROWS - 2);
    const text = written();
    for (const gone of [first, second]) expect(text).not.toContain(gone.id);
    expect(text).toContain(third.id);
  });

  it('that was listed after a crash is gone when the run goes on, and only its files change', async () => {
    const process = processOn(dir, connect(database.importUrl));
    await expect(
      run({
        store: process.store,
        sql: importer,
        onPoint: async (point: string) => {
          if (point === 'ready-before') throw new Error('killed');
        },
      }),
    ).rejects.toThrow('killed');
    await process.kill();
    expect(written()).toContain(first.id);
    const before = filesIn(dir, RELEASE);

    await list(byId(first.id));
    const { state, report } = await run();
    expect(state).toBe('ready');
    const after = filesIn(dir, RELEASE);
    const changed = Object.keys(after).filter((key) => after[key] !== before[key]);
    expect(changed.length).toBeGreaterThan(0);
    const country = first.addresses[0].country;
    for (const key of changed) expect(key).toContain(`/${country}/`);
    expect(Object.values(report.countries).reduce((n, { uploaded }) => n + uploaded, 0)).toBe(
      changed.length,
    );
    expect(report.countries[country]?.skipped).toBeGreaterThan(0);
    expect(written()).not.toContain(first.id);
    // The same release with the same list: the same bytes, nothing is sent.
    const again = await run();
    expect(Object.values(again.report.countries).every(({ uploaded }) => uploaded === 0)).toBe(
      true,
    );
  });

  it('is not left in a country that an earlier run made: that one does not count any more', async () => {
    const country = first.addresses[0].country;
    const others = COUNTRIES.filter((one) => one !== country);
    await run({ countries: [country] });
    await list(byId(first.id));
    const rest = await run({ countries: others });
    expect(rest).toMatchObject({ state: 'importing', report: { missing: [country] } });
    await expect(activate(admin, RELEASE, null)).rejects.toThrow('CATALOGUE_NOT_READY');
    expect((await run({ countries: [country] })).state).toBe('ready');
    expect(written()).not.toContain(first.id);
  });

  it('is read by the role of the import, which may see neither who nor why', async () => {
    await list(byId('a'), byRecord('meta', 'b'));
    const read = await readRemovals((text) => importer.unsafe(text));
    expect(read.digest).toBe(removalsOf([byId('a'), byRecord('meta', 'b')]).digest);
    await expect(importer.unsafe('select reason from platform.finder_removals')).rejects.toThrow(
      'permission denied',
    );
  });
});

describe('what DuckDB counts and what toPlace counts', () => {
  it('is the same for every reason, one alone and several at once, and packs without the removed', async () => {
    const spoils: Record<string, (row: Row) => void> = {
      closed: (row) => {
        row.operating_status = 'permanently_closed';
      },
      unsure: (row) => {
        row.confidence = 0.2;
      },
      dataset: (row) => {
        row.sources.push({ dataset: 'AllThePlaces', license: 'CC0-1.0', record_id: 'x' });
      },
      unknown: (row) => {
        row.sources.push({ dataset: 'Unheard Of', license: CDLA, record_id: 'x' });
      },
      licence: (row) => {
        row.sources[0].license = 'ODbL-1.0';
      },
      name: (row) => {
        row.names = null;
      },
    };
    const names = Object.keys(spoils);
    const made: Row[] = [];
    const listed: Listed[] = [];
    // Every set of faults, on a row that is listed by its id, by a record, and on one that is not.
    for (let set = 0; set < 2 ** names.length; set += 1)
      for (const how of ['id', 'record', 'not']) {
        const row = structuredClone(first);
        row.id = `${set}-${how}`;
        row.sources[0].record_id = `r-${row.id}`;
        for (const [bit, name] of names.entries()) if (set & (1 << bit)) spoils[name]?.(row);
        if (how === 'id') listed.push(byId(row.id));
        if (how === 'record') listed.push(byRecord(row.sources[0].dataset, `r-${row.id}`));
        made.push(row);
      }
    const country = first.addresses[0].country;
    const removed = removalsOf(listed);
    const expected: Record<string, number> = {};
    for (const row of made) {
      const ruled = toPlace(row, { ...RULES, removed });
      const reason = 'dropped' in ruled ? ruled.dropped : 'kept';
      expected[reason] = (expected[reason] ?? 0) + 1;
    }
    expect(Object.keys(expected).sort()).toEqual(
      ['closed', 'confidence', 'dataset', 'kept', 'licence', 'name', 'removed'].sort(),
    );
    const opened = await openRelease({
      release: RELEASE,
      source: await writeParquet(join(dir, 'every'), made, { files: 2 }),
      countries: [country],
      workDir: join(dir, 'work'),
      removed,
    });
    try {
      const { rows: all, kept: whole, dropped } = await opened.report(country);
      const counted = Object.entries({ ...dropped, kept: whole }).filter(([, n]) => n > 0);
      expect(Object.fromEntries(counted)).toEqual(expected);
      expect(all).toBe(made.length);
      let text = '';
      for await (const { bytes } of opened.files(country)) text += gunzipSync(bytes).toString();
      for (const { place_id: id } of listed) if (id) expect(text).not.toContain(`"${id}"`);
      expect(text).toContain('"0-not"');
    } finally {
      opened.close();
    }
  });
});

describe('the licence of a source', () => {
  const ruled = (sources: Row) => toPlace({ ...first, sources }, RULES);
  it('must be the one the dataset is on the list with, when the row gives one', () => {
    for (const { dataset, licence, take } of datasets) {
      if (!take) continue;
      expect(ruled([{ dataset, license: licence }])).toHaveProperty('place');
      expect(ruled([{ dataset, license: null }])).toHaveProperty('place');
      expect(ruled([{ dataset }])).toHaveProperty('place');
      for (const license of ['ODbL-1.0', '', `${licence} `])
        expect(ruled([{ dataset, license }])).toEqual({
          dropped: 'licence',
          dataset,
          licence: license,
        });
    }
  });

  it('is asked of every source, also of the one that only gave a field', () => {
    const own = { dataset: 'meta', license: CDLA };
    expect(ruled([own, { dataset: 'Foursquare', license: CDLA }])).toEqual({
      dropped: 'licence',
      dataset: 'Foursquare',
      licence: CDLA,
    });
    expect(ruled([own, { dataset: 'Overture', license: CDLA }])).toHaveProperty('place');
  });

  it('is told by the report, and a release that lacks the field is refused', async () => {
    const open = async (made: Row[], sources?: string) =>
      openRelease({
        release: RELEASE,
        source: await writeParquet(join(dir, `licences-${sources?.length ?? 0}`), made, {
          sources,
        }),
        countries: [first.addresses[0].country],
        workDir: join(dir, 'work'),
      });
    const other = { ...first, id: 'x', sources: [{ dataset: 'meta', license: 'ODbL-1.0' }] };
    const opened = await open([first, other]);
    try {
      expect(await opened.report()).toMatchObject({
        kept: 1,
        dropped: { licence: 1 },
        otherLicences: { 'meta: ODbL-1.0': 1 },
      });
    } finally {
      opened.close();
    }
    for (const lacking of ['license', 'record_id']) {
      const fields = ['property', 'dataset', 'license', 'record_id'].filter((f) => f !== lacking);
      const type = `STRUCT(${fields.map((name) => `${name} VARCHAR`).join(', ')})[]`;
      await expect(open([first], type)).rejects.toThrow(`has no column sources.${lacking}`);
    }
  });
});
