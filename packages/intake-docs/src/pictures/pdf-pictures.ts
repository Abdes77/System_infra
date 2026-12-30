// Pictures inside a PDF, decoded within the memory of the reading process.
//
// In Node pdf.js decodes a picture in JavaScript at its full size and copies it twice: a scan of an
// A4 page at 600 dots an inch took 557 MB. In a browser it hands a JPEG to the browser's decoder and
// makes a picture over a certain area smaller at once. That way is taken here (341 MB, and a sixth
// of the time): this file gives pdf.js the three things it looks for in a browser, made of the
// canvas, and the channel between its two halves, because its own copies what it carries and no
// canvas can be copied. Only drawing asks for it (page.ts); reading goes the plain way.
import { Buffer } from 'node:buffer';
import {
  type Canvas,
  createCanvas,
  type Image,
  ImageData,
  type SKRSContext2D,
} from '@napi-rs/canvas';
import { decoded, forget, hasLastRow, pictureOf, release } from './canvas.ts';

/** Over this pdf.js halves a picture: four times as many are the 50,000,000 of `maxPixels`. It is
 * more than a drawn page can have. */
export const MAX_KEPT_PIXELS = 12_500_000;

/** pdf.js takes the colours of `[/CalRGB ...]` pixel by pixel: 5 s for a scan of 35 megapixels, 3 s
 * for one of 9. Here such colours become plain ones, in place and of the same length, because the
 * file says where its parts are. That is a little darker or lighter, and reads the same. One whose
 * colours are named in a packed part of the file stays slow. */
