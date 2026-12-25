import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { packCountry } from '../../../../../tools/finder/country-index.mjs';
import { holdFinderCatalogue } from '../../../../db/test/finder-catalogue';
import {
  type CataloguePlace,
  type FinderPlace,
  foldPostal,
} from '../../../src/finder/catalogue/format';
import {
  CATALOGUE_CATEGORIES,
  catalogueReader,
  createCatalogueReader,
} from '../../../src/finder/catalogue/index';
import {
  AREA_KINDS,
  type AreaKind,
  area,
  beneath,
  fileName,
  HAND_RELEASE,
  handmadeCatalogue,
  hasChildren,
  type Invented,
  inUseOf,
  inventedCatalogue,
  type MemoryStore,
  memoryStore,
  plainArea,
  plainSearch,
  readerOptions,
  type Search,
  seeded,
  seededArea,
} from './support';

const SEED = 39_080;

let invented: Invented;
beforeAll(() => {
  invented = inventedCatalogue();
});

const readerOf = (store: MemoryStore, release = invented.release) =>
  createCatalogueReader(readerOptions(store, release));
const count = (places: FinderPlace[], categories: string[] = []) =>
  readerOf(memoryStore(invented.files)).count({ categories, places });

/** Where the doc comment of `createCatalogueReader` says that the count is exact. */
function isExact(kind: AreaKind, { categories, places }: Search): boolean {
  const code = foldPostal(places[0]?.postalPrefix ?? '');
  return (
    places.length === 1 &&
    (['country', 'region', 'city', 'city in a region'].includes(kind) ||
      (kind === 'code' && code.length <= 3)) &&
    (categories.length === 0 || (categories.length === 1 && !hasChildren(categories[0] ?? '')))
  );
}

