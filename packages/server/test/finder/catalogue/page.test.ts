import { createHash } from 'node:crypto';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { packCountry } from '../../../../../tools/finder/country-index.mjs';
import datasets from '../../../../../tools/finder/datasets.json' with { type: 'json' };
import { toPlace } from '../../../../../tools/finder/place.mjs';
import type { CataloguePlace } from '../../../src/finder/catalogue/format';
import {
  CATALOGUE_CATEGORIES,
  type CatalogueReader,
  createCatalogueReader,
} from '../../../src/finder/catalogue/index';
import {
  AREA_KINDS,
  area,
  beneath,
  fileName,
  type Invented,
  inventedCatalogue,
  memoryStore,
  plainSearch,
  readerOptions,
  type Search,
  seeded,
  seededArea,
} from './support';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SEED = 39_090;
const RELEASE = '2026-12-16.0';

// ---------- catalogues made for pages ----------

const place = (
  country: string,
  id: string,
  lat: number,
  lng: number,
  more: Partial<CataloguePlace> = {},
): CataloguePlace => ({
  id,
  name: `Place ${id}`,
  category: 'cafe',
  otherCategories: [],
  country,
  region: 'XX',
  city: 'Bigton',
  postalCode: '10000',
  street: null,
  lat,
  lng,
  site: null,
  phone: null,
  confidence: 900,
  source: 'overture',
  ...more,
});

const catalogue = (country: string, places: CataloguePlace[]) =>
  new Map<string, Uint8Array>(
    packCountry({ release: RELEASE, country, places }).map(({ key, bytes }) => [key, bytes]),
  );

/** One city over 300 squares of 2 cafés, and one florist in one of them. */
const wide = (): CataloguePlace[] => [
  ...Array.from({ length: 600 }, (_, n) => {
    const at = n >> 1;
    return place(
      'US',
      `w${String(n).padStart(4, '0')}`,
      20 + 2 * Math.floor(at / 20),
      -120 + 1.5 * (at % 20),
    );
  }),
  place('US', 'flower', 34, -105, { category: 'florist' }),
];

/** Squares of 700, 500 and 3 places, and one of 5,200 at one point, which is cut in two. */
const dense = (): CataloguePlace[] =>
  (
    [
      ['a', 700, 59, 10],
      ['b', 500, 61, 10],
      ['c', 5_200, 63, 10],
      ['d', 3, 65, 10],
    ] as const
  ).flatMap(([letter, many, lat, lng]) =>
    Array.from({ length: many }, (_, n) =>
      place('NO', `${letter}${String(n).padStart(5, '0')}`, lat, lng),
    ),
  );

let invented: Invented;
let wideFiles: Map<string, Uint8Array>;
beforeAll(() => {
  invented = inventedCatalogue();
  wideFiles = catalogue('US', wide());
});

const readerOf = (files: Map<string, Uint8Array>, release = invented.release) => {
  const store = memoryStore(files);
  return { store, reader: createCatalogueReader(readerOptions(store, release)) };
};

interface Walk {
  pages: { places: CataloguePlace[]; next: string | null }[];
  ids: string[];
}

async function walk(
  reader: CatalogueReader,
  search: Search,
  salt: string,
  from: string | null = null,
): Promise<Walk> {
  const pages: Walk['pages'] = [];
  let cursor = from;
  do {
    const page = await reader.page(search, salt, cursor);
    pages.push(page);
    cursor = page.next;
    expect(pages.length).toBeLessThan(1_000);
  } while (cursor !== null);
  return { pages, ids: pages.flatMap(({ places }) => places.map(({ id }) => id)) };
}

const isSquareFile = (key: string): boolean => /^\d/.test(fileName(key));

// ---------- the cursor by hand ----------

type Members = Record<'v' | 'release' | 'search' | 'square' | 'after' | 'sum', unknown>;
const open = (cursor: string): Members =>
  JSON.parse(Buffer.from(cursor, 'base64url').toString()) as Members;
/** A cursor of these members with the right sum. */
function sealed({ v, release, search, square, after }: Omit<Members, 'sum'>): string {
  const members = { v, release, search, square, after };
  const sum = createHash('sha256').update(JSON.stringify(members)).digest('hex').slice(0, 16);
  return Buffer.from(JSON.stringify({ ...members, sum })).toString('base64url');
}