export function withPlainColours(data: Uint8Array): Uint8Array {
  const file = Buffer.from(data.buffer, data.byteOffset, data.length);
  for (let at = file.indexOf('/CalRGB'); at >= 0; at = file.indexOf('/CalRGB', at + 1)) {
    const before = file.toString('latin1', Math.max(0, at - 8), at);
    if (/\[\s*$/.test(before)) file.write('/RGB   ', at, 'latin1');
  }
  return data;
}

// ---------- what a browser has ----------

/** A decoded picture as pdf.js passes it on. */
type Bitmap = Canvas & { close(): void };
const bitmaps = new WeakSet<object>();

function bitmap(canvas: Canvas): Bitmap {
  bitmaps.add(canvas);
  return Object.assign(canvas, { close: () => release(canvas) });
}

/** Rows of a picture made smaller that are put on the canvas at once. */
const STRIP = 64;

/** The pixels pdf.js hands over when it makes a large picture smaller, as a BMP file of its own:
 * rows from top to bottom, of 1, 24 or 32 bits a pixel. Decoded they would be there twice more. */
class RawPicture {
  readonly #data: Uint8Array;
  readonly #head: DataView;
  constructor(data: Uint8Array) {
    this.#data = data;
    this.#head = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  close(): void {}

  /** Draws all of it, each pixel the mean of those it stands for. */
  drawOn(context: SKRSContext2D, width: number, height: number): void {
    const across = this.#head.getInt32(18, true);
    const down = -this.#head.getInt32(22, true);
    // Which pixels of a row go to each one of the smaller picture: from its start to the next one's.
    const starts = new Int32Array(width + 1);
    for (let x = 0; x < across; x++) {
      const next = Math.floor((x * width) / across) + 1;
      starts[next] = (starts[next] as number) + 1;
    }
    for (let i = 1; i <= width; i++) {
      starts[i] = (starts[i] as number) + (starts[i - 1] as number);
    }

    const strip = new ImageData(width, STRIP);
    const pixels = strip.data; // asked for once: a picture has millions of them
    const isGrey = this.#head.getUint16(28, true) === 1;
    for (let y = 0; y < height; y++) {
      const from = Math.floor((y * down) / height);
      const to = Math.floor(((y + 1) * down) / height);
      const at = 4 * width * (y % STRIP);
      const row = pixels.subarray(at, at + 4 * width);
      if (isGrey) this.#greys(from, to, starts, row);
      else this.#colours(from, to, starts, row);
      if (y % STRIP === STRIP - 1 || y === height - 1) {
        context.putImageData(strip, 0, y - (y % STRIP));
      }
    }
  }

  /** Where a row begins in the file. Each fills up whole groups of four bytes. */
  #start(row: number, across: number, bits: number): number {
    return this.#head.getUint32(10, true) + row * ((across * bits + 31) >> 5) * 4;
  }

  /** The mean of the rows `from` to `to`, of one bit a pixel, into `out`. */
  #greys(from: number, to: number, starts: Int32Array, out: Uint8ClampedArray): void {
    const data = this.#data;
    const width = starts.length - 1;
    // The colours of 0 and 1, both grey, stand before the pixels.
    const first = this.#start(0, 0, 1);
    const zero = data[first - 8] as number;
    const one = data[first - 4] as number;
    const ones = new Int32Array(width);
    for (let row = from; row < to; row++) {
      const start = this.#start(row, starts[width] as number, 1);
      for (let column = 0, x = 0; column < width; column++) {
        const end = starts[column + 1] as number;
        let more = 0;
        for (; x < end; x++) more += ((data[start + (x >> 3)] as number) >> (7 - (x & 7))) & 1;
        ones[column] = (ones[column] as number) + more;
      }
    }
    for (let column = 0; column < width; column++) {
      const all = ((starts[column + 1] as number) - (starts[column] as number)) * (to - from);
      const own = ones[column] as number;
      const grey = all > 0 ? (own * one + (all - own) * zero) / all : 0;
      const i = 4 * column;
      out[i] = grey;
      out[i + 1] = grey;
      out[i + 2] = grey;
      out[i + 3] = all > 0 ? 255 : 0;
    }
  }

  /** The same of 24 or 32 bits. Colours count as much as they are seen. */
  #colours(from: number, to: number, starts: Int32Array, out: Uint8ClampedArray): void {
    const data = this.#data;
    const width = starts.length - 1;
    const bits = this.#head.getUint16(28, true);
    const hasAlpha = bits === 32;
    const step = bits >> 3;
    // Of 32 bits red comes first, of 24 blue.
    const [red, blue] = hasAlpha ? [0, 2] : [2, 0];
    const first = this.#start(from, starts[width] as number, bits);
    const next = this.#start(1, starts[width] as number, bits) - this.#start(0, 0, bits);
    for (let column = 0; column < width; column++) {
      const begin = first + (starts[column] as number) * step;
      const count = (starts[column + 1] as number) - (starts[column] as number);
      let [sumRed, sumGreen, sumBlue, seen] = [0, 0, 0, 0];
      for (let row = from, start = begin; row < to; row++, start += next) {
        for (let at = start; at < start + count * step; at += step) {
          const alpha = hasAlpha ? (data[at + 3] as number) / 255 : 1;
          sumRed += (data[at + red] as number) * alpha;
          sumGreen += (data[at + 1] as number) * alpha;
          sumBlue += (data[at + blue] as number) * alpha;
          seen += alpha;
        }
      }
      const i = 4 * column;
      out[i] = seen > 0 ? sumRed / seen : 0;
      out[i + 1] = seen > 0 ? sumGreen / seen : 0;
      out[i + 2] = seen > 0 ? sumBlue / seen : 0;
      out[i + 3] = (255 * seen) / (count * (to - from));
    }
  }
}

/** `OffscreenCanvas`: a canvas that hands on its picture and can draw a `RawPicture`. */
function offscreenCanvas(width: number, height: number): Canvas {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  const draw = context.drawImage as (...given: unknown[]) => void;
  const drawImage = (picture: unknown, ...places: number[]): void => {
    // pdf.js draws it once: all of it, into all of a canvas of the smaller size.
    if (picture instanceof RawPicture) picture.drawOn(context, width, height);
    else draw.call(context, picture, ...places);
  };
  return Object.assign(canvas, {
    transferToImageBitmap: () => bitmap(canvas),
    getContext: () => Object.assign(context, { drawImage }),
  });
}

