// Reads a release of Overture Maps, theme "places", from a folder of Parquet files or from the
// public bucket, and gives it back one country and one square at a time as places of the catalogue,
// packed if wanted (autobuild/SPEC.md Q39.202). Run under `tsx`: the format is TypeScript.
//
//   const release = await openRelease({ release, countries, workDir });
//   try { for await (const file of release.files('SE')) ... } finally { release.close(); }
//
// No country is ever held whole. What is large lies in a DuckDB database in `workDir`:
//
//   1. every file is copied by itself into the table `raw`: the wanted countries, and of a row under
//      the confidence limit only what is needed to count it;
//   2. those rows go once through `toPlace`, and what it keeps goes, by tile, into `places`;
//   3. an id that came twice is taken out;
//   4. a square is a range of tiles (`tileNumber`), so it is read by a query of its own that touches
//      only a few blocks of the table, and nothing is ever sorted or grouped over a whole country here.
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import {
  compareText,
  indexFileKey,
  MAX_ZOOM,
  squareFileKey,
} from '../../packages/server/src/finder/catalogue/format.ts';
import { categoryOf } from './categories.mjs';
import { indexBuilder } from './country-index.mjs';
import { BUCKET, folderFiles, readDatasets, releaseFiles, text } from './measure.mjs';
import { MIN_CONFIDENCE, toPlace } from './place.mjs';
import { cutSquares, packSquare, squareEntry, tileOf } from './squares.mjs';

/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').CataloguePlace} CataloguePlace */
/** @typedef {import('./squares.mjs').Square} Square */
/** @typedef {import('./country-index.mjs').CatalogueFile} CatalogueFile */
/** @typedef {import('@duckdb/node-api').DuckDBConnection} DuckDBConnection */
/** @typedef {Record<'country' | 'closed' | 'confidence' | 'dataset' | 'name' | 'position' | 'id' | 'twice', number>} Dropped */
/**
 * @typedef {{
 *   rows: number, kept: number, dropped: Dropped,
 *   unknownDatasets: Record<string, number>, unmapped: Record<string, number>,
 *   withSite: number, withPhone: number,
 * }} Report
 */
/**
 * What a test puts in the place of the clock, of DuckDB and of the network.
 * @typedef {{
 *   after?: (ms: number, fire: () => void) => () => void,
 *   run?: (connection: DuckDBConnection, sql: string) => Promise<any>,
 *   get?: (url: string) => Promise<any>,
 * }} Seams
 */

/** A file takes 11 to 20 s; one that has not answered after this long is interrupted. */
export const FILE_TIME_MS = 10 * 60_000;
export const FILE_TRIES = 3;
/**
 * An interrupt that falls between two statements is lost, so it is given again until it holds. A read
 * from a dead connection ends only after DuckDB's own tries: 4 to 7 minutes more, when it was tried.
 */
const INTERRUPT_AGAIN_MS = 1000;
const LIST_TIME_MS = 60_000;
const UNMAPPED_SHOWN = 50;
/** Everything in it is of this file, also what a run that was killed left there. */
const FOLDER = 'finder-release.tmp';

/** `operating_status` is optional: a place without one is not closed. `emails` is never read. */
const REQUIRED = [
  'id',
  'geometry',
  'names',
  'addresses',
  'websites',
  'phones',
  'taxonomy',
  'basic_category',
  'sources',
  'confidence',
];

const refuse = (what) => {
  throw new Error(`finder release: ${what}`);
};

const reasonOf = (error) => String(error?.message ?? error).split('\n')[0];

// ---------- the bucket ----------

const fromBucket = (url) => fetch(url, { signal: AbortSignal.timeout(LIST_TIME_MS) });

/**
 * The names of the releases in an answer of the bucket (a list with the delimiter `/`), newest first.
 * @param {string} xml
 * @returns {string[]}
 */
export function parseReleaseList(xml) {
  // The list is by name, so the newest would be in the part that is missing.
  if (/<IsTruncated>\s*true\s*</.test(xml)) refuse('the list of releases is not complete');
  const named = /<Prefix>release\/((20\d\d-\d\d-\d\d)\.(\d{1,3}))\/<\/Prefix>/g;
  return [...xml.matchAll(named)]
    .map(([, name, day, number]) => ({ name, day, number: Number(number) }))
    .sort((a, b) => (a.day === b.day ? b.number - a.number : a.day < b.day ? 1 : -1))
    .map(({ name }) => name);
}

