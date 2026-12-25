// Counts what a release of Overture Maps, theme "places", holds for the finder's catalogue: per
// open country the places, the shares with a website, a telephone number and a confidence of 0.6
// and more, what the import would keep, and the size of the packed files. Aggregates only: no row
// of the release is written anywhere. Raw rows live in DuckDB's memory and, when that is full, in
// a temporary folder that is removed at the end.
//
//   node tools/finder/measure.mjs --release <yyyy-mm-dd.n> [--countries SE,FI,...] [--out <folder>] [--max-minutes 90]
//   node tools/finder/measure.mjs --source <folder of parquet files> [--countries ...] [--out <folder>]
//
// `--release` reads the public bucket over https, anonymously, one file after another. A run that
// read every file, over exactly the open countries, writes tools/finder/measured/{places,taxonomy}.json;
// a run over other countries, over a folder, or with a file missing only prints unless --out names a
// folder. Figures from a folder are always labelled "sample, not a measurement of the release".
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { DuckDBInstance } from '@duckdb/node-api';
import { isMain } from '../kpi/lib.mjs';
import { loadHttpfs, NO_EXTENSIONS } from './httpfs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const OPEN_COUNTRIES = ['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA'];
export const MEASURED_DIR = join(here, 'measured');
export const BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
export const MIN_CONFIDENCE = 0.6;
/** The packed size is estimated from lots of this many places, as many as a square holds at most. */
export const LOT = 5000;
/** At most this many places are packed for the estimate, over all countries together. */
export const PACKED_ROWS = 200_000;
export const LABEL = {
  release: 'release',
  sample: 'sample, not a measurement of the release',
};

const TRIES = 3;
const USAGE = `usage: node tools/finder/measure.mjs (--release <yyyy-mm-dd.n> | --source <folder of parquet files>)
  [--countries SE,FI,...] [--out <folder>] [--max-minutes <n>]`;

// `operating_status` is optional, as in the import: a place without one counts as not closed.
const REQUIRED = [
  'id',
  'names',
  'addresses',
  'websites',
  'phones',
  'taxonomy',
  'basic_category',
  'sources',
  'confidence',
  'bbox',
];

export const readDatasets = () => JSON.parse(readFileSync(join(here, 'datasets.json'), 'utf8'));

/** A text as SQL. */
export const text = (value) => `'${String(value).replaceAll("'", "''")}'`;
const list = (values) => `[${values.map(text).join(', ')}]::VARCHAR[]`;

/** The Parquet files of a release, from the bucket's own list. */
export async function releaseFiles(release, get = fetch) {
  const prefix = `release/${release}/theme=places/type=place/`;
  const answer = await get(`${BUCKET}/?list-type=2&max-keys=1000&prefix=${prefix}`);
  if (!answer.ok) throw new Error(`the list of ${release} answered ${answer.status}`);
  const xml = await answer.text();
  if (/<IsTruncated>true</.test(xml))
    throw new Error(`the list of ${release} has over 1,000 files`);
  const files = [...xml.matchAll(/<Key>([^<]+\.parquet)<\/Key>/g)].map((m) => `${BUCKET}/${m[1]}`);
  if (files.length === 0) throw new Error(`the bucket has no places for release ${release}`);
  return files.sort();
}

/** The Parquet files of a folder, by name. */
export function folderFiles(folder) {
  const files = readdirSync(folder)
    .filter((n) => n.endsWith('.parquet'))
    .sort()
    .map((n) => join(folder, n));
  if (files.length === 0) throw new Error(`no parquet file in ${folder}`);
  return files;
}

/**
 * One row per place of the file: the flags that are counted, and the fields of a kept place. The
 * position is taken from `bbox`, which is rounded: good enough for a size, not for a place.
 */
