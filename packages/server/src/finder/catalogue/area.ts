// What one `FinderPlace` of a search means in the catalogue (autobuild/SPEC.md Q39.207): which
// squares hold its places, how many there are at most, and whether a place lies in it. Read from
// `index.json.gz` and only the numbered parts the area needs, never from a square.
import {
  CatalogueError,
  type CatalogueFiles,
  cityPartFile,
  indexFile,
  postalPartFile,
  type ReleaseInUse,
  regionPartFile,
  type WantedFile,
} from './files.ts';
import {
  type CataloguePlace,
  type Counts,
  compareText,
  type FinderPlace,
  foldPostal,
  foldText,
  type IndexCity,
  type IndexFile,
  type IndexPart,
  type IndexPostal,
  type IndexRegion,
} from './format.ts';

/** The index adds places up by this many characters of a folded postal code. */
const POSTAL_PREFIX = 3;
/** A radius reads all city parts of a country, for a closer count, when it has at most this many. */
const MAX_CITY_PARTS = 4;
const MAX_RADIUS_KM = 100;
const EARTH_KM = 6_371;
/** A place that names the city but no region is of a city whose box is at most this far away. */
const NEAR_CITY_KM = 25;
/** One metre more, so that rounding never loses a place on the edge of a tile or box. */
const ROUNDING_KM = 0.001;

export interface Circle {
  lat: number;
  lng: number;
  km: number;
}

/** What must be true of a place in the area; null: anything. Names and codes are folded. */
export interface AreaRule {
  /** For a city that of the city found; '': only places that name none. */
  region: string | null;
  /** Null for a radius: its circle holds places of every city and region. */
  city: string | null;
  postalPrefix: string | null;
  circle: Circle | null;
}

/** Categories with everything beneath them; null: every category. */
export type WantedCategories = ReadonlySet<string> | null;

/** Places the index has under one rule. Two parts of one area never share a place. */
export interface AreaPart {
  rule: AreaRule;
  /** Only the places within `NEAR_CITY_KM` of this box. The index cannot tell: `limit` has all. */
  near: Box | null;
  /** Never less than the places of the part in these categories. */
  limit(categories: WantedCategories): number;
}

export interface Area {
  index: IndexFile;
  /** Keys of the files that were asked for, in memory or not: the index first, then its parts. */
  files: string[];
  /**
   * One; for a city perhaps a second, its places that name no region. None when the catalogue has no
   * such region, city or postal code: then nothing lies in the area.
   */
  parts: AreaPart[];
  /** Cities of this name far apart or in different regions, when no region is given; at most 1 otherwise. */
  sameName: number;
  /** Positions in `index.squares`, in order; a square that was cut stands with all its parts. */
  squares: number[];
  /** Never less than the places of the area in these categories; see `createCatalogueReader`. */
  limit(categories: WantedCategories): number;
  /** The exact test of one place, by its own fields. */
  holds(place: CataloguePlace): boolean;
}

// ---------- what may be asked ----------

/** Throws `search_invalid` for an area that cannot be asked for. A name nobody has is no error. */
export function checkPlace({ country, city, radiusKm }: FinderPlace): void {
  const refuse = (what: string): never => {
    throw new CatalogueError('search_invalid', what);
  };
  if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country))
    refuse('a country is two capitals');
  if (radiusKm === null) return;
  if (city === null) refuse('a radius needs a city');
  if (!(typeof radiusKm === 'number' && radiusKm >= 1 && radiusKm <= MAX_RADIUS_KM))
    refuse(`a radius is 1 to ${MAX_RADIUS_KM} km`);
}

// ---------- the circle ----------

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in km (haversine). */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const north = Math.sin(radians(bLat - aLat) / 2);
  const east = Math.sin(radians(bLng - aLng) / 2);
  const h = north * north + Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * east * east;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Min lat, min lng, max lat, max lng, as in `IndexCity.box`. */
export type Box = readonly [number, number, number, number];

