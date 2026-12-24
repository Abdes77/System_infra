// The reader of the shared catalogue of places: how many places a search has, from the index alone,
// and the places in pages (autobuild/SPEC.md Q39.206, Q39.207). One reader serves every tenant: it
// holds files of the catalogue and nothing of who asked or for what.
import { platformApi } from '@erp/db';
import { objectStore } from '../../adapters/object-store.ts';
import {
  type AreaPart,
  areaOf,
  checkPlace,
  closerLimit,
  cutPrefix,
  placesIn,
  placesInSquares,
  squaresAt,
  type WantedCategories,
} from './area.ts';
import { withChildren } from './categories.ts';
import {
  CatalogueError,
  type CatalogueFiles,
  createCatalogueFiles,
  indexFile,
  type ReleaseInUse,
  type SharedStore,
  squareFile,
} from './files.ts';
import { type CatalogueReader, compareText, type FinderPlace, foldText } from './format.ts';
import { pageOf } from './page.ts';

const MAX_PLACES = 100;
const MAX_CATEGORIES = 400;

export interface PlaceDescription {
  /**
   * Whether the catalogue has the region, the city and the postal code (its first 3 characters; with
   * a radius the code is not looked up).
   */
  known: boolean;
  /**
   * How many cities have this name, in different regions or far apart. Over 1: the largest was taken,
   * and a region would say which is meant. 1 when the region is given, 0 without a (known) city.
   */
  sameName: number;
  /** As `count` without categories. */
  places: number;
}

export interface PlaceDescriber {
  describePlace(place: FinderPlace): Promise<PlaceDescription>;
}

export interface PlaceFinder {
  /**
   * Whether the release in use has the place of this id at this position; also one that staff took out.
   * The files are not found by id, so the position must be the one the catalogue has (a metre is let
   * go): `false` says nothing of a place of that id elsewhere. Reads the index of the country and the
   * square there; errors as those of `page`.
   */
  holdsPlace(place: { id: string; country: string; lat: number; lng: number }): Promise<boolean>;
}

export interface CatalogueReaderOptions {
  /** Default: `objectStore()`, asked anew for every file. Null: no store. */
  store?: SharedStore | null;
  /**
   * The release in use and the hashes of its index files; default: the platform's record
   * (`finder_catalogue_in_use`). Asked anew by every call.
   */
  inUse?: () => Promise<ReleaseInUse | null>;
  /**
   * Those of these place ids, at most 500, that staff took out of the catalogue; default: the
   * platform's record (`finder_removed`). Asked by every page for its own places; never kept.
   */
  removed?: (ids: string[]) => Promise<string[]>;
}

function checkSearch({ categories, places }: { categories: string[]; places: FinderPlace[] }) {
  if (places.length > MAX_PLACES)
    throw new CatalogueError('search_invalid', `more than ${MAX_PLACES} places`);
  if (categories.length > MAX_CATEGORIES)
    throw new CatalogueError('search_invalid', `more than ${MAX_CATEGORIES} categories`);
  for (const place of places) checkPlace(place);
}

/** Whether all places `a` counts are also counted by `b`: codes as far as the index knows them. */
function isWithin({ rule: a }: AreaPart, { rule: b }: AreaPart): boolean {
  return (
    (b.region === null || a.region === b.region) &&
    (b.city === null || a.city === b.city) &&
    (b.postalPrefix === null ||
      (a.postalPrefix !== null &&
        cutPrefix(a.postalPrefix).startsWith(cutPrefix(b.postalPrefix)))) &&
    (b.circle === null ||
      (a.circle !== null &&
        a.circle.lat === b.circle.lat &&
        a.circle.lng === b.circle.lng &&
        a.circle.km <= b.circle.km))
  );
}

/**
 * The parts that lie in no other one; of equal ones the first. What a part is near to plays no role:
 * its `limit` has the places near and far.
 */
function outermost(parts: AreaPart[]): AreaPart[] {
  return parts.filter(
    (part, at) =>
      !parts.some(
        (other, n) => n !== at && isWithin(part, other) && (n < at || !isWithin(other, part)),
      ),
  );
}

async function countCountry(
  files: CatalogueFiles,
  inUse: ReleaseInUse,
  country: string,
  places: FinderPlace[],
  categories: WantedCategories,
): Promise<number> {
  // One after the other, in the order of the parts, which is that of the folded names: so a part is
  // read once and few are in memory together.
  const folds = new Map(places.map((place) => [place, foldText(place.city ?? '')]));
  const foldOf = (place: FinderPlace): string => folds.get(place) ?? '';
  const sorted = [...places].sort((a, b) => compareText(foldOf(a), foldOf(b)));
  const parts: AreaPart[] = [];
  const squares = new Set<number>();
  for (const place of sorted) {
    const area = await areaOf(files, inUse, place);
    parts.push(...area.parts);
    for (const position of area.squares) squares.add(position);
  }
  if (parts.length === 0) return 0;

  const index = await files.readFile(indexFile(inUse, country));
  let sum = 0;
  for (const part of outermost(parts)) sum += await closerLimit(files, index, part, categories);
  return Math.min(sum, placesInSquares(index, squares), placesIn(index, index, categories));
}

