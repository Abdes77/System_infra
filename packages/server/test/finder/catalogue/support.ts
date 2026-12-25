// Helpers of the tests of the catalogue reader (TLFCS08): a file store in memory that records what
// was asked of it, the invented catalogue in it with all its places, a plain loop that finds the
// places of a search without the index, and seeded searches.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { writeInventedCatalogue } from '../../../../../tools/finder/invented/catalogue.mjs';
import { pack, tileOf } from '../../../../../tools/finder/squares.mjs';
import { CATALOGUE_CATEGORIES } from '../../../src/finder/catalogue/categories';
import type { ReleaseInUse, SharedStore } from '../../../src/finder/catalogue/files';
import {
  type CataloguePlace,
  cityPartKey,
  compareText,
  type FinderPlace,
  foldPostal,
  foldText,
  type IndexCity,
  indexFileKey,
  MIN_ZOOM,
  postalPartKey,
  regionPartKey,
  type SquareFile,
} from '../../../src/finder/catalogue/format';

// ---------- the store ----------

export interface MemoryStore extends SharedStore {
  files: Map<string, Uint8Array>;
  /** Every key that was asked for, in order. */
  asked: string[];
}

export function memoryStore(files: Iterable<[string, Uint8Array]> = []): MemoryStore {
  const store: MemoryStore = {
    files: new Map(files),
    asked: [],
    async readShared(key) {
      store.asked.push(key);
      return store.files.get(key) ?? null;
    },
  };
  return store;
}

/**
 * The release in use as the platform's record has it: the hash of each index file in the store. A file
 * that changes there later is taken for what was imported, so that a test comes to the checks behind
 * the hash; one that is deleted keeps its hash. `files.test.ts` has the cases of a wrong hash.
 */
export function inUseOf(store: MemoryStore, release: string): () => Promise<ReleaseInUse> {
  const index: Record<string, string> = {};
  const look = () => {
    for (const [key, bytes] of store.files) {
      const [, of, country] =
        /^p\/finder\/places\/([^/]+)\/([^/]+)\/index\.json\.gz$/.exec(key) ?? [];
      if (of === release && country)
        index[country] = createHash('sha256').update(bytes).digest('hex');
    }
  };
  look();
  return async () => {
    look();
    return { release, index: { ...index } };
  };
}

/** The options of a reader of `release` in the store, with nothing taken out of the catalogue. */
export const readerOptions = (store: MemoryStore, release: string) => ({
  store,
  inUse: inUseOf(store, release),
  removed: async (): Promise<string[]> => [],
});

/** The last part of a key without its ending: `index`, `regions-1`, `8-140-75`. */
export const fileName = (key: string): string => key.replace(/^.*\//, '').replace('.json.gz', '');

/** The file at `key` with its content changed. */
export function rewrite(store: MemoryStore, key: string, change: (file: never) => unknown): void {
  const bytes = store.files.get(key);
  if (!bytes) throw new Error(`no file ${key}`);
  const file = JSON.parse(gunzipSync(bytes).toString('utf8')) as never;
  store.files.set(key, gzipSync(JSON.stringify(change(file))));
}

/** A packed file, and what an index says of it. */
export function packed(content: unknown): {
  bytes: Uint8Array;
  entry: { bytes: number; sha256: string };
} {
  const { bytes, sha256 } = pack(JSON.stringify(content));
  return { bytes, entry: { bytes: bytes.length, sha256 } };
}

// ---------- the invented catalogue ----------

/** A place and the name of the square its file is of. */
export type SquaredPlace = CataloguePlace & { square: string };

export interface Invented {
  release: string;
  countries: string[];
  files: Map<string, Uint8Array>;
  places: SquaredPlace[];
}

export function inventedCatalogue(places = 2_000): Invented {
  const dir = mkdtempSync(join(tmpdir(), 'erp-finder-'));
  try {
    const { release, countries } = writeInventedCatalogue(dir, { places });
    const files = new Map<string, Uint8Array>();
    const all: SquaredPlace[] = [];
    for (const country of countries) {
      const folder = `p/finder/places/${release}/${country}`;
      for (const file of readdirSync(join(dir, folder)).sort()) {
        const bytes = new Uint8Array(readFileSync(join(dir, folder, file)));
        files.set(`${folder}/${file}`, bytes);
        if (!/^\d/.test(file)) continue;
        const { square, places: own } = JSON.parse(gunzipSync(bytes).toString()) as SquareFile;
        for (const place of own) all.push({ ...place, square });
      }
    }
    return { release, countries, files, places: all };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- the plain loop ----------

const childrenOf = new Map<string, string[]>();
for (const { key, parent } of CATALOGUE_CATEGORIES)
  if (parent) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), key]);

