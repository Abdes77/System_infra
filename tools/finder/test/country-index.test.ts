// The index of a country (tools/finder/country-index.mjs): sums made by hand on 30 places, a plain
// loop on seeded ones (the seed stands in the name of the case), the size of the parts and of the
// index, and the same bytes for every order.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  type CataloguePlace,
  type CityPart,
  compareText,
  foldPostal,
  foldText,
  type IndexCity,
  type IndexFile,
  type IndexPart,
  MAX_FILE_BYTES,
  type PostalPart,
  type RegionPart,
  type SquareFile,
} from '../../../packages/server/src/finder/catalogue/format';
import { indexBuilder, packCountry, packIndex } from '../country-index.mjs';

const R = '2026-12-16.0';
const FOLDER = `p/finder/places/${R}/SE`;

interface File {
  key: string;
  bytes: Buffer;
  sha256: string;
}

const place = (id: string, fields: Partial<CataloguePlace> = {}): CataloguePlace => ({
  id,
  name: `Place ${id}`,
  category: 'cafe',
  otherCategories: [],
  country: 'SE',
  region: null,
  city: null,
  postalCode: null,
  street: null,
  lat: 59.3,
  lng: 18.1,
  site: null,
  phone: null,
  confidence: 900,
  source: 'overture',
  ...fields,
});

const textOf = (file: File) => gunzipSync(file.bytes).toString('utf8');
const named = (files: File[], file: string): File => {
  const found = files.find(({ key }) => key === `${FOLDER}/${file}.json.gz`);
  if (!found) throw new Error(`no file ${file}`);
  return found;
};
const read = <T>(files: File[], file: string): T => JSON.parse(textOf(named(files, file))) as T;

/** Every part of a list, checked against its range in the index. */
function parts<T>(files: File[], list: string, ranges: IndexPart[]): T[] {
  return ranges.map((range, n) => {
    const file = named(files, `${list}-${n + 1}`);
    expect(file.bytes.length).toBe(range.bytes);
    expect(createHash('sha256').update(file.bytes).digest('hex')).toBe(range.sha256);
    expect(file.sha256).toBe(range.sha256);
    expect(Buffer.byteLength(textOf(file))).toBeLessThanOrEqual(MAX_FILE_BYTES);
    return read<T>(files, `${list}-${n + 1}`);
  });
}

function expectApart(ranges: IndexPart[], foldsOf: string[][]): void {
  for (const [n, { from, to }] of ranges.entries()) {
    expect(from).toBe(foldsOf[n]?.[0]);
    expect(to).toBe(foldsOf[n]?.at(-1));
    expect(compareText(from, to)).not.toBe(1);
    if (n > 0) expect(compareText(ranges[n - 1]?.to ?? '', from)).toBe(-1);
  }
}

// ---------- 30 places, added up by hand ----------

const SKANE = 'Skåne';
const KALMAR = 'Kalmar län';
const STHLM = 'Stockholms län';
const NORR = 'Norrbottens län';

