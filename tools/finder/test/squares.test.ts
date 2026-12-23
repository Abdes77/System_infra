// Squares and their files (tools/finder/squares.mjs) on invented places. The generator is seeded;
// the seed stands in the name of each case.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  type CataloguePlace,
  compareText,
  MAX_FILE_BYTES,
  MAX_SQUARE_PLACES,
  MAX_ZOOM,
  MIN_ZOOM,
  type SquareFile,
  squareFileKey,
} from '../../../packages/server/src/finder/catalogue/format';
import { repoRoot } from '../../checks/lib.mjs';
import {
  cutSquares,
  fitting,
  pack,
  packSquare,
  roundCoordinate,
  squareEntry,
  squareOf,
  tileOf,
} from '../squares.mjs';

interface Point {
  lat: number;
  lng: number;
}
interface Packed {
  square: string;
  bytes: Buffer;
  sha256: string;
  places: number;
}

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

const place = (id: string, at: Point, fields: Partial<CataloguePlace> = {}): CataloguePlace => ({
  id,
  name: `Place ${id}`,
  category: 'cafe',
  otherCategories: [],
  country: 'SE',
  region: null,
  city: 'Town',
  postalCode: '111 22',
  street: null,
  lat: at.lat,
  lng: at.lng,
  site: null,
  phone: null,
  confidence: 900,
  source: 'overture',
  ...fields,
});

