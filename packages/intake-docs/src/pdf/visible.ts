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
/** More text than this in one glyph is not what the glyph shows; joined letters have a few. */
const MAX_LETTERS = 8;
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
function plainForm(glyph: Glyph): HiddenForm | null {
  if (!glyph.layer) return 'layer';
  if (glyph.mode === 3 || glyph.mode === 7) return 'mode';
  if (glyph.mask) return 'unseen';
  if (glyph.paints.every(({ alpha }) => alpha < MIN_ALPHA)) return 'opacity';
  if (glyph.size < SMALL || glyph.width < SMALL) return 'small';
  const [x, y] = middle(glyph);
  const { clip } = glyph;
  if (!(x >= clip.x0 && x <= clip.x1 && y >= clip.y0 && y <= clip.y1)) return 'outside';
  if ([...glyph.text].length > MAX_LETTERS) return 'unseen';
  return null;
}

/** Near-white, or so transparent that it looks so on white. */
function nearWhite(glyph: Glyph): boolean {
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

const alike = (one: Color, two: Color): boolean =>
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
const MAX_SHAPES = 2_000;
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

/** Draws the page with those of its texts that `keep` names by number, and gives a way to look at
 * the pixels where a glyph stands. */
async function draw(page: PDFPageProxy, keep: (show: number) => boolean): Promise<Look> {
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
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport: page.getViewport({ scale }),
    operationsFilter: (index, list) => list.fnArray[index] !== OPS.showText || keep(shows++),
  }).promise;
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

  return function* look({ x0, y0, x1, y1, angle, size, vertical }) {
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
  };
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

/** Why each glyph is hidden; those a person sees are not in it. A blank says nothing and is not
 * looked at. */
export async function hiddenGlyphs(
  page: PDFPageProxy,
  { glyphs, pictures, shapes }: Drawn,
  pixels: ReadonlyMap<Picture, Pixels | null>,
): Promise<Map<Glyph, HiddenForm>> {
  const hidden = new Map<Glyph, HiddenForm>();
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
  const unsure: Glyph[] = [];
  for (const glyph of glyphs) {
    if (!glyph.text.trim()) continue;
    const form = plainForm(glyph) ?? (coveredBy(glyph, whole, pixels) ? 'covered' : null);
    if (form) hidden.set(glyph, form);
    else {
      if (nearWhite(glyph)) white.push(glyph);
      // A picture cut to a shape may leave the glyph bare.
      const cut = solid.length > whole.length && coveredBy(glyph, solid, pixels);
      if (glyph.unsure || cut || isLost(glyph)) unsure.push(glyph);
    }
  }
  if (white.length + unsure.length === 0) return hidden;

  let ground: Look | null = null;
  let text: Look | null = null;
  try {
    ground = await draw(page, () => false);
    const shows = new Set(unsure.map(({ show }) => show));
    if (unsure.length > 0) text = await draw(page, (show) => shows.has(show));
  } catch {
    // A page that cannot be drawn shows none of it: left out and counted, never given unseen.
  }
  for (const glyph of unsure) {
    if (!ground || !text || unseen(ground, text, glyph)) hidden.set(glyph, 'unseen');
  }
  for (const glyph of white) if (!ground || onWhite(ground, glyph)) hidden.set(glyph, 'white');
  return hidden;
}
