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
    // To which pixel of the smaller picture each one of a row goes, and how many go there.
    const columns = Uint32Array.from({ length: across }, (_, x) =>
      Math.floor((x * width) / across),
    );
    const counts = new Uint32Array(width);
    for (const column of columns) counts[column] = (counts[column] as number) + 1;

    const strip = new ImageData(width, STRIP);
    const sums = new Float64Array(4 * width);
    for (let y = 0; y < height; y++) {
      const from = Math.floor((y * down) / height);
      const to = Math.floor(((y + 1) * down) / height);
      sums.fill(0);
      for (let row = from; row < to; row++) this.#addRow(row, columns, sums);
      const at = 4 * width * (y % STRIP);
      for (let i = 0; i < sums.length; i += 4) {
        // Colours count as much as they are seen.
        const seen = sums[i + 3] as number;
        for (let part = 0; part < 3; part++) {
          strip.data[at + i + part] = seen > 0 ? (sums[i + part] as number) / seen : 0;
        }
        strip.data[at + i + 3] = (255 * seen) / ((counts[i >> 2] as number) * (to - from));
      }
      if (y % STRIP === STRIP - 1 || y === height - 1) {
        context.putImageData(strip, 0, y - (y % STRIP));
      }
    }
  }

  /** Adds each pixel of a row, red, green, blue and opacity (0 to 1), where `columns` says. */
  #addRow(row: number, columns: Uint32Array, sums: Float64Array): void {
    const data = this.#data;
    const first = this.#head.getUint32(10, true);
    const bits = this.#head.getUint16(28, true);
    const start = first + row * ((columns.length * bits + 31) >> 5) * 4;
    // Of one bit: the colours of 0 and 1, both grey, stand before the pixels.
    const zero = data[first - 8] as number;
    const one = data[first - 4] as number;
    // Of 32 bits red comes first, of 24 blue.
    const [red, blue] = bits === 32 ? [0, 2] : [2, 0];
    const step = bits >> 3;
    for (let x = 0; x < columns.length; x++) {
      const to = 4 * (columns[x] as number);
      if (bits === 1) {
        const isOne = ((data[start + (x >> 3)] as number) >> (7 - (x & 7))) & 1;
        const grey = isOne ? one : zero;
        sums[to] = (sums[to] as number) + grey;
        sums[to + 1] = (sums[to + 1] as number) + grey;
        sums[to + 2] = (sums[to + 2] as number) + grey;
        sums[to + 3] = (sums[to + 3] as number) + 1;
        continue;
      }
      const at = start + x * step;
      const alpha = bits === 32 ? (data[at + 3] as number) / 255 : 1;
      sums[to] = (sums[to] as number) + (data[at + red] as number) * alpha;
      sums[to + 1] = (sums[to + 1] as number) + (data[at + 1] as number) * alpha;
      sums[to + 2] = (sums[to + 2] as number) + (data[at + blue] as number) * alpha;
      sums[to + 3] = (sums[to + 3] as number) + alpha;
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

/** Gives pdf.js what it asks for, before it is loaded for the first time: it looks once. */
export function likeABrowser(): void {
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
