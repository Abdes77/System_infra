// The pictures of a page with no more pixels than a drawing of it can show. pdf.js makes a canvas of
// every picture in its full size each time it draws the page, and that of one large scan takes more
// memory than all else: four bytes a pixel, several times over.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Matrix } from './glyphs.ts';

/** The pixels of a picture as pdf.js gives them; `kind` 1 is one bit, 2 three bytes, 3 four. */
export interface PicturePixels {
  width: number;
  height: number;
  kind?: number;
  data?: ArrayLike<number> | null;
  interpolate?: boolean;
}

/** What pdf.js keeps under this name. Pictures and fonts of several pages are kept for the whole
 * document; their names begin so. */
export const objectsOf = (page: PDFPageProxy, name: string) =>
  name.startsWith('g_') ? page.commonObjs : page.objs;

/** Adds a row of pixels to the sums of the places they come to lie at, of which `ends` says where each
 * ends: how much of each colour, weighed by how little it lets through, and of that. */
function addRow(
  sums: Float64Array,
  ends: Int32Array,
  { width, kind }: PicturePixels,
  data: Uint8Array,
  row: number,
): void {
  const size = kind === 3 ? 4 : 3;
  let p = kind === 1 ? row * ((width + 7) >> 3) : row * width * size;
  for (let x = 0, u = 0; x < ends.length; x++) {
    const [end, from] = [ends[x] as number, u];
    let [red, green, blue, all] = [0, 0, 0, 0];
    if (kind === 1) {
      for (; u < end; u++) red += ((data[p + (u >> 3)] as number) >> (7 - (u & 7))) & 1;
      red *= 65_025;
      green = blue = red;
      all = 255 * (end - from);
    } else if (kind === 2) {
      for (; u < end; u++, p += 3) {
        red += data[p] as number;
        green += data[p + 1] as number;
        blue += data[p + 2] as number;
      }
      red *= 255;
      green *= 255;
      blue *= 255;
      all = 255 * (end - from);
    } else {
      for (; u < end; u++, p += 4) {
        const part = data[p + 3] as number;
        red += part * (data[p] as number);
        green += part * (data[p + 1] as number);
        blue += part * (data[p + 2] as number);
        all += part;
      }
    }
    const q = 4 * x;
    sums[q] = (sums[q] as number) + red;
    sums[q + 1] = (sums[q + 1] as number) + green;
    sums[q + 2] = (sums[q + 2] as number) + blue;
    sums[q + 3] = (sums[q + 3] as number) + all;
  }
}

/** Each pixel is the mean of those that lie there. */
function shrunk(picture: PicturePixels, across: number, down: number): PicturePixels {
  const { width, height, interpolate } = picture;
  const { buffer, byteOffset, byteLength } = picture.data as Uint8Array;
  const data = new Uint8Array(buffer, byteOffset, byteLength);
  const out = new Uint8ClampedArray(4 * across * down);
  const endOf = (i: number, parts: number, all: number) => Math.round(((i + 1) * all) / parts);
  const ends = Int32Array.from({ length: across }, (_, x) => endOf(x, across, width));
  const sums = new Float64Array(4 * across);
  for (let y = 0, row = 0; y < down; y++) {
    sums.fill(0);
    const top = row;
    for (const end = endOf(y, down, height); row < end; row++) {
      addRow(sums, ends, picture, data, row);
    }
    for (let x = 0; x < across; x++) {
      const q = 4 * (y * across + x);
      const all = sums[4 * x + 3] as number;
      for (let i = 0; i < 3; i++) out[q + i] = (sums[4 * x + i] as number) / (all || 1);
      const wide = (ends[x] as number) - (x > 0 ? (ends[x - 1] as number) : 0);
      out[q + 3] = all / (wide * (row - top));
    }
  }
  return { width: across, height: down, kind: 3, data: out, interpolate };
}

/** A picture of which more pixels are left than this cannot be drawn: its canvas alone would take most of
 * the memory there is. */
const MAX_LEFT = 12_000_000;

/** Gives the pictures of a page no larger than the largest of them is drawn at `scale` pixels a point:
 * `places` has the place of each. Which of them one is cannot be told: pdf.js names them anew each time
 * it reads the page. */
export class Smaller {
  readonly #page: PDFPageProxy;
  readonly #across: number;
  readonly #down: number;
  readonly #made = new Map<unknown, PicturePixels | 'large' | null>();

  constructor(page: PDFPageProxy, places: readonly Matrix[], scale: number) {
    this.#page = page;
    const most = (sideOf: (place: Matrix) => number) => {
      const side = places.reduce((large, place) => Math.max(large, Math.ceil(sideOf(place))), 1);
      // One whose size is not known is drawn as it is.
      return Number.isNaN(side) ? Number.POSITIVE_INFINITY : side;
    };
    this.#across = most(([a, b]) => Math.hypot(a, b) * scale);
    this.#down = most(([, , c, d]) => Math.hypot(c, d) * scale);
  }

  /** `data`: the name of a picture, or the picture. Null when it is to be drawn as it is, and `large`
   * when it cannot be. */
  of(data: unknown): PicturePixels | 'large' | null {
    let made = this.#made.get(data);
    if (made === undefined) {
      made = this.#make(data);
      this.#made.set(data, made);
    }
    return made;
  }

  #make(data: unknown): PicturePixels | 'large' | null {
    let own = data;
    if (typeof data === 'string') {
      const objects = objectsOf(this.#page, data);
      own = objects.has(data) ? objects.get(data) : null;
    }
    const picture = own as PicturePixels | null;
    if (!picture?.data || !picture.kind) return null;
    const { width, height } = picture;
    const [across, down] = [Math.min(width, this.#across), Math.min(height, this.#down)];
    // Not worth it for few pixels less.
    const isAsItIs = 2 * across * down > width * height;
    if ((isAsItIs ? width * height : across * down) > MAX_LEFT) return 'large';
    if (isAsItIs) return null;
    return shrunk(picture, across, down);
  }
}
