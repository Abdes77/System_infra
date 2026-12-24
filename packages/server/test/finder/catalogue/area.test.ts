import { beforeAll, describe, expect, it } from 'vitest';
import { packCountry } from '../../../../../tools/finder/country-index.mjs';
import { tileOf } from '../../../../../tools/finder/squares.mjs';
import {
  type Area,
  areaOf,
  type Box,
  boxOfSquare,
  checkPlace,
  distanceKm,
  touches,
} from '../../../src/finder/catalogue/area';
import { createCatalogueFiles } from '../../../src/finder/catalogue/files';
import type { CataloguePlace, FinderPlace } from '../../../src/finder/catalogue/format';
import {
  AREA_KINDS,
  area,
  fileName,
  HAND_RELEASE,
  handmadeCatalogue,
  type Invented,
  inUseOf,
  inventedCatalogue,
  type MemoryStore,
  memoryStore,
  plainArea,
  plainDistanceKm,
  seeded,
  seededArea,
} from './support';

const SEED = 3908;

let invented: Invented;
beforeAll(() => {
  invented = inventedCatalogue();
});

const read = async (place: FinderPlace): Promise<Area> => {
  const store = memoryStore(invented.files);
  return areaOf(
    createCatalogueFiles(() => store),
    await inUseOf(store, invented.release)(),
    place,
  );
};
const idsOf = (places: readonly CataloguePlace[]) => places.map(({ id }) => id).sort();

/** A country of given places, as the import writes it. */
function country(places: Partial<CataloguePlace>[]) {
  const release = HAND_RELEASE;
  const all = places.map(
    (fields, n): CataloguePlace => ({
      id: `p${n}`,
      name: `Place ${n}`,
      category: 'cafe',
      otherCategories: [],
      country: 'GB',
      region: null,
      city: null,
      postalCode: null,
      street: null,
      lat: 51.5,
      lng: -0.1,
      site: null,
      phone: null,
      confidence: 900,
      source: 'overture',
      ...fields,
    }),
  );
  const packed = packCountry({ release, country: 'GB', places: all });
  const store = memoryStore(packed.map(({ key, bytes }) => [key, bytes]));
  const files = createCatalogueFiles(() => store);
  return {
    all,
    find: async (members: Partial<FinderPlace>) =>
      areaOf(files, await inUseOf(store, release)(), area('GB', members)),
  };
}

describe('areaOf', () => {
  it(`names every square of its places, and its test finds exactly them (seed ${SEED})`, async () => {
    const random = seeded(SEED);
    for (let n = 0; n < 15 * AREA_KINDS.length; n += 1) {
      const place = seededArea(
        invented.places,
        AREA_KINDS[n % AREA_KINDS.length] ?? 'city',
        random,
      );
      const found = await read(place);
      const truth = plainArea(invented.places, place);
      const about = JSON.stringify(place);
      expect(truth.length, about).toBeGreaterThan(0);
      expect(idsOf(invented.places.filter(found.holds)), about).toEqual(idsOf(truth));
      const squares = found.squares.map((at) => found.index.squares[at]?.key);
      const named = new Set(squares);
      expect(
        truth.filter(({ square }) => !named.has(square)),
        about,
      ).toEqual([]);
      expect(named.size).toBe(squares.length);
    }
  });

  it('takes only the squares that both the region and the code name', async () => {
    const { find } = country([
      { region: 'A', postalCode: 'X1', lat: 51 },
      { region: 'A', postalCode: 'Y1', lat: 54 },
      { region: 'B', postalCode: 'X1', lat: 57 },
    ]);
    expect((await find({ region: 'A' })).squares).toHaveLength(2);
    expect((await find({ postalPrefix: 'X' })).squares).toHaveLength(2);
    expect((await find({ region: 'A', postalPrefix: 'X' })).squares).toHaveLength(1);
  });

  it('names all the parts of a square that was cut', async () => {
    // One street corner with more places than a file may hold.
    const { all, find } = country(
      Array.from({ length: 5_001 }, () => ({
        city: 'London',
        region: 'ENG',
        postalCode: 'E1 6AN',
      })),
    );
    for (const members of [
      {},
      { region: 'eng' },
      { city: 'london' },
      { postalPrefix: 'E1' },
      { city: 'london', radiusKm: 1 },
    ]) {
      const { index, squares, limit } = await find(members);
      const keys = squares.map((at) => index.squares[at]?.key ?? '');
      expect(keys.map((key) => key.replace(/^14-\d+-\d+/, ''))).toEqual(['-1', '-2']);
      expect(limit(null)).toBe(all.length);
    }
  });
});

