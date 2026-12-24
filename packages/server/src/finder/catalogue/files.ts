// Reads the files of the shared catalogue of places from the file store, checks each against its
// entry in the index, and the index against the platform's record of the release in use, and keeps the last few in memory (autobuild/SPEC.md Q39.206). What is kept is
// public data of no tenant: no search, salt or tenant id ever comes here. A file belongs to one
// release and never changes, and its key names the release, so a change of release mixes nothing.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { ObjectStore } from '../../adapters/object-store.ts';
import {
  type CityPart,
  cityPartKey,
  type IndexFile,
  type IndexPart,
  indexFileKey,
  MAX_FILE_BYTES,
  type PostalPart,
  postalPartKey,
  type RegionPart,
  regionPartKey,
  type SquareFile,
  squareFileKey,
} from './format.ts';

/** Files kept in memory, and their size together, unpacked. */
export const MAX_KEPT_FILES = 8;
export const MAX_KEPT_BYTES = 32 * 1024 * 1024;

export type CatalogueErrorCode = 'catalogue_missing' | 'search_invalid' | 'cursor_invalid';

/** Its message names at most a file of the catalogue, never what was searched for. */
export class CatalogueError extends Error {
  readonly code: CatalogueErrorCode;
  constructor(code: CatalogueErrorCode, message: string, options?: ErrorOptions) {
    super(`finder catalogue: ${message}`, options);
    this.name = 'CatalogueError';
    this.code = code;
  }
}

const missing = (what: string, cause?: unknown): CatalogueError =>
  new CatalogueError('catalogue_missing', what, cause === undefined ? undefined : { cause });

/** One file, and how it is known to be the right one. */
export interface WantedFile<T> {
  key: string;
  /**
   * What is known of the packed file: of the index its hash, from the release in use; of every other
   * file its hash and size, from the index. A file nobody vouches for is not read.
   */
  entry: { bytes?: number; sha256: string };
  /** Whether the content says it is this file. */
  isRight(content: { [member in keyof T]?: unknown }): boolean;
}

/** The part of the file store the catalogue uses. */
export type SharedStore = Pick<ObjectStore, 'readShared'>;

export interface CatalogueFiles {
  /**
   * `catalogue_missing` when the store says that the file is not there, or gives one that is not the
   * right one. An error of the store passes through as it is: also `store_failed` for a missing file
   * when S3 answers 403, as it does to a key that may not list. Do not change the answer.
   */
  readFile<T>(wanted: WantedFile<T>): Promise<T>;
  /** What is in memory now. */
  kept(): { files: number; bytes: number };
}

const unpack = promisify(gunzip);

async function parsed<T>(
  wanted: WantedFile<T>,
  packed: Uint8Array,
): Promise<{ content: T; bytes: number }> {
  const { key, entry } = wanted;
  if (
    (entry.bytes !== undefined && packed.byteLength !== entry.bytes) ||
    createHash('sha256').update(packed).digest('hex') !== entry.sha256
  )
    throw missing(
      `${key} is not the ${entry.bytes === undefined ? 'one of the release in use' : 'file of the index'}`,
    );
  let content: T | null;
  let bytes: number;
  try {
    // Stops at the limit, so a file that unpacks to more is never held.
    const text = await unpack(packed, { maxOutputLength: MAX_FILE_BYTES });
    bytes = text.byteLength;
    content = JSON.parse(text.toString('utf8')) as T | null;
  } catch (e) {
    throw missing(`${key} cannot be unpacked`, e);
  }
  if (typeof content !== 'object' || content === null || !wanted.isRight(content))
    throw missing(`${key} is another file`);
  return { content, bytes };
}

