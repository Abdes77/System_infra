// What each letter alone adds to the drawing of a page. One that stands on the bare paper or on shapes
// of another colour is seen, and most do. For the others the page is drawn whole and with all of them
// left blank: whatever differs where only one can have ink, that one has painted. The rest are parted
// into groups in which no two touch each other, and the page is drawn once more without each group.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Glyph, OperatorList, Picture, Shape } from '../pdf/glyphs.ts';
import { alike, MAX_SHAPES, nearWhite } from '../pdf/visible.ts';
import { release, whiteCanvas } from './canvas.ts';
import type { Size } from './sizes.ts';

/** From the origin of a letter, one font size being 1, upwards positive. */
export interface Ink {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Letter {
  glyph: Glyph;
  /** How far one font size along it leads on the page, right and down, and one up. */
  way: readonly [number, number, number, number];
  /** Half as wide as its outline, in points; 0 when it has none. */
  outline: number;
  /** Around all it can paint; null when it paints nothing. */
  ink: Ink | null;
  /** Its corners can reach out of there. */
  isLoose: boolean;
  /** The same for two letters only when they look alike and say the same. */
  look: string;
  /** Its place in what its operator shows. */
  at: number;
  /** It also cuts what follows, so it cannot be left blank. */
  cuts: boolean;
}
/** What is on the page beside the letters. */
export interface Around {
  shapes: readonly Shape[];
  pictures: readonly Picture[];
  /** All of it is known to stay within its boxes, and so does the ink of the letters. */
  isBounded: boolean;
}

/** Pixels a point; of a very large page fewer. */
const SCALE = 2;
const MAX_DRAWN = 4_000_000;
const MAX_SIDE = 16_000;
/** So many groups at most: each is one bit of a byte. */
const MAX_GROUPS = 8;
/** How far a colour must differ, of 255, to be seen, as in reading. */
const DIFFERENT = 15;
/** Rounding, in pixels. */
const SPARE = 0.1;
/** Points of an outline reach further out than half its width. */
const SPIKE = 4;
/** Two letters that look alike and lie as near as this part of their size are one, printed twice to
 * look bold. */
const NEAR = 0.1;
/** Letters whose ink is smaller than this, in points, high and wide, are too small to read (D8). */
const LEAST_INK = 1;
const ASK_AFTER = 256;

/** It cannot be told. */
export class Untold extends Error {}

/** A letter, or one that is printed twice: they are left blank together. */
interface Unit {
  letters: Letter[];
  isShown: boolean;
}

/** The pixels of a letter: rows, each from a column to another. */
type Region = [y: number, from: number, to: number][];
interface Placed {
  unit: Unit;
  region: Region;
}
type Rows = (region: Region) => (readonly [from: number, to: number])[];

/** Where the ink of a letter can be: its box, slanted or turned as it is drawn, and a little more. */
function regionOf(
  { glyph, way, outline, ink, cuts }: Letter,
  scale: number,
  { width, height }: Size,
): Region {
  if (!ink) return [];
  const [a, b, c, d] = way.map((part) => part * scale) as [number, number, number, number];
  // Of one that cuts no pixel is compared, so its spikes do not matter.
  const by = SPARE + outline * (cuts ? 1 : SPIKE) * scale;
  const at = (u: number, v: number): [number, number] => [
    glyph.x0 * scale + a * u + c * v,
    glyph.y0 * scale + b * u + d * v,
  ];
  const { x0, y0, x1, y1 } = ink;
  const corners = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
  // Nobody knows how far it goes.
  if (!corners.flat().every(Number.isFinite)) {
    return Array.from({ length: height }, (_, y) => [y, 0, width]);
  }
  const ys = corners.map(([, y]) => y);
  const region: Region = [];
  const last = Math.min(height, Math.ceil(Math.max(...ys) + by));
  for (let y = Math.max(0, Math.floor(Math.min(...ys) - by)); y < last; y++) {
    // Of a slanted letter only what its four sides leave of the row.
    const [from, to] = across(corners, y - by, y + 1 + by);
    const first = Math.max(0, Math.floor(from - by));
    const end = Math.min(width, Math.ceil(to + by));
    if (end > first) region.push([y, first, end]);
  }
  return region;
}

/** How far a shape with four corners reaches between two heights. */
function across(corners: readonly [number, number][], top: number, bottom: number) {
  let [from, to] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const take = (x: number) => {
    from = Math.min(from, x);
    to = Math.max(to, x);
  };
  corners.forEach(([x0, y0], i) => {
    const [x1, y1] = corners[(i + 1) % corners.length] as [number, number];
    if (y0 >= top && y0 <= bottom) take(x0);
    for (const y of [top, bottom]) {
      if ((y0 < y && y1 > y) || (y1 < y && y0 > y)) take(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0));
    }
  });
  return [from, to] as const;
}