describe('postal codes', () => {
  const codes = ['E1 6AN', 'E16 4AA', 'E1 7AA', 'E2 8DY', 'N1 9GU', '111 22', '11122', '11133'];
  const found = async (members: Partial<FinderPlace>) => {
    const { all, find } = country(
      codes.map((postalCode, n) => ({ postalCode, region: n % 2 ? 'odd' : 'even' })),
    );
    const { holds, limit } = await find(members);
    const places = all.filter(holds).map(({ postalCode }) => postalCode);
    expect(limit(null)).toBeGreaterThanOrEqual(places.length);
    return places;
  };

  it('E1 finds E1 6AN and E16 4AA, E1 6 only the first', async () => {
    expect(await found({ postalPrefix: 'E1' })).toEqual(['E1 6AN', 'E16 4AA', 'E1 7AA']);
    expect(await found({ postalPrefix: 'e1 6' })).toEqual(['E1 6AN']);
    expect(await found({ postalPrefix: 'E16' })).toEqual(['E16 4AA']);
  });

  it('111 22 and 11122 are one code', async () => {
    expect(await found({ postalPrefix: '111 22' })).toEqual(['111 22', '11122']);
    expect(await found({ postalPrefix: '11122' })).toEqual(['111 22', '11122']);
    expect(await found({ postalPrefix: '111 2' })).toEqual(['111 22', '11122']);
  });

  it('a prefix of 1 and of 5 characters, and one with a region', async () => {
    expect(await found({ postalPrefix: 'E' })).toHaveLength(4);
    expect(await found({ postalPrefix: 'E16 4' })).toEqual(['E16 4AA']);
    expect(await found({ postalPrefix: '1' })).toEqual(['111 22', '11122', '11133']);
    expect(await found({ postalPrefix: 'E1', region: 'EVEN' })).toEqual(['E1 6AN', 'E1 7AA']);
  });

  it('a code nobody has, and one that is empty, find nothing', async () => {
    for (const postalPrefix of ['Z', 'E3', '', ' ', '-'])
      expect(await found({ postalPrefix }), postalPrefix).toEqual([]);
    expect(await found({ postalPrefix: 'E1', region: 'west' })).toEqual([]);
  });
});

describe('names', () => {
  it('Malmö, MALMO and "malmö " are one city', async () => {
    const [first, ...others] = await Promise.all(
      ['Malmö', 'MALMO', 'malmö '].map((city) => read(area('SE', { city }))),
    );
    expect(first?.parts[0]?.rule).toMatchObject({ city: 'malmo', region: 'm' });
    expect(first?.limit(null)).toBeGreaterThan(20);
    for (const other of others) {
      expect(other.parts[0]?.rule).toEqual(first?.parts[0]?.rule);
      expect(other.squares).toEqual(first?.squares);
    }
  });

  it('of two cities of one name the larger, with its region the other', async () => {
    const larger = await read(area('US', { city: 'Springfield' }));
    const smaller = await read(area('US', { city: 'springfield', region: 'il' }));
    expect(larger.parts[0]?.rule.region).toBe('ma');
    expect(larger.sameName).toBe(2);
    expect(smaller.parts[0]?.rule.region).toBe('il');
    expect(smaller.sameName).toBe(1);
    expect(larger.limit(null)).toBeGreaterThan(smaller.limit(null));
    const circle = (await read(area('US', { city: 'Springfield', radiusKm: 5 }))).parts[0]?.rule
      .circle;
    expect(circle?.lng).toBeCloseTo(-72.59, 1);
  });

  it('a city whose places all name no region is found', async () => {
    const { find } = country([{ city: 'Bath' }, { city: 'York', region: 'ENG' }]);
    const bath = await find({ city: 'Bath' });
    expect([bath.parts[0]?.rule.region, bath.limit(null), bath.sameName]).toEqual(['', 1, 1]);
  });

  it('an unknown or empty name gives nothing, not an error', async () => {
    for (const members of [
      { region: 'Atlantis' },
      { region: '' },
      { city: 'Atlantis' },
      { city: ' ' },
      { city: 'Malmö', region: 'AB' },
      { city: 'Malmö', region: '-' },
      { city: 'Atlantis', radiusKm: 10 },
    ]) {
      const { parts, squares, limit, holds } = await read(area('SE', members));
      expect([parts, squares, limit(null)], JSON.stringify(members)).toEqual([[], [], 0]);
      expect(invented.places.some(holds)).toBe(false);
    }
  });
});