/**
 * The newest release in the bucket.
 * @param {(url: string) => Promise<any>} [get]
 * @returns {Promise<string>}
 */
export async function latestRelease(get = fromBucket) {
  const answer = await get(`${BUCKET}/?list-type=2&max-keys=1000&delimiter=/&prefix=release/`);
  if (!answer.ok) refuse(`the list of releases answered ${answer.status}`);
  const [newest] = parseReleaseList(await answer.text());
  return newest ?? refuse('the bucket has no release');
}

// ---------- tiles as numbers ----------

/**
 * A tile of zoom 14 as one number, the bits of x and y in turn. The tiles beneath a square of any
 * zoom are then a range without gaps, and tiles near each other mostly have near numbers.
 */
function tileNumber(x, y) {
  let number = 0;
  for (let bit = MAX_ZOOM - 1; bit >= 0; bit -= 1)
    number = number * 4 + ((x >> bit) & 1) * 2 + ((y >> bit) & 1);
  return number;
}

function tileOfNumber(number) {
  let x = 0;
  let y = 0;
  for (let bit = 0; bit < MAX_ZOOM; bit += 1) {
    y |= ((number >> (2 * bit)) & 1) << bit;
    x |= ((number >> (2 * bit + 1)) & 1) << bit;
  }
  return { x, y };
}

/** First and last tile beneath a square. */
function tilesBeneath({ z, x, y }) {
  const shift = MAX_ZOOM - z;
  const first = tileNumber(x << shift, y << shift);
  return [first, first + 4 ** shift - 1];
}

// ---------- the rows of a file ----------

/**
 * One file as SQL. DuckDB takes a path as a pattern (`[a]` would read the folder `a`) and a folder
 * `name=value` as a column, which would stand in the place of the file's own.
 */
const fileSql = (file) =>
  `read_parquet(${text(file.replace(/[*?[]/g, '[$&]'))}, hive_partitioning = false)`;

/**
 * The rows of the wanted countries. Of a row without the confidence only what counts it is copied, so
 * that one reading of the file gives both. (NaN is above every number in SQL: `toPlace` drops it.)
 */
function copySql(file, countries, hasStatus) {
  const status = hasStatus ? 'operating_status' : 'null::VARCHAR';
  const fields = {
    id: 'id',
    name: 'names."primary"',
    freeform: 'addresses[1].freeform',
    locality: 'addresses[1].locality',
    postcode: 'addresses[1].postcode',
    region: 'addresses[1].region',
    websites: 'websites',
    phones: 'phones',
    category: 'taxonomy."primary"',
    hierarchy: 'taxonomy.hierarchy',
    alternates: 'taxonomy.alternates',
    basic_category: 'basic_category',
    datasets: 'list_transform(sources, lambda s: s.dataset)',
    // `bbox` is rounded; ST_X would need the extension `spatial`.
    position: 'geometry::VARCHAR',
  };
  const confident = `coalesce(confidence::DOUBLE >= ${MIN_CONFIDENCE}::DOUBLE, false)`;
  return `create or replace table raw as
    select addresses[1].country as country, ${confident} as confident,
      confidence::DOUBLE as confidence, ${status} as operating_status,
      ${Object.entries(fields)
        .map(([name, value]) => `case when ${confident} then ${value} end as "${name}"`)
        .join(',\n      ')}
    from ${fileSql(file)}
    where addresses[1].country in (${countries.map(text).join(', ')})`;
}

/**
 * The rows for `toPlace`. The texts come as one JSON text a row: DuckDB hands over each string by a
 * call of its own, which takes longer than to parse them. The confidence stays a number, because JSON
 * has no NaN.
 */
const RAW_SQL = `select country, confidence, to_json({
    id: id, name: name, freeform: freeform, locality: locality, postcode: postcode, region: region,
    websites: websites, phones: phones, category: category, hierarchy: hierarchy,
    alternates: alternates, basic_category: basic_category, datasets: datasets, position: position,
    operating_status: operating_status
  })::VARCHAR as body
  from raw where confident`;

const POINT = /^POINT(?: Z| M| ZM)? \((\S+) ([^\s)]+)/;

