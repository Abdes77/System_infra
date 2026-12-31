// Whether a person sees a letter, judged for each letter by what it alone puts on the page.
//
// Along the edge of a letter two things must hold: the page differs from the page without the letter,
// and what is inside the edge differs from what is beside it. Without the first it is something else
// that is seen there, without the second the letter ends in its ground. A letter is seen when both hold
// along half of its edge or more.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Box } from '../types.ts';
import { Drawer, type Pixels, scaleFor, type Texts, Unsettled, viewOf } from './drawing.ts';
import type { Glyph } from './glyphs.ts';
import { joined } from './ink.ts';

/** How far a colour must differ, of 255, to be seen. */
export const DIFFERENT = 15;
/** The ink of a pixel, of 255: less of it nobody sees. */
const LEAST = 40;
/** The edge of a letter is at most so many pixels wide. */
const EDGE = 3;
/** The same letter as near as this, in parts of its size, is one letter printed twice. `runs.ts` gives
 * it once. */
const TWICE = 0.1;
/** Letters over each other are told apart by leaving out one after the other, in at most so many turns. */
const MAX_TURNS = 8;
/** So many texts that cut are each looked at without what they cut: each takes a drawing. */
const MAX_CUTS = 4;
/** Letters drawn smaller than this, in pixels, may be lost in the drawing. */
export const DRAWN_SIZE = 3;
/** Ink that is smaller than this, in points, each way is no letter that can be read, nor is ink that
 * fills less than this part of the square around it. */
const LEAST_LETTER = 1;
const LEAST_PART = 0.005;
/** Of the ink that its outline has, a thin letter keeps so much in a drawing at least, however it lies
 * on the pixels. */
const LEAST_DRAWN = 1 / 3;
/** After so many pixels the time is looked at. */
const AT_ONCE = 200_000;

/** The Arabic zero is a point. */
const isLetter = (text: string): boolean => /(?![\u0660\u06f0])[\p{L}\p{N}]/u.test(text);

/** Whether that little ink says no letter: `wide` is the longer side of it, `area` how much there is. */
export const isSpeck = (text: string, wide: number, area: number): boolean =>
  isLetter(text) && (wide < LEAST_LETTER || area < LEAST_PART * wide * wide);

/** The part of a drawing around a letter, in pixels. */
type Part = Box;
/** A letter, or one that is printed twice. */
interface Unit {
  glyphs: Glyph[];
  part: Part;
}

/** The same letters nearly in the same place are one. */
export function unitsOf(glyphs: readonly Glyph[], partOf: (glyph: Glyph) => Part): Unit[] {
  const units: Unit[] = [];
  const near = new Map<string, Unit>();
  for (const glyph of glyphs) {
    const { text, x0, y0, size, angle, vertical, cuts } = glyph;
    const least = TWICE * size;
    const [column, row] = [Math.floor(x0 / least), Math.floor(y0 / least)];
    const like = `${size.toFixed(1)} ${Math.round((angle * 180) / Math.PI)} ${vertical} ${text}`;
    const isNear = (one: Unit | undefined) =>
      one?.glyphs.slice(0, 1).some((o) => Math.hypot(x0 - o.x0, y0 - o.y0) < least);
    let unit: Unit | undefined;
    for (let i = 0; i < 9 && cuts === null && !unit; i++) {
      const one = near.get(`${column + (i % 3) - 1} ${row + Math.floor(i / 3) - 1} ${like}`);
      if (isNear(one)) unit = one;
    }
    if (unit) {
      unit.glyphs.push(glyph);
      unit.part = joined(unit.part, partOf(glyph)) as Part;
      continue;
    }
    unit = { glyphs: [glyph], part: partOf(glyph) };
    units.push(unit);
    if (cuts === null) near.set(`${column} ${row} ${like}`, unit);
  }
  return units;
}

/** The most that one of the three colours of two pixels differs. */
function between(one: Uint8ClampedArray, p: number, two: Uint8ClampedArray, q: number): number {
  let most = 0;
  for (let i = 0; i < 3; i++) {
    most = Math.max(most, Math.abs((one[4 * p + i] ?? 0) - (two[4 * q + i] ?? 0)));
  }
  return most;
}

