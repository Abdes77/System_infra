// What a person can see on a page of a PDF (D8). Text nobody sees is how a document speaks to a
// model behind the customer's back, so it is taken out here, before anything looks for lines.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  type Color,
  type Drawn,
  type Glyph,
  type Picture,
  type Shape,
  SMALL,
  SOLID,
} from './glyphs.ts';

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
/** How far a colour must differ, of 255, to be seen. */
const DIFFERENT = 15;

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
export function plainForm(glyph: Glyph): HiddenForm | null {
  if (!glyph.layer) return 'layer';
  if (glyph.mode === 3 || glyph.mode === 7) return 'mode';
  if (glyph.mask) return 'unseen';
  if (glyph.paints.every(({ alpha }) => alpha < MIN_ALPHA)) return 'opacity';
  if (glyph.size < SMALL || glyph.width < SMALL) return 'small';
  const [x, y] = middle(glyph);
  const { clip } = glyph;
  if (!(x >= clip.x0 && x <= clip.x1 && y >= clip.y0 && y <= clip.y1)) return 'outside';
  return isCrowded(glyph, LEAST_WIDTH) ? 'unseen' : null;
}

const isCrowded = ({ text, width, size }: Glyph, least: number): boolean => {
  const { length } = [...text];
  return length > MAX_LETTERS && width < least * size * length;
};

/** Near-white, or so transparent that it looks so on white. */
export function nearWhite(glyph: Glyph): boolean {
  return glyph.paints.every(
    ({ color, alpha }) => color?.every((part) => 255 - alpha * (255 - part) >= NEAR_WHITE) ?? false,
  );
}

// ---------- pictures ----------

/** The pixels of a picture as pdf.js gives them; `kind` 1 is one bit, 2 three bytes, 3 four. */
interface Pixels {
  width: number;
  height: number;
  kind?: number;
  data?: ArrayLike<number> | null;
}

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
    // Pictures and fonts of several pages are kept for the whole document; their names begin so.
    const objects = data.startsWith('g_') ? page.commonObjs : page.objs;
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

function coveredBy(
  glyph: Glyph,
  pictures: readonly Picture[],
  pixels: ReadonlyMap<Picture, Pixels | null>,
): boolean {
  // A letter can lie under two tiles of one scan.
  return points(glyph).every(([x, y]) =>
    pictures.some((picture) => {
      if (picture.order < glyph.order) return false;
      const point = inPicture(picture, x, y);
      return point !== null && (picture.kind === 'flat' || solidAt(pixels.get(picture), point));
    }),
  );
}

export const alike = (one: Color, two: Color): boolean =>
  !one || !two || one.every((part, i) => Math.abs(part - (two[i] as number)) <= DIFFERENT);

/** The colour of the picture at a point of it; null when it is not known. */
function colorAt({ width, height, kind, data }: Pixels, [u, v]: [number, number]): Color {
  const column = Math.min(width - 1, Math.floor(u * width));
  const row = Math.min(height - 1, Math.floor(v * height));
  if (!data) return null;
  if (kind === 1) {
    const eight = data[row * ((width + 7) >> 3) + (column >> 3)] ?? 0;
    return (eight >> (7 - (column & 7))) & 1 ? [255, 255, 255] : [0, 0, 0];
  }
  const at = (kind === 3 ? 4 : 3) * (row * width + column);
  return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
}

/** So many shapes and pictures are looked through for each glyph; of more it is taken that one lies
 * there. */
export const MAX_SHAPES = 2_000;
/** Between two tiles as far apart as this, in points, no letter is seen. */
const GAP = 1;

/** Tells of a glyph whether it may stand in the colour of what was painted there before it, or under
 * what was painted later: then only a drawing says whether it is seen. */