const WIDE: Search = { categories: [], places: [area('US')] };
const FLORIST: Search = { categories: ['florist'], places: [area('US')] };

describe('page', () => {
  it(`gives what a plain loop finds, each once, never more than count: 200 searches (seed ${SEED})`, async () => {
    const random = seeded(SEED);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const leaves = [...new Set(invented.places.map((p) => p.category))].sort();
    const parents = CATALOGUE_CATEGORIES.map(({ key }) => key).filter(
      (key) => leaves.filter((leaf) => leaf !== key && beneath(key).includes(leaf)).length > 1,
    );
    const { reader } = readerOf(invented.files);
    const seen = { found: 0, several: 0, paged: 0 };
    for (let n = 0; n < 200; n += 1) {
      const kind = AREA_KINDS[n % AREA_KINDS.length] ?? 'city';
      const places = [seededArea(invented.places, kind, random)];
      if (random() < 0.3) places.push(seededArea(invented.places, pick(AREA_KINDS), random));
      const which = random();
      const categories = which < 0.6 ? [] : which < 0.8 ? [pick(leaves)] : [pick(parents)];
      const search = { categories, places };
      const about = `search ${n}: ${JSON.stringify(search)}`;

      const { pages, ids } = await walk(reader, search, `salt ${n}`);
      const truth = plainSearch(invented.places, search).map(({ id }) => id);
      expect([...ids].sort(), about).toEqual(truth.sort());
      expect(ids.length, about).toBeLessThanOrEqual(await reader.count(search));
      for (const page of pages) expect(page.places.length, about).toBeLessThanOrEqual(500);
      if (ids.length > 0) seen.found += 1;
      if (places.length > 1) seen.several += 1;
      if (pages.length > 1) seen.paged += 1;
    }
    expect(seen.found).toBeGreaterThan(100);
    expect(seen.several).toBeGreaterThan(30);
    expect(seen.paged).toBeGreaterThan(0);
  });

  it('cuts at 500 places, goes on within a square and through the parts of a cut one', async () => {
    const places = dense();
    const files = catalogue('NO', places);
    expect(
      [...files.keys()].map(fileName).filter((name) => /-[12]$/.test(name) && /^\d/.test(name)),
    ).toHaveLength(2);
    const { reader } = readerOf(files, RELEASE);
    // Two areas that share every place.
    const search = { categories: [], places: [area('NO'), area('NO', { city: 'Bigton' })] };
    const { pages, ids } = await walk(reader, search, 'a tenant');
    expect(ids).toHaveLength(places.length);
    expect(new Set(ids).size).toBe(places.length);
    for (const page of pages) expect(page.places.length).toBeLessThanOrEqual(500);
    expect(pages.filter((page) => page.places.length === 500).length).toBeGreaterThan(10);
    expect(pages.at(-1)?.places.length).toBeGreaterThan(0);
  });

  it('at the very border of a page: no place twice, none left out, no empty page behind the last', async () => {
    for (const [sizes, pages] of [
      [[499], [499]],
      [[500], [500]],
      [[501], [500, 1]],
      [[1_000], [500, 500]],
      [[250, 250], [500]],
      [
        [500, 500],
        [500, 500],
      ],
      [
        [250, 250, 250, 250],
        [500, 500],
      ],
    ] as const) {
      // Each number is a square of its own, 2 degrees north of the one before.
      const places = sizes.flatMap((many, at) =>
        Array.from({ length: many }, (_, n) =>
          place('NO', `${at}-${String(n).padStart(4, '0')}`, 57 + 2 * at, 10),
        ),
      );
      const { reader } = readerOf(catalogue('NO', places), RELEASE);
      const search = { categories: ['cafe'], places: [area('NO'), area('NO', { region: 'XX' })] };
      const walked = await walk(reader, search, 'one');
      expect(walked.pages.map((page) => page.places.length)).toEqual(pages);
      expect([...walked.ids].sort()).toEqual(places.map(({ id }) => id).sort());
    }
  });

  it('two countries that share a square of one name: each has its own file, each place once', async () => {
    // Beside a border one tile has places of both.
    const both = ['NO', 'SE'].map((country) =>
      Array.from({ length: 700 }, (_, n) =>
        place(country, `${country}${String(n).padStart(4, '0')}`, 60, 12),
      ),
    );
    const files = new Map(both.flatMap((own, at) => [...catalogue(at ? 'SE' : 'NO', own)]));
    const squares = [...files.keys()].filter(isSquareFile);
    expect(squares).toHaveLength(2);
    expect(new Set(squares.map(fileName)).size).toBe(1);
    const { reader } = readerOf(files, RELEASE);
    const search = { categories: [], places: [area('SE'), area('NO')] };
    const { pages, ids } = await walk(reader, search, 'one');
    expect(pages.map((page) => page.places.length)).toEqual([500, 500, 400]);
    expect([...ids].sort()).toEqual(both.flat().map(({ id }) => id));
  });

  it('is the same for one release, search and salt, in a fresh process state and another cache', async () => {
    const first = await walk(readerOf(wideFiles, RELEASE).reader, WIDE, 'one');

    const other = readerOf(wideFiles, RELEASE);
    await walk(other.reader, FLORIST, 'two');
    expect(await walk(other.reader, WIDE, 'one')).toEqual(first);

    vi.resetModules();
    const fresh = await import('../../../src/finder/catalogue/index');
    expect(fresh.createCatalogueReader).not.toBe(createCatalogueReader);
    const reader = fresh.createCatalogueReader(readerOptions(memoryStore(wideFiles), RELEASE));
    expect(await walk(reader, WIDE, 'one')).toEqual(first);
  });

  it('starts with other places for other salts: at least 40 of 50 first places', async () => {
    const { reader } = readerOf(wideFiles, RELEASE);
    const search = { categories: [], places: [area('US', { city: 'Bigton' })] };
    const firsts = new Set<string>();
    for (let n = 0; n < 50; n += 1) {
      const { places } = await reader.page(search, `tenant ${n}`, null);
      firsts.add(places[0]?.id ?? '');
    }
    expect(firsts.size).toBeGreaterThanOrEqual(40);
  });

  it('a rare category in a whole country ends, with at most 8 files a page', async () => {
    const { store, reader } = readerOf(wideFiles, RELEASE);
    let cursor: string | null = null;
    const asked: string[][] = [];
    const found: string[] = [];
    let empty = 0;
    do {
      store.asked.length = 0;
      const page: { places: CataloguePlace[]; next: string | null } = await reader.page(
        FLORIST,
        'one',
        cursor,
      );
      asked.push([...store.asked]);
      found.push(...page.places.map(({ id }) => id));
      if (page.places.length === 0 && page.next !== null) empty += 1;
      cursor = page.next;
      expect(asked.length).toBeLessThan(100);
    } while (cursor !== null);
    expect(found).toEqual(['flower']);
    expect(empty).toBeGreaterThan(0);
    for (const keys of asked) expect(keys.length).toBeLessThanOrEqual(8);
    expect(asked[0]?.map(fileName)[0]).toBe('index');
    expect(asked[0]).toHaveLength(8);
    expect(asked[1]?.length).toBeGreaterThan(0);
    expect(asked[1]?.every(isSquareFile)).toBe(true);
  });

  it('counts the parts of the index among the 8 files', async () => {
    const { store, reader } = readerOf(wideFiles, RELEASE);
    const search = { categories: [], places: [area('US', { city: 'Bigton' })] };
    const first = await reader.page(search, 'one', null);
    expect(store.asked.map(fileName).slice(0, 2)).toEqual(['index', 'index-1']);
    expect(store.asked).toHaveLength(8);
    store.asked.length = 0;
    await reader.page(search, 'one', first.next);
    expect(store.asked.length).toBeGreaterThan(0);
    expect(store.asked.every(isSquareFile)).toBe(true);
  });

  it('keeps the cursor short with the longest ids an import lets through', async () => {
    // What `toPlace` makes of an id that is far too long, of characters of 4 bytes.
    const made = toPlace(
      {
        id: '\u{1f600}'.repeat(300),
        names: { primary: 'Long' },
        addresses: [{ country: 'NO' }],
        latitude: 59,
        longitude: 10,
        confidence: 0.9,
        sources: [{ dataset: 'Overture' }],
      },
      { countries: ['NO'], datasets },
    );
    const longest = 'place' in made ? (made.place?.id ?? '') : '';
    expect([...longest]).toHaveLength(200);
    const ids = Array.from(
      { length: 1_200 },
      (_, n) => `${[...longest].slice(4).join('')}${String(n).padStart(4, '0')}`,
    );
    const files = catalogue(
      'NO',
      ids.map((id) => place('NO', id, 59, 10)),
    );
    const { reader } = readerOf(files, RELEASE);
    const search = { categories: [], places: [area('NO')] };
    const walked = await walk(reader, search, 'one');
    expect(walked.ids).toEqual(ids);
    expect(walked.pages).toHaveLength(3);
    for (const { next } of walked.pages) expect(next?.length ?? 0).toBeLessThanOrEqual(1_000);
    // A right sum, but no place of the square.
    const members = open(walked.pages[0]?.next as string);
    await expect(
      reader.page(search, 'one', sealed({ ...members, after: '0'.repeat(16) })),
    ).rejects.toMatchObject({ code: 'cursor_invalid' });
  });

  it('places without a region: found by the city, not far from it, each once', async () => {
    // Two zoom-8 squares meet at longitude 9.84375: the places beside the city lie in the other one.
    const of = (prefix: string, many: number, lat: number, lng: number, region: string | null) =>
      Array.from({ length: many }, (_, n) =>
        place('NO', `${prefix}${String(n).padStart(4, '0')}`, lat, lng, { region }),
      );
    const inCity = of('city', 300, 59, 9.8, 'XX');
    const beside = of('beside', 400, 59, 9.9, null);
    const far = of('far', 50, 65, 10, null);
    const files = catalogue('NO', [...inCity, ...beside, ...far]);
    const near = [...inCity, ...beside].map(({ id }) => id).sort();
    for (const places of [
      [area('NO', { city: 'Bigton' })],
      [area('NO', { city: 'Bigton', region: 'XX' })],
      // Areas that share all of them.
      [area('NO', { city: 'Bigton' }), area('NO', { city: 'Bigton', region: 'XX' })],
    ]) {
      const { reader } = readerOf(files, RELEASE);
      for (const salt of ['one', 'two', 'three']) {
        const { pages, ids } = await walk(reader, { categories: [], places }, salt);
        expect(pages.length).toBeGreaterThan(1);
        expect([...ids].sort()).toEqual(near);
      }
    }
    const { reader } = readerOf(files, RELEASE);
    const all = { categories: [], places: [area('NO'), area('NO', { city: 'Bigton' })] };
    expect((await walk(reader, all, 'one')).ids.sort()).toEqual(
      [...near, ...far.map(({ id }) => id)].sort(),
    );
  });

  it('gives copies: a caller that changes a place changes nothing for the next', async () => {
    const { reader } = readerOf(wideFiles, RELEASE);
    const first = await reader.page(WIDE, 'one', null);
    const before = structuredClone(first);
    for (const own of first.places) {
      own.name = 'changed';
      own.otherCategories.push('florist');
    }
    expect(await reader.page(WIDE, 'one', null)).toEqual(before);
  });

  it('a search that finds nothing is one empty page', async () => {
    const { reader } = readerOf(wideFiles, RELEASE);
    for (const search of [
      { categories: ['no_such_category'], places: [area('US')] },
      { categories: [], places: [area('US', { city: 'Atlantis' })] },
      { categories: [], places: [] },
    ])
      expect(await reader.page(search, 'one', null)).toEqual({ places: [], next: null });
  });

  it('refuses a salt that is empty or too long, before anything is read', async () => {
    const { store, reader } = readerOf(wideFiles, RELEASE);
    for (const salt of ['', 'x'.repeat(201)])
      await expect(reader.page(WIDE, salt, null)).rejects.toMatchObject({ code: 'search_invalid' });
    expect(store.asked).toEqual([]);
    await reader.page(WIDE, 'x'.repeat(200), null);
  });

  it('a square that is missing in the middle: catalogue_missing, never a gap', async () => {
    const whole = readerOf(wideFiles, RELEASE);
    const intact = await walk(whole.reader, WIDE, 'one');
    // A square that the third page asks for.
    const squares = whole.store.asked.filter(isSquareFile);
    const gone = squares[16] as string;
    const files = new Map(wideFiles);
    files.delete(gone);
    const { reader } = readerOf(files, RELEASE);
    let cursor: string | null = null;
    const pages: unknown[] = [];
    await expect(
      (async () => {
        for (;;) {
          const page: { places: CataloguePlace[]; next: string | null } = await reader.page(
            WIDE,
            'one',
            cursor,
          );
          pages.push(page);
          if (page.next === null) return;
          cursor = page.next;
        }
      })(),
    ).rejects.toMatchObject({ code: 'catalogue_missing' });
    expect(pages.length).toBeGreaterThan(0);
    expect(pages).toEqual(intact.pages.slice(0, pages.length));
  });

  it('an error of the store in the middle of a page passes through; the same cursor goes on later', async () => {
    const { store, reader } = readerOf(wideFiles, RELEASE);
    const intact = await walk(readerOf(wideFiles, RELEASE).reader, WIDE, 'one');
    const first = await reader.page(WIDE, 'one', null);
    const down = new Error('the store is down');
    const { readShared } = store;
    let left = 3;
    store.readShared = async (key) => {
      left -= 1;
      if (left < 0) throw down;
      return readShared(key);
    };
    await expect(reader.page(WIDE, 'one', first.next)).rejects.toBe(down);
    store.readShared = readShared;
    const rest = await walk(reader, WIDE, 'one', first.next);
    expect([first, ...rest.pages]).toEqual(intact.pages);
  });
});