/** A row of `raw` in the shape of the release, which is what `toPlace` reads. */
function releaseRow(raw) {
  const [, longitude, latitude] = POINT.exec(raw.position ?? '') ?? [];
  const { country, region, locality, postcode, freeform } = raw;
  return {
    id: raw.id,
    names: { primary: raw.name },
    addresses: [{ freeform, locality, postcode, region, country }],
    websites: raw.websites,
    phones: raw.phones,
    taxonomy: { primary: raw.category, hierarchy: raw.hierarchy, alternates: raw.alternates },
    basic_category: raw.basic_category,
    sources: raw.datasets?.map((dataset) => ({ dataset })),
    confidence: raw.confidence,
    operating_status: raw.operating_status,
    longitude: Number(longitude ?? Number.NaN),
    latitude: Number(latitude ?? Number.NaN),
  };
}

/** The value nothing maps, `(none)` for a place without one; null when the place has a category. */
function unmappedOf({ taxonomy, basic_category: basic }) {
  const { primary, hierarchy } = taxonomy;
  return categoryOf({ primary, hierarchy, basic }).mapped ? null : (primary ?? '(none)');
}

// ---------- the release ----------

const setTimer = (ms, fire) => {
  const timer = setTimeout(fire, ms);
  return () => clearTimeout(timer);
};

const readAll = (connection, sql) => connection.runAndReadAll(sql);

/**
 * Reads a release into a database in `workDir`, all wanted countries in one pass over its files, and
 * gives what is asked of it from there. One release at a time may be open in a `workDir`.
 *
 * It throws, and leaves nothing behind, when a column is missing or a file cannot be read. `close`
 * removes the database; the caller calls it whatever happens.
 *
 * @param {{
 *   release: string, source?: string, countries: string[], workDir: string, memoryLimit?: string,
 *   log?: (line: string) => void, seams?: Seams,
 * }} options `release` is the name in the keys; `source` a folder, without it the bucket is read
 */
export async function openRelease({
  release,
  source,
  countries,
  workDir,
  memoryLimit = '2GB',
  log = () => {},
  seams: { after = setTimer, run = readAll, get = fromBucket } = {},
}) {
  if (countries.length === 0) refuse('no country is wanted');
  if (new Set(countries).size < countries.length) refuse('a country is named twice');
  // The release goes into addresses and the countries into SQL: both are checked before.
  for (const country of countries) indexFileKey(release, country);
  const files = source === undefined ? await releaseFiles(release, get) : folderFiles(source);

  const folder = join(workDir, FOLDER);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  let db;
  const connections = [];
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      for (const connection of connections) connection.closeSync();
      db?.closeSync();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  try {
    db = await DuckDBInstance.create(join(folder, 'release.duckdb'), {
      memory_limit: memoryLimit,
      temp_directory: join(folder, 'spill'),
      preserve_insertion_order: 'false',
      autoinstall_known_extensions: 'false',
    });
    // A result that is read bit by bit keeps its connection busy, so what is written has its own.
    const reader = await db.connect();
    connections.push(reader);
    const writer = await db.connect();
    connections.push(writer);
    const ask = async (sql, values) => (await writer.runAndReadAll(sql, values)).getRowObjectsJS();
    if (source === undefined) await ask('install httpfs; load httpfs');

    const totals = await readFiles({ files, countries, reader, writer, ask, after, run, log });
    return { release, countries: [...countries], ...answers({ release, totals, ask }), close };
  } catch (error) {
    close();
    throw error;
  }
}