function flagsSql(file, { countries, taken, hasStatus }) {
  const filled = (column) =>
    `coalesce(len(list_filter(${column}, lambda x: trim(x) <> '')), 0) > 0`;
  const status = hasStatus ? 'operating_status' : 'NULL::VARCHAR';
  return `
    create or replace temp table flags as
    with rows as (
      select id, names, websites, phones, taxonomy, confidence, bbox,
        addresses[1] as address,
        addresses[1].country as country,
        coalesce(addresses[1].country in (${countries.map(text).join(', ')}), false) as wanted,
        ${filled('websites')} as has_site,
        ${filled('phones')} as has_phone,
        coalesce(confidence >= ${MIN_CONFIDENCE}::DOUBLE, false) as confident,
        coalesce(${status}, 'open') = 'open' as not_closed,
        ${status} is null as no_status,
        coalesce(list_transform(sources, lambda s: coalesce(s.dataset, '(none)')), []) as datasets,
        coalesce(list_transform(list_filter(sources, lambda s: coalesce(s.property, '') = ''),
          lambda s: coalesce(s.dataset, '(none)')), []) as origins,
        coalesce(list_transform(sources, lambda s: {
          dataset: coalesce(s.dataset, '(none)'), licence: s.license }), []) as licences,
        coalesce(basic_category, '') <> '' as has_basic
      from read_parquet(${text(file)})
    ), ruled as (
      select *, list_has_all(${list(taken)}, datasets) as datasets_taken from rows
    )
    select country, wanted, has_site, has_phone, confident, not_closed, no_status, datasets_taken,
      list_distinct(datasets) as datasets, list_distinct(origins) as origins,
      list_distinct(licences) as licences, has_basic,
      case when wanted then taxonomy."primary" end as value,
      case when wanted then taxonomy.hierarchy end as hierarchy,
      confident and not_closed and datasets_taken as kept,
      case when wanted and confident and not_closed and datasets_taken then {
        id: id,
        name: left(trim(names."primary"), 200),
        category: taxonomy."primary",
        otherCategories: coalesce(taxonomy.alternates, []),
        country: country,
        region: regexp_replace(address.region, '^[A-Z]{2}-', ''),
        city: address.locality,
        postalCode: address.postcode,
        street: address.freeform,
        lat: round(bbox.ymin, 6),
        lng: round(bbox.xmin, 6),
        site: regexp_replace(
          list_filter(websites, lambda w: regexp_matches(w, '^https?://', 'i'))[1], '[?#].*$', ''),
        phone: regexp_replace(phones[1], '[^0-9+]', '', 'g'),
        confidence: floor(confidence * 1000)::INTEGER,
        source: 'overture'
      } end as place
    from ruled`;
}

const COUNTS = {
  places: 'true',
  withWebsite: 'has_site',
  withPhone: 'has_phone',
  confident: 'confident',
  notClosed: 'not_closed',
  withoutStatus: 'no_status',
  datasetsTaken: 'datasets_taken',
  kept: 'kept',
  keptWithWebsite: 'kept and has_site',
  keptWithPhone: 'kept and has_phone',
};

const noCounts = () => Object.fromEntries(Object.keys(COUNTS).map((name) => [name, 0]));