describe('places staff took out of the catalogue', () => {
  const setUp = (files: Map<string, Uint8Array>, release: string) => {
    const listed = new Set<string>();
    const asked: string[][] = [];
    const store = memoryStore(files);
    const reader = createCatalogueReader({
      ...readerOptions(store, release),
      removed: async (ids) => {
        asked.push(ids);
        return ids.filter((id) => listed.has(id));
      },
    });
    return { listed, asked, store, reader };
  };

  it('are gone from the next page on, also from files in memory, and back when they are taken off the list', async () => {
    const { listed, store, reader } = setUp(wideFiles, RELEASE);
    const before = await reader.page(WIDE, 'one', null);
    const [first, second] = before.places;
    const last = before.places.at(-1);
    for (const one of [first, second, last]) listed.add(one?.id as string);
    store.asked.length = 0;
    const without = await reader.page(WIDE, 'one', null);
    expect(store.asked).toEqual([]);
    expect(without.places).toEqual(before.places.filter(({ id }) => !listed.has(id)));
    expect(without.places).toHaveLength(before.places.length - 3);
    // The walk goes on where it would have.
    expect(without.next).toBe(before.next);
    listed.clear();
    expect(await reader.page(WIDE, 'one', null)).toEqual(before);
  });

  it('change neither the order nor the cursors of a walk; a page of them alone is empty and goes on', async () => {
    const { listed, reader } = setUp(catalogue('NO', dense()), RELEASE);
    const search = { categories: [], places: [area('NO')] };
    const whole = await walk(reader, search, 'one');
    // The whole second page, and the last place of the third: the cursor stands behind it.
    for (const { id } of whole.pages[1]?.places ?? []) listed.add(id);
    listed.add(whole.pages[2]?.places.at(-1)?.id as string);
    const rest = await walk(reader, search, 'one');
    expect(rest.pages.map(({ next }) => next)).toEqual(whole.pages.map(({ next }) => next));
    expect(rest.pages[1]?.places).toEqual([]);
    expect(rest.ids).toEqual(whole.ids.filter((id) => !listed.has(id)));
    // `count` stays an upper limit.
    expect(await reader.count(search)).toBe(whole.ids.length);
  });

  it('are asked for once a page, with the places of that page alone; not for an empty one', async () => {
    const { asked, reader } = setUp(wideFiles, RELEASE);
    const page = await reader.page(WIDE, 'one', null);
    expect(asked).toEqual([page.places.map(({ id }) => id)]);
    asked.length = 0;
    await reader.page({ categories: ['no_such_category'], places: [area('US')] }, 'one', null);
    expect(asked).toEqual([]);
  });

  it('one that is listed while the files are read is left out of that very page', async () => {
    const { listed, store, reader } = setUp(wideFiles, RELEASE);
    const id = (await setUp(wideFiles, RELEASE).reader.page(WIDE, 'one', null)).places[0]?.id;
    const { readShared } = store;
    store.readShared = async (key) => {
      if (isSquareFile(key)) listed.add(id as string);
      return readShared(key);
    };
    const { places } = await reader.page(WIDE, 'one', null);
    expect(places.length).toBeGreaterThan(0);
    expect(places.map((own) => own.id)).not.toContain(id);
  });

  it('an error of the question is an error of the page', async () => {
    const down = new Error('the database is down');
    const reader = createCatalogueReader({
      ...readerOptions(memoryStore(wideFiles), RELEASE),
      removed: () => Promise.reject(down),
    });
    await expect(reader.page(WIDE, 'one', null)).rejects.toBe(down);
  });
});

