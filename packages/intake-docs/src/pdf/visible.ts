// What a person can see on a page of a PDF (D8). Text nobody sees is how a document speaks to a
// model behind the customer's back, so it is taken out here, before anything looks for lines.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Box } from '../types.ts';
import { DOUBTS, MAX_DRAWN, scaleFor, Unsettled, wholeScale } from './drawing.ts';
import {
  boxThrough,
  type Color,
  type Drawn,
  type Glyph,
  meet,
  type Picture,
  SMALL,
  SOLID,
  THIN,
} from './glyphs.ts';
import { joined } from './ink.ts';
import { areShown, DIFFERENT, DRAWN_SIZE, isSpeck, type Shown, shownOn, unitsOf } from './shown.ts';
import { objectsOf, type PicturePixels as Pixels } from './smaller.ts';

/** Why a person does not see a text; the first that holds is given. */
export const HIDDEN_FORMS = [
  'layer', // on a layer that is switched off
  'mode', // rendering mode 3 or 7: neither filled nor outlined
  'opacity', // painted with an opacity under 0.05
  'small', // under 2 points as drawn, high or wide
  'outside', // outside of the page, its crop box or the part of it that is painted on
  'white', // near-white on near-white
  'covered', // under a picture drawn later that lets nothing through
  'unseen', // drawn so that nothing shows: through a mask, by a blend mode, in the colour behind it
] as const;
export type HiddenForm = (typeof HIDDEN_FORMS)[number];

const MIN_ALPHA = 0.05;
const NEAR_WHITE = 240;
/** More text than this in one glyph is hardly what the glyph shows; joined letters have a few. Where
 * each would have less room than this part of its height it is certain. */
const MAX_LETTERS = 8;
const LEAST_WIDTH = 0.1;

/** The points a glyph is looked at, a little above its baseline: near its ends and in the middle. */
function points(glyph: Glyph): [number, number][] {
  const { x0, y0, x1, y1, angle, size, vertical } = glyph;
  const up = vertical ? 0 : 0.3 * size;
  return [0.2, 0.5, 0.8].map((part) => [
    x0 + (x1 - x0) * part + Math.sin(angle) * up,
    y0 + (y1 - y0) * part - Math.cos(angle) * up,
  ]);
}

const middle = (glyph: Glyph) => points(glyph)[1] as [number, number];

/** What the walk alone tells. */
function plainForm(glyph: Glyph): HiddenForm | null {
  if (!glyph.layer) return 'layer';
  if (glyph.mode === 3) return 'mode';
  if (glyph.mask) return 'unseen';
  if (glyph.paints.length > 0 && glyph.paints.every(({ alpha }) => alpha < MIN_ALPHA))
    return 'opacity';
  if (glyph.size < SMALL || glyph.width < SMALL) return 'small';
  const [x, y] = middle(glyph);
  const { clip } = glyph;
  if (!(x >= clip.x0 && x <= clip.x1 && y >= clip.y0 && y <= clip.y1)) return 'outside';
  const { ink, thick, rough, mode } = glyph;
  if (ink === null) return 'unseen';
  if (ink) {
    const wide = Math.max(ink.x1 - ink.x0, ink.y1 - ink.y0);
    // Of a line around a letter it is not known how long it is.
    const area =
      rough || mode % 4 === 1 || mode % 4 === 2 ? Number.POSITIVE_INFINITY : thick * wide;
    if (isSpeck(glyph.text, wide, area))
      return isSpeck(glyph.text, wide, wide ** 2) ? 'small' : 'unseen';
  }
  return isCrowded(glyph, LEAST_WIDTH) ? 'unseen' : null;
}

const isCrowded = ({ text, width, size }: Glyph, least: number): boolean => {
  const { length } = [...text];
  return length > MAX_LETTERS && width < least * size * length;
};

/** Near-white, or so transparent that it looks so on white. */
function nearWhite(glyph: Glyph): boolean {
  return glyph.paints.every(
    ({ color, alpha }) => color?.every((part) => 255 - alpha * (255 - part) >= NEAR_WHITE) ?? false,
  );
}

// ---------- pictures ----------