/**
 * A `CatalogueReader`. In a search an empty list of categories means every category; a category
 * means it and everything beneath it; a place counts by its own and its other categories.
 *
 * `count` reads the index of each country and the parts its areas need, never a square. The answer
 * is never lower than the number of places `page` gives; places staff took out of the catalogue still
 * count in it. But for those it is
 *
 * - exact for one country, region or city (without radius and postal prefix) with no category or
 *   with one that has none beneath it, and as exact for a postal prefix of at most 3 characters
 *   without region and city. A city has places of its name that name no region when they lie within
 *   25 km of it; if others of them lie farther away, it is an upper limit too;
 * - otherwise an upper limit. With several categories a place counts once for each it has. Of a
 *   postal prefix only the first 3 characters count; with a region or city it is the smaller of the
 *   two sums. A radius counts the places of all squares it touches, in a country with at most 4 city
 *   parts at most those of the cities whose surroundings it touches: with a category it is only a
 *   ROUGH upper limit in a country with more (the US and France);
 * - never above the total of an area, of the squares of all areas, or of the country. An area that
 *   lies in another of the search (a city in a chosen region, the same city twice) counts once;
 *   areas that only overlap (two circles) may count what they share twice.
 *
 * A `count` or `describePlace` that runs alone reads no file twice, so at most the index and the parts
 * of each country it names: 47 files for all eight open countries of release 2026-12-16.0 (8 indexes,
 * 8 region, 8 postal and 23 city parts; docs/research/finder-places.md, "Packed"), 10 for the largest,
 * the US. A country that is not in the release costs no read. Beside other calls a part may leave the
 * memory and be read again.
 *
 * `page` gives every place of the search once, at most 500 a page, always in the same order for one
 * release and salt. A page ends at 500 places or when the call has asked for 8 files, index and
 * parts counted, and reads at least one square. **So a page may hold few places, or none, and still
 * have a `next`: a caller must not stop at an empty page.** `next` is null exactly when nothing is
 * left to look at. A place staff took out is left out from the moment it is listed, also when its file
 * is in memory: every page asks for its own places before it is given, and an error of that question
 * is an error of the page. The page is then shorter; order, cursor and `next` stay as they are. A
 * removal that names only a dataset and its record is not seen here: the next import leaves it out.
 * A cursor of an older release starts the walk of the release in use from the
 * front, so places may come again then.
 *
 * `catalogue_missing` when there is no release or no store, for a country the release in use has no
 * hash of an index for, and when the store says that a file is not there or gives one that is not the
 * right one, the index included;
 * `search_invalid` for more than 100 places or 400 categories, an area that cannot be asked for, or
 * a salt that is not 1 to 200 characters; `cursor_invalid` for a cursor that is damaged or of
 * another search or salt. A region, city or code nobody has gives nothing.
 *
 * What the store or the platform's record throws passes through as it is. **A missing file can
 * come that way too**: the app's key may only read, so S3 answers 403 for a file that is not there,
 * and that is an `ObjectStoreError` `store_failed`, as for any refusal: the store did not say that
 * there is no file. A caller handles both errors; neither is ever an empty answer.
 */
export function createCatalogueReader({
  store,
  inUse = () => platformApi().finder_catalogue_in_use(),
  removed = (ids) => platformApi().finder_removed(ids),
}: CatalogueReaderOptions = {}): CatalogueReader & PlaceDescriber & PlaceFinder {
  const files = createCatalogueFiles(() => (store === undefined ? objectStore() : store));

  /** Asked once per call, so that one answer never comes from two releases. */
  const releaseInUse = async (): Promise<ReleaseInUse> => {
    const release = await inUse();
    if (!release) throw new CatalogueError('catalogue_missing', 'no release is in use');
    return release;
  };

  return {
    release: async () => (await inUse())?.release ?? null,

    async count(search) {
      checkSearch(search);
      const release = await releaseInUse();
      const categories = search.categories.length === 0 ? null : withChildren(search.categories);
      const byCountry = new Map<string, FinderPlace[]>();
      for (const place of search.places) {
        const own = byCountry.get(place.country);
        if (own) own.push(place);
        else byCountry.set(place.country, [place]);
      }
      let sum = 0;
      for (const [country, places] of byCountry)
        sum += await countCountry(files, release, country, places, categories);
      return sum;
    },

    async page(search, salt, cursor) {
      checkSearch(search);
      const page = await pageOf(files, releaseInUse, search, salt, cursor);
      if (page.places.length === 0) return page;
      // Last, so that a place listed while the files were read is left out too.
      const gone = new Set(await removed(page.places.map(({ id }) => id)));
      return { places: page.places.filter(({ id }) => !gone.has(id)), next: page.next };
    },

    async describePlace(place) {
      checkPlace(place);
      const release = await releaseInUse();
      const { parts, sameName } = await areaOf(files, release, place);
      const places = await countCountry(files, release, place.country, [place], null);
      return { known: parts.length > 0, sameName, places };
    },

    async holdsPlace({ id, country, lat, lng }) {
      const index = await files.readFile(indexFile(await releaseInUse(), country));
      for (const position of squaresAt(index, { lat, lng })) {
        const { places } = await files.readFile(squareFile(index, position));
        if (places.some((place) => place.id === id)) return true;
      }
      return false;
    },
  };
}

let shared: ReturnType<typeof createCatalogueReader> | undefined;

/** The one reader of this process. */
export function catalogueReader(): ReturnType<typeof createCatalogueReader> {
  shared ??= createCatalogueReader();
  return shared;
}

/** What the catalogue in use has of an area, for the check of a plan. */
export const describePlace = (place: FinderPlace): Promise<PlaceDescription> =>
  catalogueReader().describePlace(place);