/** Those that look alike in the same colour and lie on each other together. */
function unitsOf(letters: readonly Letter[]): Unit[] {
  const units: Unit[] = [];
  const near = new Map<string, Unit>();
  for (const letter of letters) {
    const { glyph, way, look, cuts } = letter;
    const cell = Math.max(NEAR * glyph.size, 1e-3);
    const [column, row] = [Math.round(glyph.x0 / cell), Math.round(glyph.y0 / cell)];
    const paint = JSON.stringify(glyph.paints);
    const key = (x: number, y: number) => `${x} ${y} ${way.join()} ${paint} ${look}`;
    let unit: Unit | undefined;
    for (const x of [column - 1, column, column + 1]) {
      for (const y of [row - 1, row, row + 1]) unit ??= cuts ? undefined : near.get(key(x, y));
    }
    if (unit) unit.letters.push(letter);
    else {
      unit = { letters: [letter], isShown: false };
      units.push(unit);
      if (!cuts) near.set(key(column, row), unit);
    }
  }
  return units;
}

/** Tells of each of the letters whether a person sees it on the page. One that cuts is only taken for
 * seen when nothing speaks against it. Throws `Untold`, now or then, when it cannot be told. */
export async function shownOn(
  page: PDFPageProxy,
  letters: readonly Letter[],
  around: Around,
  isLate: () => boolean,
): Promise<(glyph: Glyph, isDoubtful: boolean) => boolean> {
  const inTime = () => {
    if (isLate()) throw new Untold();
  };
  const own = page.getViewport({ scale: 1 });
  const most = Math.min(
    Math.sqrt(MAX_DRAWN / (own.width * own.height)),
    MAX_SIDE / Math.max(own.width, own.height),
  );
  const scale = Math.min(SCALE, most);
  const size: Size = {
    width: Math.max(1, Math.ceil(own.width * scale)),
    height: Math.max(1, Math.ceil(own.height * scale)),
  };

  const rowsOf: Rows = (region) =>
    region.map(([y, from, to]) => [y * size.width + from, y * size.width + to]);
  const answers = new Map<Glyph, Unit>();
  const all: Placed[] = [];
  for (const [i, unit] of unitsOf(letters).entries()) {
    if (i % ASK_AFTER === 0) inTime();
    for (const { glyph } of unit.letters) answers.set(glyph, unit);
    const region = unit.letters.flatMap((letter) => regionOf(letter, scale, size));
    if (region.length > 0) all.push({ unit, region });
  }
  const pixels = size.width * size.height;
  if (around.isBounded && around.shapes.length + around.pictures.length <= MAX_SHAPES) {
    const isFree = freeOf(around, scale);
    const { taken, paints } = inkOf(all, pixels, rowsOf, inTime);
    for (const [i, { unit, region }] of all.entries()) {
      if (i % ASK_AFTER === 0) inTime();
      unit.isShown = isFree(unit, region) && isApart(rowsOf(region), taken, paints);
    }
  }
  const open = all.filter(({ unit }) => !unit.isShown);
  const placed = open.filter(({ unit }) => !unit.letters[0]?.cuts);
  const cutting = open.filter(({ unit }) => unit.letters[0]?.cuts);

  if (placed.length > 0) {
    const draw = (units: readonly Placed[]) => drawnWithout(page, size, scale, units, isLate);
    const { taken } = inkOf(placed, pixels, rowsOf, inTime);
    const whole = await draw([]);
    const none = await draw(placed);
    // Something is painted where no letter was thought to be.
    if (whole.some((pixel, at) => pixel !== none[at] && !taken[at])) throw new Untold();
    const left = placed.filter(({ unit, region }) => {
      unit.isShown = isSeen(whole, none, region, size.width, (at) => taken[at] === 1);
      return !unit.isShown;
    });
    for (const group of groupsOf(left, pixels, rowsOf)) {
      inTime();
      const without = await draw(group);
      for (const { unit, region } of group) {
        unit.isShown = isSeen(whole, without, region, size.width);
      }
    }
  }

  // Those that cut are not left blank. Where others stand on most of one, it cannot be told.
  const crossed = new Set<Unit>();
  if (cutting.length > 0) {
    const { taken } = inkOf(all, pixels, rowsOf, inTime);
    for (const { unit, region } of cutting) {
      const rows = rowsOf(region);
      if (shared(rows, taken) * 2 > extent(rows)) crossed.add(unit);
    }
  }
  return (glyph, isDoubtful) => {
    const unit = answers.get(glyph);
    if (!unit) throw new Untold();
    if (isTiny(unit)) return false;
    if (unit.isShown || !unit.letters[0]?.cuts) return unit.isShown;
    if (isDoubtful || crossed.has(unit)) throw new Untold();
    return true;
  };
}