/** City, region, code, category, other categories, latitude, longitude. */
const ROWS: [string | null, string | null, string | null, string, string[], number, number][] = [
  ['Malmö', SKANE, '211 22', 'cafe', [], 55.6, 13.0],
  ['Malmö', SKANE, '21122', 'cafe', ['bar'], 55.61, 13.01],
  ['Malmö', SKANE, '211 30', 'bar', [], 55.62, 13.02],
  ['MALMÖ', SKANE, '212 10', 'cafe', [], 55.63, 13.03],
  ['malmo', 'SKÅNE', '212 10', 'dentist', [], 55.64, 13.04],
  ['Malmö', SKANE, null, 'dentist', ['cafe', 'dentist', 'cafe'], 55.65, 13.05],
  ['Lund', SKANE, '223 50', 'bookshop', [], 55.7, 13.19],
  ['Lund', SKANE, '22350', 'cafe', ['bookshop'], 55.71, 13.21],
  ['Lund', SKANE, '224 60', 'cafe', [], 55.72, 13.18],
  ['Berga', KALMAR, '384 30', 'cafe', [], 57.22, 16.03],
  ['Berga', KALMAR, '384 31', 'garage', [], 57.23, 16.05],
  ['Berga', STHLM, '137 60', 'garage', [], 59.1, 18.1],
  ['Stockholm', STHLM, '111 22', 'cafe', [], 59.33, 18.07],
  ['Stockholm', STHLM, '111 23', 'cafe', ['bar'], 59.331, 18.071],
  ['Stockholm', STHLM, '113 40', 'dentist', [], 59.34, 18.05],
  ['Stockholm', STHLM, '114 50', 'lawyer', [], 59.335, 18.08],
  ['STOCKHOLM', STHLM, '11122', 'lawyer', [], 59.332, 18.06],
  ['Stockholm', STHLM, '113 41', 'bar', ['cafe'], 59.345, 18.04],
  ['Stockholm', STHLM, '111-22', 'garage', [], 59.329, 18.065],
  ['Stockholm', STHLM, null, 'cafe', [], 59.3, 18.1],
  ['Umeå', null, '903 26', 'cafe', [], 63.82, 20.26],
  ['UMEÅ', null, '903 27', 'dentist', [], 63.83, 20.27],
  [null, SKANE, '211 99', 'farm', [], 55.5, 13.2],
  ['-', SKANE, null, 'farm', ['cafe'], 55.4, 13.3],
  [null, STHLM, ' - ', 'farm', [], 59.5, 18.3],
  [null, null, null, 'lighthouse', [], 57.3, 11.9],
  [null, null, 'AB1 2CD', 'cafe', [], 57.29, 11.91],
  ['Kiruna', NORR, '981 30', 'cafe', [], 67.86, 20.22],
  ['Kiruna', NORR, '981 31', 'bar', [], 67.85, 20.23],
  ['Kiruna', NORR, '981 32', 'bar', [], 67.84, 20.3],
];
const THIRTY = ROWS.map(
  ([city, region, postalCode, category, otherCategories, lat, lng], n): CataloguePlace =>
    place(`p${n}`, { city, region, postalCode, category, otherCategories, lat, lng }),
);

const CATEGORIES = [
  ...['bar', 'bookshop', 'cafe', 'dentist'],
  ...['farm', 'garage', 'lawyer', 'lighthouse'],
];
/** The squares of the 30, by key: positions 0 to 6. */
const SQUARES: [string, number][] = [
  ['8-136-78', 2],
  ['8-137-80', 11],
  ['8-139-78', 2],
  ['8-140-75', 9],
  ['8-141-75', 1],
  ['8-142-61', 3],
  ['8-142-68', 2],
];

/** Counts as flat pairs, in the order of `CATEGORIES`. */
const counts = (of: Record<string, number>): number[] =>
  CATEGORIES.flatMap((category, n) => (of[category] ? [n, of[category]] : []));

