// The files of the shared catalogue of places (docs/design/part-39.md 9.2, autobuild/SPEC.md Q39.203
// to Q39.207): their types, their keys, and the folding of names and postal codes. The import
// (tools/finder) writes them and the server reads them, both through this file.
//
// A release has, per country, one file per square, the numbered parts of three lists (regions,
// postal codes, cities) and `index.json.gz`, which names all the others. No file is larger than
// `MAX_FILE_BYTES` unpacked.

/** A square holds at most this many places; one with more is cut. */
export const MAX_SQUARE_PLACES = 5_000;
/** Squares are web-map tiles between these two zooms. */
export const MIN_ZOOM = 8;
export const MAX_ZOOM = 14;
/** The size of any file of the catalogue, unpacked: 4 MiB. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/**
 * The form of the ids of the open data, a UUID in small letters: all 18.6 million of three of the 16
 * files of release 2026-12-16.0 have it (docs/research/finder-places.md, "Ids"). The import takes an
 * id as it is; this is for an id that a person typed.
 */
const PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isPlaceId = (id: string): boolean => PLACE_ID.test(id);

export interface CataloguePlace {
  /** Stable over releases; `isPlaceId`. */
  id: string;
  name: string;
  category: string;
  otherCategories: string[];
  country: string;
  region: string | null;
  city: string | null;
  postalCode: string | null;
  street: string | null;
  lat: number;
  lng: number;
  site: string | null;
  phone: string | null;
  /** Thousandths. */
  confidence: number;
  source: 'overture';
}

export interface FinderPlace {
  country: string;
  region: string | null;
  city: string | null;
  postalPrefix: string | null;
  /** Around the middle of the city. 1 to 100, only with a city. */
  radiusKm: number | null;
}

export interface CatalogueReader {
  release(): Promise<string | null>;
  /** Without reading the files: from the index of the country. */
  count(search: { categories: string[]; places: FinderPlace[] }): Promise<number>;
  /**
   * At most 500 places a page, always in the same order for one release and salt, without those staff
   * took out of the catalogue.
   */
  page(
    search: { categories: string[]; places: FinderPlace[] },
    salt: string,
    cursor: string | null,
  ): Promise<{ places: CataloguePlace[]; next: string | null }>;
}

export interface SquareFile {
  v: 1;
  square: string;
  /** Ordered by id. */
  places: CataloguePlace[];
}

/** Flat pairs: position in `IndexFile.categories`, number of places. */
export type Counts = number[];

export interface IndexSquare {
  key: string;
  places: number;
  /** Bytes and hash of the packed file. */
  bytes: number;
  sha256: string;
}

export interface IndexFile {
  v: 1;
  release: string;
  country: string;
  places: number;
  /** Sorted; the own and the other categories of the places. */
  categories: string[];
  /** The whole country. */
  counts: Counts;
  /** Sorted by key. */
  squares: IndexSquare[];
  regionParts: IndexPart[];
  postalParts: IndexPart[];
  cityParts: IndexPart[];
}

/**
 * One numbered file of a list: the folds in it, both ends included; ranges of a list never overlap.
 * Bytes and hash of the packed file.
 */
export interface IndexPart {
  from: string;
  to: string;
  bytes: number;
  sha256: string;
}

export interface IndexRegion {
  name: string;
  /** '' = places without a region. */
  fold: string;
  places: number;
  counts: Counts;
  /** Positions in `IndexFile.squares`. */
  squares: number[];
}

export interface RegionPart {
  v: 1;
  release: string;
  country: string;
  part: number;
  /** By fold. */
  regions: IndexRegion[];
}

/**
 * The places whose code begins with `fold`: the first 3 characters of `foldPostal`. No entry for
 * places without a code.
 */
export interface IndexPostal {
  fold: string;
  places: number;
  counts: Counts;
  /** Positions in `IndexFile.squares`. */
  squares: number[];
}

export interface PostalPart {
  v: 1;
  release: string;
  country: string;
  part: number;
  /** By fold. */
  postal: IndexPostal[];
}

export interface IndexCity {
  name: string;
  /** '' = places without a city. */
  fold: string;
  /** Folded, '' when none. */
  region: string;
  /** The middle: median of its places. */
  lat: number;
  lng: number;
  /** Min lat, min lng, max lat, max lng. */
  box: [number, number, number, number];
  places: number;
  counts: Counts;
  /** First 3 characters of `foldPostal`, number of places. */
  postal: [string, number][];
  /** Positions in `IndexFile.squares`. */
  squares: number[];
}

export interface CityPart {
  v: 1;
  release: string;
  country: string;
  part: number;
  cities: IndexCity[];
}