/** `store` is asked anew for every file that is not in memory. */
export function createCatalogueFiles(
  store: () => SharedStore | null,
  { maxFiles = MAX_KEPT_FILES, maxBytes = MAX_KEPT_BYTES } = {},
): CatalogueFiles {
  /** Least used first. */
  const kept = new Map<string, { content: unknown; bytes: number }>();
  let keptBytes = 0;
  /** Files being read: all callers of one share the read. */
  const reading = new Map<string, Promise<unknown>>();

  const keep = (id: string, file: { content: unknown; bytes: number }): void => {
    kept.set(id, file);
    keptBytes += file.bytes;
    for (const [oldest, { bytes }] of kept) {
      if (kept.size <= maxFiles && keptBytes <= maxBytes) break;
      kept.delete(oldest);
      keptBytes -= bytes;
    }
  };

  const read = async <T>(id: string, wanted: WantedFile<T>): Promise<T> => {
    const from = store();
    if (!from) throw missing('there is no file store');
    const packed = await from.readShared(wanted.key);
    if (!packed) throw missing(`${wanted.key} is not there`);
    const file = await parsed(wanted, packed);
    keep(id, file);
    return file.content;
  };

  return {
    async readFile<T>(wanted: WantedFile<T>): Promise<T> {
      // With the hash, so that a file is only answered to who expects this very content.
      const id = `${wanted.key} ${wanted.entry.sha256}`;
      const known = kept.get(id);
      if (known) {
        kept.delete(id);
        kept.set(id, known);
        return known.content as T;
      }
      let running = reading.get(id);
      if (!running) {
        running = read(id, wanted).finally(() => reading.delete(id));
        reading.set(id, running);
      }
      return (await running) as T;
    },
    kept: () => ({ files: kept.size, bytes: keptBytes }),
  };
}

// ---------- the files of a country ----------

const areLists = (...members: unknown[]): boolean => members.every(Array.isArray);

/** What the platform's record says of the release in use (`finder_catalogue_in_use`, migration 3902). */
export interface ReleaseInUse {
  release: string;
  /** By country, the SHA-256 of its packed index as the import wrote it. */
  index: Readonly<Record<string, string>>;
}

/** `catalogue_missing` for a country the release in use has no hash for: nothing vouches for its file. */
export function indexFile(
  { release, index }: ReleaseInUse,
  country: string,
): WantedFile<IndexFile> {
  const key = indexFileKey(release, country);
  const sha256 = Object.hasOwn(index, country) ? index[country] : undefined;
  if (!sha256) throw missing(`the release in use names no ${key}`);
  return {
    key,
    entry: { sha256 },
    isRight: (file) =>
      file.v === 1 &&
      file.release === release &&
      file.country === country &&
      areLists(file.categories, file.counts, file.squares) &&
      areLists(file.regionParts, file.postalParts, file.cityParts),
  };
}

/**
 * Whether the index of each of these countries can be read from the store and is the one `release` names,
 * by the rules of the reader. False also when the store fails or there is none: nobody can then say
 * that the reader would have an answer. Reads each file once and keeps none.
 */
export async function indexesAreRight(
  store: SharedStore | null,
  release: ReleaseInUse,
  countries: readonly string[],
): Promise<boolean> {
  try {
    for (const country of countries)
      await createCatalogueFiles(() => store).readFile(indexFile(release, country));
    return true;
  } catch {
    return false;
  }
}

type Part = { v: 1; release: string; country: string; part: number };

/** File `part` (from 1) of a list of the index. */
function partFile<T extends Part>(
  { release, country }: IndexFile,
  ranges: readonly IndexPart[],
  part: number,
  member: Exclude<keyof T, keyof Part>,
  keyOf: (release: string, country: string, part: number) => string,
): WantedFile<T> {
  const entry = ranges[part - 1];
  if (!entry) throw new RangeError(`finder catalogue: no part ${part}`);
  return {
    key: keyOf(release, country, part),
    entry,
    isRight: (file) =>
      file.v === 1 &&
      file.release === release &&
      file.country === country &&
      file.part === part &&
      areLists(file[member]),
  };
}

export const regionPartFile = (index: IndexFile, part: number): WantedFile<RegionPart> =>
  partFile<RegionPart>(index, index.regionParts, part, 'regions', regionPartKey);

export const postalPartFile = (index: IndexFile, part: number): WantedFile<PostalPart> =>
  partFile<PostalPart>(index, index.postalParts, part, 'postal', postalPartKey);

export const cityPartFile = (index: IndexFile, part: number): WantedFile<CityPart> =>
  partFile<CityPart>(index, index.cityParts, part, 'cities', cityPartKey);

/** The square at `position` of `index.squares`; its hash also stands for release and country. */
export function squareFile(index: IndexFile, position: number): WantedFile<SquareFile> {
  const entry = index.squares[position];
  if (!entry) throw new RangeError(`finder catalogue: no square ${position}`);
  return {
    key: squareFileKey(index.release, index.country, entry.key),
    entry,
    isRight: (file) => file.v === 1 && file.square === entry.key && areLists(file.places),
  };
}
