// Cuts the places of a country into squares and packs each square into a file of the catalogue
// (autobuild/SPEC.md Q39.203). Pure: no file, no network, no clock; the same places in any order
// give the same squares, bytes and hashes. Run under `tsx`: it imports the format as TypeScript.
//
// A country, without ever holding it whole:
//
//   1. `tileOf(lat, lng, MAX_ZOOM)` of every place, counted per tile;
//   2. `cutSquares(counts)`: the squares, by name;
//   3. per square its places (`squareOf(squares)(lat, lng)`, or the zoom 14 tiles beneath it) go to
//      `packSquare(square, places)`: one file, or the parts `-1`, `-2`, ... of a square that is still
//      too large;
//   4. of each file only `squareEntry(packed)` is kept, for the index (country-index.mjs).
//
// The tile of a place is always worked out by `tileOf`, never by another formula: a place on the
// edge of a tile could come out on the other side, and `packSquare` refuses a place of another tile.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  compareText,
  MAX_FILE_BYTES,
  MAX_SQUARE_PLACES,
  MAX_ZOOM,
  MIN_ZOOM,
} from '../../packages/server/src/finder/catalogue/format.ts';

/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').CataloguePlace} CataloguePlace */
/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').IndexSquare} IndexSquare */
/** @typedef {{ square: string, z: number, x: number, y: number, places: number }} Square */
/** @typedef {{ square: string, bytes: Buffer, sha256: string, places: number }} PackedSquare */

/** Where the square map of Web Mercator ends. */
const MAX_LATITUDE = 85.0511;
const TILES = 2 ** MAX_ZOOM;

const refuse = (what) => {
  throw new Error(`finder squares: ${what}`);
};

const squareName = (z, x, y) => `${z}-${x}-${y}`;

/** One number per tile: smaller and faster as a key than the name. */
const cellOf = (z, x, y) => (z * TILES + x) * TILES + y;

// ---------- the tile of a place ----------

/** A coordinate as the files hold it: 6 decimals, about 11 cm; never -0. */
export const roundCoordinate = (degrees) => Math.round(degrees * 1e6) / 1e6 + 0;

/**
 * The Web Mercator tile of a place. It is that of the rounded coordinates, so a place read from a
 * file lies in the tile of its file, and it is worked out at zoom 14 and halved from there, so the
 * tiles of the zooms always lie in one another, whatever the last digit of the sine.
 * @param {number} lat
 * @param {number} lng
 * @param {number} zoom 0 to 14
 * @returns {{ x: number, y: number }}
 */
export function tileOf(lat, lng, zoom) {
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > MAX_ZOOM) refuse(`not a zoom: ${zoom}`);
  // Arithmetic takes null for 0: a place without a position would come to lie off Africa.
  if (typeof lat !== 'number' || typeof lng !== 'number') refuse(`not a position: ${lat}, ${lng}`);
  const north = roundCoordinate(lat);
  const east = roundCoordinate(lng);
  if (!(Math.abs(north) <= 90 && Math.abs(east) <= 180)) refuse(`not a position: ${lat}, ${lng}`);
  const sine = Math.sin((Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, north)) * Math.PI) / 180);
  // Longitude 180 is the end of the last tile, not the start of one more.
  const at = (share) => Math.max(0, Math.min(TILES - 1, Math.floor(share * TILES)));
  const x = at((east + 180) / 360);
  const y = at(0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI));
  const shift = MAX_ZOOM - zoom;
  return { x: x >> shift, y: y >> shift };
}

// ---------- the squares of a country ----------

/**
 * The squares of a country from its places per zoom 14 tile (a tile may come more than once). Zoom
 * 8 tiles, cut in four while they hold more than 5,000 places, at most to zoom 14. By name; none is
 * empty. One of zoom 14 may hold more: `packSquare` cuts it into parts.
 * @param {Iterable<{ x: number, y: number, places: number }>} counts
 * @returns {Square[]}
 */
export function cutSquares(counts) {
  const whole = new Map();
  const isTile = (n) => Number.isInteger(n) && n >= 0 && n < TILES;
  for (const { x, y, places } of counts) {
    if (!isTile(x) || !isTile(y)) refuse(`not a tile of zoom ${MAX_ZOOM}: ${x}, ${y}`);
    if (!Number.isSafeInteger(places) || places < 0) refuse(`not a number of places: ${places}`);
    if (places === 0) continue;
    const cell = cellOf(MAX_ZOOM, x, y);
    const tile = whole.get(cell);
    if (tile) tile.places += places;
    else whole.set(cell, { x, y, places });
  }

  const squares = [];
  const cut = (z, tiles) => {
    const shift = MAX_ZOOM - z;
    const groups = new Map();
    for (const tile of tiles) {
      const x = tile.x >> shift;
      const y = tile.y >> shift;
      const cell = cellOf(z, x, y);
      let group = groups.get(cell);
      if (!group) {
        group = { square: { square: squareName(z, x, y), z, x, y, places: 0 }, tiles: [] };
        groups.set(cell, group);
      }
      group.square.places += tile.places;
      group.tiles.push(tile);
    }
    for (const group of groups.values()) {
      if (group.square.places > MAX_SQUARE_PLACES && z < MAX_ZOOM) cut(z + 1, group.tiles);
      else squares.push(group.square);
    }
  };
  cut(MIN_ZOOM, whole.values());
  return squares.sort((a, b) => compareText(a.square, b.square));
}

/**
 * The name of the square a place belongs to, among those of `cutSquares`. A place in none of them
 * was not counted: an error, not a place to lose.
 * @param {Iterable<Square>} squares
 * @returns {(lat: number, lng: number) => string}
 */
