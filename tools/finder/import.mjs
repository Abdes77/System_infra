// Turns a release of the open data into the files of the catalogue and a row of
// `platform.finder_catalogues` in state `ready` (autobuild/SPEC.md Q39.202). Run under `tsx`.
//
// It may be killed at any moment and started again. What holds then:
//
//   - the whole run holds one lock (lock.mjs), and the row is only written on the connection of the
//     lock: a run that has lost it can write nothing there;
//   - the row says `importing` before the first file is written, and a release that is in use, or was
//     and may be again, is refused there. So files are only ever written where nobody reads;
//   - a country has an entry in the row only while its files are whole: the entry is taken out before
//     the first of them is written and put in after the last;
//   - `ready` is written only after every file of every open country was looked at in the store.
//
// The businesses staff took out (removals.mjs) are read once, under the lock, and left out. So the same
// release with the same list gives the same bytes: a run that goes on with a longer list writes again
// what changed, which the hashes tell, and a country that was made with another list does not count.
//
// Nothing here activates a release.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import {
  cityPartKey,
  indexFileKey,
  MAX_FILE_BYTES,
  postalPartKey,
  regionPartKey,
  squareFileKey,
} from '../../packages/server/src/finder/catalogue/format.ts';
import { checkOwner } from './bucket-owner.mjs';
import { FinderLockLostError, lockWatch, withFinderLock } from './lock.mjs';
import { OPEN_COUNTRIES } from './measure.mjs';
import { openRelease } from './release.mjs';
import { readRemovals } from './removals.mjs';

export { OPEN_COUNTRIES };

/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').IndexFile} IndexFile */
/** @typedef {import('./release.mjs').Report} ReleaseReport */
/**
 * What the row holds of a country whose files are whole; `index` is the SHA-256 of `index.json.gz`,
 * `removals` the digest of the list of removed businesses it was made with.
 * @typedef {{
 *   places: number, withSite: number, withPhone: number, files: number, packedBytes: number,
 *   index: string, removals: string,
 * }} CountryEntry
 */
/** @typedef {{ country: string, key: string, found: 'missing' | 'changed' }} BrokenFile */
/**
 * @typedef {{
 *   release: string,
 *   countries: Record<string, {
 *     uploaded: number, skipped: number, entry: CountryEntry, read: ReleaseReport,
 *   }>,
 *   missing: string[], broken: BrokenFile[],
 * }} ImportReport the countries of this run; the open ones without an entry; files that are not
 *   what their index says. One of the last two is not empty when the release is not `ready`.
 */
/** @typedef {ReturnType<typeof import('./store.mjs').openFinderStore>} FinderStore */

const SOURCE = 'overture';
/** DuckDB's part of the 6 GB an import may take (docs/DECISIONS.md, track TLFC). */
const MEMORY_LIMIT = '2GB';
const HEADS_AT_ONCE = 16;

const KINDS = ['square', 'region', 'postal', 'city', 'index'];

/**
 * The moments `onPoint` is told of, in their order. Of each file: before it is sent, while it is
 * being sent, and after. A file that was there already has only the first.
 */
export const IMPORT_POINTS = [
  'locked',
  'row',
  'marked',
  'opened',
  'country',
  'entry-removed',
  ...KINDS.flatMap((kind) => [`${kind}-before`, `${kind}-middle`, `${kind}-after`]),
  'entry-before',
  'entry-after',
  'country-after',
  'checking',
  'ready-before',
];

const refuse = (what) => {
  throw new Error(`finder import: ${what}`);
};

const hexSha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Of the names in format.ts: `index`, `regions-1`, `postal-1`, `index-1`, else a square. */
function kindOf(key) {
  const name = key.slice(key.lastIndexOf('/') + 1);
  if (name.startsWith('index.')) return 'index';
  if (name.startsWith('index-')) return 'city';
  if (name.startsWith('regions-')) return 'region';
  if (name.startsWith('postal-')) return 'postal';
  return 'square';
}

/** @returns {IndexFile} */
const readIndex = (bytes) =>
  JSON.parse(gunzipSync(bytes, { maxOutputLength: MAX_FILE_BYTES }).toString('utf8'));

/** Every file the index names, with the key it must have. */
function* filesNamed({ release, country, squares, regionParts, postalParts, cityParts }) {
  for (const { key, bytes, sha256 } of squares)
    yield { key: squareFileKey(release, country, key), bytes, sha256 };
  const lists = [
    [regionParts, regionPartKey],
    [postalParts, postalPartKey],
    [cityParts, cityPartKey],
  ];
  for (const [parts, keyOf] of lists)
    for (const [at, { bytes, sha256 }] of parts.entries())
      yield { key: keyOf(release, country, at + 1), bytes, sha256 };
}