describe('places that name a city and no region', () => {
  const SOUTH = { city: 'York', lat: 51.5, lng: -0.1 };
  const NORTH = { city: 'York', lat: 57.5, lng: -4.2 };
  /** The numbers of the places an area holds, and what else it says. */
  const look = async (
    { all, find }: ReturnType<typeof country>,
    members: Partial<FinderPlace> = {},
  ) => {
    const { holds, limit, sameName, squares, parts } = await find({ city: 'york', ...members });
    return {
      region: parts[0]?.rule.region,
      places: all.flatMap((place, n) => (holds(place) ? [n] : [])),
      limit: limit(null),
      sameName,
      squares: squares.length,
    };
  };

  it('are places of the city beside them, also when its region is given', async () => {
    const of = country([{ ...SOUTH, region: 'S' }, { ...SOUTH, region: 'S' }, SOUTH]);
    const york = { region: 's', places: [0, 1, 2], limit: 3, sameName: 1, squares: 1 };
    expect(await look(of)).toEqual(york);
    expect(await look(of, { region: 'S' })).toEqual(york);
    // The region alone is what the places themselves say.
    expect((await of.find({ region: 'S' })).limit(null)).toBe(2);
  });

  it('go to the nearer of two cities of one name far apart', async () => {
    const of = country([
      ...Array(3).fill({ ...SOUTH, region: 'S' }),
      ...Array(2).fill({ ...NORTH, region: 'N' }),
      SOUTH,
      NORTH,
    ]);
    // The index has the last two in one entry, so the limit counts both; the test of a place does not.
    const south = { region: 's', places: [0, 1, 2, 5], limit: 5, squares: 1 };
    expect(await look(of)).toEqual({ ...south, sameName: 2 });
    expect(await look(of, { region: 'S' })).toEqual({ ...south, sameName: 1 });
    expect(await look(of, { region: 'N' })).toEqual({
      region: 'n',
      places: [3, 4, 6],
      limit: 4,
      sameName: 1,
      squares: 1,
    });
  });

  it('count for the size of the city they are near, and not for the one far away', async () => {
    const of = country([
      ...Array(3).fill({ ...SOUTH, region: 'S' }),
      ...Array(2).fill({ ...NORTH, region: 'N' }),
      NORTH,
      NORTH,
    ]);
    const north = { region: 'n', places: [3, 4, 5, 6], limit: 4, sameName: 2, squares: 1 };
    expect(await look(of)).toEqual(north);
    const south = { region: 's', places: [0, 1, 2], limit: 3, sameName: 1, squares: 1 };
    expect(await look(of, { region: 'S' })).toEqual(south);
  });

  it('are a city of their own when they are near none', async () => {
    const of = country([{ ...SOUTH, region: 'S' }, NORTH, NORTH]);
    const alone = { region: '', places: [1, 2], limit: 2, sameName: 2, squares: 1 };
    expect(await look(of)).toEqual(alone);
    expect(await look(of, { region: 'S' })).toMatchObject({ places: [0], limit: 1, sameName: 1 });
    // No place says that this York is in N, and a region is never guessed: not found, not a wrong one.
    expect(await look(of, { region: 'N' })).toMatchObject({ places: [], limit: 0, sameName: 0 });
  });

  it('are near up to 25 km from the box of the city, also over longitude 180', async () => {
    const degrees = (km: number) => (km / 6_371) * (180 / Math.PI);
    const at = (km: number) =>
      country([
        { ...SOUTH, region: 'S' },
        { ...SOUTH, region: 'S', lat: SOUTH.lat + 1 },
        { ...SOUTH, lat: SOUTH.lat + 1 + degrees(km) },
      ]);
    expect(await look(at(24.9), { region: 'S' })).toMatchObject({ places: [0, 1, 2], limit: 3 });
    expect(await look(at(25.1), { region: 'S' })).toMatchObject({ places: [0, 1], limit: 2 });
    const line = country([
      { ...SOUTH, region: 'S', lng: 179.95 },
      { ...SOUTH, lng: -179.95 },
    ]);
    expect(await look(line)).toMatchObject({ places: [0, 1], limit: 2, sameName: 1, squares: 2 });
  });

  it('are narrowed by a postal prefix like the others', async () => {
    const of = country([
      { ...SOUTH, region: 'S', postalCode: 'E1 6AN' },
      { ...SOUTH, postalCode: 'E1 7AA' },
      { ...SOUTH, postalCode: 'N1 9GU' },
    ]);
    expect(await look(of, { postalPrefix: 'E1' })).toMatchObject({ places: [0, 1], limit: 2 });
    expect(await look(of, { postalPrefix: 'N1' })).toMatchObject({ places: [2], limit: 1 });
    expect(await look(of, { postalPrefix: 'W1' })).toMatchObject({ places: [], limit: 0 });
  });

  it('keep the count above the truth wherever they lie: 300 searches (seed 3911)', async () => {
    const random = seeded(3911);
    for (let n = 0; n < 100; n += 1) {
      // Up to three cities of one name, with and without region, 5 to 150 km apart, at any latitude.
      const lat = random() * 160 - 80;
      const lng = n % 5 ? random() * 340 - 170 : 180 - random() / 5;
      const cities = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, c) => ({
        region: `R${c}`,
        lat: lat + random() * 1.4,
        lng: lng + (random() * 1.4) / Math.cos((lat * Math.PI) / 180),
      }));
      const { all, find } = country(
        Array.from({ length: 12 }, (_, k) => {
          const city = cities[k % cities.length] as (typeof cities)[number];
          const east = city.lng + (random() - 0.5) / 5;
          return {
            city: 'York',
            region: random() < 0.6 ? city.region : null,
            lat: city.lat + (random() - 0.5) / 5,
            lng: east > 180 ? east - 360 : east,
          };
        }),
      );
      for (const region of [null, 'R0', 'R1']) {
        const { index, holds, limit, squares } = await find({ city: 'York', region });
        const held = all.filter(holds);
        const about = `${n} ${region} ${JSON.stringify(all.map((p) => [p.region, p.lat, p.lng]))}`;
        expect(limit(null), about).toBeGreaterThanOrEqual(held.length);
        const names = squares.map((at) => index.squares[at]?.key);
        for (const place of held) {
          const { x, y } = tileOf(place.lat, place.lng, 8);
          expect(names, about).toContain(`8-${x}-${y}`);
        }
      }
    }
  });
});