export function squareOf(squares) {
  const names = new Map();
  for (const { square, z, x, y } of squares) names.set(cellOf(z, x, y), square);
  return (lat, lng) => {
    const { x, y } = tileOf(lat, lng, MAX_ZOOM);
    for (let z = MIN_ZOOM; z <= MAX_ZOOM; z += 1) {
      const shift = MAX_ZOOM - z;
      const name = names.get(cellOf(z, x >> shift, y >> shift));
      if (name !== undefined) return name;
    }
    return refuse(`no square holds ${lat}, ${lng}`);
  };
}

// ---------- files ----------

/**
 * A file of the catalogue from its text. The header says nothing of when (bytes 4 to 7) and where
 * (byte 9, the system; 255 is "unknown") it was packed.
 * @param {string} text
 * @returns {{ bytes: Buffer, sha256: string }}
 */
export function pack(text) {
  const size = Buffer.byteLength(text);
  if (size > MAX_FILE_BYTES) refuse(`a file of ${size} bytes unpacked, over ${MAX_FILE_BYTES}`);
  const bytes = gzipSync(text, { level: 9 });
  bytes.fill(0, 4, 8);
  bytes[9] = 255;
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/**
 * Shares a list out over numbered files, in its order, each as full as it may be: at most
 * `MAX_FILE_BYTES` unpacked and `most` entries.
 * @param {string[]} entries each the JSON of one entry
 * @param {(part: number, body: string) => string} wrap the text of file `part` (from 1) around its entries
 * @param {number} [most]
 * @returns {Generator<{ from: number, to: number, text: string }>} `entries.slice(from, to)` is in it
 */
export function* fitting(entries, wrap, most = Number.POSITIVE_INFINITY) {
  let from = 0;
  for (let part = 1; from < entries.length; part += 1) {
    let size = Buffer.byteLength(wrap(part, ''));
    let to = from;
    while (to < entries.length && to - from < most) {
      const more = Buffer.byteLength(entries[to]) + (to > from ? 1 : 0); // 1: the comma
      if (size + more > MAX_FILE_BYTES) break;
      size += more;
      to += 1;
    }
    if (to === from) refuse(`too large for any file: ${entries[from].slice(0, 80)}...`);
    yield { from, to, text: wrap(part, entries.slice(from, to).join(',')) };
    from = to;
  }
}

/** The members of `CataloguePlace`, in its order. */
const PLACE_MEMBERS = [
  'id',
  'name',
  'category',
  'otherCategories',
  'country',
  'region',
  'city',
  'postalCode',
  'street',
  'lat',
  'lng',
  'site',
  'phone',
  'confidence',
  'source',
];

/** Only the members of the type, in its order, whatever else the row carries. */
function placeText(place) {
  const row = {};
  for (const member of PLACE_MEMBERS) {
    // JSON would leave it out without a word, and the reader expects null.
    const value = place[member];
    if (value === undefined) refuse(`place ${place.id} has no ${member}`);
    // And it writes null for NaN and Infinity.
    if (typeof value === 'number' && !Number.isFinite(value))
      refuse(`place ${place.id} has ${value} as ${member}`);
    row[member] = value;
  }
  row.lat = roundCoordinate(place.lat);
  row.lng = roundCoordinate(place.lng);
  return JSON.stringify(row);
}

const squareText = (square, body) => `{"v":1,"square":"${square}","places":[${body}]}`;

/**
 * The file of a square, or its parts `<name>-1`, `<name>-2`, ... by id when it holds more than 5,000
 * places (only at zoom 14; a larger tile should have been cut in four) or would unpack to more than
 * 4 MiB (at any zoom).
 * @param {string} name `<z>-<x>-<y>`
 * @param {CataloguePlace[]} places all of the square, in any order; left as they are
 * @returns {PackedSquare[]}
 */
export function packSquare(name, places) {
  const zoom = Number(name.split('-')[0]);
  if (!(zoom >= MIN_ZOOM && zoom <= MAX_ZOOM)) refuse(`not a square: ${name}`);
  if (places.length === 0) refuse(`square ${name} has no places`);
  if (places.length > MAX_SQUARE_PLACES && zoom < MAX_ZOOM)
    refuse(`square ${name} has ${places.length} places and was not cut`);

  const sorted = [...places].sort((a, b) => compareText(a.id, b.id));
  const entries = sorted.map((place, n) => {
    const { x, y } = tileOf(place.lat, place.lng, zoom);
    if (squareName(zoom, x, y) !== name) refuse(`place ${place.id} is not in square ${name}`);
    // Two places of one id have no order, so their file would depend on how they came.
    if (place.id === sorted[n - 1]?.id) refuse(`place ${place.id} comes twice in square ${name}`);
    return placeText(place);
  });

  const share = (nameOf) => [
    ...fitting(entries, (part, body) => squareText(nameOf(part), body), MAX_SQUARE_PLACES),
  ];
  let nameOf = () => name;
  let files = share(nameOf);
  if (files.length > 1) {
    nameOf = (part) => `${name}-${part}`;
    files = share(nameOf);
  }
  return files.map(({ from, to, text }, n) => ({
    square: nameOf(n + 1),
    ...pack(text),
    places: to - from,
  }));
}

/**
 * What the index of the country says of a packed square. `key` is the square's name; the key of
 * its file is `squareFileKey(release, country, key)`.
 * @param {PackedSquare} packed
 * @returns {IndexSquare}
 */
export const squareEntry = ({ square, places, bytes, sha256 }) => ({
  key: square,
  places,
  bytes: bytes.length,
  sha256,
});