/** Whether a point of the box lies within the circle. */
export function touches({ lat, lng, km }: Circle, [south, west, north, east]: Box): boolean {
  const within = km + ROUNDING_KM;
  // Two points are never closer than their latitudes: rules most boxes out without a sine.
  const nearestLat = Math.max(south, Math.min(north, lat));
  if (radians(Math.abs(lat - nearestLat)) * EARTH_KM > within) return false;
  if (lng >= west && lng <= east) return true;
  // The nearest point of a box beside the middle is on its west or east edge, a piece of a meridian:
  // where the circle through the middle meets that meridian at a right angle, or at one of its ends.
  return [west, east].some((edge) => {
    const foot =
      Math.atan2(Math.sin(radians(lat)), Math.cos(radians(lat)) * Math.cos(radians(lng - edge))) *
      (180 / Math.PI);
    return [south, north, Math.max(south, Math.min(north, foot))].some(
      (at) => distanceKm(lat, lng, at, edge) <= within,
    );
  });
}

/**
 * The box with everything within `km` of it, and a little more at its corners. Its longitudes may
 * pass 180: `overlaps` goes round.
 */
function widened([south, west, north, east]: Box, km: number): Box {
  const reach = (km + ROUNDING_KM) / EARTH_KM;
  const up = reach * (180 / Math.PI);
  const [lowest, highest] = [Math.max(-90, south - up), Math.min(90, north + up)];
  // Around a pole every longitude is near.
  if (lowest === -90 || highest === 90) return [lowest, -180, highest, 180];
  const nearestPole = Math.max(Math.abs(south), Math.abs(north));
  const aside = Math.asin(Math.sin(reach) / Math.cos(radians(nearestPole))) * (180 / Math.PI);
  return [lowest, west - aside, highest, east + aside];
}

const overlaps = (a: Box, b: Box): boolean =>
  a[0] <= b[2] &&
  b[0] <= a[2] &&
  [-360, 0, 360].some((round) => a[1] + round <= b[3] && b[1] <= a[3] + round);

/** The box of a square by its key, `<zoom>-<x>-<y>` and perhaps the number of a part. */
export function boxOfSquare(key: string): Box {
  const [zoom = Number.NaN, x = Number.NaN, y = Number.NaN] = key.split('-').map(Number);
  const tiles = 2 ** zoom;
  const west = (line: number): number => (line / tiles) * 360 - 180;
  // The outermost rows reach the poles: `tileOf` puts every place beyond the map into them.
  const north = (line: number): number => {
    if (line === 0) return 90;
    if (line === tiles) return -90;
    return (Math.atan(Math.sinh(Math.PI * (1 - (2 * line) / tiles))) * 180) / Math.PI;
  };
  return [north(y + 1), west(x), north(y), west(x + 1)];
}

/** Kept as long as the index itself: a large country has thousands of squares. */
const boxesOfIndex = new WeakMap<IndexFile, Box[]>();

function boxesOf(index: IndexFile): Box[] {
  let boxes = boxesOfIndex.get(index);
  if (!boxes) {
    boxes = index.squares.map(({ key }) => boxOfSquare(key));
    boxesOfIndex.set(index, boxes);
  }
  return boxes;
}

/** Positions in `index.squares` of those that can hold a place at this point: one, or all its parts. */
export const squaresAt = (index: IndexFile, { lat, lng }: { lat: number; lng: number }): number[] =>
  boxesOf(index).flatMap((box, at) => (touches({ lat, lng, km: 0 }, box) ? [at] : []));

// ---------- sums of the index ----------

/** The places of an entry in the categories: a place counts once for each of its categories. */
export function placesIn(
  index: IndexFile,
  entry: { places: number; counts: Counts },
  categories: WantedCategories,
): number {
  if (categories === null) return entry.places;
  let sum = 0;
  for (let at = 0; at < entry.counts.length; at += 2)
    if (categories.has(index.categories[entry.counts[at] as number] as string))
      sum += entry.counts[at + 1] as number;
  return Math.min(sum, entry.places);
}

export function placesInSquares(index: IndexFile, squares: Iterable<number>): number {
  let sum = 0;
  for (const position of squares) sum += index.squares[position]?.places ?? 0;
  return sum;
}

/** A folded prefix as far as the index knows codes. */
export const cutPrefix = (prefix: string): string => prefix.slice(0, POSTAL_PREFIX);

/** The places of a city whose code begins with the folded prefix, or with its first characters. */
function placesWithCode(city: IndexCity, prefix: string): number {
  const cut = cutPrefix(prefix);
  return city.postal.reduce(
    (sum, [fold, places]) => (fold.startsWith(cut) ? sum + places : sum),
    0,
  );
}

// ---------- the area ----------