describe('what is read', () => {
  const read = async (store: MemoryStore, release: string, place: FinderPlace) => {
    store.asked.length = 0;
    const { files } = await areaOf(
      createCatalogueFiles(() => store),
      await inUseOf(store, release)(),
      place,
    );
    expect([...store.asked].sort()).toEqual([...files].sort());
    return files.map(fileName);
  };

  it('of a country with one part of each list', async () => {
    const store = memoryStore(invented.files);
    const of = (members: Partial<FinderPlace>) =>
      read(store, invented.release, area('SE', members));
    expect(await of({})).toEqual(['index']);
    expect(await of({ region: 'M' })).toEqual(['index', 'regions-1']);
    expect(await of({ city: 'Malmö' })).toEqual(['index', 'index-1']);
    expect(await of({ city: 'Malmö', region: 'M' })).toEqual(['index', 'index-1']);
    expect(await of({ city: 'Malmö', postalPrefix: '2' })).toEqual(['index', 'index-1']);
    expect(await of({ postalPrefix: '2' })).toEqual(['index', 'postal-1']);
    expect(await of({ region: 'M', postalPrefix: '2' })).toEqual([
      'index',
      'regions-1',
      'postal-1',
    ]);
    expect(await of({ city: 'Malmö', radiusKm: 100 })).toEqual(['index', 'index-1']);
  });

  it('of a country with 16 city parts and 2 postal parts', async () => {
    const store = memoryStore(handmadeCatalogue().files);
    const of = (members: Partial<FinderPlace>) => read(store, HAND_RELEASE, area('US', members));
    expect(await of({})).toEqual(['index']);
    expect(await of({ region: 'North' })).toEqual(['index', 'regions-1']);
    expect(await of({ city: 'City C' })).toEqual(['index', 'index-3']);
    expect(await of({ city: 'City P', region: 'South' })).toEqual(['index', 'index-16']);
    expect(await of({ city: 'City C', radiusKm: 100 })).toEqual(['index', 'index-3']);
    expect(await of({ postalPrefix: '1' })).toEqual(['index', 'postal-1']);
    expect(await of({ postalPrefix: '100' })).toEqual(['index', 'postal-1']);
    expect(await of({ postalPrefix: '20812' })).toEqual(['index', 'postal-2']);
    expect(await of({ postalPrefix: '2', region: 'South' })).toEqual([
      'index',
      'regions-1',
      'postal-2',
    ]);
    // No range holds them.
    expect(await of({ city: 'Atlantis' })).toEqual(['index']);
    expect(await of({ postalPrefix: '3' })).toEqual(['index']);
  });
});