/** `owner`: whose each pixel can be, a number from 1, or `SHARED`; none when all is one letter's. */
interface Look {
  whole: Pixels;
  without: Pixels;
  alone: Pixels;
  /** `without`, where letters that also cut only cut, and where the text of the letter cuts nothing. */
  onlyCut: Pixels;
  uncut: Pixels;
  /** Which text that cuts has letters at a pixel, a number from 1, or `SHARED`; null when there is but
   * one such text. */
  cutter: Int32Array | null;
  owner: Int32Array | null;
  scale: number;
}
const SHARED = -1;

/** How much a letter differs from what is beside it where it has all of its ink, told from the pixels of
 * its edge, which have a part of it. One that is painted over in the colour of its ground leaves a rim
 * there, which is the fainter the more ink a pixel has. */
class Rim {
  #count = 0;
  #inks = 0;
  #differences = 0;
  #squares = 0;
  #products = 0;

  add(ink: number, difference: number): void {
    const full = difference / ink;
    this.#count++;
    this.#inks += ink;
    this.#differences += full;
    this.#squares += ink * ink;
    this.#products += ink * full;
  }

  /** On the straight line that fits them best. */
  whereFull(): number {
    const [ink, difference] = [this.#inks / this.#count, this.#differences / this.#count];
    const spread = this.#squares / this.#count - ink * ink;
    // Too much alike for a line.
    if (spread < 1e-3) return difference;
    const slope = (this.#products / this.#count - ink * difference) / spread;
    return difference + slope * (1 - ink);
  }
}

/** Null when it cannot be told, because of the letters that share its place. */
function isSeen(unit: Unit, look: Look): boolean | null {
  const { whole, without, alone, uncut, owner, scale } = look;
  const { glyphs, part } = unit;
  const [first] = glyphs as [Glyph];
  const { width } = whole;
  const ink = (p: number) => alone.data[4 * p + 3] ?? 0;
  const isOpen = (p: number) => owner?.[p] === SHARED && ink(p) >= LEAST;
  let [most, area, open] = [0, 0, 0];
  let around: Box | null = null;
  for (let y = part.y0; y < part.y1; y++) {
    for (let x = part.x0; x < part.x1; x++) {
      const p = y * width + x;
      if (isOpen(p)) {
        open++;
        continue;
      }
      const own = ink(p);
      most = Math.max(most, own);
      area += own / 255;
      if (own < LEAST) continue;
      around = joined(around, { x0: x, y0: y, x1: x + 1, y1: y + 1 });
    }
  }
  if (first.rough && open > 0) return null;
  if (most < LEAST) {
    if (open > 0) return null;
    // Another machine has the font; a point, without which a number is another, can be too small; and a
    // viewer draws thin outlines wider.
    if (first.missing || first.mode % 4 === 1 || !isLetter(first.text)) throw new Unsettled();
    return false;
  }
  if (first.rough && around) {
    const { x0, y0, x1, y1 } = around as Box;
    // Ink that begins and ends within pixels has one more of them than it is wide.
    const wide = (Math.max(x1 - x0, y1 - y0) - 1) / scale;
    if (isSpeck(first.text, wide, area / scale ** 2)) return false;
  }

  const cuts = first.cuts !== null;
  const isChanged = (p: number, one = whole, two = without) =>
    between(one.data, p, two.data, p) * 255 > DIFFERENT * ink(p);
  const isEdge = (p: number, q: number, by: number, { data } = whole) =>
    between(data, p, data, q) * 255 > DIFFERENT * by;
  const change = ({ data }: Pixels, two: Pixels, p: number) => between(data, p, two.data, p);
  /** Where other letters paint too, it is not told of one that cuts. */
  let mixed = 0;
  /** One that cuts cannot be left out alone, but its text can. It is seen where the page is then another
   * inside of it only, which is its paint, or outside only, which is what it cuts away. */
  function isCutEdge(p: number, q: number, by: number): boolean {
    if (change(whole, without, p) > DIFFERENT || change(whole, without, q) > DIFFERENT) {
      mixed++;
      return false;
    }
    if (!isEdge(p, q, by, without)) return false;
    const outside = change(without, uncut, q);
    if (outside <= DIFFERENT) return isChanged(p, without, uncut);
    const inside = change(without, uncut, p) * 255;
    if (inside <= DIFFERENT * 255 + (255 - ink(p)) * outside) return true;
    // Both: its outline, which is wider than what it cuts. That of another text would look the same.
    if (look.cutter?.[p] === SHARED) {
      mixed++;
      return false;
    }
    return isChanged(p, without, look.onlyCut);
  }
  const inked = Math.max(LEAST, most / 2);
  // Its edge, and lines inside of a letter that has two colours.
  const outer = { all: 0, seen: 0 };
  const inner = { all: 0, seen: 0 };
  const rim = new Rim();
  for (let y = part.y0; y < part.y1; y++) {
    for (let x = part.x0; x < part.x1; x++) {
      const p = y * width + x;
      const own = ink(p);
      if (own < inked || isOpen(p)) continue;
      for (const [across, down] of STEPS) {
        for (let k = 1; k <= EDGE; k++) {
          const [toX, toY] = [x + across * k, y + down * k];
          if (toX < 0 || toY < 0 || toX >= width || toY >= whole.height) break;
          const q = toY * width + toX;
          const isInside = toX >= part.x0 && toX < part.x1 && toY >= part.y0 && toY < part.y1;
          if (isInside && isOpen(q)) {
            open++;
            break;
          }
          const other = isInside ? ink(q) : 0;
          if (other * 4 <= own) {
            outer.all++;
            const by = own - other;
            if (cuts ? isCutEdge(p, q, by) : isChanged(p) && isEdge(p, q, by)) outer.seen++;
            rim.add((own - other) / 255, between(whole.data, p, whole.data, q));
            break;
          }
          // Printed twice, a letter has lines that are only the rims of one under the other.
          if (
            k === 1 &&
            glyphs.length === 1 &&
            other >= inked &&
            between(alone.data, p, alone.data, q) > 2 * DIFFERENT
          ) {
            inner.all++;
            if (cuts ? isCutEdge(p, q, 255) : (isChanged(p) || isChanged(q)) && isEdge(p, q, 255))
              inner.seen++;
          }
        }
      }
    }
  }
  const more = STEPS.length * open;
  const isHalf = ({ all, seen }: typeof outer) => all > 0 && 2 * seen >= all + more;
  if (
    (isHalf(outer) && rim.whereFull() > DIFFERENT) ||
    (3 * inner.all >= outer.all && isHalf(inner))
  )
    return true;
  if (open === 0 && mixed > 0 && 2 * (outer.seen + inner.seen + mixed) >= outer.all)
    throw new Unsettled();
  const isLess = ({ all, seen }: typeof outer) => 2 * (seen + more) < all + more;
  return open === 0 || (isLess(outer) && isLess(inner)) ? false : null;
}
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** The first pixel of each row of a part, and the one after its last. */
function* rowsOf({ x0, y0, x1, y1 }: Part, width: number): Generator<[number, number]> {
  for (let y = y0; y < y1; y++) yield [y * width + x0, y * width + x1];
}

/** Parts them so that no two of a turn share a pixel. */
function turnsOf(
  units: readonly Unit[],
  { width, height }: Pixels,
  inTime: (part: Part) => void,
): Unit[][] {
  const turns: Unit[][] = [];
  // The turns that have a letter at a pixel, a bit for each.
  const taken = new Uint8Array(width * height);
  for (const unit of units) {
    inTime(unit.part);
    let there = 0;
    for (const [from, to] of rowsOf(unit.part, width)) {
      for (let p = from; p < to; p++) there |= taken[p] ?? 0;
    }
    let turn = 0;
    while (there & (1 << turn)) turn++;
    if (turn >= MAX_TURNS) throw new Unsettled('heaped');
    for (const [from, to] of rowsOf(unit.part, width)) {
      for (let p = from; p < to; p++) taken[p] = (taken[p] ?? 0) | (1 << turn);
    }
    turns[turn] ??= [];
    turns[turn]?.push(unit);
  }
  return turns;
}

export interface Shown {
  seen: Set<Glyph>;
  /** The page without the letters, and where on it a letter stands. */
  ground: (glyph: Glyph) => Generator<[number, number, number]>;
}

/** The part of the page around letters, and the part of a drawing of it around each. */
function viewAround(page: PDFPageProxy, glyphs: readonly Glyph[], isFine: boolean) {
  const around = glyphs.reduce<Glyph['ink']>(
    (all, { ink }) => joined(all ?? null, ink ?? null),
    null,
  );
  if (!around) throw new Unsettled();
  const most = glyphs.reduce((far, { loose }) => Math.max(far, loose), 0) + 2 * EDGE;
  const small = glyphs.reduce((least, { size }) => Math.min(least, size), Number.POSITIVE_INFINITY);
  const view = viewOf(page, scaleFor(small, isFine), {
    ...{ x0: around.x0 - most, y0: around.y0 - most },
    ...{ x1: around.x1 + most, y1: around.y1 + most },
  });
  const { scale } = view;
  const within = (value: number, side: number) => Math.max(0, Math.min(side, value));
  const partOf = ({ ink, loose }: Glyph): Part => {
    const { x0, y0, x1, y1 } = ink as NonNullable<Glyph['ink']>;
    // A little more for rounding.
    const by = loose * scale + 0.5;
    return {
      x0: within(Math.floor(x0 * scale - by) - view.x, view.width),
      y0: within(Math.floor(y0 * scale - by) - view.y, view.height),
      x1: within(Math.ceil(x1 * scale + by) - view.x, view.width),
      y1: within(Math.ceil(y1 * scale + by) - view.y, view.height),
    };
  };
  /** Without the room for rounding: letters side by side share no pixel. */
  const ownOf = ({ ink, reach }: Glyph): Part => {
    const { x0, y0, x1, y1 } = ink as NonNullable<Glyph['ink']>;
    return {
      x0: within(Math.round((x0 - reach) * scale) - view.x, view.width),
      y0: within(Math.round((y0 - reach) * scale) - view.y, view.height),
      x1: within(Math.round((x1 + reach) * scale) - view.x, view.width),
      y1: within(Math.round((y1 + reach) * scale) - view.y, view.height),
    };
  };
  return { view, partOf, ownOf };
}

/** Of which of these letters a drawing says that they are seen, which what is known of the page says
 * already of each: at its place the page is another without them, by a good part of the ink it has, and
 * it differs from what is beside it. Ink where two letters can paint counts for none. */
export async function areShown(
  page: PDFPageProxy,
  drawn: Texts,
  glyphs: readonly Glyph[],
  isLate: () => boolean,
): Promise<Set<Glyph>> {
  const { view, partOf, ownOf } = viewAround(page, glyphs, false);
  const drawer = new Drawer(page, drawn, view, isLate);
  const { data: whole } = await drawer.without([]);
  const { data: without } = await drawer.without(glyphs);
  const inTime = (i: number) => {
    if (i % 256 === 0 && isLate()) throw new Unsettled('late');
  };
  // How many letters can paint a pixel, two at most: where it is two, its ink says nothing of one.
  const painters = new Uint8Array(view.width * view.height);
  for (const [i, glyph] of drawn.glyphs.entries()) {
    inTime(i);
    const { ink, layer, mask, mode } = glyph;
    if (!ink || !layer || mask || mode % 4 === 3) continue;
    for (const [from, to] of rowsOf(ownOf(glyph), view.width)) {
      for (let p = from; p < to; p++) painters[p] = painters[p] === 0 ? 1 : 2;
    }
  }
  const isShown = (glyph: Glyph): boolean => {
    const color = glyph.paints[0]?.color;
    if (!color) return false;
    const paint = Uint8ClampedArray.from(color);
    const part = partOf(glyph);
    /** The part of a pixel that the letter paints. */
    const inkAt = (p: number) => {
      const full = between(paint, 0, without, p);
      return full > DIFFERENT ? Math.min(1, between(whole, p, without, p) / full) : 0;
    };
    let [ink, most, edges, seen] = [0, 0, 0, 0];
    for (const [from, to] of rowsOf(part, view.width)) {
      for (let p = from; p < to; p++) {
        if (painters[p] === 2) continue;
        ink += inkAt(p);
        most = Math.max(most, inkAt(p));
      }
    }
    if (ink < LEAST_DRAWN * glyph.area * view.scale ** 2) return false;
    for (const [from, to] of rowsOf(part, view.width)) {
      for (let p = from; p < to; p++) {
        const own = inkAt(p);
        if (own < most / 2 || painters[p] === 2) continue;
        for (const by of [EDGE, -EDGE, EDGE * view.width, -EDGE * view.width]) {
          if (p + by < 0 || 4 * (p + by) >= whole.length || 4 * inkAt(p + by) > own) continue;
          edges++;
          if (between(whole, p, whole, p + by) > DIFFERENT) seen++;
        }
      }
    }
    return edges > 0 && 2 * seen >= edges;
  };
  return new Set(
    glyphs.filter((glyph, i) => {
      inTime(i);
      return isShown(glyph);
    }),
  );
}

/** Which of `glyphs` a person sees. Each has ink. Throws `Unsettled` when that stays open for one of
 * them, or when they paint where none of them stands: then nothing here holds for the page. `isFine`:
 * in a finer drawing. */
export async function shownOn(
  page: PDFPageProxy,
  drawn: Texts,
  glyphs: readonly Glyph[],
  isLate: () => boolean,
  isFine = false,
): Promise<Shown> {
  const { view, partOf } = viewAround(page, glyphs, isFine);
  const { scale } = view;
  const drawer = new Drawer(page, drawn, view, isLate);
  let work = 0;
  const inTime = ({ x0, y0, x1, y1 }: Part) => {
    work += (x1 - x0) * (y1 - y0) + 100;
    if (work < AT_ONCE) return;
    work = 0;
    if (isLate()) throw new Unsettled('late');
  };

  const units = unitsOf(glyphs, partOf);
  const painting = (some: readonly Unit[]) =>
    some.flatMap((unit) => unit.glyphs.filter(({ cuts }) => cuts === null));

  const whole = await drawer.without([]);
  const without = await drawer.without(painting(units));
  const alone = await drawer.alone(glyphs);
  const cutting = new Set(glyphs.flatMap(({ cuts }) => (cuts === null ? [] : [cuts])));
  if (cutting.size > MAX_CUTS) throw new Unsettled();
  const onlyCut =
    cutting.size > 0 ? await drawer.without(painting(units), { onlyCut: true }) : without;
  /** Whose each pixel is, a number from 1; `SHARED` when it can be of two, 0 when of none. */
  const ownersOf = (some: readonly Unit[], numberOf: (unit: Unit, i: number) => number) => {
    const owners = new Int32Array(view.width * view.height);
    for (const [i, unit] of some.entries()) {
      inTime(unit.part);
      const own = numberOf(unit, i);
      for (const [from, to] of rowsOf(unit.part, view.width)) {
        for (let p = from; p < to; p++) {
          owners[p] = owners[p] === 0 || owners[p] === own ? own : SHARED;
        }
      }
    }
    return owners;
  };
  const owner = ownersOf(units, (_, i) => i + 1);
  const textOf = (unit: Unit) => unit.glyphs[0]?.cuts ?? null;
  const cutter =
    cutting.size > 1
      ? ownersOf(
          units.filter((unit) => textOf(unit) !== null),
          (unit) => (textOf(unit) ?? 0) + 1,
        )
      : null;
  const [one, two] = [whole, without].map(({ data }) => new Uint32Array(data.buffer));
  for (let p = 0; p < owner.length; p++) {
    if (owner[p] !== 0) continue;
    if (one?.[p] !== two?.[p] || (alone.data[4 * p + 3] ?? 0) > 0) throw new Unsettled();
  }

  const seen = new Set<Glyph>();
  const told = (unit: Unit, is: boolean) => {
    if (is) for (const glyph of unit.glyphs) seen.add(glyph);
    else if (unit.glyphs.some(({ size }) => size * scale < DRAWN_SIZE)) throw new Unsettled();
  };
  // One text that cuts after the other, so that no more drawings are kept than one of them needs.
  for (const text of [null, ...cutting]) {
    const uncut = text === null ? without : await drawer.without(painting(units), { uncut: text });
    const look = { whole, without, alone, onlyCut, uncut, cutter, owner, scale };
    const open: Unit[] = [];
    for (const unit of units) {
      if (textOf(unit) !== text) continue;
      inTime(unit.part);
      const is = isSeen(unit, look);
      if (is === null) open.push(unit);
      else told(unit, is);
    }
    for (const turn of turnsOf(open, whole, inTime)) {
      const own = {
        ...look,
        // One that cuts is not left out, so all others are.
        without: text === null ? await drawer.without(painting(turn)) : without,
        alone: await drawer.alone(turn.flatMap((unit) => unit.glyphs)),
        owner: null,
      };
      for (const unit of turn) {
        inTime(unit.part);
        told(unit, isSeen(unit, own) === true);
      }
    }
  }

  function* ground(glyph: Glyph): ReturnType<Shown['ground']> {
    for (const [from, to] of rowsOf(partOf(glyph), view.width)) {
      for (let p = from; p < to; p++) {
        yield [0, 1, 2].map((i) => without.data[4 * p + i] ?? 0) as [number, number, number];
      }
    }
  }
  return { seen, ground };
}