/** All files into the table `places`; gives what was counted on the way. */
async function readFiles({ files, countries, reader, writer, ask, after, run, log }) {
  const datasets = readDatasets();
  const known = new Set(datasets.map((d) => d.dataset));
  const rules = { countries, datasets };
  const totals = {
    /** Of the whole release: rows of no wanted country. */
    elsewhere: 0,
    countries: new Map(
      countries.map((country) => [
        country,
        { rows: 0, dropped: noneDropped(), unknownDatasets: new Map() },
      ]),
    ),
  };
  const columns = `country VARCHAR, tile INTEGER, id VARCHAR, confidence SMALLINT,
    has_site BOOLEAN, has_phone BOOLEAN, unmapped VARCHAR, body VARCHAR`;
  // By default DuckDB takes twice the room for these texts.
  await ask(`create table places (${columns} using compression zstd)`);
  await ask(`create temp table kept (${columns})`);

  const inTime = async (work) => {
    let late = false;
    let cancel;
    const giveUp = () => {
      late = true;
      writer.interrupt();
      cancel = after(INTERRUPT_AGAIN_MS, giveUp);
    };
    cancel = after(FILE_TIME_MS, giveUp);
    try {
      return await work();
    } catch (error) {
      throw late ? new Error(`no answer after ${FILE_TIME_MS / 60_000} minutes`) : error;
    } finally {
      cancel();
    }
  };

  /** Copies one file into `raw`; gives the number of all its rows, or the columns it lacks. */
  const copy = async (file) => {
    const rowsOf = async (sql) => (await run(writer, sql)).getRowObjectsJS();
    const found = await rowsOf(`describe select * from ${fileSql(file)}`);
    const has = new Set(found.map((column) => column.column_name));
    const missing = REQUIRED.filter((name) => !has.has(name));
    if (missing.length > 0) return { missing };
    await run(writer, copySql(file, countries, has.has('operating_status')));
    const [{ rows }] = await rowsOf(`select count(*) as rows from ${fileSql(file)}`);
    return { missing, rows: Number(rows) };
  };

  const copyWithTries = async (file, name) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await inTime(() => copy(file));
      } catch (error) {
        log(`${name}: attempt ${attempt} failed: ${reasonOf(error)}`);
        if (attempt === FILE_TRIES)
          refuse(`${name} could not be read, tried ${FILE_TRIES} times: ${reasonOf(error)}`);
      }
    }
  };

  /** Every row of `raw` with the confidence goes through `toPlace`, and what it keeps into `kept`. */
  const sift = async () => {
    const appender = await writer.createAppender('kept', 'main', 'temp');
    const result = await reader.stream(RAW_SQL);
    try {
      for await (const rows of result.yieldRowObjectJs())
        for (const { country, confidence, body } of rows) {
          const row = releaseRow({ ...JSON.parse(body), country, confidence });
          const ruled = toPlace(row, rules);
          const total = totals.countries.get(country);
          if ('dropped' in ruled) {
            total.dropped[ruled.dropped] += 1;
            if (ruled.dropped === 'dataset') countUnknown(total.unknownDatasets, row.sources);
            continue;
          }
          const { place } = ruled;
          const { x, y } = tileOf(place.lat, place.lng, MAX_ZOOM);
          appender.appendVarchar(place.country);
          appender.appendInteger(tileNumber(x, y));
          appender.appendVarchar(place.id);
          appender.appendSmallInt(place.confidence);
          appender.appendBoolean(place.site !== null);
          appender.appendBoolean(place.phone !== null);
          const unmapped = unmappedOf(row);
          if (unmapped === null) appender.appendNull();
          else appender.appendVarchar(unmapped);
          appender.appendVarchar(JSON.stringify(place));
          appender.endRow();
        }
    } finally {
      result.closeSync();
      appender.closeSync();
    }
  };

  const countUnknown = (counts, sources) => {
    // A row counts once for each new name in it, also when a known one had it dropped already.
    const names = new Set((sources?.length ? sources : [{}]).map((s) => s.dataset ?? '(none)'));
    for (const name of names) if (!known.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  };

  for (const file of files) {
    const name = file.split('/').at(-1);
    const { missing, rows } = await copyWithTries(file, name);
    if (missing.length > 0) refuse(`${name} has no column ${missing.join(', ')}`);

    // What the copy left out is counted in the order of `toPlace`: closed before confidence.
    const counted = await ask(`select country, count(*) as "rows",
        count(*) filter (not confident and coalesce(operating_status, 'open') <> 'open') as closed,
        count(*) filter (not confident and coalesce(operating_status, 'open') = 'open') as confidence
      from raw group by country`);
    totals.elsewhere += rows;
    for (const row of counted) {
      const total = totals.countries.get(row.country);
      total.rows += Number(row.rows);
      total.dropped.closed += Number(row.closed);
      total.dropped.confidence += Number(row.confidence);
      totals.elsewhere -= Number(row.rows);
    }

    await sift();
    // The room of `raw` is used again: first by these places, then by the next file.
    await ask('drop table raw');
    await ask('checkpoint');
    await ask('insert into places select * from kept order by country, tile');
    await ask('truncate kept');
    log(`${name}: ${rows} rows`);
  }

  // Ids are compared by their hash first, which is a third of the memory of comparing the ids.
  await ask(`create temp table twice as
    select "row", country from (
      select p.rowid as "row", p.country,
        row_number() over (partition by p.country, p.id order by p.confidence desc, p.body) as turn
      from places p semi join (
        select hash(country, id) as h from places group by h having count(*) > 1
      ) d on hash(p.country, p.id) = d.h
    ) where turn > 1`);
  for (const row of await ask('select country, count(*) as places from twice group by country'))
    totals.countries.get(row.country).dropped.twice = Number(row.places);
  await ask('delete from places where rowid in (select "row" from twice)');
  await ask('drop table twice');
  await ask('checkpoint');
  return totals;
}