describe('30 places added up by hand', () => {
  const files = packCountry({ release: R, country: 'SE', places: THIRTY });
  const index = read<IndexFile>(files, 'index');

  it('gives every file, the index last', () => {
    expect(files.map(({ key }) => key)).toEqual(
      [...SQUARES.map(([key]) => key), 'regions-1', 'postal-1', 'index-1', 'index'].map(
        (file) => `${FOLDER}/${file}.json.gz`,
      ),
    );
    for (const { bytes, sha256 } of files) {
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
      expect([...bytes.subarray(4, 8), bytes[9]]).toEqual([0, 0, 0, 0, 255]);
    }
  });

  it('has the sums of the country', () => {
    const [regionPart, postalPart, cityPart] = [index.regionParts, index.postalParts].concat([
      index.cityParts,
    ]);
    expect(index).toEqual({
      v: 1,
      release: R,
      country: 'SE',
      places: 30,
      categories: CATEGORIES,
      counts: counts({
        ...{ bar: 6, bookshop: 2, cafe: 15, dentist: 4 },
        ...{ farm: 3, garage: 3, lawyer: 2, lighthouse: 1 },
      }),
      squares: SQUARES.map(([key, places]) => {
        const { bytes, sha256 } = named(files, key);
        return { key, places, bytes: bytes.length, sha256 };
      }),
      regionParts: [{ ...regionPart?.[0], from: '', to: 'stockholms lan' }],
      postalParts: [{ ...postalPart?.[0], from: '111', to: 'ab1' }],
      cityParts: [{ ...cityPart?.[0], from: '', to: 'umea' }],
    });
    for (const [key, places] of SQUARES)
      expect(read<SquareFile>(files, key).places).toHaveLength(places);
  });

  it('has the sums of the regions', () => {
    const entry = (
      name: string,
      fold: string,
      places: number,
      of: Record<string, number>,
      squares: number[],
    ) => ({ name, fold, places, counts: counts(of), squares });
    expect(parts<RegionPart>(files, 'regions', index.regionParts)).toEqual([
      {
        v: 1,
        release: R,
        country: 'SE',
        part: 1,
        regions: [
          entry('', '', 4, { cafe: 2, dentist: 1, lighthouse: 1 }, [0, 6]),
          entry(KALMAR, 'kalmar lan', 2, { cafe: 1, garage: 1 }, [2]),
          entry(NORR, 'norrbottens lan', 3, { bar: 2, cafe: 1 }, [5]),
          entry(SKANE, 'skane', 11, { bar: 2, bookshop: 2, cafe: 7, dentist: 2, farm: 2 }, [1]),
          entry(
            STHLM,
            'stockholms lan',
            10,
            { bar: 2, cafe: 4, dentist: 1, farm: 1, garage: 2, lawyer: 2 },
            [3, 4],
          ),
        ],
      },
    ]);
  });

  it('has the sums of the postal prefixes', () => {
    const entry = (fold: string, places: number, of: Record<string, number>, square: number) => ({
      fold,
      places,
      counts: counts(of),
      squares: [square],
    });
    expect(parts<PostalPart>(files, 'postal', index.postalParts)).toEqual([
      {
        v: 1,
        release: R,
        country: 'SE',
        part: 1,
        postal: [
          entry('111', 4, { bar: 1, cafe: 2, garage: 1, lawyer: 1 }, 3),
          entry('113', 2, { bar: 1, cafe: 1, dentist: 1 }, 3),
          entry('114', 1, { lawyer: 1 }, 3),
          entry('137', 1, { garage: 1 }, 3),
          entry('211', 4, { bar: 2, cafe: 2, farm: 1 }, 1),
          entry('212', 2, { cafe: 1, dentist: 1 }, 1),
          entry('223', 2, { bookshop: 2, cafe: 1 }, 1),
          entry('224', 1, { cafe: 1 }, 1),
          entry('384', 2, { cafe: 1, garage: 1 }, 2),
          entry('903', 2, { cafe: 1, dentist: 1 }, 6),
          entry('981', 3, { bar: 2, cafe: 1 }, 5),
          entry('ab1', 1, { cafe: 1 }, 0),
        ],
      },
    ]);
  });

  it('has the sums, the middle, the box and the codes of the cities', () => {
    const entry = (
      [name, fold, region]: [string, string, string],
      [lat, lng]: [number, number],
      box: IndexCity['box'],
      places: number,
      of: Record<string, number>,
      postal: IndexCity['postal'],
      square: number,
    ): IndexCity => ({
      ...{ name, fold, region, lat, lng, box, places },
      ...{ counts: counts(of), postal, squares: [square] },
    });
    const cities: IndexCity[] = [
      entry(
        ['', '', ''],
        [57.295, 11.905],
        [57.29, 11.9, 57.3, 11.91],
        2,
        { cafe: 1, lighthouse: 1 },
        [['ab1', 1]],
        0,
      ),
      entry(
        ['', '', 'skane'],
        [55.45, 13.25],
        [55.4, 13.2, 55.5, 13.3],
        2,
        { cafe: 1, farm: 2 },
        [['211', 1]],
        1,
      ),
      entry(
        ['', '', 'stockholms lan'],
        [59.5, 18.3],
        [59.5, 18.3, 59.5, 18.3],
        1,
        { farm: 1 },
        [],
        4,
      ),
      entry(
        ['Berga', 'berga', 'kalmar lan'],
        [57.225, 16.04],
        [57.22, 16.03, 57.23, 16.05],
        2,
        { cafe: 1, garage: 1 },
        [['384', 2]],
        2,
      ),
      entry(
        ['Berga', 'berga', 'stockholms lan'],
        [59.1, 18.1],
        [59.1, 18.1, 59.1, 18.1],
        1,
        { garage: 1 },
        [['137', 1]],
        3,
      ),
      entry(
        ['Kiruna', 'kiruna', 'norrbottens lan'],
        [67.85, 20.23],
        [67.84, 20.22, 67.86, 20.3],
        3,
        { bar: 2, cafe: 1 },
        [['981', 3]],
        5,
      ),
      entry(
        ['Lund', 'lund', 'skane'],
        [55.71, 13.19],
        [55.7, 13.18, 55.72, 13.21],
        3,
        { bookshop: 2, cafe: 2 },
        [
          ['223', 2],
          ['224', 1],
        ],
        1,
      ),
      // The spelling most of its places have.
      entry(
        ['Malmö', 'malmo', 'skane'],
        [55.625, 13.025],
        [55.6, 13, 55.65, 13.05],
        6,
        { bar: 2, cafe: 4, dentist: 2 },
        [
          ['211', 3],
          ['212', 2],
        ],
        1,
      ),
      entry(
        ['Stockholm', 'stockholm', 'stockholms lan'],
        [59.3315, 18.0675],
        [59.3, 18.04, 59.345, 18.1],
        8,
        { bar: 2, cafe: 4, dentist: 1, garage: 1, lawyer: 2 },
        [
          ['111', 4],
          ['113', 2],
          ['114', 1],
        ],
        3,
      ),
      // Two spellings, one place each: the first by code point.
      entry(
        ['UMEÅ', 'umea', ''],
        [63.825, 20.265],
        [63.82, 20.26, 63.83, 20.27],
        2,
        { cafe: 1, dentist: 1 },
        [['903', 2]],
        6,
      ),
    ];
    expect(parts<CityPart>(files, 'index', index.cityParts)).toEqual([
      { v: 1, release: R, country: 'SE', part: 1, cities },
    ]);
  });

  it('writes the members in the order of the types', () => {
    const list = ['from', 'to', 'bytes', 'sha256'];
    const head = ['v', 'release', 'country'];
    expect(Object.keys(index)).toEqual([
      ...[...head, 'places', 'categories', 'counts', 'squares'],
      ...['regionParts', 'postalParts', 'cityParts'],
    ]);
    expect(Object.keys(index.squares[0] ?? {})).toEqual(['key', 'places', 'bytes', 'sha256']);
    for (const ranges of [index.regionParts, index.postalParts, index.cityParts])
      expect(Object.keys(ranges[0] ?? {})).toEqual(list);
    const sums = ['places', 'counts', 'squares'];
    const region = read<RegionPart>(files, 'regions-1');
    expect(Object.keys(region)).toEqual([...head, 'part', 'regions']);
    expect(Object.keys(region.regions[0] ?? {})).toEqual(['name', 'fold', ...sums]);
    const postal = read<PostalPart>(files, 'postal-1');
    expect(Object.keys(postal)).toEqual([...head, 'part', 'postal']);
    expect(Object.keys(postal.postal[0] ?? {})).toEqual(['fold', ...sums]);
    const city = read<CityPart>(files, 'index-1');
    expect(Object.keys(city)).toEqual([...head, 'part', 'cities']);
    expect(Object.keys(city.cities[0] ?? {})).toEqual([
      ...['name', 'fold', 'region', 'lat', 'lng', 'box'],
      ...['places', 'counts', 'postal', 'squares'],
    ]);
  });
});

