// Adds up a country, place by place, and packs its index: `index.json.gz` and the numbered parts for
// regions, postal codes and cities (docs/design/part-39.md 9.2, autobuild/SPEC.md Q39.203, Q39.207).
// Pure: no file, no network, no clock; the same places in any order give the same bytes. Run under
// `tsx`: it imports the format as TypeScript.
//
// The country is never held whole: the builder keeps sums per region, postal prefix and city, and of
// each place only its two coordinates (8 bytes), because the middle of a city is a median. Everything
// is put in order in `finish`, so nothing depends on which place came first.
import {
  cityPartKey,
  compareText,
  foldPostal,
  foldText,
  indexFileKey,
  MAX_ZOOM,
  postalPartKey,
  regionPartKey,
  squareFileKey,
} from '../../packages/server/src/finder/catalogue/format.ts';
import {
  cutSquares,
  fitting,
  pack,
  packSquare,
  roundCoordinate,
  squareEntry,
  squareOf,
  tileOf,
} from './squares.mjs';

/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').CataloguePlace} CataloguePlace */
/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').IndexFile} IndexFile */
/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').IndexSquare} IndexSquare */
/** @typedef {{ key: string, bytes: Buffer, sha256: string }} CatalogueFile */

/** Characters of a folded postal code by which places are added up. */
const POSTAL_PREFIX = 3;

const refuse = (what) => {
  throw new Error(`finder index: ${what}`);
};

const countUp = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

const byNumber = (a, b) => a - b;

/** As `tileOf` takes a coordinate: a number (null would count as 0), rounded before it is compared. */
const isWithin = (degrees, most) =>
  typeof degrees === 'number' && Math.abs(roundCoordinate(degrees)) <= most;

/** What is added up for the country and for each entry of its lists; keys are the builder's numbers. */
const group = (fold) => ({ fold, places: 0, counts: new Map(), squares: new Set() });

/** The entry of `key`, made when it is new. */
function entryOf(map, key, make) {
  let entry = map.get(key);
  if (entry === undefined) {
    entry = make();
    map.set(key, entry);
  }
  return entry;
}

// ---------- the middle of a city ----------

/** Coordinates in millionths of a degree: whole numbers, so no sum depends on its order. */
const millionths = (degrees) => Math.round(roundCoordinate(degrees) * 1e6);
const degrees = (whole) => roundCoordinate(whole / 1e6);

/** The coordinates of the places of one city, 4 bytes each. */
class Coordinates {
  #values = new Int32Array(2);
  #size = 0;