/** How many units can have ink at a pixel, none, one or more, and in which paint: its number from 1; or
 * -1 for more than one. */
function inkOf(some: readonly Placed[], pixels: number, rowsOf: Rows, inTime: () => void) {
  const taken = new Uint8Array(pixels);
  const [paints, last] = [new Int32Array(pixels), new Int32Array(pixels)];
  const numbers = new Map<string, number>();
  for (const [i, { unit, region }] of some.entries()) {
    if (i % ASK_AFTER === 0) inTime();
    const key = JSON.stringify(unit.letters[0]?.glyph.paints);
    const paint = numbers.get(key) ?? numbers.size + 1;
    numbers.set(key, paint);
    for (const [from, to] of rowsOf(region)) {
      for (let at = from; at < to; at++) {
        // Of two letters that are one unit it can be twice in the region.
        if (last[at] === i + 1) continue;
        last[at] = i + 1;
        paints[at] = taken[at] === 0 || paints[at] === paint ? paint : -1;
        taken[at] = taken[at] === 0 ? 1 : 2;
      }
    }
  }
  return { taken, paints };
}

const extent = (rows: ReturnType<Rows>): number =>
  rows.reduce((sum, [from, to]) => sum + to - from, 0);
function shared(rows: ReturnType<Rows>, taken: Uint8Array): number {
  let more = 0;
  for (const [from, to] of rows) for (let at = from; at < to; at++) if (taken[at] === 2) more++;
  return more;
}

/** Nothing written in another colour can have ink there, and what is in its own leaves a quarter of it. */
function isApart(rows: ReturnType<Rows>, taken: Uint8Array, paints: Int32Array): boolean {
  for (const [from, to] of rows)
    for (let at = from; at < to; at++) if (paints[at] === -1) return false;
  return shared(rows, taken) * 4 <= extent(rows) * 3;
}

/** Around a picture, which is a unit square drawn through `matrix`. */
function boxOf([a, b, c, d, e, f]: Picture['matrix']): Shape['box'] {
  const [xs, ys] = [
    [e, e + a, e + c, e + a + c],
    [f, f + b, f + d, f + b + d],
  ];
  return {
    ...{ x0: Math.min(...xs), y0: Math.min(...ys) },
    ...{ x1: Math.max(...xs), y1: Math.max(...ys) },
  };
}

/** Tells whether a unit is painted as it is, for the most part, in a colour that is seen on the paper and
 * on every shape that was painted there before it, and nothing after it. */
function freeOf({ shapes, pictures }: Around, scale: number) {
  const boxes = [
    ...shapes,
    ...pictures.map(({ matrix, order }): Shape => ({ box: boxOf(matrix), color: null, order })),
  ];
  return ({ letters }: Unit, region: Region): boolean => {
    const x0 = region.reduce((least, [, from]) => Math.min(least, from), Infinity) / scale;
    const x1 = region.reduce((most, [, , to]) => Math.max(most, to), 0) / scale;
    const y0 = (region[0]?.[0] ?? 0) / scale;
    const y1 = ((region.at(-1)?.[0] ?? 0) + 1) / scale;
    return letters.every(({ glyph }) => {
      const { clip, order, paints } = glyph;
      if (glyph.unsure || nearWhite(glyph)) return false;
      // What is cut away of it is less than half.
      const wide = Math.min(x1, clip.x1) - Math.max(x0, clip.x0);
      const high = Math.min(y1, clip.y1) - Math.max(y0, clip.y0);
      if (!(wide > 0 && high > 0 && wide * high * 2 > (x1 - x0) * (y1 - y0))) return false;
      return !boxes.some(
        ({ box, color, order: at }) =>
          box.x0 < x1 &&
          box.x1 > x0 &&
          box.y0 < y1 &&
          box.y1 > y0 &&
          (at > order || paints.some((paint) => alike(paint.color, color))),
      );
    });
  };
}