function lostIn(
  shapes: readonly Shape[],
  pictures: readonly Picture[],
  pixels: ReadonlyMap<Picture, Pixels | null>,
): (glyph: Glyph) => boolean {
  const byColor = new Map<string, Shape[]>();
  const alikeTo = (color: Color): Shape[] => {
    const key = `${color}`;
    const known = byColor.get(key) ?? shapes.filter((shape) => alike(shape.color, color));
    byColor.set(key, known);
    return known;
  };
  if (shapes.length + pictures.length > MAX_SHAPES) return () => true;
  const last = shapes.at(-1)?.order ?? 0;
  return (glyph) => {
    const [x, y] = middle(glyph);
    const isIn = ({ box }: Shape) =>
      x >= box.x0 - GAP && x <= box.x1 + GAP && y >= box.y0 - GAP && y <= box.y1 + GAP;
    if (last > glyph.order && shapes.some((one) => one.order > glyph.order && isIn(one))) {
      return true;
    }
    return glyph.paints.some(({ color }) => {
      if (alikeTo(color).some((one) => one.order < glyph.order && isIn(one))) return true;
      return pictures.some((picture) => {
        const own = picture.order < glyph.order ? pixels.get(picture) : null;
        const point = own ? inPicture(picture, x, y) : null;
        if (!own || !point) return false;
        return picture.alpha < SOLID || !picture.plain || alike(colorAt(own, point), color);
      });
    });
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

// ---------- looking at the drawn page ----------

/** A page is drawn at one pixel a point, a very large one smaller. */
const MAX_DRAWN = 4_000_000;
const MAX_SIDE = 16_000;

type Look = (glyph: Glyph) => Generator<[number, number, number]>;
interface Drawing {
  look: Look;
  /** Pixels a point. */
  scale: number;
}
/** Thrown when telling hidden text on a page takes too long. */
class TooDense extends Error {}

/** Draws the page with those of its texts that `keep` names by number, and gives a way to look at
 * the pixels where a glyph stands. It stops when `isLate` says so. */
async function draw(
  page: PDFPageProxy,
  keep: (show: number) => boolean,
  isLate: () => boolean,
): Promise<Drawing> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { width, height } = page.getViewport({ scale: 1 });
  const most = Math.min(
    Math.sqrt(MAX_DRAWN / (width * height)),
    MAX_SIDE / Math.max(width, height),
  );
  const scale = Math.min(1, most);
  const canvas = createCanvas(Math.ceil(width * scale), Math.ceil(height * scale));
  // pdf.js joins some operators of pictures when it draws, never those of text: they are counted.
  let shows = 0;
  const task = page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport: page.getViewport({ scale }),
    operationsFilter: (index, list) => list.fnArray[index] !== OPS.showText || keep(shows++),
  });
  let stopped = false;
  // pdf.js asks after every few milliseconds of drawing.
  task.onContinue = (goOn: () => void) => {
    if (!isLate()) return goOn();
    stopped = true;
    task.cancel();
  };
  try {
    await task.promise;
  } catch (error) {
    throw stopped ? new TooDense() : error;
  }
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

  function* look({ x0, y0, x1, y1, angle, size, vertical }: Glyph): ReturnType<Look> {
    // From below the baseline to the top of the letters, or half a letter to both sides.
    const [low, high] = vertical ? [-0.5 * size, 0.5 * size] : [-0.2 * size, 0.8 * size];
    const across = [low, high].map((by) => [Math.sin(angle) * by, -Math.cos(angle) * by] as const);
    const xs = across.flatMap(([x]) => [x0 + x, x1 + x]);
    const ys = across.flatMap(([, y]) => [y0 + y, y1 + y]);
    const first = (values: number[]) => Math.max(0, Math.floor(Math.min(...values) * scale));
    const last = (values: number[], side: number) =>
      Math.min(side, Math.max(Math.ceil(Math.max(...values) * scale), first(values) + 1));
    for (let y = first(ys); y < last(ys, canvas.height); y++) {
      for (let x = first(xs); x < last(xs, canvas.width); x++) {
        const i = 4 * (y * canvas.width + x);
        yield [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
      }
    }
  }
  return { look, scale };
}

/** Most of what lies there is near-white: a rule or another text there does not make it a ground. */
function onWhite(ground: Look, glyph: Glyph): boolean {
  let white = 0;
  let all = 0;
  for (const color of ground(glyph)) {
    all++;
    if (color.every((part) => part >= NEAR_WHITE)) white++;
  }
  return white * 2 >= all;
}

/** Nothing there looks different with the text. */
function unseen(ground: Look, text: Look, glyph: Glyph): boolean {
  const without = ground(glyph);
  for (const color of text(glyph)) {
    const before = without.next().value as [number, number, number];
    if (color.some((part, i) => Math.abs(part - (before[i] as number)) > DIFFERENT)) return false;
  }
  return true;
}

// ---------- all of it ----------

/** What a page hides. Glyphs that a person sees are in neither, nor are those that are skipped. */
export interface Hiding {
  /** Why each glyph is hidden that is so for certain. */
  hidden: Map<Glyph, HiddenForm>;
  /** Those of which it cannot be told whether a person sees them. */
  unsure: Set<Glyph>;
  /** It would take too long to tell it of the others, so that all of them are in `unsure`. */
  dense: boolean;
  /** The page could not be drawn, so that all of which only a drawing tells are in `unsure`. */
  undrawn: boolean;
}