describe('the cursor', () => {
  const invalid = { name: 'CatalogueError', code: 'cursor_invalid' };
  const start = async () => {
    const { store, reader } = readerOf(wideFiles, RELEASE);
    const first = await reader.page(WIDE, 'the salt of one', null);
    const next = first.next as string;
    store.asked.length = 0;
    return { store, reader, first, next };
  };

  it('is at most 1,000 characters and does not hold the salt', async () => {
    const { next } = await start();
    expect(next.length).toBeLessThanOrEqual(1_000);
    expect(Buffer.from(next, 'base64url').toString()).not.toContain('the salt of one');
  });

  it('is refused when torn, changed, too long, or of another search or salt', async () => {
    const { store, reader, next } = await start();
    const bent = [
      '',
      next.slice(0, -1),
      next.slice(0, next.length >> 1),
      next.slice(1),
      `${next}=`,
      `${next}A`,
      'A'.repeat(5_000),
      Buffer.from('null').toString('base64url'),
      Buffer.from('{"v":1}').toString('base64url'),
    ];
    for (let at = 0; at < next.length; at += 1)
      bent.push(`${next.slice(0, at)}${next[at] === 'A' ? 'B' : 'A'}${next.slice(at + 1)}`);
    for (const cursor of bent)
      await expect(reader.page(WIDE, 'the salt of one', cursor), cursor).rejects.toMatchObject(
        invalid,
      );
    await expect(reader.page(WIDE, 'the salt of two', next)).rejects.toMatchObject(invalid);
    await expect(reader.page(FLORIST, 'the salt of one', next)).rejects.toMatchObject(invalid);
    expect(store.asked).toEqual([]);
  });

  it('with a right sum and a square of another search: refused, no square read', async () => {
    const { next } = await start();
    const { store, reader } = readerOf(wideFiles, RELEASE);
    const members = open(next);
    for (const square of ['US/8-0-0', 'SE/8-140-75', '../../x', 'US/../../../t', '']) {
      await expect(
        reader.page(WIDE, 'the salt of one', sealed({ ...members, square })),
        square,
      ).rejects.toMatchObject(invalid);
    }
    expect(store.asked.filter(isSquareFile)).toEqual([]);
    expect(store.asked.every((key) => fileName(key) === 'index')).toBe(true);
  });

  it('of an old release starts the walk of the release in use from the front', async () => {
    const { reader, first, next } = await start();
    const old = sealed({ ...open(next), release: '1999-01-01.0', square: 'US/8-0-0' });
    expect(await reader.page(WIDE, 'the salt of one', old)).toEqual(first);
    // But not of another search.
    await expect(reader.page(FLORIST, 'the salt of one', old)).rejects.toMatchObject(invalid);
  });

  it('asks for the release once a call', async () => {
    let asked = 0;
    const options = readerOptions(memoryStore(wideFiles), RELEASE);
    const reader = createCatalogueReader({
      ...options,
      inUse: async () => {
        asked += 1;
        return options.inUse();
      },
    });
    await reader.page(WIDE, 'one', null);
    expect(asked).toBe(1);
  });
});