/** The pixels of each picture, null for one that could not be decoded. */
export async function decoded(
  page: PDFPageProxy,
  pictures: readonly Picture[],
): Promise<Map<Picture, Pixels | null>> {
  const out = new Map<Picture, Pixels | null>();
  for (const picture of pictures) {
    const { data } = picture;
    if (typeof data !== 'string') {
      out.set(picture, (data as Pixels | null) ?? null);
      continue;
    }
    const objects = objectsOf(page, data);
    out.set(
      picture,
      await new Promise((resolve) => {
        objects.get(data, (pixels: Pixels | null) => resolve(pixels ?? null));
      }),
    );
  }
  return out;
}

/** Where a point of the page lies in the picture, from 0 to 1 from its top left corner; null when it
 * is not on it. */
function inPicture({ matrix, clip }: Picture, x: number, y: number): [number, number] | null {
  if (x < clip.x0 || x > clip.x1 || y < clip.y0 || y > clip.y1) return null;
  const [a, b, c, d, e, f] = matrix;
  const area = a * d - b * c;
  if (area === 0) return null;
  const u = (d * (x - e) - c * (y - f)) / area;
  const v = 1 - (a * (y - f) - b * (x - e)) / area;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}

/** Whether nothing shows through the picture at a point of it. */
function solidAt(pixels: Pixels | null | undefined, [u, v]: [number, number]): boolean {
  if (!pixels?.data) return false;
  if (pixels.kind !== 3) return true;
  const { width, height, data } = pixels;
  const column = Math.min(width - 1, Math.floor(u * width));
  const row = Math.min(height - 1, Math.floor(v * height));
  return (data[4 * (row * width + column) + 3] ?? 0) >= SOLID * 255;
}

/** So many points of a letter are looked at, across and down. */
const ACROSS = 4;
const DOWN = 5;

/** Points all over the ink of a glyph. */
function spots({ ink }: Glyph): [number, number][] {
  if (!ink) return [];
  const { x0, y0, x1, y1 } = ink;
  return Array.from({ length: ACROSS * DOWN }, (_, i) => [
    x0 + (((i % ACROSS) + 0.5) / ACROSS) * (x1 - x0),
    y0 + ((Math.floor(i / ACROSS) + 0.5) / DOWN) * (y1 - y0),
  ]);
}

function coveredBy(
  glyph: Glyph,
  pictures: readonly Picture[],
  pixels: ReadonlyMap<Picture, Pixels | null>,
): boolean {
  const later = pictures.filter(({ order }) => order > glyph.order);
  if (later.length === 0) return false;
  // A letter can lie under two tiles of one scan.
  return spots(glyph).every(([x, y]) =>
    later.some((picture) => {
      const point = inPicture(picture, x, y);
      return point !== null && (picture.kind === 'flat' || solidAt(pixels.get(picture), point));
    }),
  );
}

const alike = (one: Color, two: Color): boolean =>
  !one || !two || one.every((part, i) => Math.abs(part - (two[i] as number)) <= DIFFERENT);

/** So many shapes and pictures are looked through for each glyph; of more it is taken that one lies
 * there. */
const MAX_SHAPES = 2_000;
/** This part of the box of a letter can lie on or under something else, and the letter is seen. */
const LOST_PART = 0.2;
/** Boxes are found by the squares of the page they lie on, so many points wide. */
const SQUARE = 24;
const MAX_SQUARES = 200_000;

const sizeOf = ({ x0, y0, x1, y1 }: Box): number => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);