// ---------- the same files for every order ----------

// mulberry32, as in tools/finder/fixtures/sample.mjs.
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let n = out.length - 1; n > 0; n -= 1) {
    const other = Math.floor(random() * (n + 1));
    [out[n], out[other]] = [out[other] as T, out[n] as T];
  }
  return out;
}

const SEED = 390303;

/** Spellings that fold alike, places without anything, and over 5,000 of them on one spot. */
function invented(random: () => number, count: number): CataloguePlace[] {
  const one = <T>(list: T[]): T => list[Math.floor(random() * list.length)] as T;
  const cities = ['Åby', 'ABY', 'aby', 'Kapaʻa', "Kapa'a", 'Łund', 'Lund', 'Ny\u00adköping', null];
  const regions = ['Väst', 'VAST', 'Öst', 'öst', '', null];
  const categories = ['cafe', 'bar', 'dentist', 'lawyer', 'garage', 'farm', 'Å', '\u{1f600}'];
  return Array.from({ length: count }, (_, n) => {
    const spot = n < 5_500;
    return place(`${Math.floor(random() * 1e9).toString(36)}-${n}`, {
      city: one(cities),
      region: one(regions),
      postalCode: one(['111 22', '11122', '113 40', 'E1 6AN', 'E16 4AA', '', null]),
      category: one(categories),
      otherCategories: Array.from({ length: Math.floor(random() * 4) }, () => one(categories)),
      lat: spot ? -33.5 : -33.5 + (random() - 0.5) * 6,
      lng: spot ? -0.5 : (random() - 0.5) * 6,
    });
  });
}