interface DecoderInput {
  data: Uint8Array;
  type: string;
  /** Of a picture over `MAX_KEPT_PIXELS`. */
  desiredWidth?: number;
  desiredHeight?: number;
}

/** Whether pictures are decoded for drawing now. */
let isBrowser = false;

/** `ImageDecoder`. When it throws, pdf.js decodes the picture itself. */
class PictureDecoder {
  static isTypeSupported(type: string): Promise<boolean> {
    return Promise.resolve(type === 'image/jpeg' || type === 'image/bmp');
  }
  readonly #input: DecoderInput;
  constructor(input: DecoderInput) {
    this.#input = input;
  }
  close(): void {}

  async decode(): Promise<{ image: Bitmap | RawPicture }> {
    if (!isBrowser) throw new Error('not for this document');
    const { data, type } = this.#input;
    if (type === 'image/bmp') return { image: new RawPicture(data) };
    const image = pictureOf(data);
    const isWhole = image && (await decoded(image)) && hasLastRow(image);
    if (!isWhole) throw new Error('not whole');
    return { image: this.#shrunk(image) };
  }

  #shrunk(image: Image): Bitmap {
    const { desiredWidth: width = image.width, desiredHeight: height = image.height } = this.#input;
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    // The canvas draws only when its pixels are asked for; then the picture can go.
    context.getImageData(0, 0, 1, 1);
    forget(image);
    return bitmap(canvas);
  }
}

/** Gives pdf.js what it asks for, before it is loaded for the first time: it looks once. So it has the
 * decoder for every later document of the process too, also for one that is opened to be read, whose
 * pictures have to come as pixels: `false` before such a one makes the decoder refuse. */
export function likeABrowser(on = true): void {
  isBrowser = on;
  if (!on) return;
  Object.assign(globalThis, {
    OffscreenCanvas: offscreenCanvas,
    ImageDecoder: PictureDecoder,
    ImageData,
  });
}

// ---------- the channel ----------

type Listener = (event: { data: unknown }) => void;
interface Message {
  /** The arguments of an action, or with `chunk` a part of a page's operators. */
  data?: unknown;
  chunk?: { argsArray?: unknown[] };
}

/** The things in a message that can hold a bitmap: a picture itself, or small ones joined to one
 * among the operators. */
function holders({ data, chunk }: Message): { bitmap?: unknown }[] {
  const all = Array.isArray(data) ? data : (chunk?.argsArray ?? []).flat();
  return all.filter((one) => typeof one === 'object' && one !== null && 'bitmap' in one);
}

/** One end of the channel. What it sends is copied, as between two threads; a bitmap goes as it is. */
class End {
  other: End | null = null;
  readonly #listeners = new Set<Listener>();

  /** `transfer` is null for a picture that pdf.js could not decode. */
  postMessage(message: Message, transfer?: Transferable[] | null): void {
    const from = holders(message);
    const carried = from.map((holder) => holder.bitmap);
    for (const holder of from) holder.bitmap = null;
    const data: Message = structuredClone(message, {
      transfer: transfer?.filter((one) => !bitmaps.has(one)) ?? [],
    });
    holders(data).forEach((holder, i) => {
      holder.bitmap = carried[i];
    });
    from.forEach((holder, i) => {
      holder.bitmap = carried[i];
    });
    const to = this.other;
    queueMicrotask(() => {
      for (const listener of [...(to ? to.#listeners : [])]) listener({ data });
    });
  }
  addEventListener(_name: 'message', listener: Listener, options?: { signal?: AbortSignal }): void {
    this.#listeners.add(listener);
    options?.signal?.addEventListener('abort', () => this.#listeners.delete(listener));
  }
  removeEventListener(_name: 'message', listener: Listener): void {
    this.#listeners.delete(listener);
  }
}

/** The two ends of a new channel. */
export function channel(): [End, End] {
  const [one, two] = [new End(), new End()];
  one.other = two;
  two.other = one;
  return [one, two];
}