/** Gives how much of a box each of them covers, or null when there are too many to tell. */
function finder<T extends { box: Box }>(all: readonly T[], page: Box) {
  const squares = new Map<string, T[]>();
  let count = 0;
  function* on(box: Box): Generator<[x: number, y: number]> {
    const { x0, y0, x1, y1 } = meet(box, page);
    for (let x = Math.floor(x0 / SQUARE); x <= x1 / SQUARE; x++) {
      for (let y = Math.floor(y0 / SQUARE); y <= y1 / SQUARE; y++) yield [x, y];
    }
  }
  for (const one of all) {
    for (const [x, y] of on(one.box)) {
      if (count++ > MAX_SQUARES) return null;
      const same = squares.get(`${x} ${y}`);
      if (same) same.push(one);
      else squares.set(`${x} ${y}`, [one]);
    }
  }
  /** One after the other, so that who has enough need not see them all. */
  return function* (box: Box): Generator<[one: T, size: number]> {
    const own = meet(box, page);
    for (const [x, y] of on(box)) {
      for (const one of squares.get(`${x} ${y}`) ?? []) {
        const size = sizeOf(meet(box, one.box));
        // One that lies on many squares is given on the first that both lie on.
        const [left, top] = [Math.max(own.x0, one.box.x0), Math.max(own.y0, one.box.y0)];
        const isFirst = Math.floor(left / SQUARE) === x && Math.floor(top / SQUARE) === y;
        if (size > 0 && isFirst) yield [one, size];
      }
    }
  };
}

/** Whether it is known where a glyph paints, or that it does not. */
const isPlaced = ({ ink, layer, mask, mode, missing, faint }: Glyph): boolean =>
  !layer || mask || mode % 4 === 3 || (ink !== undefined && !faint && !(missing && ink));

/** Whether all of a glyph has one colour, and lets nothing through. */
const isOneColor = ({ paints: [first, ...others] }: Glyph): boolean =>
  first?.color != null &&
  [first, ...others].every(({ alpha, color }) => alpha === 1 && `${color}` === `${first.color}`);

/** Tells of a glyph whether what is known of the page says that it is seen, which a drawing then has to
 * confirm (`areShown`): of all that is painted on the page it is known
 * where, it is painted as it is in one colour, and nearly all of its box lies on what looks different,
 * under nothing, and beside other letters. Of any other only a drawing says whether it is seen, also of
 * one on a picture: how that looks, its decoded pixels do not say. */
function plainlySeen(
  { glyphs, shapes, pictures, astray }: Drawn,
  page: Box,
): (glyph: Glyph) => boolean {
  if (astray || shapes.length + pictures.length > MAX_SHAPES || !glyphs.every(isPlaced))
    return () => false;
  const shapesAt = finder(shapes, page);
  // Letters that say they are blanks can have ink too.
  const lettersAt = finder(
    glyphs.flatMap((glyph) => {
      const { ink, layer, mask, mode, reach } = glyph;
      if (!ink || !layer || mask || mode % 4 === 3) return [];
      const { x0, y0, x1, y1 } = ink;
      return [{ box: { x0: x0 - reach, y0: y0 - reach, x1: x1 + reach, y1: y1 + reach }, glyph }];
    }),
    page,
  );
  const picturesAt = finder(
    pictures.flatMap((picture) => {
      const box = boxThrough(picture.matrix, [0, 0, 1, 1]);
      const isOther = picture.layer && picture.kind === 'image' && box;
      return isOther ? [{ box: meet(box, picture.clip), picture }] : [];
    }),
    page,
  );
  if (!shapesAt || !lettersAt || !picturesAt) return () => false;
  return (glyph) => {
    const { ink, thick, area, rough, unsure, mode, paints, order, clip } = glyph;
    if (!ink || rough || unsure || mode === 7 || thick < THIN || nearWhite(glyph)) return false;
    // Ink that is spread too thin is there and is not seen, and that of a line is not known.
    if (!isOneColor(glyph) || area === 0) return false;
    const whole = sizeOf(ink);
    const most = LOST_PART * whole;
    // Of the ink no more than half: a box can be far larger than what paints in it. Another letter in the
    // same colour takes none away.
    const isLost = () => lost > most || lost - joint > area / 2;
    let joint = 0;
    const isAlike = (color: Color) => paints.some((paint) => alike(paint.color, color));
    let lost = whole - sizeOf(meet(ink, clip));
    for (const [{ color, order: at }, size] of shapesAt(ink)) {
      if (at > order || isAlike(color)) lost += size;
      if (isLost()) return false;
    }
    for (const [other, size] of lettersAt(ink)) {
      if (other.glyph === glyph) continue;
      lost += size;
      if (isOneColor(other.glyph) && `${other.glyph.paints[0]?.color}` === `${paints[0]?.color}`)
        joint += size;
      if (isLost()) return false;
    }
    return !isLost() && picturesAt(ink).next().done === true;
  };
}