describe('count', () => {
  it(`is never lower than a plain loop, and equal where it is exact: 300 searches (seed ${SEED})`, async () => {
    const random = seeded(SEED);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const leaves = [
      ...new Set(invented.places.flatMap((p) => [p.category, ...p.otherCategories])),
    ].sort();
    // The parents that have at least two of them beneath.
    const parents = CATALOGUE_CATEGORIES.map(({ key }) => key).filter(
      (key) => leaves.filter((leaf) => leaf !== key && beneath(key).includes(leaf)).length > 1,
    );
    expect(parents.length).toBeGreaterThan(0);

    const reader = readerOf(memoryStore(invented.files));
    const seen = { exact: 0, parent: 0, twice: 0, noCityInRadius: 0, noCityByCode: 0, several: 0 };
    for (let n = 0; n < 300; n += 1) {
      const kind = AREA_KINDS[n % AREA_KINDS.length] ?? 'city';
      const places = [seededArea(invented.places, kind, random)];
      const more = random();
      if (more < 0.3) places.push(seededArea(invented.places, pick(AREA_KINDS), random));
      if (more < 0.1) places.push(seededArea(invented.places, pick(AREA_KINDS), random));
      const which = random();
      const categories =
        which < 0.3
          ? []
          : which < 0.6
            ? [pick(leaves)]
            : which < 0.85
              ? [pick(parents)]
              : [pick(leaves), pick(leaves), pick(parents)];
      const search = { categories, places };

      const truth = plainSearch(invented.places, search);
      const counted = await reader.count(search);
      const about = `search ${n}: ${JSON.stringify(search)}`;
      if (isExact(kind, search)) {
        expect(counted, about).toBe(truth.length);
        seen.exact += 1;
      } else expect(counted, about).toBeGreaterThanOrEqual(truth.length);
      const countries = new Set(places.map(({ country }) => country));
      expect(counted, about).toBeLessThanOrEqual(
        invented.places.filter(({ country }) => countries.has(country)).length,
      );

      if (places.length > 1) seen.several += 1;
      const wanted = new Set(categories.flatMap(beneath));
      if (categories.length === 1 && wanted.size > 1) {
        seen.parent += 1;
        const own = (place: (typeof truth)[number]) =>
          new Set([place.category, ...place.otherCategories].filter((c) => wanted.has(c))).size;
        if (truth.some((place) => own(place) > 1)) seen.twice += 1;
      }
      if (truth.some(({ city }) => city === null)) {
        if (kind === 'radius') seen.noCityInRadius += 1;
        if (kind === 'code') seen.noCityByCode += 1;
      }
    }
    // The searches that could go wrong were among them.
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(4);
  });

  it('a list of all the places of a country says what the parts of it say', async () => {
    const all = invented.places.filter(({ country }) => country === 'GB').length;
    expect(await count([area('GB')])).toBe(all);
    // Together with anything in it the country counts once.
    expect(
      await count([area('GB', { city: 'London' }), area('GB'), area('GB', { region: 'ENG' })]),
    ).toBe(all);
  });

  it('counts an area once that lies in another, whatever their order', async () => {
    const region = await count([area('GB', { region: 'ENG' })]);
    const london = area('GB', { city: 'London' });
    const england = area('GB', { region: 'ENG' });
    const scotland = area('GB', { region: 'SCT' });
    // Of London only the places that name no region are not England's by what they say themselves.
    const loose = plainArea(invented.places, london).filter((place) => place.region === null);
    expect(loose.length).toBeGreaterThan(0);
    const both = region + loose.length;
    expect(await count([england, london])).toBe(both);
    expect(await count([area('GB', { city: 'LONDON', region: 'eng' }), england])).toBe(both);
    expect(await count([england, area('GB', { region: 'ENG', postalPrefix: 'E1' })])).toBe(region);
    expect(await count([england, england, scotland])).toBe(region + (await count([scotland])));

    const city = await count([london]);
    expect(await count([london, area('GB', { city: 'london ' })])).toBe(city);
    expect(await count([london, area('GB', { city: 'London', postalPrefix: 'E1' })])).toBe(city);

    const code = await count([area('GB', { postalPrefix: 'E1' })]);
    expect(
      await count([area('GB', { postalPrefix: 'E16' }), area('GB', { postalPrefix: 'E1' })]),
    ).toBe(code);
    // Uppsala lies 64 km from Stockholm.
    const circle = (radiusKm: number) => area('SE', { city: 'Stockholm', radiusKm });
    const wide = await count([circle(100)]);
    expect(await count([circle(1)])).toBeLessThan(wide);
    expect(await count([circle(1), circle(100), circle(100)])).toBe(wide);
  });

  it('counts places that may be of either of two cities of one name once', async () => {
    const place = (n: number, region: string | null, lat: number): CataloguePlace => ({
      ...(invented.places[0] as CataloguePlace),
      id: `p${n}`,
      country: 'US',
      region,
      city: 'Salem',
      lat,
      lng: -90,
    });
    const places = [
      place(0, 'A', 30),
      place(1, 'A', 30),
      place(2, 'B', 45),
      place(3, null, 30),
      place(4, null, 45),
    ];
    const files = packCountry({ release: HAND_RELEASE, country: 'US', places });
    const store = memoryStore(files.map(({ key, bytes }) => [key, bytes]));
    const reader = readerOf(store, HAND_RELEASE);
    const of = (...regions: (string | null)[]) =>
      reader.count({
        categories: [],
        places: regions.map((region) => area('US', { city: 'Salem', region })),
      });
    // 3 places near A and 2 near B; at most 3 as the squares show, whatever the index adds up.
    expect(await of('A')).toBe(3);
    expect(await of('B')).toBe(2);
    expect(await of(null)).toBe(3);
    expect(await of('A', 'B')).toBe(5);
    expect(await reader.describePlace(area('US', { city: 'Salem' }))).toEqual({
      known: true,
      sameName: 2,
      places: 3,
    });
  });

  it('adds countries up', async () => {
    const [se, no] = [await count([area('SE')]), await count([area('NO')])];
    expect(await count([area('SE'), area('NO'), area('SE', { city: 'Malmö' })])).toBe(se + no);
  });

  it('a radius: the squares it touches, and the cities in a country with few parts', async () => {
    const malmo = area('SE', { city: 'Malmö', radiusKm: 1 });
    const counted = await count([malmo]);
    // Malmö's own square and cities, and not the other half of the country.
    expect(counted).toBeGreaterThanOrEqual(plainArea(invented.places, malmo).length);
    expect(counted).toBeLessThan((await count([area('SE')])) / 2);
    const cafes = await count([malmo], ['cafe']);
    expect(cafes).toBeLessThan(counted);
    expect(cafes).toBeLessThan(await count([area('SE')], ['cafe']));
  });

  it('a category nobody knows finds nothing, and does not mean every category', async () => {
    expect(await count([area('SE')], ['no_such_category'])).toBe(0);
    expect(await count([area('SE')], ['no_such_category', 'cafe'])).toBe(
      await count([area('SE')], ['cafe']),
    );
    expect(await count([])).toBe(0);
  });

  it('refuses a search that is too large or cannot be asked for, before anything is read', async () => {
    const store = memoryStore(invented.files);
    const reader = createCatalogueReader({
      store,
      inUse: () => Promise.reject(new Error('asked')),
    });
    const invalid = { name: 'CatalogueError', code: 'search_invalid' };
    const many = (n: number) => Array.from({ length: n }, () => area('SE', { city: 'Malmö' }));
    for (const search of [
      { categories: [], places: many(101) },
      { categories: Array(401).fill('cafe'), places: many(1) },
      { categories: [], places: [area('SE'), area('SE', { radiusKm: 5 })] },
      { categories: [], places: [area('Se')] },
    ])
      await expect(reader.count(search)).rejects.toMatchObject(invalid);
    await expect(reader.describePlace(area('SE', { radiusKm: 5 }))).rejects.toMatchObject(invalid);
    expect(store.asked).toEqual([]);

    const largest = { categories: Array(400).fill('cafe'), places: many(100) };
    expect(await readerOf(store).count(largest)).toBe(await count(many(1), ['cafe']));
  });
});