/**
 * The city meant by a name, from its entries in the order of the index. Places that name the city
 * but no region are one entry for the whole country, although they may be of several cities. When
 * its box comes near that of a city with a region, it is `loose`: perhaps its places. When it comes
 * near none, it is a city of its own. The city with more places is taken.
 */
function cityAmong(
  entries: readonly IndexCity[],
  region: string | null,
): { city: IndexCity; loose: IndexCity | null; sameName: number } | null {
  const unnamed = entries.find((entry) => entry.region === '');
  const cities = entries
    .filter((entry) => entry.region !== '' && (region === null || entry.region === region))
    .map((city) => {
      const near = unnamed && overlaps(widened(city.box, NEAR_CITY_KM), unnamed.box);
      return { city, loose: near ? unnamed : null };
    });
  if (unnamed && region === null && cities.every(({ loose }) => !loose))
    cities.push({ city: unnamed, loose: null });
  let best = cities[0];
  if (!best) return null;
  const size = ({ city, loose }: (typeof cities)[number]): number =>
    city.places + (loose?.places ?? 0);
  for (const one of cities) if (size(one) > size(best)) best = one;
  return { ...best, sameName: cities.length };
}

/** Numbers, from 1, of the parts whose range holds the fold. */
const partsWith = (parts: readonly IndexPart[], fold: string): number[] =>
  parts.flatMap(({ from, to }, at) =>
    compareText(from, fold) <= 0 && compareText(fold, to) <= 0 ? [at + 1] : [],
  );

/** Numbers, from 1, of the parts whose range holds a fold that begins with `prefix`. */
const partsBeginning = (parts: readonly IndexPart[], prefix: string): number[] =>
  parts.flatMap(({ from, to }, at) =>
    (compareText(from, prefix) <= 0 || from.startsWith(prefix)) && compareText(prefix, to) <= 0
      ? [at + 1]
      : [],
  );

/**
 * Reads what the index knows of one area:
 *
 * - country: `index.json.gz` alone; the files below are read beside it;
 * - region: its region part;
 * - city: its city part, also with a region or a postal prefix;
 * - postal prefix without a city: the postal parts that can hold it, with a region its region part;
 * - radius: the city part of its middle. The squares are found by their keys.
 *
 * Places of a city's name that name no region count as its places when they lie within 25 km of its
 * box, also when the region is given.
 *
 * A name or prefix that is empty once folded is one nobody has. A radius reaches over the border of
 * the region, which only says which city is meant; a postal prefix still narrows it.
 */