  add(value) {
    if (this.#size === this.#values.length) {
      const larger = new Int32Array(this.#size * 2);
      larger.set(this.#values);
      this.#values = larger;
    }
    this.#values[this.#size] = value;
    this.#size += 1;
  }

  /** The median (of an even number the mean of the two in the middle) and both ends, in degrees. */
  spread() {
    const sorted = this.#values.subarray(0, this.#size).sort();
    const half = this.#size >> 1;
    const middle =
      this.#size % 2 === 1 ? sorted[half] : Math.round((sorted[half - 1] + sorted[half]) / 2);
    return { middle: degrees(middle), min: degrees(sorted[0]), max: degrees(sorted.at(-1)) };
  }
}

// ---------- files ----------

/** The spelling most places have; of two as frequent the first by code point. '' for no name. */
function spelling({ fold, names }) {
  if (fold === '') return '';
  let best = '';
  let most = 0;
  for (const [name, places] of names)
    if (places > most || (places === most && compareText(name, best) < 0)) {
      best = name;
      most = places;
    }
  return best;
}

/**
 * `index.json.gz` from its sums. Throws when it would unpack to more than `MAX_FILE_BYTES`: the reader
 * refuses such a file, so the country must never become ready.
 * @param {Omit<IndexFile, 'v'>} sums
 * @returns {CatalogueFile}
 */
export function packIndex(sums) {
  const { release, country, places, categories, counts, squares } = sums;
  const { regionParts, postalParts, cityParts } = sums;
  /** @type {IndexFile} */
  const index = {
    v: 1,
    release,
    country,
    places,
    categories,
    counts,
    squares,
    regionParts,
    postalParts,
    cityParts,
  };
  return { key: indexFileKey(release, country), ...pack(JSON.stringify(index)) };
}

/**
 * Packs one list of a country into its numbered files.
 * @param {{ release: string, country: string }} of
 * @param {'regions' | 'postal' | 'cities'} member the list in the file
 * @param {(release: string, country: string, part: number) => string} keyOf
 * @param {{ fold: string }[]} entries sorted by fold
 * @param {(entry: any) => object} write the members of an entry, in the order of its type
 */
function packParts({ release, country }, member, keyOf, entries, write) {
  // Entries of one fold (cities of one name in several regions) stay in one file, so that the ranges
  // of the files never overlap and a name is found in one of them. A name whose entries alone pass
  // the limit throws.
  const folds = [];
  const texts = [];
  for (const entry of entries) {
    const text = JSON.stringify(write(entry));
    if (entry.fold === folds.at(-1)) texts[texts.length - 1] += `,${text}`;
    else {
      folds.push(entry.fold);
      texts.push(text);
    }
  }
  const wrap = (part, body) =>
    `{"v":1,"release":"${release}","country":"${country}","part":${part},"${member}":[${body}]}`;

  const files = [];
  const ranges = [];
  for (const { from, to, text } of fitting(texts, wrap)) {
    const { bytes, sha256 } = pack(text);
    files.push({ key: keyOf(release, country, files.length + 1), bytes, sha256 });
    ranges.push({ from: folds[from], to: folds[to - 1], bytes: bytes.length, sha256 });
  }
  return { files, ranges };
}

// ---------- the country ----------

/**
 * Adds up one country. `add` takes every place once, with the name of its square as `cutSquares` and
 * `squareOf` give it (not that of a part `-1`, `-2`, ...). `finish` takes the `squareEntry` of every
 * packed file, in any order, and gives the region, postal and city parts and, last, `index.json.gz`.
 * It throws when places and files do not agree, or when the index would be too large to be read.
 *
 * A square that was cut into parts stands with all of them in the entries of its places: which part
 * holds a place is not known here.
 * @param {{ release: string, country: string }} of
 * @returns {{
 *   add: (place: CataloguePlace, squareName: string) => void,
 *   finish: (packedSquares: Iterable<IndexSquare>) => CatalogueFile[],
 * }}
 */
export function indexBuilder({ release, country }) {
  indexFileKey(release, country); // A wrong name is told now, not after millions of places.

  const whole = group('');
  const regions = new Map();
  const postal = new Map();
  const cities = new Map();
  /** Category, or name of a square, to its number here: in the order they came. */
  const categories = new Map();
  const squares = new Map();
  /** Per number of a square. */
  const placesIn = [];

  const numberIn = (map, name) => entryOf(map, name, () => map.size);
  // Cities and regions repeat, and to fold a name takes longer than everything else in `add`.
  const folds = new Map();
  const foldName = (name) => {
    let fold = folds.get(name);
    if (fold === undefined) {
      fold = foldText(name);
      folds.set(name, fold);
    }
    return fold;
  };

  const add = (place, squareName) => {
    if (place.country !== country) refuse(`place ${place.id} is in ${place.country}`);
    if (!(isWithin(place.lat, 90) && isWithin(place.lng, 180)))
      refuse(`place ${place.id} has no position: ${place.lat}, ${place.lng}`);
    if (typeof squareName !== 'string') refuse(`place ${place.id} has no square`);

    // A place counts once in each of its categories, however often one is named.
    const own = [...new Set([place.category, ...place.otherCategories])];
    if (own.some((category) => typeof category !== 'string'))
      refuse(`place ${place.id} has no category`);

    // Nothing is added up before this line: a place that is refused leaves no trace.
    const square = numberIn(squares, squareName);
    placesIn[square] = (placesIn[square] ?? 0) + 1;
    const numbers = own.map((category) => numberIn(categories, category));
    const addTo = (entry) => {
      entry.places += 1;
      for (const number of numbers) countUp(entry.counts, number);
      entry.squares.add(square);
    };

    addTo(whole);

    const regionName = place.region ?? '';
    const regionFold = foldName(regionName);
    const region = entryOf(regions, regionFold, () => ({ ...group(regionFold), names: new Map() }));
    addTo(region);
    countUp(region.names, regionName);

    const prefix = foldPostal(place.postalCode ?? '').slice(0, POSTAL_PREFIX);
    if (prefix !== '') addTo(entryOf(postal, prefix, () => group(prefix)));

    const cityName = place.city ?? '';
    const cityFold = foldName(cityName);
    // A fold has no line break, so two different pairs never give one key.
    const city = entryOf(cities, `${cityFold}\n${regionFold}`, () => ({
      ...group(cityFold),
      names: new Map(),
      region: regionFold,
      lat: new Coordinates(),
      lng: new Coordinates(),
      postal: new Map(),
    }));
    addTo(city);
    countUp(city.names, cityName);
    if (prefix !== '') countUp(city.postal, prefix);
    city.lat.add(millionths(place.lat));
    city.lng.add(millionths(place.lng));
  };

  const finish = (packedSquares) => {
    const packed = [...packedSquares]
      .map(({ key, places, bytes, sha256 }) => ({ key, places, bytes, sha256 }))
      .sort((a, b) => compareText(a.key, b.key));

    // The files of each square, by position, and whether all its places are in them.
    const positions = placesIn.map(() => []);
    const missing = [...placesIn];
    for (const [position, { key, places }] of packed.entries()) {
      squareFileKey(release, country, key);
      if (key === packed[position - 1]?.key) refuse(`square ${key} was packed twice`);
      const square = squares.get(key.split('-', 3).join('-'));
      if (square === undefined) refuse(`square ${key} was packed, but no place of it was added`);
      positions[square].push(position);
      missing[square] -= places;
    }
    for (const [name, square] of squares)
      if (missing[square] !== 0)
        refuse(`square ${name}: ${placesIn[square]} places added, not as many packed`);

    const names = [...categories.keys()].sort(compareText);
    const rank = [];
    for (const [position, name] of names.entries()) rank[categories.get(name)] = position;

    const countsOf = (entry) =>
      [...entry.counts]
        .map(([number, places]) => [rank[number], places])
        .sort((a, b) => a[0] - b[0])
        .flat();
    const squaresOf = (entry) =>
      [...entry.squares].flatMap((square) => positions[square]).sort(byNumber);
    const byFold = (map) => [...map.values()].sort((a, b) => compareText(a.fold, b.fold));

    const of = { release, country };
    const regionList = packParts(of, 'regions', regionPartKey, byFold(regions), (entry) => ({
      name: spelling(entry),
      fold: entry.fold,
      places: entry.places,
      counts: countsOf(entry),
      squares: squaresOf(entry),
    }));
    const postalList = packParts(of, 'postal', postalPartKey, byFold(postal), (entry) => ({
      fold: entry.fold,
      places: entry.places,
      counts: countsOf(entry),
      squares: squaresOf(entry),
    }));
    const sortedCities = [...cities.values()].sort(
      (a, b) => compareText(a.fold, b.fold) || compareText(a.region, b.region),
    );
    const cityList = packParts(of, 'cities', cityPartKey, sortedCities, (entry) => {
      const lat = entry.lat.spread();
      const lng = entry.lng.spread();
      return {
        name: spelling(entry),
        fold: entry.fold,
        region: entry.region,
        lat: lat.middle,
        lng: lng.middle,
        box: [lat.min, lng.min, lat.max, lng.max],
        places: entry.places,
        counts: countsOf(entry),
        postal: [...entry.postal].sort((a, b) => compareText(a[0], b[0])),
        squares: squaresOf(entry),
      };
    });

    const index = packIndex({
      ...of,
      places: whole.places,
      categories: names,
      counts: countsOf(whole),
      squares: packed,
      regionParts: regionList.ranges,
      postalParts: postalList.ranges,
      cityParts: cityList.ranges,
    });
    return [...regionList.files, ...postalList.files, ...cityList.files, index];
  };

  return { add, finish };
}

/**
 * Every file of a small country whose places are in memory: the squares, the region, postal and city
 * parts, `index.json.gz` last. A large one is packed square by square (see squares.mjs).
 * @param {{ release: string, country: string, places: CataloguePlace[] }} of
 * @returns {CatalogueFile[]}
 */
export function packCountry({ release, country, places }) {
  const builder = indexBuilder({ release, country });
  const squares = cutSquares(
    places.map(({ lat, lng }) => ({ ...tileOf(lat, lng, MAX_ZOOM), places: 1 })),
  );
  const nameOf = squareOf(squares);
  const inSquare = new Map(squares.map(({ square }) => [square, []]));
  for (const place of places) {
    const name = nameOf(place.lat, place.lng);
    inSquare.get(name).push(place);
    builder.add(place, name);
  }

  const files = [];
  const entries = [];
  for (const [name, own] of inSquare)
    for (const packed of packSquare(name, own)) {
      const { square, bytes, sha256 } = packed;
      files.push({ key: squareFileKey(release, country, square), bytes, sha256 });
      entries.push(squareEntry(packed));
    }
  return [...files, ...builder.finish(entries)];
}