const ROOT = 'p/finder/places';
const RELEASE = /^20\d\d-\d\d-\d\d\.\d{1,3}$/;
const COUNTRY = /^[A-Z]{2}$/;
const WHOLE = '(0|[1-9]\\d{0,4})';
/** `<zoom>-<x>-<y>`, and `-1`, `-2`, ... for the parts of a square that is cut by id. */
const SQUARE = new RegExp(`^([1-9]\\d?)-${WHOLE}-${WHOLE}(?:-[1-9]\\d{0,5})?$`);

const refuse = (what: string, value: unknown): never => {
  throw new Error(`finder catalogue: not a ${what}: ${JSON.stringify(value)}`);
};

function isSquare(square: string): boolean {
  const [, zoom, x, y] = SQUARE.exec(square) ?? [];
  const z = Number(zoom);
  return z >= MIN_ZOOM && z <= MAX_ZOOM && Number(x) < 2 ** z && Number(y) < 2 ** z;
}

/** Every key begins here, and every part of it has been checked, so none leaves `ROOT`. */
function fileKey(release: string, country: string, file: string): string {
  if (typeof release !== 'string' || !RELEASE.test(release)) refuse('release', release);
  if (typeof country !== 'string' || !COUNTRY.test(country)) refuse('country', country);
  return `${ROOT}/${release}/${country}/${file}.json.gz`;
}

function partKey(release: string, country: string, list: string, part: number): string {
  if (!Number.isSafeInteger(part) || part < 1) refuse('part', part);
  return fileKey(release, country, `${list}-${part}`);
}

export function squareFileKey(release: string, country: string, square: string): string {
  if (typeof square !== 'string' || !isSquare(square)) refuse('square', square);
  return fileKey(release, country, square);
}

export const indexFileKey = (release: string, country: string): string =>
  fileKey(release, country, 'index');

export const regionPartKey = (release: string, country: string, part: number): string =>
  partKey(release, country, 'regions', part);

export const postalPartKey = (release: string, country: string, part: number): string =>
  partKey(release, country, 'postal', part);

export const cityPartKey = (release: string, country: string, part: number): string =>
  partKey(release, country, 'index', part);

/** Combining marks, as fixed ranges: a class such as \p{M} grows with the Unicode version of Node. */
const MARKS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe00-\ufe0f\ufe20-\ufe2f]/g;
/**
 * Characters that are not seen: the soft hyphen, the zero-width space and joiners, marks of direction.
 * Fixed for the same reason; \p{Cf} also has signs of some scripts that are seen.
 */
const UNSEEN = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
/**
 * Space and punctuation; `$+<=>^|~` and the backtick are punctuation in ASCII but not in \p{P}, and
 * U+02BB to U+02BF (the okina and the apostrophes beside it) count as letters, but `'` is typed for them.
 */
const BREAKS = /[\s\p{P}\u02bb-\u02bf$+<=>^`|~]+/gu;

/**
 * A name as it is compared: lower case, without the marks of letters (`ø æ å ä ö` are `o ae a a o`,
 * `œ đ ð ł` are `oe d d l`) and without characters that are not seen, every run of space and
 * punctuation one space. The same in every locale.
 */
export function foldText(text: string): string {
  return text
    .replace(UNSEEN, '')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFKD')
    .replace(MARKS, '')
    .replaceAll('ø', 'o')
    .replaceAll('æ', 'ae')
    .replaceAll('œ', 'oe')
    .replace(/[đð]/g, 'd')
    .replaceAll('ł', 'l')
    .normalize('NFC')
    .replace(BREAKS, ' ')
    .trim();
}

/**
 * A postal code as it is compared: `foldText`, and a code of digits alone loses its spaces, so that
 * `111 22` and `11122` are one. Others keep them: `E1 6AN` without its space would begin as `E16 4AA`.
 */
export function foldPostal(code: string): string {
  const fold = foldText(code);
  return /^[0-9 ]+$/.test(fold) ? fold.replaceAll(' ', '') : fold;
}

const isHigh = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The order of every list of the catalogue: by code point, the same on every machine. (`<` compares
 * code units, which puts U+10000 and above before U+E000.)
 */
export function compareText(a: string, b: string): -1 | 0 | 1 {
  if (a === b) return 0;
  let at = 0;
  while (at < a.length && a.charCodeAt(at) === b.charCodeAt(at)) at += 1;
  // The first difference is the second half of a code point: compare the whole of it.
  if (
    at > 0 &&
    isHigh(a.charCodeAt(at - 1)) &&
    (isLow(a.charCodeAt(at)) || isLow(b.charCodeAt(at)))
  )
    at -= 1;
  return (a.codePointAt(at) ?? -1) < (b.codePointAt(at) ?? -1) ? -1 : 1;
}