export const hasChildren = (category: string): boolean => childrenOf.has(category);

/** The key and all beneath it, not by the code under test. */
export const beneath = (key: string): string[] => [
  key,
  ...(childrenOf.get(key) ?? []).flatMap(beneath),
];

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  const upper = sorted[half] as number;
  return sorted.length % 2 ? upper : ((sorted[half - 1] as number) + upper) / 2;
};

/** Great-circle distance by the angle between two vectors: another formula than the reader's. */
export function plainDistanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const vector = (lat: number, lng: number): [number, number, number] => {
    const [a, b] = [(lat * Math.PI) / 180, (lng * Math.PI) / 180];
    return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
  };
  const [ax, ay, az] = vector(aLat, aLng);
  const [bx, by, bz] = vector(bLat, bLng);
  const cross = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  return 6_371 * Math.atan2(cross, ax * bx + ay * by + az * bz);
}

/** The plain loop folds the same few thousand names for every search: each is folded once. */
const folded = (fold: (text: string) => string) => {
  const known = new Map<string, string>();
  return (text: string | null): string => {
    const given = text ?? '';
    let answer = known.get(given);
    if (answer === undefined) {
      answer = fold(given);
      known.set(given, answer);
    }
    return answer;
  };
};
const nameOf = folded(foldText);
const codeOf = folded(foldPostal);

/** Tells whether a place lies within 25 km of the box around the others. */
function nearTo(others: readonly CataloguePlace[]): (place: CataloguePlace) => boolean {
  const lats = others.map(({ lat }) => lat);
  const lngs = others.map(({ lng }) => lng);
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const [west, east] = [Math.min(...lngs), Math.max(...lngs)];
  return ({ lat, lng }) => {
    const nearestLat = Math.max(south, Math.min(north, lat));
    const nearestLng = Math.max(west, Math.min(east, lng));
    return plainDistanceKm(lat, lng, nearestLat, nearestLng) <= 25;
  };
}

/** The places of one area, found by looking at every place of the catalogue. */
export function plainArea<P extends CataloguePlace>(all: readonly P[], area: FinderPlace): P[] {
  let own = all.filter(({ country }) => country === area.country);
  const region = area.region === null ? null : foldText(area.region);
  if (area.city !== null) {
    const city = foldText(area.city);
    const groups = new Map<string, P[]>();
    for (const place of own) {
      if (nameOf(place.city) !== city) continue;
      const its = nameOf(place.region);
      const group = groups.get(its);
      if (group) group.push(place);
      else groups.set(its, [place]);
    }
    // Each city with a region, and the places that name none and lie near it; those near no city.
    const without = groups.get('') ?? [];
    let alone = without;
    groups.delete('');
    const cities: { named: P[]; all: P[] }[] = [];
    for (const [, named] of [...groups].sort((a, b) => compareText(a[0], b[0]))) {
      const near = without.filter(nearTo(named));
      alone = alone.filter((place) => !near.includes(place));
      cities.push({ named, all: [...named, ...near] });
    }
    const wanted =
      region === null
        ? cities
        : cities.filter(({ named }) => nameOf(named[0]?.region ?? '') === region);
    if (region === null) wanted.push({ named: alone, all: alone });
    const { named: middle, all: largest } = wanted.sort(
      (a, b) => b.all.length - a.all.length,
    )[0] ?? { named: [], all: [] };
    if (area.radiusKm === null) own = largest;
    else {
      const km = area.radiusKm;
      const lat = median(middle.map((place) => place.lat));
      const lng = median(middle.map((place) => place.lng));
      own = own.filter((place) => plainDistanceKm(lat, lng, place.lat, place.lng) <= km);
    }
  } else if (region !== null) own = own.filter((place) => nameOf(place.region) === region);
  if (area.postalPrefix !== null) {
    const prefix = foldPostal(area.postalPrefix);
    own = own.filter((place) => codeOf(place.postalCode).startsWith(prefix));
  }
  return own;
}

export interface Search {
  categories: string[];
  places: FinderPlace[];
}

/** The places of a search, each once. */
export function plainSearch(all: readonly SquaredPlace[], search: Search): SquaredPlace[] {
  const wanted = new Set(search.categories.flatMap(beneath));
  const isWanted = ({ category, otherCategories }: CataloguePlace): boolean =>
    search.categories.length === 0 || [category, ...otherCategories].some((c) => wanted.has(c));
  const found = new Map<string, SquaredPlace>();
  for (const area of search.places)
    for (const place of plainArea(all, area)) if (isWanted(place)) found.set(place.id, place);
  return [...found.values()];
}

// ---------- seeded searches ----------