/** Where a tile begins, worked out the other way round than in `tileOf`. */
const west = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const north = (y: number, z: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

/**
 * Points of an invented country: two dense towns, a crowd on one spot, open land, corners of tiles
 * of every zoom, both poles and both ends of the map.
 */
function points(random: () => number, count: number): Point[] {
  const middle = { lat: random() * 100 - 50, lng: random() * 300 - 150 };
  const around = (at: Point, degrees: number): Point => ({
    lat: at.lat + (random() - 0.5) * degrees,
    lng: at.lng + (random() - 0.5) * degrees,
  });
  const towns = [around(middle, 6), around(middle, 6)];
  const spot = around(middle, 6);
  const out: Point[] = [
    { lat: 90, lng: 180 },
    { lat: -90, lng: -180 },
    { lat: 90, lng: 0 },
    { lat: -90, lng: 180 },
    { lat: 0, lng: 180 },
    { lat: 0, lng: 0 },
  ];
  while (out.length < count) {
    const kind = random();
    if (kind < 0.35) out.push(around(towns[0] as Point, 0.2));
    else if (kind < 0.6) out.push(around(towns[1] as Point, 0.01));
    else if (kind < 0.85) out.push(spot);
    else if (kind < 0.95) out.push(around(middle, 8));
    else {
      const z = MIN_ZOOM + Math.floor(random() * (MAX_ZOOM - MIN_ZOOM + 1));
      const { x, y } = tileOf(towns[0]?.lat ?? 0, towns[0]?.lng ?? 0, z);
      out.push({ lat: north(y, z), lng: west(x, z) });
    }
  }
  return out;
}

/** Ids whose order has nothing to do with the order they are made in. */
const placesOf = (random: () => number, count: number): CataloguePlace[] =>
  points(random, count).map((at, n) =>
    place(`${Math.floor(random() * 1e9).toString(36)}-${n}`, at, {
      name: `Kafé ${n}`,
      confidence: 600 + Math.floor(random() * 400),
    }),
  );

function countsOf(at: Point[]) {
  const counts = new Map<string, { x: number; y: number; places: number }>();
  for (const { lat, lng } of at) {
    const tile = tileOf(lat, lng, MAX_ZOOM);
    const key = `${tile.x}/${tile.y}`;
    const count = counts.get(key);
    if (count) count.places += 1;
    else counts.set(key, { ...tile, places: 1 });
  }
  return [...counts.values()];
}

/** A whole country, as the head of squares.mjs describes it. */
function packAll(places: CataloguePlace[]): Packed[] {
  const squares = cutSquares(countsOf(places));
  const nameOf = squareOf(squares);
  const bySquare = Map.groupBy(places, ({ lat, lng }) => nameOf(lat, lng));
  return squares.flatMap(({ square }: { square: string }) =>
    packSquare(square, bySquare.get(square) ?? []),
  );
}

const textOf = (packed: Packed) =>
  gunzipSync(packed.bytes, { maxOutputLength: MAX_FILE_BYTES }).toString('utf8');
const fileOf = (packed: Packed): SquareFile => JSON.parse(textOf(packed));

const tileOfName = (square: string) => square.split('-').slice(0, 3).map(Number) as number[];

function expectInTile(square: string, { lat, lng }: Point) {
  const [z = 0, x = 0, y = 0] = tileOfName(square);
  const last = 2 ** z - 1;
  const slack = 1e-9;
  const inside =
    lng >= west(x, z) - slack &&
    (lng < west(x + 1, z) + slack || (x === last && lng === 180)) &&
    (lat <= north(y, z) + slack || y === 0) &&
    (lat > north(y + 1, z) - slack || y === last);
  if (!inside) expect.fail(`${lat}, ${lng} is not in the tile of ${square}`);
}

describe('tileOf', () => {
  it('gives the known tiles', () => {
    expect(tileOf(0, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(tileOf(0, 0, 1)).toEqual({ x: 1, y: 1 });
    expect(tileOf(0.000001, -0.000001, 1)).toEqual({ x: 0, y: 0 });
    expect(tileOf(59.3293, 18.0686, 8)).toEqual({ x: 140, y: 75 }); // Stockholm
    expect(tileOf(-33.8688, 151.2093, 8)).toEqual({ x: 235, y: 153 }); // Sydney
  });

  it('agrees with the other formula of the projection, at every zoom (seed 1)', () => {
    const random = generator(1);
    for (let n = 0; n < 5_000; n += 1) {
      const lat = random() * 170 - 85;
      const lng = random() * 360 - 180;
      const zoom = n % (MAX_ZOOM + 1);
      const size = 2 ** zoom;
      const x = Math.floor(((roundCoordinate(lng) + 180) / 360) * size);
      const angle = (roundCoordinate(lat) * Math.PI) / 180;
      const y = Math.floor(((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size);
      expect(tileOf(lat, lng, zoom)).toEqual({ x, y });
    }
  });

  it('keeps the poles and the ends of the map in the outermost tiles', () => {
    const last = 2 ** 14 - 1;
    expect(tileOf(90, 180, 14)).toEqual({ x: last, y: 0 });
    expect(tileOf(-90, 180, 14)).toEqual({ x: last, y: last });
    expect(tileOf(-90, -180, 14)).toEqual({ x: 0, y: last });
    expect(tileOf(86, 179.9999999, 8)).toEqual({ x: 255, y: 0 });
    expect(tileOf(85.0511, 0, 14).y).toBe(tileOf(89, 0, 14).y);
  });

  it('gives a place and its rounded coordinates one tile (seed 2)', () => {
    const random = generator(2);
    for (let n = 0; n < 5_000; n += 1) {
      // Within a rounding step of an edge of zoom 14.
      const lng = west(Math.floor(random() * 2 ** 14), 14) + (random() - 0.5) * 2e-6;
      const lat = north(1 + Math.floor(random() * (2 ** 14 - 1)), 14) + (random() - 0.5) * 2e-6;
      const from = Math.max(-180, lng);
      const rounded = tileOf(roundCoordinate(lat), roundCoordinate(from), 14);
      expect(tileOf(lat, from, 14)).toEqual(rounded);
    }
  });

  it.each([
    [Number.NaN, 0, 8],
    [0, Number.POSITIVE_INFINITY, 8],
    [90.1, 0, 8],
    [0, 180.1, 8],
    [0, 0, 15],
    [0, 0, -1],
    [0, 0, 8.5],
  ])('refuses %d, %d at zoom %d', (lat, lng, zoom) => {
    expect(() => tileOf(lat, lng, zoom)).toThrow(/finder squares: not a (position|zoom)/);
  });
});

describe('a place without a position', () => {
  it.each([null, undefined, '', '59.3', true])('has no tile, not the one at 0, 0 (%j)', (none) => {
    const value = none as unknown as number;
    expect(() => tileOf(value, 18, 8)).toThrow('finder squares: not a position');
    expect(() => tileOf(59.3, value, 8)).toThrow('finder squares: not a position');
    const lost = place('a', { lat: value, lng: value });
    expect(() => packSquare('8-128-128', [lost])).toThrow('finder squares: not a position');
  });
});

describe('roundCoordinate', () => {
  it('keeps 6 decimals and no -0', () => {
    expect(roundCoordinate(18.06861234567)).toBe(18.068612);
    expect(roundCoordinate(-18.0686125)).toBe(-18.068612);
    expect(Object.is(roundCoordinate(-0.0000001), 0)).toBe(true);
  });
});

describe('cutSquares', () => {
  const one = { x: 8192, y: 8192 };

  it('leaves 5,000 places whole and cuts 5,001', () => {
    expect(cutSquares([{ ...one, places: 5_000 }])).toEqual([
      { square: '8-128-128', z: 8, x: 128, y: 128, places: 5_000 },
    ]);
    expect(cutSquares([{ ...one, places: 5_001 }])).toEqual([
      { square: '14-8192-8192', z: 14, x: 8192, y: 8192, places: 5_001 },
    ]);
  });

  it('cuts only the quarters that are still too full', () => {
    // Two corners of one zoom 8 tile; beside the first a second tile of zoom 14.
    const counts = [
      { ...one, places: 4_000 },
      { x: 8193, y: 8192, places: 4_000 },
      { x: 8192 + 63, y: 8192 + 63, places: 10 },
    ];
    const names = ['14-8192-8192', '14-8193-8192', '9-257-257'];
    expect(cutSquares(counts).map((s: { square: string }) => s.square)).toEqual(names);
  });

  it('adds up a tile that comes twice, leaves out empty ones, keeps no order of its input', () => {
    const counts = [
      { ...one, places: 3_000 },
      { x: 1, y: 1, places: 0 },
      { x: 0, y: 0, places: 7 },
      { ...one, places: 3_000 },
    ];
    const squares = cutSquares(counts);
    expect(squares.map((s: { places: number }) => s.places)).toEqual([6_000, 7]);
    expect(cutSquares([...counts].reverse())).toEqual(squares);
    expect(cutSquares([])).toEqual([]);
  });

  it.each([
    { x: -1, y: 0, places: 1 },
    { x: 0, y: 2 ** 14, places: 1 },
    { x: 0.5, y: 0, places: 1 },
    { x: 0, y: 0, places: -1 },
    { x: 0, y: 0, places: Number.NaN },
  ])('refuses %o', (count) => {
    expect(() => cutSquares([count])).toThrow(/finder squares: not a/);
  });
});

describe('squareOf', () => {
  it('refuses a place that was not counted', () => {
    const nameOf = squareOf(cutSquares(countsOf([{ lat: 59.3, lng: 18 }])));
    expect(nameOf(59.3, 18)).toBe('8-140-75');
    expect(() => nameOf(10, 10)).toThrow('no square holds 10, 10');
  });
});

describe('every place has one square', () => {
  it.each([11, 12, 13, 14, 15, 16])(
    'and no square could have been left uncut (seed %d)',
    (seed) => {
      const all = points(generator(seed), 25_000);
      const squares = cutSquares(countsOf(all));
      const nameOf = squareOf(squares);

      const held = new Map<string, number>();
      for (const at of all) {
        const name = nameOf(at.lat, at.lng);
        expectInTile(name, { lat: roundCoordinate(at.lat), lng: roundCoordinate(at.lng) });
        held.set(name, (held.get(name) ?? 0) + 1);
      }
      expect(held.size).toBe(squares.length);
      // The crowd on one spot is there, so the deepest zoom and the cutting are in every seed.
      expect(squares.some((s: { z: number }) => s.z === MAX_ZOOM)).toBe(true);

      const names = new Set(squares.map((s: { square: string }) => s.square));
      const total = (z: number, x: number, y: number) =>
        all.filter(({ lat, lng }) => {
          const tile = tileOf(lat, lng, z);
          return tile.x === x && tile.y === y;
        }).length;
      const parents = new Set<string>();
      for (const { square, z, x, y, places } of squares) {
        expect(places).toBe(held.get(square));
        if (z < MAX_ZOOM) expect(places).toBeLessThanOrEqual(MAX_SQUARE_PLACES);
        for (let up = 1; z - up >= MIN_ZOOM; up += 1) {
          // No square lies in another one: a place in both would have two.
          expect(names.has(`${z - up}-${x >> up}-${y >> up}`)).toBe(false);
        }
        if (z > MIN_ZOOM) parents.add(`${z - 1}-${x >> 1}-${y >> 1}`);
      }
      // The tile a square was cut from held too many places.
      for (const parent of parents) {
        const [z = 0, x = 0, y = 0] = tileOfName(parent);
        expect(total(z, x, y)).toBeGreaterThan(MAX_SQUARE_PLACES);
      }
    },
  );

  it('in the packed files too, with parts as full as they may be (seed 21)', () => {
    const places = placesOf(generator(21), 25_000);
    const packed = packAll(places);
    const ids: string[] = [];
    for (const [n, square] of packed.entries()) {
      const file = fileOf(square);
      expect(file.square).toBe(square.square);
      expect(file.places.length).toBe(square.places);
      expect(square.places).toBeLessThanOrEqual(MAX_SQUARE_PLACES);
      for (const at of file.places) {
        expectInTile(square.square, at);
        ids.push(at.id);
      }
      const [, , , part] = square.square.split('-');
      const next = packed[n + 1];
      const base = tileOfName(square.square).join('-');
      if (part && next?.square === `${base}-${Number(part) + 1}`) {
        expect(square.places).toBe(MAX_SQUARE_PLACES);
      }
    }
    expect(packed.some(({ square }) => square.endsWith('-2'))).toBe(true);
    expect(ids.sort(compareText)).toEqual(places.map((p) => p.id).sort(compareText));
  });
});

describe('packSquare', () => {
  it('gives the same names, bytes and hashes twice and in another order (seed 31)', () => {
    const places = placesOf(generator(31), 12_000);
    const first = packAll(places);
    expect(first.length).toBeGreaterThan(5);
    expect(packAll(places)).toEqual(first);
    expect(packAll(shuffled(places, generator(32)))).toEqual(first);
    for (const { bytes, sha256 } of first) {
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
    }
  });

  it('writes the members in the order of the type, and no others', () => {
    const at = { lat: 59.32930049, lng: 18.0686 };
    const { source, id, ...rest } = place('b', at, { otherCategories: ['pub', 'bar'] });
    const reversed = Object.fromEntries(
      Object.entries({ source, ...rest, id, tile: '14/1/2', emails: ['x'] }).reverse(),
    ) as unknown as CataloguePlace;
    const [packed] = packSquare('8-140-75', [reversed, place('a', at, { name: 'Å "1"' })]);
    const tail = (name: string, others: string) =>
      `"name":${name},"category":"cafe","otherCategories":${others},"country":"SE","region":null,` +
      '"city":"Town","postalCode":"111 22","street":null,"lat":59.3293,"lng":18.0686,' +
      '"site":null,"phone":null,"confidence":900,"source":"overture"}';
    expect(textOf(packed as Packed)).toBe(
      `{"v":1,"square":"8-140-75","places":[{"id":"a",${tail('"Å \\"1\\""', '[]')},` +
        `{"id":"b",${tail('"Place b"', '["pub","bar"]')}]}`,
    );

    // A member that joins the type has to join the files.
    const format = readFileSync(
      join(repoRoot, 'packages/server/src/finder/catalogue/format.ts'),
      'utf8',
    );
    const body = /export interface CataloguePlace \{\n([\s\S]*?)\n\}/.exec(format)?.[1] ?? '';
    const members = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1]);
    expect(Object.keys(fileOf(packed as Packed).places[0] ?? {})).toEqual(members);
  });

  it('orders ids by code point, not as a language does', () => {
    const at = { lat: 59.3, lng: 18 };
    const ids = ['Z', 'a', 'a-', 'a1', 'B', 'ä', 'z', '\uffee', '\u{10000}', '10', '9'];
    const expected = ['10', '9', 'B', 'Z', 'a', 'a-', 'a1', 'z', 'ä', '\uffee', '\u{10000}'];
    const [packed] = packSquare(
      '8-140-75',
      ids.map((id) => place(id, at)),
    );
    expect(fileOf(packed as Packed).places.map((p) => p.id)).toEqual(expected);
  });

  it('cuts 12,000 places on one spot into three parts by id (seed 41)', () => {
    const at = { lat: 59.3293, lng: 18.0686 };
    const ids = Array.from({ length: 12_000 }, (_, n) => `p${String(n).padStart(5, '0')}`);
    const packed = packAll(shuffled(ids, generator(41)).map((id) => place(id, at)));
    const { x, y } = tileOf(at.lat, at.lng, 14);
    expect(packed.map((p) => p.square)).toEqual([1, 2, 3].map((n) => `14-${x}-${y}-${n}`));
    expect(packed.map((p) => p.places)).toEqual([5_000, 5_000, 2_000]);
    expect(packed.flatMap((p) => fileOf(p).places.map((q) => q.id))).toEqual(ids);
  });

  it('cuts by size at any zoom, and only when it must', () => {
    const at = { lat: 59.3293, lng: 18.0686 };
    const some = (count: number, name: string) =>
      Array.from({ length: count }, (_, n) =>
        place(`p${String(n).padStart(4, '0')}`, at, { name }),
      );
    // 3 bytes a letter: counted in letters all of them would fit into one file.
    const places = some(3_000, '店'.repeat(800));
    const packed: Packed[] = packSquare('8-140-75', places);
    expect(packed.map((p) => p.square)).toEqual(['8-140-75-1', '8-140-75-2']);
    expect(packed.flatMap((p) => fileOf(p).places)).toEqual(places);
    const sizes = packed.map((p) => Buffer.byteLength(textOf(p)));
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_FILE_BYTES);
    // One place more would not have fitted into the first part.
    const next = Buffer.byteLength(JSON.stringify(fileOf(packed[1] as Packed).places[0]));
    expect((sizes[0] ?? 0) + 1 + next).toBeGreaterThan(MAX_FILE_BYTES);

    // Exactly 4 MiB stays whole under its own name; a byte more makes two parts.
    const empty = Buffer.byteLength(textOf(packSquare('8-140-75', some(2, ''))[0] as Packed));
    const full = (extra: number) => {
      const [a, b] = some(2, '') as [CataloguePlace, CataloguePlace];
      return [a, { ...b, name: 'x'.repeat(MAX_FILE_BYTES - empty + extra) }];
    };
    const names = (extra: number) =>
      packSquare('8-140-75', full(extra)).map((p: Packed) => p.square);
    expect(names(0)).toEqual(['8-140-75']);
    expect(names(1)).toEqual(['8-140-75-1', '8-140-75-2']);
  });

  it('packs the poles and longitude 180', () => {
    const corners = [
      { lat: 90, lng: 180 },
      { lat: -90, lng: 180 },
      { lat: 90, lng: -180 },
      { lat: -90, lng: -180 },
    ];
    const packed = packAll(corners.map((at, n) => place(`c${n}`, at)));
    expect(packed.map((p) => p.square)).toEqual(['8-0-0', '8-0-255', '8-255-0', '8-255-255']);
    expect(fileOf(packed[2] as Packed).places[0]).toMatchObject({ id: 'c0', lat: 90, lng: 180 });
  });

  it('refuses what would lose or misplace a place', () => {
    const at = { lat: 59.3293, lng: 18.0686 };
    const a = place('a', at);
    expect(() => packSquare('8-140-76', [a])).toThrow('place a is not in square 8-140-76');
    expect(() => packSquare('8-140-75-1', [a])).toThrow('is not in square');
    expect(() => packSquare('7-70-37', [a])).toThrow('not a square: 7-70-37');
    expect(() => packSquare('8-140-75', [])).toThrow('has no places');
    expect(() => packSquare('8-140-75', [a, { ...a, name: 'Other' }])).toThrow('comes twice');
    expect(() =>
      packSquare('8-140-75', [{ ...a, site: undefined } as unknown as CataloguePlace]),
    ).toThrow('place a has no site');
    expect(() => packSquare('8-140-75', [{ ...a, confidence: Number.NaN }])).toThrow(
      'place a has NaN as confidence',
    );
    const many = Array.from({ length: 5_001 }, (_, n) => place(`p${n}`, at));
    expect(() => packSquare('8-140-75', many)).toThrow('has 5001 places and was not cut');
    const huge = { ...a, name: 'x'.repeat(MAX_FILE_BYTES) };
    expect(() => packSquare('8-140-75', [huge])).toThrow('too large for any file: {"id":"a"');
  });
});

describe('pack', () => {
  it('leaves time and system out of the header, and unpacks to the text', () => {
    const { bytes, sha256 } = pack('{"å":1}');
    expect([...bytes.subarray(0, 10)]).toEqual([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 255]);
    expect(gunzipSync(bytes).toString('utf8')).toBe('{"å":1}');
    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('refuses a file that the reader would refuse', () => {
    expect(() => pack('å'.repeat(MAX_FILE_BYTES / 2))).not.toThrow();
    expect(() => pack(`${'å'.repeat(MAX_FILE_BYTES / 2)}x`)).toThrow('bytes unpacked, over');
  });
});

describe('fitting', () => {
  it('shares a list out in its order, by number', () => {
    const wrap = (part: number, body: string) => `{"part":${part},"list":[${body}]}`;
    expect([...fitting(['1', '2', '3'], wrap, 2)]).toEqual([
      { from: 0, to: 2, text: '{"part":1,"list":[1,2]}' },
      { from: 2, to: 3, text: '{"part":2,"list":[3]}' },
    ]);
    expect([...fitting(['1', '2', '3'], wrap)]).toHaveLength(1);
    expect([...fitting([], wrap)]).toEqual([]);
  });
});

describe('squareEntry', () => {
  it('names the square, its places, and length and hash of the file', () => {
    const [packed] = packSquare('8-140-75', [place('a', { lat: 59.3, lng: 18 })]) as [Packed];
    const entry = squareEntry(packed);
    expect(Object.entries(entry)).toEqual([
      ['key', '8-140-75'],
      ['places', 1],
      ['bytes', packed.bytes.length],
      ['sha256', packed.sha256],
    ]);
    expect(squareFileKey('2026-12-17.0', 'SE', entry.key)).toMatch(/\/SE\/8-140-75\.json\.gz$/);
  });
});
