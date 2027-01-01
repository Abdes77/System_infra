// Invented places in the shape of an Overture release, for the tests of measure.mjs and as a
// stand-in when the release cannot be read. Figures of it say nothing about the open data.
//
//   node tools/finder/fixtures/sample.mjs <new folder> [places, at most 2000]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { isMain } from '../../kpi/lib.mjs';

export const MAX_SAMPLE = 2000;

const place = (id, fields = {}) => ({
  id,
  names: { primary: `Place ${id}` },
  addresses: [
    {
      freeform: '1 Example Street',
      locality: 'Town',
      postcode: '100 01',
      region: null,
      country: 'SE',
    },
  ],
  websites: [`https://${id}.example/`],
  phones: ['+46700000000'],
  emails: [`info@${id}.example`],
  taxonomy: { primary: 'cafe', hierarchy: ['food_and_drink', 'cafe'], alternates: null },
  basic_category: 'cafe',
  sources: sources('meta'),
  confidence: 0.9,
  operating_status: 'open',
  bbox: { xmin: 18.05, ymin: 59.33, xmax: 18.05, ymax: 59.33 },
  ...fields,
});

// Every row of a release also names "Overture", for the confidence it calculated.
function sources(...datasets) {
  return [
    ...datasets.map((dataset) => ({
      property: '',
      dataset,
      license: dataset === 'Foursquare' ? 'Apache-2.0' : 'CDLA-Permissive-2.0',
    })),
    { property: '/properties/confidence', dataset: 'Overture', license: 'CDLA-Permissive-2.0' },
  ];
}

const inCountry = (country) => [{ locality: 'Town', country }];

/** One row per rule; the figures of tools/finder/test/measure.test.ts are worked out from these. */
export function ruleRows() {
  return [
    place('full'),
    place('no-website', { websites: null }),
    place('blank-website', { websites: [' '], phones: [] }),
    place('two-datasets', { sources: sources('meta', 'Foursquare') }),
    place('dataset-left-out', { sources: sources('meta', 'AllThePlaces') }),
    place('dataset-unknown', { sources: sources('Never Heard Of') }),
    place('closed', { operating_status: 'permanently_closed', confidence: 0 }),
    place('closed-for-now', { operating_status: 'temporarily_closed' }),
    place('no-status', { operating_status: null }),
    place('confidence-0.6', { confidence: 0.6 }),
    place('confidence-0.5999', { confidence: 0.5999 }),
    place('no-confidence', { confidence: null }),
    place('no-country', { addresses: inCountry(null) }),
    place('no-address', { addresses: null }),
    place('other-country', { addresses: inCountry('DE') }),
    place('norway', {
      addresses: inCountry('NO'),
      phones: null,
      taxonomy: { primary: 'plumber', hierarchy: ['services', 'plumber'], alternates: ['cafe'] },
    }),
    place('norway-no-taxonomy', { addresses: inCountry('NO'), taxonomy: null }),
    place('norway-second-address', { addresses: [...inCountry('NO'), ...inCountry('SE')] }),
  ];
}

// mulberry32, as in the seeded tests of packages/ads-signals.
function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The rule rows, then seeded rows up to `places`; the same seed gives the same rows. */
export function sampleRows({ seed = 3900, places = MAX_SAMPLE } = {}) {
  const rows = ruleRows();
  if (places > MAX_SAMPLE || places < rows.length) {
    throw new Error(`a sample has ${rows.length} to ${MAX_SAMPLE} places, not ${places}`);
  }
  const random = generator(seed);
  const one = (values) => values[Math.floor(random() * values.length)];
  while (rows.length < places) {
    const id = `sample-${String(rows.length).padStart(4, '0')}`;
    const value = one(['cafe', 'plumber', 'dentist', 'bakery', 'hotel']);
    rows.push(
      place(id, {
        addresses: inCountry(one(['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA', 'DE'])),
        websites: random() < 0.6 ? [`https://${id}.example/`] : null,
        phones: random() < 0.7 ? ['+15550100'] : null,
        taxonomy: { primary: value, hierarchy: ['sample', value], alternates: null },
        basic_category: value,
        sources: sources(one(['meta', 'Microsoft', 'Foursquare', 'BrightQuery', 'AllThePlaces'])),
        confidence: Math.round(random() * 1000) / 1000,
        operating_status: random() < 0.05 ? 'permanently_closed' : one(['open', null]),
        bbox: { xmin: random() * 20, ymin: 45 + random() * 20, xmax: 0, ymax: 0 },
      }),
    );
  }
  return rows;
}

const COLUMNS = {
  id: 'VARCHAR',
  names: 'STRUCT("primary" VARCHAR)',
  addresses:
    'STRUCT(freeform VARCHAR, locality VARCHAR, postcode VARCHAR, region VARCHAR, country VARCHAR)[]',
  websites: 'VARCHAR[]',
  phones: 'VARCHAR[]',
  emails: 'VARCHAR[]',
  taxonomy: 'STRUCT("primary" VARCHAR, hierarchy VARCHAR[], alternates VARCHAR[])',
  basic_category: 'VARCHAR',
  sources: 'STRUCT(property VARCHAR, dataset VARCHAR, license VARCHAR)[]',
  confidence: 'DOUBLE',
  operating_status: 'VARCHAR',
  bbox: 'STRUCT(xmin DOUBLE, ymin DOUBLE, xmax DOUBLE, ymax DOUBLE)',
};

/** Writes the rows as `files` Parquet files into the folder; `without` leaves a column out. */
export async function writeSample(folder, rows, { files = 1, without = [] } = {}) {
  mkdirSync(folder, { recursive: true });
  const quoted = (path) => `'${path.replaceAll("'", "''")}'`;
  const types = Object.entries(COLUMNS).map(([name, type]) => `${name}: '${type}'`);
  const kept = Object.keys(COLUMNS).filter((name) => !without.includes(name));
  const db = await DuckDBInstance.create(':memory:');
  const connection = await db.connect();
  try {
    const size = Math.ceil(rows.length / files);
    for (let part = 0; part < files; part++) {
      const json = join(folder, `part-${part}.ndjson`);
      const lines = rows.slice(part * size, (part + 1) * size).map((row) => JSON.stringify(row));
      writeFileSync(json, `${lines.join('\n')}\n`);
      await connection.run(`copy (select ${kept.join(', ')} from read_json(${quoted(json)},
        format = 'newline_delimited', columns = {${types.join(', ')}}))
        to ${quoted(join(folder, `part-0000${part}.parquet`))} (format parquet, compression zstd)`);
      rmSync(json);
    }
  } finally {
    connection.closeSync();
    db.closeSync();
  }
}

if (isMain(import.meta.url)) {
  const [folder, places = String(MAX_SAMPLE)] = process.argv.slice(2);
  if (!folder) {
    console.error(
      'usage: node tools/finder/fixtures/sample.mjs <new folder> [places, at most 2000]',
    );
    process.exitCode = 2;
  } else {
    const rows = sampleRows({ places: Number(places) });
    await writeSample(resolve(folder), rows, { files: 2 });
    console.log(`${rows.length} invented places in ${resolve(folder)}`);
  }
}