/** Adds the figures of one file; nothing is added before every query of the file has answered. */
async function readFile(run, file, totals, options) {
  await run(flagsSql(file, options));
  const [all] = await run(`select count(*) as rows, count(*) filter (country is null) as nowhere
    from flags`);
  const countries = await run(
    `select country, ${Object.entries(COUNTS)
      .map(([name, when]) => `count(*) filter (${when}) as "${name}"`)
      .join(', ')} from flags where wanted group by country`,
  );
  // A place names a dataset once per property it gave; it is counted once per dataset.
  const datasets = await run(`select dataset, count(*) as everywhere,
      count(*) filter (wanted) as places
    from (select wanted, unnest(datasets) as dataset from flags) group by dataset`);
  // The dataset a place itself comes from is the source without a property.
  const origins = await run(`select dataset, count(*) as everywhere
    from (select unnest(origins) as dataset from flags) group by dataset`);
  const licences = await run(`select distinct l.dataset as dataset, l.licence as licence
    from (select unnest(licences) as l from flags) where l.licence is not null`);
  const values = await run(`select value, hierarchy, count(*) as places
    from flags where wanted and value is not null group by all`);
  const [without] = await run(`select count(*) as places,
      count(*) filter (has_basic) as basic from flags where wanted and value is null`);
  // The same places are picked in every run: those whose id has the smallest MD5.
  // One statement, so that a file that is tried again is never picked from twice.
  await run(`create or replace temp table picks as
    select * from (
      select * from picks
      union all
      select country, md5(place.id) as rank, place from flags where place is not null
    )
    qualify row_number() over (partition by country order by rank, place.id) <= ${options.perCountry}`);

  totals.rows += Number(all.rows);
  totals.withoutCountry += Number(all.nowhere);
  for (const row of countries) {
    for (const name of Object.keys(COUNTS))
      totals.countries[row.country][name] += Number(row[name]);
  }
  const entry = (name) => {
    totals.datasets[name] ??= { places: 0, everywhere: 0, origin: 0, licences: new Set() };
    return totals.datasets[name];
  };
  for (const row of datasets) {
    entry(row.dataset).places += Number(row.places);
    entry(row.dataset).everywhere += Number(row.everywhere);
  }
  for (const row of origins) entry(row.dataset).origin += Number(row.everywhere);
  for (const row of licences) entry(row.dataset).licences.add(row.licence);
  for (const row of values) {
    const key = JSON.stringify([row.value, row.hierarchy ?? []]);
    totals.values.set(key, (totals.values.get(key) ?? 0) + Number(row.places));
  }
  totals.withoutValue += Number(without.places);
  totals.withoutValueWithBasic += Number(without.basic);
}

/** Bytes of the picked places packed in lots, scaled up to every place the import would keep. */
async function packedSize(run, country, kept) {
  // Neighbours lie together, as in a square, and by id within a lot, as in a file.
  const rows = await run(`select to_json(place)::VARCHAR as body, place.id as id from picks
    where country = ${text(country)}
    order by place.region, place.city, place.postalCode, place.id`);
  let bytes = 0;
  for (let at = 0; at < rows.length; at += LOT) {
    const lot = rows.slice(at, at + LOT).sort((a, b) => (a.id < b.id ? -1 : 1));
    bytes += gzipSync(`[${lot.map((r) => r.body).join(',')}]`, { level: 9 }).length;
  }
  return {
    packedRows: rows.length,
    packedBytes: rows.length === 0 ? 0 : Math.round((bytes / rows.length) * kept),
  };
}

function taxonomyList(values) {
  const byValue = new Map();
  for (const [key, places] of values) {
    const [value, hierarchy] = JSON.parse(key);
    byValue.set(value, [...(byValue.get(value) ?? []), { hierarchy, places }]);
  }
  return [...byValue]
    .map(([value, found]) => {
      found.sort(
        (a, b) => b.places - a.places || (String(a.hierarchy) < String(b.hierarchy) ? -1 : 1),
      );
      const places = found.reduce((sum, f) => sum + f.places, 0);
      // A value under several hierarchies keeps the most frequent one and says how many there are.
      return {
        value,
        hierarchy: found[0].hierarchy,
        places,
        ...(found.length > 1 ? { hierarchies: found.length } : {}),
      };
    })
    .sort((a, b) => b.places - a.places || (a.value < b.value ? -1 : 1));
}

/**
 * Reads the files one after another. A file that fails three times, or whose turn comes after
 * `maxMinutes`, is named in `filesMissing`, and the figures are of the files that were read.
 */