/** Whether a person can take it for a picture. */
export const isPicture = ({ layer, alpha, kind }: Picture): boolean =>
  layer && alpha >= MIN_ALPHA && kind !== 'flat';

/** Rows and columns the page is parted in to tell how much of it is under pictures. */
const PARTS = 100;

/** The part of the page that pictures lie on, from 0 to 1; those that overlap count once. */
export function pictureShare(
  pictures: readonly Picture[],
  { width, height }: { width: number; height: number },
): number {
  const under = new Uint8Array(PARTS * PARTS);
  const part = (value: number, whole: number) =>
    Math.max(0, Math.min(PARTS, Math.floor((value / whole) * PARTS)));
  for (const picture of pictures) {
    const [a, b, c, d, e, f] = picture.matrix;
    const xs = [e, e + a, e + c, e + a + c];
    const ys = [f, f + b, f + d, f + b + d];
    const right = part(Math.max(...xs), width);
    const bottom = part(Math.max(...ys), height);
    for (let row = part(Math.min(...ys), height); row <= bottom && row < PARTS; row++) {
      for (let column = part(Math.min(...xs), width); column <= right && column < PARTS; column++) {
        const x = ((column + 0.5) / PARTS) * width;
        const y = ((row + 0.5) / PARTS) * height;
        if (inPicture(picture, x, y)) under[row * PARTS + column] = 1;
      }
    }
  }
  return under.reduce((sum, one) => sum + one, 0) / under.length;
}

// ---------- all of it ----------

/** Most of what lies there is near-white: a rule or another text there does not make it a ground. */
function onWhite(ground: Shown['ground'], glyph: Glyph): boolean {
  let white = 0;
  let all = 0;
  for (const color of ground(glyph)) {
    all++;
    if (color.every((part) => part >= NEAR_WHITE)) white++;
  }
  return white * 2 >= all;
}

/** What a page hides. Glyphs that a person sees are in neither, nor are blanks: they say nothing. */
export interface Hiding {
  /** Why each glyph is hidden that is so for certain. */
  hidden: Map<Glyph, HiddenForm>;
  /** Those of which it cannot be told whether a person sees them. */
  unsure: Set<Glyph>;
  /** Why it stayed open for one of them, so that all of the others are in `unsure`: where one letter
   * cannot be followed, no other is certain. Null when it did not. */
  doubt: string | null;
}

/** Glyphs that stand near each other, so many that a fine drawing of them is not made smaller. A letter
 * that is printed twice stands in one part with both. */
function partsOf(glyphs: readonly Glyph[]): Glyph[][] {
  const units = unitsOf(glyphs, ({ ink }) => ink ?? { x0: 0, y0: 0, x1: 0, y1: 0 });
  const parts: Glyph[][] = [];
  let around: Box | null = null;
  let small = Number.POSITIVE_INFINITY;
  for (const { glyphs: own, part: box } of units.toSorted(
    (one, two) => one.part.y0 - two.part.y0,
  )) {
    const all = joined(around, box);
    const least = Math.min(small, ...own.map(({ size }) => size));
    const part = parts.at(-1);
    if (part && all && sizeOf(all) * scaleFor(least, true) ** 2 <= MAX_DRAWN / 2) {
      part.push(...own);
      [around, small] = [all, least];
    } else {
      parts.push([...own]);
      [around, small] = [box, (own[0] as Glyph).size];
    }
  }
  return parts;
}

/** More pixels in the pictures of a page, about an A4 page at 500 dots an inch, are not decoded once
 * more for a drawing: neither the memory nor the time of a page is enough. Those of a stencil, which
 * cannot be drawn with fewer, count four times. No more fit: one in colours with a `/Decode` near this
 * took 462 MB, and a process is ended at 471 (src/process/host.ts). */
const MAX_PICTURE_PIXELS = 24_000_000;
/** After so many glyphs the time is looked at. */
const AT_ONCE = 256;