/** How glyphs are judged; as reading does it when nothing is said. */
export interface Judging {
  /** No more time may go into telling what is hidden. */
  isLate?: () => boolean;
  /** Glyphs that are not judged. Reading skips blanks: they say nothing. */
  isSkipped?: (glyph: Glyph) => boolean;
  /** Whether a glyph is seen on the page, in place of the drawing made here. It is then asked of every
   * glyph that nothing covers; `isDoubtful`: also here it would have been looked at. */
  isShown?: (glyph: Glyph, isDoubtful: boolean) => boolean;
}

/** Letters drawn smaller than this, in pixels, may be lost in the drawing. */
const DRAWN_SIZE = 3;
/** After so many glyphs the time is looked at. */
const AT_ONCE = 256;

export async function hiddenGlyphs(
  page: PDFPageProxy,
  { glyphs, pictures, shapes }: Drawn,
  pixels: ReadonlyMap<Picture, Pixels | null>,
  { isLate = () => false, isSkipped = ({ text }) => !text.trim(), isShown }: Judging = {},
): Promise<Hiding> {
  const hidden = new Map<Glyph, HiddenForm>();
  const unsure = new Set<Glyph>();
  const texts: Glyph[] = [];
  // What the walk alone tells is told of all, however many they are.
  for (const glyph of glyphs) {
    if (isSkipped(glyph)) continue;
    const form = plainForm(glyph);
    if (form) hidden.set(glyph, form);
    else texts.push(glyph);
  }
  const dense = (): Hiding => {
    for (const glyph of texts) if (!hidden.has(glyph)) unsure.add(glyph);
    return { hidden, unsure, dense: true, undrawn: false };
  };
  /** The glyphs one after the other, as long as there is time. */
  function* inTime(some: readonly Glyph[]): Generator<Glyph, void> {
    for (const [i, glyph] of some.entries()) {
      if (i % AT_ONCE === 0 && isLate()) throw new TooDense();
      yield glyph;
    }
  }

  const solid = pictures.filter(
    ({ layer, plain, alpha, kind }) => layer && plain && alpha >= SOLID && kind !== 'stencil',
  );
  const whole = solid.filter(({ cut }) => !cut);
  const isLost = lostIn(
    shapes,
    pictures.filter(({ layer, kind }) => layer && kind === 'image'),
    pixels,
  );
  const white: Glyph[] = [];
  const doubted: Glyph[] = [];
  let undrawn = false;
  try {
    for (const glyph of inTime(texts)) {
      if (isCrowded(glyph, Number.POSITIVE_INFINITY)) unsure.add(glyph);
      if (coveredBy(glyph, whole, pixels)) hidden.set(glyph, 'covered');
      else {
        if (nearWhite(glyph)) white.push(glyph);
        // A picture cut to a shape may leave the glyph bare.
        const cut = solid.length > whole.length && coveredBy(glyph, solid, pixels);
        const isDoubtful = glyph.unsure || cut || isLost(glyph);
        if (isShown) {
          if (!isShown(glyph, isDoubtful)) hidden.set(glyph, 'unseen');
        } else if (isDoubtful) doubted.push(glyph);
      }
    }
    if (white.length + doubted.length > 0) {
      const ground = await draw(page, () => false, isLate);
      const shows = new Set(doubted.map(({ show }) => show));
      if (doubted.length > 0) {
        const text = await draw(page, (show) => shows.has(show), isLate);
        for (const glyph of inTime(doubted)) {
          if (!unseen(ground.look, text.look, glyph)) continue;
          if (glyph.size * text.scale < DRAWN_SIZE) unsure.add(glyph);
          else hidden.set(glyph, 'unseen');
        }
      }
      for (const glyph of inTime(white)) {
        if (onWhite(ground.look, glyph)) hidden.set(glyph, 'white');
      }
    }
  } catch (error) {
    if (error instanceof TooDense) return dense();
    // A page that cannot be drawn here may be shown by another program.
    undrawn = true;
    for (const glyph of [...white, ...doubted]) if (!hidden.has(glyph)) unsure.add(glyph);
  }
  for (const glyph of hidden.keys()) unsure.delete(glyph);
  return { hidden, unsure, dense: false, undrawn };
}