describe('what count reads', () => {
  const asked = async (store: MemoryStore, release: string, places: FinderPlace[]) => {
    store.asked.length = 0;
    await readerOf(store, release).count({ categories: ['cafe'], places });
    return store.asked.map(fileName);
  };

  it('of the invented catalogue: the index and the parts of the area, never a square', async () => {
    const store = memoryStore(invented.files);
    const of = (members: Partial<FinderPlace>) =>
      asked(store, invented.release, [area('SE', members)]);
    expect(await of({})).toEqual(['index']);
    expect(await of({ region: 'M' })).toEqual(['index', 'regions-1']);
    expect(await of({ city: 'Malmö' })).toEqual(['index', 'index-1']);
    expect(await of({ city: 'Malmö', region: 'M', postalPrefix: '2' })).toEqual([
      'index',
      'index-1',
    ]);
    expect(await of({ postalPrefix: '2' })).toEqual(['index', 'postal-1']);
    expect(await of({ region: 'M', postalPrefix: '2' })).toEqual([
      'index',
      'regions-1',
      'postal-1',
    ]);
    expect(await of({ city: 'Malmö', radiusKm: 100 })).toEqual(['index', 'index-1']);
  });

  it('of a country with 16 city parts: at most 3 files for a code and for a radius', async () => {
    const store = memoryStore(handmadeCatalogue().files);
    const of = (members: Partial<FinderPlace>) => asked(store, HAND_RELEASE, [area('US', members)]);
    expect(await of({})).toEqual(['index']);
    expect(await of({ region: 'North' })).toEqual(['index', 'regions-1']);
    expect(await of({ city: 'City K' })).toEqual(['index', 'index-11']);
    expect(await of({ postalPrefix: '105' })).toEqual(['index', 'postal-1']);
    expect(await of({ postalPrefix: '2', region: 'North' })).toEqual([
      'index',
      'regions-1',
      'postal-2',
    ]);
    expect(await of({ city: 'City K', radiusKm: 100 })).toEqual(['index', 'index-11']);
    expect(await of({ city: 'City K', radiusKm: 100, postalPrefix: '2' })).toEqual([
      'index',
      'index-11',
    ]);
  });

  it('counts there by the squares the circle touches', async () => {
    const reader = readerOf(memoryStore(handmadeCatalogue().files), HAND_RELEASE);
    const of = (members: Partial<FinderPlace>, categories: string[] = []) =>
      reader.count({ categories, places: [area('US', members)] });
    // The cities are 255 km apart, one square each.
    expect(await of({ city: 'City K', radiusKm: 1 })).toBe(10);
    expect(await of({ city: 'City K', radiusKm: 100 }, ['cafe'])).toBe(10);
    expect(await of({ city: 'City K', radiusKm: 100 }, ['florist'])).toBe(0);
    expect(await of({ region: 'North' })).toBe(80);
    // Both sums are 80, but only 4 squares are in the entry of the region and in those of the code.
    expect(await of({ region: 'North', postalPrefix: '1' })).toBe(40);
    expect(await of({ region: 'North', postalPrefix: '104' })).toBe(10);
    expect(await of({ postalPrefix: '2' })).toBe(80);
  });

  it('100 cities of 16 parts, in any order, read each part once', async () => {
    const store = memoryStore(handmadeCatalogue().files);
    const places = Array.from({ length: 100 }, (_, n) =>
      area('US', { city: `City ${String.fromCharCode(65 + ((n * 7) % 16))}` }),
    );
    const files = await asked(store, HAND_RELEASE, places);
    expect(files).toHaveLength(17);
    expect(new Set(files).size).toBe(17);
  });

  it('also when the names are spelled in ways that sort otherwise than their folds', async () => {
    const store = memoryStore(handmadeCatalogue().files);
    const spelled = [
      (letter: string) => `CITY ${letter}`,
      (letter: string) => `city ${letter.toLowerCase()}`,
      (letter: string) => `\u200bCity  ${letter}.`,
    ];
    const places = Array.from({ length: 48 }, (_, n) =>
      area('US', { city: spelled[n % 3]?.(String.fromCharCode(65 + ((n * 7) % 16))) ?? '' }),
    );
    const files = await asked(store, HAND_RELEASE, places);
    expect(files).toHaveLength(17);
    expect(new Set(files).size).toBe(17);
  });

  it(`the largest search reads no file twice and no square: 40 of 100 places (seed ${SEED})`, async () => {
    const random = seeded(SEED);
    const store = memoryStore(invented.files);
    const lists = [...invented.files.keys()].filter((key) => !/^\d/.test(fileName(key)));
    let most = 0;
    for (let n = 0; n < 40; n += 1) {
      const places = Array.from({ length: 100 }, (_, at) =>
        seededArea(invented.places, AREA_KINDS[at % AREA_KINDS.length] ?? 'city', random),
      );
      await asked(store, invented.release, places);
      expect(new Set(store.asked).size).toBe(store.asked.length);
      expect(lists).toEqual(expect.arrayContaining(store.asked));
      most = Math.max(most, store.asked.length);
    }
    // Every list of every country: the bound of the doc comment is reached, not only kept.
    expect(most).toBe(lists.length);
  });
});