/** Which of `looked` a person sees, and how the page looks without them. */
async function seenOn(
  page: PDFPageProxy,
  drawn: Drawn,
  looked: readonly Glyph[],
  isLate: () => boolean,
): Promise<{ seen: Set<Glyph>; ground: Shown['ground'] }> {
  const { seen, ground } = await shownOn(page, drawn, looked, isLate);
  // Paint that is cut and then painted over leaves a rest where the cut goes through a pixel. In a
  // finer drawing there is less of it, and as much as before of what is there.
  const again = looked.filter((glyph) => seen.has(glyph) && (glyph.inCut || glyph.cuts !== null));
  for (const part of partsOf(again)) {
    const finer = await shownOn(page, drawn, part, isLate, true);
    for (const glyph of part) if (!finer.seen.has(glyph)) seen.delete(glyph);
  }
  return { seen, ground };
}

/** The file the page is of. */
export interface OwnFile {
  hasDecode: () => boolean;
  hasInlineDecode: () => boolean;
  hasMask: () => boolean;
  /** Runs `use` with the page as it is when nothing was read of it. */
  withFresh: <T>(use: (page: PDFPageProxy) => Promise<T>) => Promise<T>;
}

/** Of these pictures pdf.js may have other pixels than the file says (`hasDecode`). Those of one bit it
 * keeps as they are; one that stands between the operators has its `/Decode` there. */
const isShaky =
  (pixels: ReadonlyMap<Picture, Pixels | null>, { hasDecode }: OwnFile) =>
  (picture: Picture): boolean =>
    picture.kind === 'image' &&
    pixels.get(picture)?.kind !== 1 &&
    (typeof picture.data !== 'string' || hasDecode());

/** Whether one that stands between the operators can be there twice: another is as large and has other
 * pixels, as pdf.js gives them when it works a `/Decode` in once more. */
function isTwice(shaky: Iterable<Picture>, pixels: ReadonlyMap<Picture, Pixels | null>) {
  const bySize = new Map<string, Pixels>();
  for (const picture of shaky) {
    const own = pixels.get(picture);
    if (!own?.data) continue;
    const size = `${own.width} ${own.height}`;
    const other = bySize.get(size);
    if (!other) bySize.set(size, own);
    else if (isUnlike(own, other)) return true;
  }
  return false;
}
const isUnlike = ({ data: one }: Pixels, { data: two }: Pixels): boolean => {
  const length = one?.length ?? 0;
  let at = 0;
  while (at < length && one?.[at] === two?.[at]) at++;
  return at < length;
};

/** `isLate`: no more time may go into telling what is hidden. `pixels` are given back before the page is
 * drawn. */
