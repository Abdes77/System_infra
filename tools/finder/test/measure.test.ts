// The counting of tools/finder/measure.mjs on invented places (tools/finder/fixtures/sample.mjs).
// The figures of the rule rows are worked out by hand from the rows, not taken from a run.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRoot } from '../../checks/lib.mjs';
import { MAX_SAMPLE, ruleRows, sampleRows, writeSample } from '../fixtures/sample.mjs';
import {
  defaultOut,
  fewWebsites,
  LABEL,
  MEASURED_DIR,
  measure,
  OPEN_COUNTRIES,
  readDatasets,
  releaseFiles,
  tables,
} from '../measure.mjs';

const work = mkdtempSync(join(tmpdir(), 'finder-measure-test-'));
const rules = join(work, 'rules');
const whole = join(work, 'whole');
const halves = join(work, 'halves');
const part = (folder: string, n: number) => join(folder, `part-0000${n}.parquet`);

beforeAll(async () => {
  await writeSample(rules, ruleRows());
  await writeSample(whole, sampleRows());
  await writeSample(halves, sampleRows(), { files: 2 });
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('the rule rows', () => {
  const countries = ['SE', 'NO', 'FI'];
  let result: Awaited<ReturnType<typeof measure>>;
  beforeAll(async () => {
    result = await measure({ files: [part(rules, 0)], source: 'sample', countries });
  });

  it('are counted as worked out by hand', () => {
    const { places } = result;
    // 18 rows: 12 in Sweden, 3 in Norway, 1 in Germany, 2 without a country.
    expect(places.rows).toBe(18);
    expect(places.withoutCountry).toBe(2);
    expect(places.countries.SE).toMatchObject({
      places: 12,
      withWebsite: 10, // not: no-website, blank-website
      withPhone: 11, // not: blank-website
      confident: 9, // not: closed (0), confidence-0.5999, no-confidence; 0.6 itself counts
      notClosed: 10, // not: closed, closed-for-now; no-status counts as not closed
      withoutStatus: 1, // no-status
      datasetsTaken: 10, // not: dataset-left-out, dataset-unknown; two-datasets counts
      kept: 6, // full, no-website, blank-website, two-datasets, no-status, confidence-0.6
      keptWithWebsite: 4,
      keptWithPhone: 5,
      packedRows: 6,
    });
    // The country is that of the first address: norway-second-address is not Swedish.
    expect(places.countries.NO).toMatchObject({
      places: 3,
      withWebsite: 3,
      withPhone: 2,
      confident: 3,
      kept: 3,
      keptWithPhone: 2,
    });
    expect(places.countries.FI).toMatchObject({
      places: 0,
      kept: 0,
      packedRows: 0,
      packedBytes: 0,
    });
  });

  it('count a place once for each dataset it names', () => {
    const counts = result.places.datasets.map((d) => [
      d.dataset,
      d.places,
      d.placesEverywhere,
      d.originEverywhere,
    ]);
    expect(counts).toEqual([
      ['Overture', 15, 18, 0], // its confidence only, never the place itself
      ['meta', 14, 17, 17], // every row but dataset-unknown
      ['AllThePlaces', 1, 1, 1],
      ['Foursquare', 1, 1, 1],
      ['Never Heard Of', 1, 1, 1],
    ]);
    const foursquare = result.places.datasets.find((d) => d.dataset === 'Foursquare');
    expect(foursquare?.licences).toEqual(['Apache-2.0']);
  });

  it('give the taxonomy with its hierarchy, and what has none', () => {
    expect(result.taxonomy.values).toEqual([
      { value: 'cafe', hierarchy: ['food_and_drink', 'cafe'], places: 13 },
      { value: 'plumber', hierarchy: ['services', 'plumber'], places: 1 },
    ]);
    expect(result.taxonomy.withoutValue).toBe(1);
    expect(result.taxonomy.withoutValueWithBasicCategory).toBe(1);
  });

  it('are labelled a sample, and hold no row', () => {
    expect(result.places).toMatchObject({
      source: 'sample',
      release: null,
      filesRead: 1,
      files: 1,
    });
    expect(result.taxonomy.source).toBe('sample');
    expect(LABEL[result.places.source as 'sample']).toBe(
      'sample, not a measurement of the release',
    );
    expect(JSON.stringify(result)).not.toMatch(/\.example|Example Street|Place full/);
  });
});

describe('the whole sample', () => {
  it('has seeded rows, at most 2,000', () => {
    expect(sampleRows()).toHaveLength(MAX_SAMPLE);
    expect(sampleRows({ places: 50 })).toEqual(sampleRows({ places: 50 }));
    expect(sampleRows({ places: 50 })).not.toEqual(sampleRows({ places: 50, seed: 1 }));
    expect(() => sampleRows({ places: MAX_SAMPLE + 1 })).toThrow('2000');
  });

  it('gives the figures of a second count in JavaScript, in one file or two', async () => {
    const one = await measure({ files: [part(whole, 0)], source: 'sample' });
    const two = await measure({ files: [part(halves, 0), part(halves, 1)], source: 'sample' });
    expect(two.places.countries).toEqual(one.places.countries);
    expect(two.places.datasets).toEqual(one.places.datasets);
    expect(two.taxonomy.values).toEqual(one.taxonomy.values);

    const taken = new Set(
      readDatasets()
        .filter((d: { take: boolean }) => d.take)
        .map((d: { dataset: string }) => d.dataset),
    );
    for (const country of OPEN_COUNTRIES) {
      const rows = sampleRows().filter((r) => r.addresses?.[0]?.country === country);
      const kept = rows.filter(
        (r) =>
          (r.confidence ?? 0) >= 0.6 &&
          (r.operating_status ?? 'open') === 'open' &&
          r.sources.every((s: { dataset: string }) => taken.has(s.dataset)),
      );
      expect(rows.length).toBeGreaterThan(100);
      expect(one.places.countries[country]).toMatchObject({
        places: rows.length,
        kept: kept.length,
        packedRows: kept.length,
      });
    }
  });

  it('scales the packed size up from the places that were picked', async () => {
    const files = [part(whole, 0)];
    const all = (await measure({ files, source: 'sample', countries: ['SE'] })).places.countries.SE;
    const few = (await measure({ files, source: 'sample', countries: ['SE'], perCountry: 40 }))
      .places.countries.SE;
    expect(all.packedRows).toBe(all.kept);
    expect(few.packedRows).toBe(40);
    expect(few.kept).toBe(all.kept);
    expect(few.packedBytes / all.packedBytes).toBeGreaterThan(0.8);
    expect(few.packedBytes / all.packedBytes).toBeLessThan(1.6);
  });
});

describe('what cannot be read', () => {
  it('a broken file is named, and the figures are of the files that were read', async () => {
    const broken = join(work, 'broken.parquet');
    writeFileSync(broken, 'not a parquet file');
    const { places } = await measure({
      files: [part(halves, 0), broken],
      source: 'sample',
    });
    const alone = await measure({ files: [part(halves, 0)], source: 'sample' });
    expect(places).toMatchObject({ filesRead: 1, files: 2 });
    expect(places.filesMissing).toEqual([
      { file: 'broken.parquet', why: expect.stringMatching(/\S/) },
    ]);
    expect(places.countries).toEqual(alone.places.countries);
  });

  it('is an error when nothing was read, or a column is missing', async () => {
    await expect(
      measure({ files: [part(rules, 0)], source: 'sample', maxMinutes: -1 }),
    ).rejects.toThrow('no file could be read: the time was up');
    const folder = join(work, 'no-confidence');
    await writeSample(folder, ruleRows(), { without: ['confidence'] });
    await expect(measure({ files: [part(folder, 0)], source: 'sample' })).rejects.toThrow(
      'the release has no column confidence',
    );
  });

  it('a release without operating_status is counted, every place as not closed', async () => {
    const folder = join(work, 'no-status');
    await writeSample(folder, ruleRows(), { without: ['operating_status'] });
    const { places } = await measure({ files: [part(folder, 0)], source: 'sample' });
    expect(places.countries.SE).toMatchObject({ places: 12, notClosed: 12, kept: 7 });
  });
});

it('the files of a release come from the list of the bucket', async () => {
  const answer = (xml: string) => async () => new Response(xml);
  const key = 'release/2026-12-16.0/theme=places/type=place/part-0000';
  const files = await releaseFiles(
    '2026-12-16.0',
    answer(`<R><Contents><Key>${key}1.parquet</Key></Contents><Key>${key}0.parquet</Key></R>`),
  );
  expect(files.map((f) => f.slice(-19))).toEqual(
    ['part-00000.parquet', 'part-00001.parquet'].map((f) => `/${f}`),
  );
  expect(files[0]).toMatch(/^https:\/\/overturemaps-us-west-2\.s3\./);
  await expect(releaseFiles('2026-12-16.0', answer('<R></R>'))).rejects.toThrow('no places');
  await expect(
    releaseFiles('2026-12-16.0', async () => new Response('', { status: 403 })),
  ).rejects.toThrow('403');
});

it('a country is reported when fewer than a fifth of its places have a website', () => {
  const countries = {
    SE: { places: 10, withWebsite: 2 },
    FI: { places: 11, withWebsite: 2 },
  };
  expect(fewWebsites({ countries })).toEqual(['FI']);
});

it('only a full reading of a release replaces the committed figures', () => {
  const countries = Object.fromEntries(OPEN_COUNTRIES.map((c) => [c, {}]));
  const full = { source: 'release', filesMissing: [], countries };
  expect(defaultOut(full)).toBe(MEASURED_DIR);
  expect(defaultOut({ ...full, source: 'sample' })).toBeNull();
  expect(defaultOut({ ...full, filesMissing: [{ file: 'a.parquet', why: 'x' }] })).toBeNull();
  expect(defaultOut({ ...full, countries: { SE: {} } })).toBeNull();
  expect(defaultOut({ ...full, countries: { ...countries, DE: {} } })).toBeNull();
});

describe('the committed results', () => {
  const json = (file: string) => JSON.parse(readFileSync(join(repoRoot, file), 'utf8'));
  const places = json('tools/finder/measured/places.json');
  const taxonomy = json('tools/finder/measured/taxonomy.json');
  const page = readFileSync(join(repoRoot, 'docs/research/finder-places.md'), 'utf8');

  it('the page has its headings, says what it is, and shows the tables of the result files', () => {
    for (const heading of [
      'Source',
      'Per country',
      'Datasets',
      'Categories',
      'Schema as found',
      'Not measured',
    ]) {
      expect(page).toContain(`\n## ${heading}\n`);
    }
    expect(page).toContain(`\n- Kind: ${places.source}\n`);
    const shown = tables({ places });
    expect(page).toContain(shown.countries);
    expect(page).toContain(shown.datasets);
    expect(page).toContain(shown.schema);
    for (const country of fewWebsites(places)) {
      expect(page).toContain(`Fewer than a fifth have a website: ${country}`);
    }
  });

  it('both files are of the same reading, over all open countries', () => {
    expect(Object.keys(places.countries)).toEqual(OPEN_COUNTRIES);
    for (const name of ['release', 'source', 'filesRead', 'files', 'readAt']) {
      expect(taxonomy[name]).toEqual(places[name]);
    }
    const total = OPEN_COUNTRIES.reduce((sum, c) => sum + places.countries[c].places, 0);
    const valued = taxonomy.values.reduce((s: number, v: { places: number }) => s + v.places, 0);
    expect(valued + taxonomy.withoutValue).toBe(total);
  });

  it('every dataset that was found is on the list, with the licence its rows name', () => {
    const listed = new Map(readDatasets().map((d: { dataset: string }) => [d.dataset, d]));
    for (const found of places.datasets) {
      const entry = listed.get(found.dataset) as { licence: string; take: boolean } | undefined;
      expect(entry, found.dataset).toBeDefined();
      if (found.licences.length > 0) expect(found.licences).toEqual([entry?.licence]);
    }
    expect(listed.get('AllThePlaces')).toMatchObject({ take: false });
  });
});