describe('describePlace', () => {
  const describePlace = (place: FinderPlace) =>
    readerOf(memoryStore(invented.files)).describePlace(place);

  it('says when a name is of two cities, unless the region tells which', async () => {
    const both = await describePlace(area('US', { city: 'Springfield' }));
    expect(both).toMatchObject({ known: true, sameName: 2 });
    const one = await describePlace(area('US', { city: 'Springfield', region: 'IL' }));
    expect(one).toMatchObject({ known: true, sameName: 1 });
    expect(one.places).toBeLessThan(both.places);
    expect(one.places).toBe(await count([area('US', { city: 'Springfield', region: 'IL' })]));
  });

  it('knows a country, a region and a code, and says so of what is not there', async () => {
    for (const place of [
      area('SE'),
      area('SE', { region: 'M' }),
      area('GB', { postalPrefix: 'E1' }),
    ])
      expect(await describePlace(place)).toEqual({
        known: true,
        sameName: 0,
        places: await count([place]),
      });
    for (const members of [{ region: 'X' }, { city: 'Atlantis' }, { postalPrefix: 'ZZ' }])
      expect(await describePlace(area('GB', members))).toEqual({
        known: false,
        sameName: 0,
        places: 0,
      });
  });
});

describe('the release in use', () => {
  it('is asked anew by every call, so that a swap counts at once and nothing is mixed', async () => {
    const next = '2000-02-01.0';
    const store = memoryStore(invented.files);
    const { files } = handmadeCatalogue();
    for (const [key, bytes] of files) store.files.set(key, bytes);
    let release = invented.release;
    const reader = createCatalogueReader({ store, inUse: () => inUseOf(store, release)() });
    const search = { categories: [], places: [area('US')] };
    expect(await reader.count(search)).toBe(300);
    release = HAND_RELEASE;
    expect(await reader.release()).toBe(HAND_RELEASE);
    expect(await reader.count(search)).toBe(160);
    release = next;
    await expect(reader.count(search)).rejects.toMatchObject({ code: 'catalogue_missing' });
    release = invented.release;
    expect(await reader.count(search)).toBe(300);
  });

  it('is asked once by a call, however many countries it has', async () => {
    let asked = 0;
    const store = memoryStore(invented.files);
    const reader = createCatalogueReader({
      store,
      inUse: async () => {
        asked += 1;
        return inUseOf(store, invented.release)();
      },
    });
    await reader.count({ categories: [], places: [area('SE'), area('NO'), area('GB')] });
    expect(asked).toBe(1);
  });

  it('is the active one of the database when none is given', async () => {
    const held = await holdFinderCatalogue();
    const store = memoryStore(invented.files);
    const { index } = await inUseOf(store, invented.release)();
    // Norway's file is another than the one that was imported, and of Finland nothing was noted.
    const countries = Object.entries({ ...index, NO: '0'.repeat(64) })
      .filter(([country]) => country !== 'FI')
      .map(([country, hash]) => [country, { places: 300, index: hash }]);
    try {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await c.query(`update platform.finder_catalogues set state = 'old' where state = 'active'`);
        await c.query(
          `insert into platform.finder_catalogues (release, source, state, places, countries)
           values ($1, 'overture', 'active', 2000, $2::jsonb)
           on conflict (release) do update
             set state = 'active', cleaned_at = null, countries = excluded.countries`,
          [invented.release, JSON.stringify(Object.fromEntries(countries))],
        );
        await c.query('commit');
      });
      const reader = createCatalogueReader({ store });
      expect(await reader.release()).toBe(invented.release);
      expect(await reader.count({ categories: [], places: [area('SE')] })).toBe(300);
      const missing = { code: 'catalogue_missing' };
      for (const country of ['NO', 'FI'])
        await expect(
          reader.count({ categories: [], places: [area(country)] }),
          country,
        ).rejects.toMatchObject(missing);

      // The list of the database, too: a place is gone from the page after it was listed.
      const search = { categories: [], places: [area('SE', { city: 'Malmö' })] };
      const before = await reader.page(search, 'one', null);
      const id = before.places[0]?.id as string;
      await withConn('admin', 'platform', (c) =>
        c.query(
          `select platform_api.finder_removal_add($1::uuid, $2::text, null, null, 'Asked for',
             $1::uuid)`,
          [newId(), id],
        ),
      );
      expect((await reader.page(search, 'one', null)).places).toEqual(before.places.slice(1));
    } finally {
      await held.release();
    }
  });

  it('is read by one reader for the process', () => {
    expect(catalogueReader()).toBe(catalogueReader());
  });
});