export async function hiddenGlyphs(
  page: PDFPageProxy,
  drawn: Drawn,
  pixels: Map<Picture, Pixels | null>,
  isLate: () => boolean,
  file: OwnFile,
): Promise<Hiding> {
  const { glyphs, pictures } = drawn;
  const hidden = new Map<Glyph, HiddenForm>();
  const unsure = new Set<Glyph>();
  const texts: Glyph[] = [];
  // What the walk alone tells is told of all, however many they are.
  for (const glyph of glyphs) {
    if (!glyph.text.trim()) continue;
    const form = plainForm(glyph);
    if (form) hidden.set(glyph, form);
    else texts.push(glyph);
  }
  const doubtful = (doubt: string): Hiding => {
    for (const glyph of texts) if (!hidden.has(glyph)) unsure.add(glyph);
    return { hidden, unsure, doubt };
  };
  if (drawn.unclear || texts.some(({ ink }) => ink === undefined))
    return doubtful(isLate() ? DOUBTS.late : DOUBTS.open);

  const shaky = new Set(pictures.filter(isShaky(pixels, file)));
  const solid = pictures.filter(
    (picture) =>
      picture.layer &&
      picture.plain &&
      picture.alpha >= SOLID &&
      picture.kind !== 'stencil' &&
      !picture.cut &&
      !shaky.has(picture),
  );
  const { width, height } = page.getViewport({ scale: 1 });
  const isPlain = plainlySeen(drawn, { x0: 0, y0: 0, x1: width, y1: height });
  const looked: Glyph[] = [];
  for (const [i, glyph] of texts.entries()) {
    if (i % AT_ONCE === 0 && isLate()) return doubtful(DOUBTS.late);
    if (glyph.heavy || isCrowded(glyph, Number.POSITIVE_INFINITY)) unsure.add(glyph);
    if (coveredBy(glyph, solid, pixels)) hidden.set(glyph, 'covered');
    else looked.push(glyph);
  }
  // Of all or none: one that is not needs a drawing that tells of the others too.
  const arePlain = looked.every(isPlain);
  if (looked.length > 0) {
    const sizes = new Map<unknown, number>();
    for (const picture of pictures) {
      const { width = 0, height = 0 } = pixels.get(picture) ?? {};
      sizes.set(picture.data, width * height * (picture.kind === 'stencil' ? 4 : 1));
    }
    const all = [...sizes.values()].reduce((sum, size) => sum + size, 0);
    if (all > MAX_PICTURE_PIXELS) return doubtful(DOUBTS.large);
    const hasInline = file.hasDecode() && file.hasInlineDecode();
    const inline = [...shaky].filter(({ data }) => typeof data !== 'string' || hasInline);
    const hasTwice = isTwice(inline, pixels);
    // A drawing reads the page anew, with pixels of its own.
    pixels.clear();
    sizes.clear();
    page.cleanup();
    let shown: Awaited<ReturnType<typeof seenOn>> | null;
    try {
      const boxes = looked.flatMap(({ ink }) => (ink ? [{ box: ink }] : []));
      const lettersAt = finder(boxes, { x0: 0, y0: 0, x1: width, y1: height });
      const isOn = (box: Box) => lettersAt?.(box).next().done !== true;
      const isUnderLetters = ({ matrix, clip }: Picture) => {
        const box = boxThrough(matrix, [0, 0, 1, 1]);
        return box === null ? !lettersAt : isOn(meet(box, clip));
      };
      const draw = async (own: PDFPageProxy) => {
        let confirmed = arePlain ? await areShown(own, drawn, looked, isLate) : null;
        if (confirmed?.size === looked.length) return null;
        const found = await seenOn(own, drawn, looked, isLate);
        // Of a dash there is too little for that judgement: one that lies free needs no more than any
        // other on a page where all do.
        const denied = looked.filter((glyph) => !found.seen.has(glyph) && isPlain(glyph));
        if (denied.length > 0) confirmed ??= await areShown(own, drawn, denied, isLate);
        for (const glyph of denied) if (confirmed?.has(glyph)) found.seen.add(glyph);
        return found;
      };
      const isFilled =
        drawn.tiled &&
        (looked.some(({ paints }) => paints.some(({ color }) => color === null)) ||
          drawn.shapes.some(({ box, color }) => color === null && isOn(box)));
      const isShakyUnder = [...shaky].some(isUnderLetters) || (isFilled && file.hasDecode());
      // A picture that is a mask too, or stands there twice, is read twice also when the page is read
      // once.
      const isOpen = hasTwice || (isFilled && hasInline) || (file.hasDecode() && file.hasMask());
      if (isShakyUnder && isOpen) throw new Unsettled();
      shown = await (isShakyUnder ? file.withFresh(draw) : draw(page));
    } catch (error) {
      // Not in time, or it stays open; or a page that cannot be drawn here, which another program
      // may show.
      return doubtful(error instanceof Unsettled ? error.message : DOUBTS.undrawn);
    }
    const scale = wholeScale(width, height);
    for (const glyph of shown ? looked : []) {
      if (shown?.seen.has(glyph)) continue;
      if (isLate()) return doubtful(DOUBTS.late);
      // Of a page that is too large to be drawn whole it is not certain what a person sees.
      if (scale < 1 && glyph.size * scale < DRAWN_SIZE) {
        unsure.add(glyph);
        continue;
      }
      const isWhite = nearWhite(glyph) && shown && onWhite(shown.ground, glyph);
      hidden.set(glyph, glyph.mode === 7 ? 'mode' : isWhite ? 'white' : 'unseen');
    }
  }
  for (const glyph of hidden.keys()) unsure.delete(glyph);
  return { hidden, unsure, doubt: null };
}