export async function measure({
  files,
  release = null,
  source,
  countries = OPEN_COUNTRIES,
  datasets = readDatasets(),
  maxMinutes = 90,
  perCountry = Math.max(1, Math.floor(PACKED_ROWS / countries.length / LOT)) * LOT,
  now = () => new Date(),
  log = () => {},
}) {
  if (!(source in LABEL)) throw new Error(`source is "release" or "sample", not "${source}"`);
  const work = mkdtempSync(join(tmpdir(), 'finder-measure-'));
  const db = await DuckDBInstance.create(':memory:', {
    memory_limit: '8GB',
    temp_directory: work,
    preserve_insertion_order: 'false',
    ...NO_EXTENSIONS,
  });
  const connection = await db.connect();
  const run = async (sql) => (await connection.runAndReadAll(sql)).getRowObjectsJson();
  try {
    if (files.some((f) => f.startsWith('https://')))
      await loadHttpfs(run, join(work, 'extensions'));
    const schema = (await run(`describe select * from read_parquet(${text(files[0])})`)).map(
      (r) => ({ column: r.column_name, type: r.column_type }),
    );
    const missing = REQUIRED.filter((name) => !schema.some((c) => c.column === name));
    if (missing.length > 0) throw new Error(`the release has no column ${missing.join(', ')}`);
    const options = {
      countries,
      taken: datasets.filter((d) => d.take).map((d) => d.dataset),
      hasStatus: schema.some((c) => c.column === 'operating_status'),
      perCountry,
    };
    const totals = {
      rows: 0,
      withoutCountry: 0,
      countries: Object.fromEntries(countries.map((c) => [c, noCounts()])),
      datasets: {},
      values: new Map(),
      withoutValue: 0,
      withoutValueWithBasic: 0,
    };
    // An empty table of the right type, so that a file that fails leaves nothing behind.
    await run(`${flagsSql(files[0], options)} limit 0`);
    await run('create temp table picks as select country, md5(place.id) as rank, place from flags');

    const started = Date.now();
    const filesMissing = [];
    for (const file of files) {
      const name = file.split('/').at(-1);
      const from = Date.now();
      let failure = 'the time was up';
      for (let attempt = 1; failure && attempt <= TRIES; attempt++) {
        if (Date.now() - started > maxMinutes * 60_000) break;
        try {
          await readFile(run, file, totals, options);
          failure = null;
        } catch (e) {
          failure = String(e?.message ?? e).split('\n')[0];
          log(`${name}: attempt ${attempt} failed: ${failure}`);
        }
      }
      if (failure) filesMissing.push({ file: name, why: failure });
      else log(`${name}: read in ${Math.round((Date.now() - from) / 1000)} s, ${totals.rows} rows`);
    }
    if (filesMissing.length === files.length) {
      throw new Error(`no file could be read: ${filesMissing[0].why}`);
    }

    for (const country of countries) {
      const counts = totals.countries[country];
      Object.assign(counts, await packedSize(run, country, counts.kept));
    }
    const head = {
      release,
      source,
      filesRead: files.length - filesMissing.length,
      files: files.length,
      filesMissing,
      readAt: now().toISOString().slice(0, 10),
    };
    return {
      places: {
        ...head,
        rows: totals.rows,
        withoutCountry: totals.withoutCountry,
        countries: totals.countries,
        datasets: Object.entries(totals.datasets)
          .map(([dataset, d]) => ({
            dataset,
            licences: [...d.licences].sort(),
            places: d.places,
            placesEverywhere: d.everywhere,
            originEverywhere: d.origin,
          }))
          .sort((a, b) => b.places - a.places || (a.dataset < b.dataset ? -1 : 1)),
        schema,
      },
      taxonomy: {
        ...head,
        withoutValue: totals.withoutValue,
        withoutValueWithBasicCategory: totals.withoutValueWithBasic,
        values: taxonomyList(totals.values),
      },
    };
  } finally {
    connection.closeSync();
    db.closeSync();
    rmSync(work, { recursive: true, force: true });
  }
}

/** The countries with a website for fewer than a fifth of their places (spec Q39.201). */
export const fewWebsites = (places) =>
  Object.entries(places.countries)
    .filter(([, c]) => c.withWebsite * 5 < c.places)
    .map(([country]) => country);

/** Where the result files go without --out: only a full reading replaces the committed figures. */
export function defaultOut({ source, filesMissing, countries }) {
  const counted = Object.keys(countries).sort().join();
  const full =
    source === 'release' &&
    filesMissing.length === 0 &&
    counted === [...OPEN_COUNTRIES].sort().join();
  return full ? MEASURED_DIR : null;
}