/** `work` for each of `list`, at most `limit` at once; after an error no further one begins. */
async function eachOf(list, limit, work) {
  const left = list.values();
  let failed = false;
  const worker = async () => {
    for (const item of left) {
      if (failed) return;
      try {
        await work(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

/** The files of a country that are not in the store as its entry and its index say. */
async function brokenFiles(store, release, country, entry) {
  const key = indexFileKey(release, country);
  const index = await store.head(key);
  if (index === null) return [{ country, key, found: 'missing' }];
  // `get` throws for a file that is too large, so only the right one is read.
  const bytes = index.sha256 === entry.index ? await store.get(key) : null;
  if (bytes === null || hexSha256(bytes) !== entry.index)
    return [{ country, key, found: 'changed' }];

  const broken = [];
  await eachOf([...filesNamed(readIndex(bytes))], HEADS_AT_ONCE, async (file) => {
    const there = await store.head(file.key);
    if (there === null) broken.push({ country, key: file.key, found: 'missing' });
    else if (there.size !== file.bytes || there.sha256 !== file.sha256)
      broken.push({ country, key: file.key, found: 'changed' });
  });
  return broken.sort((a, b) => (a.key < b.key ? -1 : 1));
}

/**
 * A statement on the connection of the lock. What the server answers is passed on; an error of the
 * connection itself becomes one that names no address, only its code.
 */
async function ask(held, text, values) {
  try {
    return await held.unsafe(text, values);
  } catch (error) {
    if (error?.name === 'PostgresError' && error.severity !== 'FATAL') throw error;
    throw new FinderLockLostError(error?.code);
  }
}

/** The row of the release: what is in it, and the one way it is written. */
async function openRow(held, release, openCountries, digest) {
  const [row] = await ask(
    held,
    `select countries, measured, cleaned_at is not null as cleaned
       from platform.finder_catalogues where release = $1`,
    [release],
  );
  // The files of a cleaned release are gone, and a country that is no longer open is not looked at.
  // One that was made with another list may hold a business that is on it by now.
  const counts = (country) =>
    !row?.cleaned &&
    openCountries.includes(country) &&
    row?.countries?.[country]?.removals === digest;
  const kept = (byCountry = {}) =>
    Object.fromEntries(Object.entries(byCountry).filter(([country]) => counts(country)));
  /** @type {Record<string, CountryEntry>} */
  const entries = kept(row?.countries);
  const measured = kept(row?.measured);

  /** Throws `CATALOGUE_LOCKED` for a release that is in use, or was and still has its files. */
  const put = async (state) => {
    const places = Object.values(entries).reduce((sum, entry) => sum + entry.places, 0);
    await ask(
      held,
      `select platform_api.finder_catalogue_put(
         $1::text, $2::text, $3::text, $4::int8, $5::text::jsonb, $6::text::jsonb)`,
      [release, SOURCE, state, places, JSON.stringify(entries), JSON.stringify(measured)],
    );
  };
  return {
    entries,
    put,
    async remove(country) {
      delete entries[country];
      delete measured[country];
      await put('importing');
    },
    async add(country, entry, read) {
      entries[country] = entry;
      measured[country] = read;
      await put('importing');
    },
  };
}

/**
 * Imports `countries` of a release. The answer is `ready` when every open country is complete,
 * otherwise `importing`, and the report says what is missing: runs for some countries add up, as long
 * as the list of removed businesses stays the same.
 *
 * Throws `FinderBusyError` when another run holds the lock, and with the message `CATALOGUE_LOCKED`
 * when the release is in use or was, and an error when the key of the store reaches a tenant's file
 * (`proveLimits` in store.mjs) or could not be proven not to, and when the files there are not known to be of this
 * database (bucket-owner.mjs); all before anything is written. After any other error the
 * release stays `importing`, and the same call goes on from there.
 *
 * @param {{
 *   release: string,
 *   source?: string,
 *   countries?: string[],
 *   openCountries?: string[],
 *   store: FinderStore,
 *   sql: import('postgres').Sql,
 *   workDir: string,
 *   onPoint?: (name: string, country?: string) => void | Promise<void>,
 *   log?: (line: string) => void,
 *   open?: (options: Parameters<typeof openRelease>[0]) => Promise<Pick<
 *     Awaited<ReturnType<typeof openRelease>>, 'files' | 'report' | 'close'>>,
 * }} options `source` as in `openRelease`: a folder, without it the public bucket. `sql` from
 *   `connect` of `@erp/db`, as `erp_finder_import` or as the owner of the tables. `onPoint` and `open` are for tests.
 * @returns {Promise<{ state: 'importing' | 'ready', report: ImportReport }>}
 */
export async function runImport({
  release,
  source,
  openCountries = OPEN_COUNTRIES,
  countries = openCountries,
  store,
  sql,
  workDir,
  onPoint = () => {},
  log,
  open = openRelease,
}) {
  if (countries.length === 0) refuse('no country is wanted');
  if (new Set(countries).size < countries.length) refuse('a country is named twice');
  const closed = countries.filter((country) => !openCountries.includes(country));
  if (closed.length > 0) refuse(`not an open country: ${closed.join(', ')}`);
  // The names go into keys and into the row: a wrong one is told before anything is done.
  for (const country of openCountries) indexFileKey(release, country);
  // Here and not in the command, so that no caller can leave it out.
  await store.proveLimits();

  return withFinderLock(sql, async (held) => {
    const watch = lockWatch(held);
    await onPoint('locked');
    const asked = (text) => ask(held, text);
    const owner = await checkOwner({ store, ask: asked });
    const removed = await readRemovals(asked);
    const row = await openRow(held, release, openCountries, removed.digest);
    await row.put('importing');
    await onPoint('row');
    if (!owner.marked) {
      await watch();
      await owner.mark();
    }
    await onPoint('marked');

    /** @type {ImportReport} */
    const report = { release, countries: {}, missing: [], broken: [] };
    const opened = await open({
      release,
      source,
      countries,
      workDir,
      memoryLimit: MEMORY_LIMIT,
      removed,
      log,
    });
    try {
      await onPoint('opened');
      for (const country of countries) {
        await onPoint('country', country);
        const read = await opened.report(country);
        await row.remove(country);
        await onPoint('entry-removed', country);
        // Packing would give an index of 0 places without complaint.
        if (read.kept === 0) refuse(`${country} has no place in ${release}`);
        const written = await writeCountry({
          opened,
          store,
          watch,
          release,
          country,
          read,
          removals: removed.digest,
          onPoint,
        });
        await onPoint('entry-before', country);
        await row.add(country, written.entry, read);
        report.countries[country] = { ...written, read };
        await onPoint('entry-after', country);
        await onPoint('country-after', country);
      }
    } finally {
      opened.close();
    }

    report.missing = openCountries.filter((country) => !Object.hasOwn(row.entries, country));
    if (report.missing.length > 0) return { state: 'importing', report };
    await onPoint('checking');
    for (const country of openCountries)
      report.broken.push(...(await brokenFiles(store, release, country, row.entries[country])));
    if (report.broken.length > 0) return { state: 'importing', report };
    await onPoint('ready-before');
    await row.put('ready');
    return { state: 'ready', report };
  });
}

/** Sends the files of one country that are not there yet. One file is held at a time. */
async function writeCountry({ opened, store, watch, release, country, read, removals, onPoint }) {
  const written = { uploaded: 0, skipped: 0 };
  let packedBytes = 0;
  let index = null;
  for await (const { key, bytes, sha256 } of opened.files(country)) {
    const kind = kindOf(key);
    if (index !== null) refuse(`${key} came after the index of ${country}`);
    if (kind === 'index') {
      const { places } = readIndex(bytes);
      if (places !== read.kept)
        refuse(`the index of ${country} in ${release} has ${places} places, not ${read.kept}`);
      index = sha256;
    }
    packedBytes += bytes.length;

    await onPoint(`${kind}-before`, country);
    const there = await store.head(key);
    await watch();
    if (there?.size === bytes.length && there.sha256 === sha256) {
      written.skipped += 1;
      continue;
    }
    const sent = store.put(key, bytes, sha256);
    sent.catch(() => {}); // It may fail before it is waited for.
    try {
      await onPoint(`${kind}-middle`, country);
    } finally {
      await sent;
    }
    written.uploaded += 1;
    await onPoint(`${kind}-after`, country);
  }
  if (index === null) refuse(`${country} in ${release} came without an index`);
  const { uploaded, skipped } = written;
  /** @type {CountryEntry} */
  const entry = {
    places: read.kept,
    withSite: read.withSite,
    withPhone: read.withPhone,
    files: uploaded + skipped,
    packedBytes,
    index,
    removals,
  };
  return { ...written, entry };
}