/** @returns {Dropped} */
const noneDropped = () => ({
  country: 0,
  closed: 0,
  confidence: 0,
  dataset: 0,
  name: 0,
  position: 0,
  id: 0,
  twice: 0,
});

/** What an open release answers, from the table `places` and what was counted. */
function answers({ release, totals, ask }) {
  const known = (country) =>
    totals.countries.get(country) ?? refuse(`${country} was not read from this release`);

  /**
   * The places of a country per tile of zoom 14, for `cutSquares`.
   * @param {string} country
   * @returns {Promise<{ x: number, y: number, places: number }[]>}
   */
  const tiles = async (country) => {
    known(country);
    const rows = await ask(
      `select tile, count(*)::INTEGER as places from places where country = $1
       group by tile order by tile`,
      [country],
    );
    return rows.map(({ tile, places }) => ({ ...tileOfNumber(tile), places }));
  };

  /**
   * The places of each square, by id; the squares in the order of `cut`, which is by name.
   * @param {string} country
   * @param {Square[]} cut from `cutSquares`
   * @returns {AsyncGenerator<{ square: string, places: CataloguePlace[] }>}
   */
  async function* squares(country, cut) {
    known(country);
    for (const square of cut) {
      const rows = await ask(
        'select body from places where country = $1 and tile between $2 and $3 order by id',
        [country, ...tilesBeneath(square)],
      );
      if (rows.length !== square.places)
        refuse(`square ${square.square} has ${rows.length} places, not ${square.places}`);
      yield { square: square.square, places: rows.map(({ body }) => JSON.parse(body)) };
    }
  }

  /**
   * Every file of a country: its squares, the region, postal and city parts, `index.json.gz` last.
   * @param {string} country
   * @returns {AsyncGenerator<CatalogueFile>}
   */
  async function* files(country) {
    const builder = indexBuilder({ release, country });
    const entries = [];
    for await (const { square, places } of squares(country, cutSquares(await tiles(country)))) {
      for (const place of places) builder.add(place, square);
      for (const packed of packSquare(square, places)) {
        entries.push(squareEntry(packed));
        const { bytes, sha256 } = packed;
        yield { key: squareFileKey(release, country, packed.square), bytes, sha256 };
      }
    }
    yield* builder.finish(entries);
  }

  /**
   * What was read of a country, kept and left out, and why. `rows` are all its rows, and they are the
   * sum of `kept` and `dropped`; so `dropped.country` is 0. Without a country: the whole release,
   * where `dropped.country` are the rows of no wanted country.
   * @param {string} [country]
   * @returns {Promise<Report>}
   */
  const report = async (country) => {
    const read = country === undefined ? [...totals.countries.values()] : [known(country)];
    const dropped = noneDropped();
    const unknown = new Map();
    let rows = 0;
    for (const total of read) {
      rows += total.rows;
      for (const reason of Object.keys(dropped)) dropped[reason] += total.dropped[reason];
      for (const [name, count] of total.unknownDatasets)
        unknown.set(name, (unknown.get(name) ?? 0) + count);
    }
    if (country === undefined) {
      rows += totals.elsewhere;
      dropped.country = totals.elsewhere;
    }

    const where = country === undefined ? 'true' : 'country = $1';
    const values = country === undefined ? [] : [country];
    const [sums] = await ask(
      `select count(*) as kept, count(*) filter (has_site) as sites,
        count(*) filter (has_phone) as phones from places where ${where}`,
      values,
    );
    const unmapped = await ask(
      `select unmapped as "value", count(*) as places from places
       where ${where} and unmapped is not null
       group by unmapped order by places desc, unmapped limit ${UNMAPPED_SHOWN}`,
      values,
    );
    return {
      rows,
      kept: Number(sums.kept),
      dropped,
      // The rows come in the order of DuckDB's threads; the report does not.
      unknownDatasets: Object.fromEntries(
        [...unknown].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])),
      ),
      unmapped: Object.fromEntries(unmapped.map((u) => [u.value, Number(u.places)])),
      withSite: Number(sums.sites),
      withPhone: Number(sums.phones),
    };
  };

  return { tiles, squares, files, report };
}