describe(`12,000 invented places (seed ${SEED})`, () => {
  const random = generator(SEED);
  const places = invented(random, 12_000);
  const files = packCountry({ release: R, country: 'SE', places });

  it('give the same files in shuffled order', () => {
    const again = packCountry({ release: R, country: 'SE', places: shuffled(places, random) });
    expect(again.map(({ key, sha256 }) => [key, sha256])).toEqual(
      files.map(({ key, sha256 }) => [key, sha256]),
    );
    expect(again.every(({ bytes }, n) => bytes.equals(files[n]?.bytes as Buffer))).toBe(true);
  });

  it('give the same files when the packed squares come in another order', () => {
    // Eleven parts of one square: by key `-10` and `-11` stand before `-2`.
    const keys = ['8-140-75', ...Array.from({ length: 11 }, (_, n) => `14-9000-4800-${n + 1}`)];
    const finished = (packed: string[]) => {
      const builder = indexBuilder({ release: R, country: 'SE' });
      builder.add(place('a'), '8-140-75');
      for (let n = 0; n < 11; n += 1) builder.add(place(`b${n}`, { city: 'Lund' }), '14-9000-4800');
      return builder.finish(
        packed.map((key) => ({ key, places: 1, bytes: 1_000, sha256: 'a'.repeat(64) })),
      );
    };
    const inOrder = finished([...keys].sort(compareText));
    expect(finished(keys)).toEqual(inOrder);
    expect(finished([...keys].reverse())).toEqual(inOrder);
    const { squares } = read<IndexFile>(inOrder, 'index');
    expect(squares.map(({ key }) => key)).toEqual([...keys].sort(compareText));
    const [none, lund] = read<CityPart>(inOrder, 'index-1').cities;
    expect(none?.squares).toEqual([11]);
    expect(lund?.squares).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('give the sums of a plain loop over the packed squares', () => {
    const index = read<IndexFile>(files, 'index');
    // A square of zoom 14 that was cut into parts is among them.
    const cut = index.squares.filter(({ key }) => key.split('-').length === 4);
    expect(cut.map(({ places: n }) => n)[0]).toBe(5_000);
    expect(cut.length).toBeGreaterThan(1);

    const all = index.squares.map(({ key }) => read<SquareFile>(files, key).places);
    const loop = (keep: (one: CataloguePlace) => boolean) => {
      const kept = all.flat().filter(keep);
      const flat = index.categories.flatMap((category, n) => {
        const of = kept.filter(
          (p) => p.category === category || p.otherCategories.includes(category),
        );
        return of.length > 0 ? [n, of.length] : [];
      });
      const squares = all.flatMap((own, n) => (own.some(keep) ? [n] : []));
      return { kept, sums: { places: kept.length, counts: flat }, squares };
    };
    const prefixOf = (one: CataloguePlace) => foldPostal(one.postalCode ?? '').slice(0, 3);
    const middle = (values: number[]): number => {
      const sorted = values.map((value) => Math.round(value * 1e6)).sort((a, b) => a - b);
      const [low, high] = [sorted[(sorted.length - 1) >> 1], sorted[sorted.length >> 1]];
      return Math.round(((low ?? 0) + (high ?? 0)) / 2) / 1e6;
    };
    // Entries may name one part more of the square that was cut: which part holds a place is not kept.
    const parted = index.squares.flatMap(({ key }, n) => (key.split('-').length === 4 ? [n] : []));
    const withParts = (squares: number[]) =>
      (squares.some((n) => parted.includes(n))
        ? [...new Set([...squares, ...parted])]
        : squares
      ).sort((a, b) => a - b);

    expect(index).toMatchObject(loop(() => true).sums);

    const regions = parts<RegionPart>(files, 'regions', index.regionParts).flatMap(
      (part) => part.regions,
    );
    expect(regions.map(({ fold }) => fold)).toEqual(['', 'ost', 'vast']);
    for (const { fold, squares, ...entry } of regions) {
      const own = loop((one) => foldText(one.region ?? '') === fold);
      expect(entry).toMatchObject(own.sums);
      expect(squares).toEqual(withParts(own.squares));
    }

    const postal = parts<PostalPart>(files, 'postal', index.postalParts).flatMap(
      (part) => part.postal,
    );
    expect(postal.map(({ fold }) => fold)).toEqual(['111', '113', 'e1 ', 'e16']);
    for (const { fold, squares, ...entry } of postal) {
      const own = loop((one) => prefixOf(one) === fold);
      expect(entry).toEqual(own.sums);
      expect(squares).toEqual(withParts(own.squares));
    }

    const cities = parts<CityPart>(files, 'index', index.cityParts).flatMap((part) => part.cities);
    expect(cities.map(({ fold, region }) => `${fold}/${region}`)).toEqual(
      ['', 'aby', 'kapa a', 'lund', 'nykoping'].flatMap((fold) =>
        ['', 'ost', 'vast'].map((region) => `${fold}/${region}`),
      ),
    );
    for (const city of cities) {
      const own = loop(
        (one) =>
          foldText(one.city ?? '') === city.fold && foldText(one.region ?? '') === city.region,
      );
      const [lats, lngs] = [own.kept.map(({ lat }) => lat), own.kept.map(({ lng }) => lng)];
      expect(city).toMatchObject({
        ...own.sums,
        lat: middle(lats),
        lng: middle(lngs),
        box: [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)],
        postal: ['111', '113', 'e1 ', 'e16'].map((prefix) => [
          prefix,
          own.kept.filter((one) => prefixOf(one) === prefix).length,
        ]),
        squares: withParts(own.squares),
      });
    }
  });
});

// ---------- the size of the files ----------

const entryOf = (key: string, places: number) => ({
  key,
  places,
  bytes: 1_000,
  sha256: 'a'.repeat(64),
});

describe('a file ends before 4 MiB', () => {
  it('many invented cities give two or more parts, and a name is in one of them', () => {
    const builder = indexBuilder({ release: R, country: 'SE' });
    // Every name in two regions: both entries belong into one file.
    const names = Array.from({ length: 15_000 }, (_, n) => `Ort ${(n * 7_919) % 15_000} på Ön`);
    for (const [n, city] of names.entries())
      for (const region of ['Öst', 'Väst'])
        builder.add(place(`${region}${n}`, { city, region, postalCode: '111 22' }), '8-140-75');
    const files = builder.finish([entryOf('8-140-75', 30_000)]);

    const index = read<IndexFile>(files, 'index');
    expect(index.cityParts.length).toBeGreaterThanOrEqual(2);
    expect(files.map(({ key }) => key.slice(FOLDER.length + 1, -'.json.gz'.length))).toEqual([
      'regions-1',
      'postal-1',
      ...index.cityParts.map((_, n) => `index-${n + 1}`),
      'index',
    ]);
    const cities = parts<CityPart>(files, 'index', index.cityParts);
    expect(cities.map(({ part }) => part)).toEqual(cities.map((_, n) => n + 1));
    expectApart(
      index.cityParts,
      cities.map((part) => part.cities.map(({ fold }) => fold)),
    );
    const all = cities.flatMap((part) =>
      part.cities.map(({ fold, region }) => `${fold}/${region}`),
    );
    expect(all).toHaveLength(30_000);
    expect(new Set(all).size).toBe(30_000);
    // As full as it may be: the first city of the second file did not fit into the first.
    expect(Buffer.byteLength(textOf(named(files, 'index-1')))).toBeGreaterThan(
      MAX_FILE_BYTES - 1_000,
    );
  });

  it('long lists of regions and of postal codes make a second part', () => {
    const builder = indexBuilder({ release: R, country: 'SE' });
    const otherCategories = Array.from({ length: 399 }, (_, n) => `category_${n}`);
    for (let n = 0; n < 1_900; n += 1) {
      const code = (n + 36 ** 2).toString(36);
      // Each in a city of its own: the entries of one name share a file, and these would not fit.
      const own = {
        ...{ city: `Ort ${n}`, region: `Region ${n}` },
        ...{ postalCode: `${code} 1`, otherCategories },
      };
      builder.add(place(`p${n}`, own), '8-140-75');
    }
    const files = builder.finish([entryOf('8-140-75', 1_900)]);
    const index = read<IndexFile>(files, 'index');
    expect(index.regionParts).toHaveLength(2);
    expect(index.postalParts).toHaveLength(2);
    const regions = parts<RegionPart>(files, 'regions', index.regionParts);
    const postal = parts<PostalPart>(files, 'postal', index.postalParts);
    expectApart(
      index.regionParts,
      regions.map((part) => part.regions.map(({ fold }) => fold)),
    );
    expectApart(
      index.postalParts,
      postal.map((part) => part.postal.map(({ fold }) => fold)),
    );
    expect(regions.flatMap((part) => part.regions)).toHaveLength(1_900);
    expect(postal.flatMap((part) => part.postal)).toHaveLength(1_900);
  });

  it('refuses a name whose entries fit into no file, instead of sharing it out over two', () => {
    const builder = indexBuilder({ release: R, country: 'SE' });
    const otherCategories = Array.from({ length: 399 }, (_, n) => `category_${n}`);
    for (let n = 0; n < 1_900; n += 1)
      builder.add(place(`p${n}`, { region: `Region ${n}`, otherCategories }), '8-140-75');
    expect(() => builder.finish([entryOf('8-140-75', 1_900)])).toThrow('too large for any file');
  });

  it('an index that would pass it throws, and one just below does not', () => {
    const built = (length: number) => {
      const builder = indexBuilder({ release: R, country: 'SE' });
      const otherCategories = Array.from({ length: 399 }, (_, n) =>
        `${n}`.padStart(3, '0').padEnd(length, 'x'),
      );
      builder.add(place('p', { otherCategories }), '8-140-75');
      return () => builder.finish([entryOf('8-140-75', 1)]);
    };
    expect(built(10_600)).toThrow(/bytes unpacked, over 4194304/);
    const below = textOf(named(built(10_480)(), 'index'));
    expect(Buffer.byteLength(below)).toBeGreaterThan(MAX_FILE_BYTES * 0.99);
  });

  it('a country of 20 million places keeps its index under half of it', () => {
    // About 1,700 places a square, a third of what one may hold.
    const count = 12_000;
    const range = (list: string, n: number) => ({
      from: `${list} ${n} from a name of some length`,
      to: `${list} ${n} to a name of some length`,
      bytes: 1_234_567,
      sha256: 'b'.repeat(64),
    });
    const ranges = (list: string, length: number) =>
      Array.from({ length }, (_, n) => range(list, n));
    const file = packIndex({
      release: R,
      country: 'SE',
      places: 20_000_000,
      categories: Array.from({ length: 400 }, (_, n) => `a_category_with_a_long_name_${n}`),
      counts: Array.from({ length: 400 }, (_, n) => [n, 20_000_000]).flat(),
      squares: Array.from({ length: count }, (_, n) => ({
        ...entryOf(`14-${n + 4_000}-${16_383 - n}-1`, 20_000_000 / count),
        bytes: 1_234_567,
      })),
      regionParts: ranges('region', 4),
      postalParts: ranges('postal', 4),
      cityParts: ranges('city', 40),
    });
    const size = gunzipSync(file.bytes).length;
    expect(size).toBeGreaterThan(count * 100);
    expect(size).toBeLessThan(MAX_FILE_BYTES / 2);
  });
});

// ---------- what does not agree ----------

describe('the builder refuses', () => {
  const builder = () => {
    const one = indexBuilder({ release: R, country: 'SE' });
    one.add(place('a'), '8-140-75');
    one.add(place('b'), '8-140-75');
    return one;
  };

  it('a wrong release or country, before the first place', () => {
    expect(() => indexBuilder({ release: 'latest', country: 'SE' })).toThrow('not a release');
    expect(() => indexBuilder({ release: R, country: 'se' })).toThrow('not a country');
  });

  it('a place of another country, without a position, a square or a category', () => {
    const add = (fields: object, square: unknown = '8-140-75') =>
      expect(() => builder().add({ ...place('x'), ...fields }, square as string));
    add({ country: 'NO' }).toThrow('place x is in NO');
    add({ lat: Number.NaN }).toThrow('place x has no position');
    add({ lng: 180.5 }).toThrow('place x has no position');
    add({ lat: null }).toThrow('place x has no position');
    add({ lng: '18.1' }).toThrow('place x has no position');
    // Rounded it is 90, as in the tile and in the file.
    add({ lat: 90.0000001 }).not.toThrow();
    add({}, null).toThrow('place x has no square');
    add({ category: null }).toThrow('place x has no category');
  });

  it('a place without leaving anything of it in the sums', () => {
    const finished = (one: ReturnType<typeof builder>) => one.finish([entryOf('8-140-75', 2)]);
    const one = builder();
    const other = { otherCategories: ['ghost', null] } as unknown as Partial<CataloguePlace>;
    expect(() => one.add(place('x', other), '8-140-75')).toThrow('place x has no category');
    expect(() => one.add(place('x', other), '8-1-1')).toThrow('place x has no category');
    expect(finished(one)).toEqual(finished(builder()));
  });

  it('squares that do not hold the places that were added', () => {
    const finish = (...squares: [string, number][]) =>
      expect(() => builder().finish(squares.map(([key, places]) => entryOf(key, places))));
    finish().toThrow('square 8-140-75: 2 places added');
    finish(['8-140-75', 1]).toThrow('square 8-140-75: 2 places added');
    finish(['8-140-75', 1], ['8-140-75', 1]).toThrow('packed twice');
    finish(['8-140-75', 2], ['8-1-1', 1]).toThrow('square 8-1-1 was packed, but');
    finish(['8-140-75', 2], ['../x', 1]).toThrow('not a square');
    finish(['8-140-75-2', 1], ['8-140-75-1', 1]).not.toThrow();
  });

  it('nothing in a country without places', () => {
    const files = packCountry({ release: R, country: 'SE', places: [] });
    expect(files.map(({ key }) => key)).toEqual([`${FOLDER}/index.json.gz`]);
    expect(read<IndexFile>(files, 'index')).toMatchObject({
      places: 0,
      squares: [],
      cityParts: [],
    });
  });
});