/** mulberry32, as in tools/finder/invented/rows.mjs. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const area = (country: string, members: Partial<FinderPlace> = {}): FinderPlace => ({
  country,
  region: null,
  city: null,
  postalPrefix: null,
  radiusKm: null,
  ...members,
});

export const AREA_KINDS = [
  'country',
  'region',
  'code',
  'code in a region',
  'city',
  'city in a region',
  'code in a city',
  'radius',
  'code in a radius',
] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

/** An area of the kind that has at least one place: made from a place of the catalogue. */
export function seededArea(
  all: readonly CataloguePlace[],
  kind: AreaKind,
  random: () => number,
): FinderPlace {
  for (;;) {
    const place = all[Math.floor(random() * all.length)] as CataloguePlace;
    const { country, region, city, postalCode } = place;
    if (!region || !city || !postalCode) continue;
    const postalPrefix = postalCode.slice(0, 1 + Math.floor(random() * 5));
    const radiusKm = 1 + Math.floor(random() ** 2 * 100);
    switch (kind) {
      case 'country':
        return area(country);
      case 'region':
        return area(country, { region });
      case 'code':
        return area(country, { postalPrefix });
      case 'code in a region':
        return area(country, { region, postalPrefix });
      case 'city':
        return area(country, { city });
      case 'city in a region':
        return area(country, { city, region });
      case 'code in a city':
        return area(country, { city, region: random() < 0.5 ? region : null, postalPrefix });
      case 'radius':
        return area(country, { city, radiusKm });
      case 'code in a radius':
        return area(country, { city, radiusKm, postalPrefix });
    }
  }
}

// ---------- an index made by hand ----------

export const HAND_RELEASE = '2026-12-16.0';
export const HAND_CITIES = 16;

/**
 * A country with one city in each of 16 city parts, 2 postal parts (codes `1..` and `2..`) and 1
 * region part. City `n` (0 to 15) is `City <letter>` in region `North` (even) or `South`, at
 * latitude 40 and longitude -120 + 3n; its 10 places have the code `<1 or 2><n in two digits>` and
 * lie in a square of their own. There are no square files: whoever asks for one finds nothing.
 */
export function handmadeCatalogue(): { files: Map<string, Uint8Array>; cities: IndexCity[] } {
  const country = 'US';
  const release = HAND_RELEASE;
  const files = new Map<string, Uint8Array>();
  const header = { v: 1, release, country } as const;
  const write = (key: string, content: unknown) => {
    const { bytes, entry } = packed(content);
    files.set(key, bytes);
    return entry;
  };

  const cities = Array.from({ length: HAND_CITIES }, (_, n): IndexCity => {
    const [lat, lng] = [40, -120 + 3 * n];
    return {
      name: `City ${String.fromCharCode(65 + n)}`,
      fold: `city ${String.fromCharCode(97 + n)}`,
      region: n % 2 ? 'south' : 'north',
      lat,
      lng,
      box: [lat - 0.01, lng - 0.01, lat + 0.01, lng + 0.01],
      places: 10,
      counts: [0, 10],
      postal: [[`${n < 8 ? 1 : 2}${String(n).padStart(2, '0')}`, 10]],
      squares: [n],
    };
  });
  const squares = cities.map(({ lat, lng }) => {
    const { x, y } = tileOf(lat, lng, MIN_ZOOM);
    return { key: `${MIN_ZOOM}-${x}-${y}`, places: 10, bytes: 1, sha256: '0'.repeat(64) };
  });

  const cityParts = cities.map((city, n) => ({
    from: city.fold,
    to: city.fold,
    ...write(cityPartKey(release, country, n + 1), { ...header, part: n + 1, cities: [city] }),
  }));
  const postalParts = [cities.slice(0, 8), cities.slice(8)].map((own, n) => {
    const postal = own.map(({ postal: [code], counts, squares: at }) => ({
      fold: code?.[0] ?? '',
      places: 10,
      counts,
      squares: at,
    }));
    return {
      from: postal[0]?.fold ?? '',
      to: postal.at(-1)?.fold ?? '',
      ...write(postalPartKey(release, country, n + 1), { ...header, part: n + 1, postal }),
    };
  });
  const regions = ['north', 'south'].map((fold, n) => ({
    name: fold,
    fold,
    places: 80,
    counts: [0, 80],
    squares: cities.flatMap((_, at) => (at % 2 === n ? [at] : [])),
  }));
  const regionParts = [
    {
      from: 'north',
      to: 'south',
      ...write(regionPartKey(release, country, 1), { ...header, part: 1, regions }),
    },
  ];
  write(indexFileKey(release, country), {
    ...header,
    places: 160,
    categories: ['cafe'],
    counts: [0, 160],
    squares,
    regionParts,
    postalParts,
    cityParts,
  });
  return { files, cities };
}
