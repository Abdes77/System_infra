// Proves the bounds of an import without importing: reads a release, packs every file of every
// country and throws it away. No store and no database of ours is touched. Prints per country the
// squares, files, parts of each list, largest file and packed bytes, and of the whole process the
// peak of memory (DuckDB included), the largest size of the work folder and the time.
//
//   node --max-old-space-size=3072 --import tsx tools/finder/probe.mjs --release <yyyy-mm-dd.n>
//     [--source <folder of parquet files>] [--countries SE,FI,...] [--out <file.json>]
//     [--work <folder>] [--memory 2GB]
//
// Without --source the public bucket is read over https, anonymously. It ends with 1 when a bound is
// missed. For the table `## Packed` of docs/research/finder-places.md.
import { lstatSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { MAX_FILE_BYTES } from '../../packages/server/src/finder/catalogue/format.ts';
import { isMain } from '../kpi/lib.mjs';
import { OPEN_COUNTRIES } from './measure.mjs';
import { openRelease } from './release.mjs';

const GIB = 1024 ** 3;
/** Of the whole process and of the work folder (autobuild/steps/TLFCS10.md). */
const BOUNDS = {
  peakMemoryBytes: 6 * GIB,
  workDirBytes: 12 * GIB,
  largestFileBytes: MAX_FILE_BYTES,
};
const SAMPLE_MS = 500;
const USAGE = `usage: node --max-old-space-size=3072 --import tsx tools/finder/probe.mjs --release <yyyy-mm-dd.n>
  [--source <folder of parquet files>] [--countries SE,FI,...] [--out <file.json>] [--work <folder>] [--memory 2GB]`;

/** What a folder takes on the disk. DuckDB adds and removes files meanwhile. */
function sizeOnDisk(folder) {
  let bytes = 0;
  try {
    for (const name of readdirSync(folder, { recursive: true }))
      try {
        bytes += lstatSync(join(folder, name)).blocks * 512;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return bytes;
}

/** The last four bytes of a gzip file are its size unpacked. */
const unpackedSize = (bytes) => bytes.readUInt32LE(bytes.length - 4);

/** Places of a city part that name a city and no region: a search in a region does not find them. */
const withoutRegion = (bytes) =>
  JSON.parse(gunzipSync(bytes).toString('utf8'))
    .cities.filter(({ fold, region }) => fold !== '' && region === '')
    .reduce((sum, { places }) => sum + places, 0);

const peakMemory = () => process.resourceUsage().maxRSS * 1024;

const secondsSince = (from) => Math.round((performance.now() - from) / 100) / 10;

/** The figures of one country; every file is dropped once it has been looked at. */
async function probeCountry(opened, country) {
  const from = performance.now();
  const figures = {
    squares: 0,
    files: 0,
    regionParts: 0,
    postalParts: 0,
    cityParts: 0,
    largestFileBytes: 0,
    indexBytes: 0,
    packedBytes: 0,
    cityWithoutRegion: 0,
  };
  const lists = { regions: 'regionParts', postal: 'postalParts', index: 'cityParts' };
  for await (const { key, bytes } of opened.files(country)) {
    const name = key.split('/').at(-1).replace('.json.gz', '');
    const size = unpackedSize(bytes);
    figures.files += 1;
    figures.packedBytes += bytes.length;
    figures.largestFileBytes = Math.max(figures.largestFileBytes, size);
    if (name === 'index') figures.indexBytes = size;
    else {
      const list = lists[name.split('-')[0]] ?? 'squares';
      figures[list] += 1;
      if (list === 'cityParts') figures.cityWithoutRegion += withoutRegion(bytes);
    }
  }
  const report = await opened.report(country);
  return { ...figures, seconds: secondsSince(from), report };
}

/**
 * @param {{
 *   release: string, source?: string, countries: string[], workDir: string, memoryLimit?: string,
 *   log?: (line: string) => void,
 * }} options
 */
export async function probe({ log = () => {}, ...options }) {
  const started = performance.now();
  let workDirBytes = 0;
  const sample = () => {
    workDirBytes = Math.max(workDirBytes, sizeOnDisk(options.workDir));
  };
  const sampling = setInterval(sample, SAMPLE_MS);
  let opened;
  try {
    opened = await openRelease({ ...options, log });
    sample();
    const readSeconds = secondsSince(started);
    const countries = {};
    for (const country of options.countries) {
      countries[country] = await probeCountry(opened, country);
      sample();
      log(`${country}: ${countries[country].files} files in ${countries[country].seconds} s`);
    }
    return {
      release: options.release,
      source: options.source === undefined ? 'release' : 'sample, not a measurement of the release',
      countries,
      largestFileBytes: Math.max(...Object.values(countries).map((c) => c.largestFileBytes)),
      peakMemoryBytes: peakMemory(),
      workDirBytes,
      readSeconds,
      seconds: secondsSince(started),
    };
  } finally {
    clearInterval(sampling);
    opened?.close();
  }
}

/** The bounds that `figures` miss, in words. */
export const missedBounds = (figures) =>
  Object.entries(BOUNDS)
    .filter(([name, most]) => figures[name] > most)
    .map(([name, most]) => `${name} is ${figures[name]}, over ${most}`);

const number = (n) => n.toLocaleString('en-US');
const mebibytes = (bytes) => (bytes / 1024 ** 2).toFixed(1);

/** The table of `## Packed`. */
function table({ countries }) {
  const head = [
    'Country',
    'Places',
    'Square files',
    'Region parts',
    'Postal parts',
    'City parts',
    'Files',
    'Largest file unpacked, MiB',
    'Index unpacked, MiB',
    'Packed, MB',
    'City, no region',
    'Seconds',
  ];
  const rows = Object.entries(countries).map(([country, c]) => [
    country,
    number(c.report.kept),
    number(c.squares),
    c.regionParts,
    c.postalParts,
    c.cityParts,
    number(c.files),
    mebibytes(c.largestFileBytes),
    mebibytes(c.indexBytes),
    (c.packedBytes / 1e6).toFixed(1),
    number(c.cityWithoutRegion),
    c.seconds,
  ]);
  return [head, head.map((_, n) => (n === 0 ? '---' : '---:')), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');
}

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        release: { type: 'string' },
        source: { type: 'string' },
        countries: { type: 'string' },
        out: { type: 'string' },
        work: { type: 'string' },
        memory: { type: 'string', default: '2GB' },
      },
    }));
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  if (values.release === undefined) {
    console.error(USAGE);
    return 2;
  }
  const workDir = mkdtempSync(join(values.work ?? tmpdir(), 'finder-probe-'));
  try {
    const figures = await probe({
      release: values.release,
      source: values.source,
      countries: values.countries?.split(',') ?? OPEN_COUNTRIES,
      workDir,
      memoryLimit: values.memory,
      log: (line) => console.log(line),
    });
    console.log(`\nKind: ${figures.source}\n\n${table(figures)}\n`);
    console.log(
      `peak memory ${mebibytes(figures.peakMemoryBytes)} MiB, work folder ${mebibytes(figures.workDirBytes)} MiB, ` +
        `read in ${figures.readSeconds} s, all in ${figures.seconds} s`,
    );
    if (values.out) writeFileSync(resolve(values.out), `${JSON.stringify(figures, null, 2)}\n`);
    const missed = missedBounds(figures);
    for (const bound of missed) console.error(`bound missed: ${bound}`);
    return missed.length > 0 ? 1 : 0;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`finder probe: ${error?.message ?? error}`);
      process.exitCode = 1;
    },
  );
}