/** Parts them so that no two of a group can have ink at one pixel. */
function groupsOf(some: readonly Placed[], pixels: number, rowsOf: Rows): Placed[][] {
  const groups: Placed[][] = [];
  if (some.length === 0) return groups;
  // The groups that have ink at a pixel, a bit for each.
  const taken = new Uint8Array(pixels);
  for (const placed of some) {
    const rows = rowsOf(placed.region);
    let there = 0;
    for (const [from, to] of rows) for (let at = from; at < to; at++) there |= taken[at] ?? 0;
    let group = 0;
    while (group < MAX_GROUPS && there & (1 << group)) group++;
    if (group === MAX_GROUPS) throw new Untold();
    for (const [from, to] of rows) {
      for (let at = from; at < to; at++) taken[at] = (taken[at] ?? 0) | (1 << group);
    }
    groups[group] ??= [];
    groups[group]?.push(placed);
  }
  return groups;
}

/** Most of what a letter changes there is changed so much that it is seen. The thin rim of a stroke that
 * is seen does not count. Where the letter is not alone (`isAlone`), another may have made the change:
 * it counts against it. */
function isSeen(
  whole: Uint32Array,
  without: Uint32Array,
  region: Region,
  width: number,
  isAlone: (at: number) => boolean = () => true,
): boolean {
  const isStrong = (at: number): boolean => {
    const [one, two] = [whole[at] ?? 0, without[at] ?? 0];
    return (
      one !== two &&
      (differ(one, two) || differ(one >> 8, two >> 8) || differ(one >> 16, two >> 16))
    );
  };
  const isRim = (at: number): boolean => {
    for (const row of [at - width, at, at + width]) {
      if (isStrong(row - 1) || isStrong(row) || isStrong(row + 1)) return true;
    }
    return false;
  };
  let [seen, faint] = [0, 0];
  for (const [y, from, to] of region) {
    for (let at = y * width + from; at < y * width + to; at++) {
      if (whole[at] === without[at]) continue;
      if (!isAlone(at)) faint++;
      else if (isStrong(at)) seen++;
      else if (!isRim(at)) faint++;
    }
  }
  return seen > faint;
}

const differ = (one: number, two: number): boolean =>
  Math.abs((one & 255) - (two & 255)) > DIFFERENT;

function isTiny({ letters }: Unit): boolean {
  const { glyph, way, ink } = letters[0] as Letter;
  if (!ink || !/[\p{L}\p{N}]/u.test(glyph.text)) return false;
  const [a, b, c, d] = way;
  return (
    Math.max((ink.x1 - ink.x0) * Math.hypot(a, b), (ink.y1 - ink.y0) * Math.hypot(c, d)) < LEAST_INK
  );
}

/** Of these letters pdf.js paints nothing, and goes on along the line all the same. */
const blankOf = (letter: object) => ({
  ...letter,
  ...{ fontChar: '', unicode: '', accent: null, isInFont: false, operatorListId: '' },
});

/** The pixels of the page without some letters. */
async function drawnWithout(
  page: PDFPageProxy,
  { width, height }: Size,
  scale: number,
  units: readonly Placed[],
  isLate: () => boolean,
): Promise<Uint32Array> {
  // By the number of their text: their places in it.
  const blank = new Map<number, Set<number>>();
  for (const { glyph, at } of units.flatMap(({ unit }) => unit.letters)) {
    const same = blank.get(glyph.show);
    if (same) same.add(at);
    else blank.set(glyph.show, new Set([at]));
  }
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { canvas, context } = whiteCanvas({ width, height });
  /** What the operators showed before: pdf.js keeps them for the next drawing. */
  const before: [unknown[], unknown][] = [];
  let shows = 0;
  const filter = (index: number, { fnArray, argsArray }: OperatorList): boolean => {
    if (fnArray[index] !== OPS.showText) return true;
    const places = blank.get(shows++);
    if (!places) return true;
    const args = argsArray[index] as unknown[];
    before.push([args, args[0]]);
    args[0] = (args[0] as object[]).map((item, at) => (places.has(at) ? blankOf(item) : item));
    return true;
  };
  try {
    const task = page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport: page.getViewport({ scale }),
      operationsFilter: filter,
    });
    // pdf.js asks after every few milliseconds of drawing.
    task.onContinue = (goOn: () => void) => {
      if (isLate()) task.cancel();
      else goOn();
    };
    await task.promise;
    const { data } = context.getImageData(0, 0, width, height);
    return new Uint32Array(data.buffer, data.byteOffset, width * height);
  } finally {
    for (const [args, items] of before) args[0] = items;
    release(canvas);
  }
}