const number = (n) => n.toLocaleString('en-US');
const share = (part, whole) => (whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`);
const megabytes = (bytes) => (bytes / 1e6).toFixed(1);
// Columns of figures are aligned to the end, the others to the start.
const table = (head, rows) =>
  [head, head.map((_, i) => (/^[\d.,%-]+$/.test(rows[0]?.[i]) ? '---:' : '---')), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');

/** The tables of docs/research/finder-places.md, made from the result files and never by hand. */
export function tables({ places }) {
  const row = (name, c) => [
    name,
    number(c.places),
    share(c.withWebsite, c.places),
    share(c.withPhone, c.places),
    share(c.confident, c.places),
    share(c.notClosed, c.places),
    share(c.withoutStatus, c.places),
    share(c.datasetsTaken, c.places),
    number(c.kept),
    share(c.keptWithWebsite, c.kept),
    share(c.keptWithPhone, c.kept),
    megabytes(c.packedBytes),
  ];
  const counted = Object.entries(places.countries);
  const sum = { ...noCounts(), packedBytes: 0 };
  for (const [, c] of counted) for (const name of Object.keys(sum)) sum[name] += c[name];
  return {
    countries: table(
      [
        'Country',
        'Places',
        'With a website',
        'With a telephone',
        'Confidence >= 0.6',
        'Not closed',
        'Status unknown',
        'Datasets taken',
        'Kept by all three rules',
        'Kept: website',
        'Kept: telephone',
        'Packed, MB',
      ],
      [...counted.map(([name, c]) => row(name, c)), row('All', sum)],
    ),
    datasets: table(
      [
        'Dataset',
        'Places in these countries',
        'Places in all countries',
        'Of these the place itself, all countries',
        'Licence in the rows',
      ],
      places.datasets.map((d) => [
        d.dataset,
        number(d.places),
        number(d.placesEverywhere),
        number(d.originEverywhere),
        d.licences.join(', ') || 'none',
      ]),
    ),
    schema: table(
      ['Column', 'Type'],
      places.schema.map((c) => [`\`${c.column}\``, `\`${c.type.replaceAll('|', '\\|')}\``]),
    ),
  };
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      release: { type: 'string' },
      source: { type: 'string' },
      countries: { type: 'string' },
      out: { type: 'string' },
      'max-minutes': { type: 'string', default: '90' },
    },
  });
  const countries = values.countries?.split(',') ?? OPEN_COUNTRIES;
  const maxMinutes = Number(values['max-minutes']);
  if (
    (values.release === undefined) === (values.source === undefined) ||
    (values.release !== undefined && !/^20\d\d-\d\d-\d\d\.\d{1,3}$/.test(values.release)) ||
    (values.source !== undefined && !existsSync(values.source)) ||
    !countries.every((c) => /^[A-Z]{2}$/.test(c)) ||
    new Set(countries).size !== countries.length ||
    !(maxMinutes > 0)
  ) {
    console.error(USAGE);
    return 2;
  }
  const source = values.release === undefined ? 'sample' : 'release';
  const result = await measure({
    files: values.release ? await releaseFiles(values.release) : folderFiles(values.source),
    release: values.release ?? null,
    source,
    countries,
    maxMinutes,
    log: (line) => console.log(line),
  });
  const { places, taxonomy } = result;
  const shown = tables(result);
  console.log(`\nKind: ${LABEL[source]}; ${places.filesRead} of ${places.files} files read`);
  console.log(`\n${shown.countries}\n\n${shown.datasets}\n\n${shown.schema}\n`);
  for (const f of places.filesMissing) console.log(`not read: ${f.file}: ${f.why}`);
  const known = new Set(readDatasets().map((d) => d.dataset));
  for (const d of places.datasets) {
    if (!known.has(d.dataset)) console.log(`not in datasets.json, so not taken: ${d.dataset}`);
  }
  for (const country of fewWebsites(places))
    console.log(`Fewer than a fifth have a website: ${country}`);

  const out = values.out ? resolve(values.out) : defaultOut(places);
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const [name, data] of Object.entries({ places, taxonomy })) {
      writeFileSync(join(out, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
    }
    console.log(`written: ${out}/places.json, taxonomy.json`);
  } else {
    console.log('nothing written: not a full reading of a release; --out <folder> writes it');
  }
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`finder measure: ${e?.message ?? e}`);
      process.exitCode = 1;
    },
  );
}