describe('the circle', () => {
  const KEY = '12-2200-1343';
  const [south, west, north, east] = boxOfSquare(KEY);
  const lat = (south + north) / 2;
  const lng = (west + east) / 2;
  /** Degrees of latitude in `km`. */
  const up = (km: number) => (km / 6_371) * (180 / Math.PI);

  it('gives a square the box of its tile', () => {
    expect(tileOf(lat, lng, 12)).toEqual({ x: 2200, y: 1343 });
    const beside: [number, number, number, number][] = [
      [north + 1e-5, lng, 2200, 1342],
      [south - 1e-5, lng, 2200, 1344],
      [lat, west - 1e-5, 2199, 1343],
      [lat, east + 1e-5, 2201, 1343],
    ];
    for (const [a, b, x, y] of beside) expect(tileOf(a, b, 12)).toEqual({ x, y });
    expect(boxOfSquare(`${KEY}-7`)).toEqual([south, west, north, east]);
    expect(boxOfSquare('8-0-0')[2]).toBe(90);
    expect(boxOfSquare('8-255-255').slice(0, 4)).toEqual([-90, 178.59375, expect.any(Number), 180]);
  });

  it('a tile inside, around, cut, touched at a corner, and just missed', () => {
    const box: Box = [south, west, north, east];
    expect(touches({ lat, lng, km: 100 }, box)).toBe(true); // inside the circle
    expect(touches({ lat, lng, km: 1 }, box)).toBe(true); // around the circle
    expect(touches({ lat: north + up(2), lng, km: 2.5 }, box)).toBe(true); // cut from above
    expect(touches({ lat: north + up(2), lng, km: 1.99 }, box)).toBe(false);
    for (const [cornerLat, cornerLng, a, b] of [
      [north, east, 1, 1],
      [north, west, 1, -1],
      [south, east, -1, 1],
      [south, west, -1, -1],
    ] as const) {
      const middle = { lat: cornerLat + a * 0.05, lng: cornerLng + b * 0.08 };
      const km = plainDistanceKm(middle.lat, middle.lng, cornerLat, cornerLng);
      expect(touches({ ...middle, km: km + 0.005 }, box)).toBe(true);
      expect(touches({ ...middle, km: km - 0.005 }, box)).toBe(false);
    }
  });

  it('the nearest point of a tile beside the middle is not at its latitude near a pole', () => {
    // At 84 degrees the way over the ice is shorter than the way along the parallel.
    const box: Box = [80, 0, 89, 10];
    const along = plainDistanceKm(84, 60, 84, 10);
    const over = Math.min(
      ...Array.from({ length: 9_001 }, (_, n) => plainDistanceKm(84, 60, 80 + n / 1000, 10)),
    );
    expect(over).toBeLessThan(along - 10);
    expect(touches({ lat: 84, lng: 60, km: over + 0.01 }, box)).toBe(true);
    expect(touches({ lat: 84, lng: 60, km: over - 0.01 }, box)).toBe(false);
  });

  it('reaches over longitude 180 and over the poles', () => {
    expect(touches({ lat: 0, lng: 179.9, km: 30 }, boxOfSquare('14-0-8191'))).toBe(true);
    expect(touches({ lat: 0, lng: 179.9, km: 10 }, boxOfSquare('14-0-8191'))).toBe(false);
    expect(touches({ lat: 89.8, lng: 0, km: 100 }, boxOfSquare('8-255-0'))).toBe(true);
    expect(touches({ lat: -89.8, lng: 0, km: 100 }, boxOfSquare('8-128-255'))).toBe(true);
  });

  it(`holds every place a plain loop finds, 200 middles, 1 to 100 km (seed ${SEED})`, () => {
    const random = seeded(SEED);
    let inside = 0;
    let missed = 0;
    for (let n = 0; n < 200; n += 1) {
      // Most where people live, every tenth near a pole or longitude 180.
      const far = n % 10 === 0;
      const middle = {
        lat: far ? (random() < 0.5 ? -1 : 1) * (80 + random() * 10) : random() * 140 - 70,
        lng: n % 20 === 10 ? 179.9 + random() / 10 : random() * 360 - 180,
        km: n < 2 ? 1 + 99 * n : 1 + random() * 99,
      };
      const zoom = 8 + (n % 7);
      for (let p = 0; p < 60; p += 1) {
        const reach = 1.5 * up(middle.km);
        const lat = Math.max(-90, Math.min(90, middle.lat + (random() * 2 - 1) * reach));
        const wide = Math.min(180, reach / Math.max(0.001, Math.cos((middle.lat * Math.PI) / 180)));
        const lng = ((middle.lng + (random() * 2 - 1) * wide + 540) % 360) - 180;
        const { x, y } = tileOf(lat, lng, zoom);
        const near = plainDistanceKm(middle.lat, middle.lng, lat, lng) <= middle.km;
        const touched = touches(middle, boxOfSquare(`${zoom}-${x}-${y}`));
        if (near) {
          inside += 1;
          expect(touched, JSON.stringify({ middle, lat, lng, zoom })).toBe(true);
        } else if (!touched) missed += 1;
      }
    }
    // Both kinds came up, so neither "always" nor "never" would pass.
    expect(inside).toBeGreaterThan(2_000);
    expect(missed).toBeGreaterThan(500);
  });

  it('measures distances as another formula does', () => {
    const random = seeded(SEED);
    for (let n = 0; n < 200; n += 1) {
      const [a, b, c, d] = [random(), random(), random(), random()] as const;
      const points = [a * 180 - 90, b * 360 - 180, c * 180 - 90, d * 360 - 180] as const;
      expect(distanceKm(...points)).toBeCloseTo(plainDistanceKm(...points), 3);
    }
  });
});

describe('checkPlace', () => {
  it('refuses what cannot be asked for', () => {
    const invalid = expect.objectContaining({ name: 'CatalogueError', code: 'search_invalid' });
    for (const place of [
      area('se'),
      area('SWE'),
      area(''),
      area('S/'),
      area('SE\n'),
      area('SE', { radiusKm: 10 }),
      area('SE', { region: 'M', radiusKm: 10 }),
      area('SE', { city: 'Malmö', radiusKm: 0 }),
      area('SE', { city: 'Malmö', radiusKm: 0.99 }),
      area('SE', { city: 'Malmö', radiusKm: 100.01 }),
      area('SE', { city: 'Malmö', radiusKm: -5 }),
      area('SE', { city: 'Malmö', radiusKm: Number.NaN }),
    ])
      expect(() => checkPlace(place), JSON.stringify(place)).toThrow(invalid);
    for (const radiusKm of [1, 2.5, 100, null])
      expect(() => checkPlace(area('SE', { city: 'Malmö', radiusKm }))).not.toThrow();
  });
});