export async function areaOf(
  files: CatalogueFiles,
  inUse: ReleaseInUse,
  place: FinderPlace,
): Promise<Area> {
  checkPlace(place);
  const { country } = place;
  const asked: string[] = [];
  const read = <T>(wanted: WantedFile<T>): Promise<T> => {
    asked.push(wanted.key);
    return files.readFile(wanted);
  };
  const index = await read(indexFile(inUse, country));

  const found = (parts: AreaPart[], squares: number[], sameName = 0): Area => {
    const tests = parts.map(testOf);
    return {
      index,
      files: asked,
      parts,
      sameName,
      squares,
      limit: (categories) => parts.reduce((sum, { limit }) => sum + limit(categories), 0),
      holds: (candidate) =>
        candidate.country === country && tests.some((holds) => holds(candidate)),
    };
  };
  const nothing = (): Area => found([], []);

  const region = place.region === null ? null : foldText(place.region);
  const city = place.city === null ? null : foldText(place.city);
  const postalPrefix = place.postalPrefix === null ? null : foldPostal(place.postalPrefix);
  // '' stands in the index for places without a region or city: nobody asks for those by name.
  if (region === '' || city === '' || postalPrefix === '') return nothing();

  if (city !== null) {
    const entries: IndexCity[] = [];
    for (const part of partsWith(index.cityParts, city))
      for (const entry of (await read(cityPartFile(index, part))).cities)
        if (entry.fold === city) entries.push(entry);
    const meant = cityAmong(entries, region);
    if (!meant) return nothing();
    const { city: own, loose, sameName } = meant;

    if (place.radiusKm !== null) {
      const circle = { lat: own.lat, lng: own.lng, km: place.radiusKm };
      const squares = boxesOf(index).flatMap((box, at) => (touches(circle, box) ? [at] : []));
      const places = placesInSquares(index, squares);
      const limit = (categories: WantedCategories): number =>
        Math.min(places, placesIn(index, index, categories));
      const rule = { region: null, city: null, postalPrefix, circle };
      return found([{ rule, near: null, limit }], squares, sameName);
    }

    const parts: AreaPart[] = [];
    const squares = new Set<number>();
    const take = (entry: IndexCity, near: Box | null): void => {
      const coded = postalPrefix === null ? entry.places : placesWithCode(entry, postalPrefix);
      if (coded === 0) return;
      parts.push({
        rule: { region: entry.region, city, postalPrefix, circle: null },
        near,
        limit: (categories) => Math.min(coded, placesIn(index, entry, categories)),
      });
      const wide = near && widened(near, NEAR_CITY_KM);
      for (const at of entry.squares)
        if (!wide || overlaps(wide, boxesOf(index)[at] as Box)) squares.add(at);
    };
    take(own, null);
    if (loose) take(loose, own.box);
    if (parts.length === 0) return nothing();
    return found(
      parts,
      [...squares].sort((a, b) => a - b),
      sameName,
    );
  }

  let inRegion: IndexRegion | null = null;
  if (region !== null) {
    for (const part of partsWith(index.regionParts, region))
      for (const entry of (await read(regionPartFile(index, part))).regions)
        if (entry.fold === region) inRegion = entry;
    if (!inRegion) return nothing();
  }
  let withCode: IndexPostal[] | null = null;
  if (postalPrefix !== null) {
    withCode = [];
    const cut = cutPrefix(postalPrefix);
    for (const part of partsBeginning(index.postalParts, cut))
      for (const entry of (await read(postalPartFile(index, part))).postal)
        if (entry.fold.startsWith(cut)) withCode.push(entry);
    if (withCode.length === 0) return nothing();
  }

  const codeSquares = withCode && new Set(withCode.flatMap(({ squares }) => squares));
  const squares = (inRegion?.squares ?? index.squares.map((_, position) => position)).filter(
    (position) => codeSquares?.has(position) ?? true,
  );
  const limit = (categories: WantedCategories): number =>
    Math.min(
      placesIn(index, inRegion ?? index, categories),
      withCode?.reduce((sum, entry) => sum + placesIn(index, entry, categories), 0) ??
        Number.POSITIVE_INFINITY,
    );
  const rule = { region, city: null, postalPrefix, circle: null };
  return found([{ rule, near: null, limit }], squares);
}

/** Whether a name is the wanted one: places repeat few names, so each is folded once. */
function isNamed(wanted: string | null): (name: string | null) => boolean {
  if (wanted === null) return () => true;
  const known = new Map<string | null, boolean>();
  return (name) => {
    let answer = known.get(name);
    if (answer === undefined) {
      answer = foldText(name ?? '') === wanted;
      known.set(name, answer);
    }
    return answer;
  };
}

/** The exact test of a part. It keeps the names it saw, so it lives no longer than its area. */
function testOf({ rule, near }: AreaPart): (place: CataloguePlace) => boolean {
  const { postalPrefix, circle } = rule;
  const inRegion = isNamed(rule.region);
  const inCity = isNamed(rule.city);
  return ({ region, city, postalCode, lat, lng }) =>
    (circle === null || distanceKm(circle.lat, circle.lng, lat, lng) <= circle.km) &&
    inRegion(region) &&
    inCity(city) &&
    (postalPrefix === null || foldPostal(postalCode ?? '').startsWith(postalPrefix)) &&
    (near === null || touches({ lat, lng, km: NEAR_CITY_KM }, near));
}

/**
 * `part.limit`, and for a radius in a country with few city parts the smaller of it and the sum of
 * the cities (and of the places without one) whose box touches the circle. That reads all the city
 * parts, so it is for counting only.
 */
export async function closerLimit(
  files: CatalogueFiles,
  index: IndexFile,
  { rule, limit }: AreaPart,
  categories: WantedCategories,
): Promise<number> {
  const most = limit(categories);
  if (!rule.circle || index.cityParts.length > MAX_CITY_PARTS) return most;
  const { circle, postalPrefix } = rule;
  let sum = 0;
  for (let part = 1; part <= index.cityParts.length; part += 1)
    for (const city of (await files.readFile(cityPartFile(index, part))).cities)
      if (touches(circle, city.box)) {
        const places = placesIn(index, city, categories);
        sum +=
          postalPrefix === null ? places : Math.min(places, placesWithCode(city, postalPrefix));
      }
  return Math.min(most, sum);
}
