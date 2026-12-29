// The 500 hostile pictures of hostile.test.ts, made in memory and the same for the same seed. What a
// file promises and what is in it are written by hand here, bit by bit, because no encoder makes them.
import { constants, crc32, deflateRawSync } from 'node:zlib';
import { zipSync } from 'fflate';
import {
  BASELINE,
  exif,
  jpegOf,
  jpegSegment,
  PNG_START,
  pngChunk,
  pngHead,
  pngOf,
  pngOfRaster,
  raster,
  reframed,
  riff,
  vp8x,
  webpChunk,
  webpOf,
  withSegments,
} from './files.ts';

export type Family =
  | 'cut'
  | 'flipped'
  | 'lying'
  | 'huge'
  | 'slow'
  | 'disguised'
  | 'metadata'
  | 'edges';

export interface HostileFile {
  name: string;
  family: Family;
  bytes: Uint8Array;
  /** `error` where any picture would be wrong, `any` where a decoder may read what is left. */
  expect: 'error' | 'any';
}
type Draft = Omit<HostileFile, 'family'>;

/** Stands in every text, attachment and piece of metadata: it must be in no file that comes out. */
export const PLANTED = 'PLANTED-7c1e';

const latin = (text: string): Buffer => Buffer.from(text, 'latin1');
const any = (name: string, bytes: Uint8Array): Draft => ({ name, bytes, expect: 'any' });
const error = (name: string, bytes: Uint8Array): Draft => ({ name, bytes, expect: 'error' });

type Random = (below: number) => number;
/** Whole numbers from 0 to below the one that is asked, the same row for the same seed. */
function randomOf(seed: number): Random {
  let state = seed | 0;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}
function noise(size: number, random: Random): Buffer {
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) out[i] = random(256);
  return out;
}

// ---------- the ordinary pictures that are spoiled ----------

const WIDTH = 64;
const HEIGHT = 48;
const wave = (n: number): number => Math.round(128 + 110 * Math.sin(n));
const photo = raster(WIDTH, HEIGHT, (x, y) => [wave(x / 9), wave(y / 7), wave((x * y) / 90), 255]);
const glass = raster(WIDTH, HEIGHT, (x, y) => [wave(y / 9), wave(x / 7), 90, wave((x + y) / 12)]);

const PALETTE = pngChunk('PLTE', Buffer.from(Array.from({ length: 48 }, (_, i) => (i * 53) & 255)));
const CLEAR = pngChunk('tRNS', Buffer.from([0, 128, 255]));
const byRow = (line: Buffer, y: number): void => {
  for (let i = 0; i < line.length; i += 1) line[i] = (i * 7 + y * 13) & 255;
};
const BASE = {
  'baseline JPEG': await jpegOf(photo, { ...BASELINE, quality: 85 }),
  'progressive JPEG': await jpegOf(photo, { quality: 85 }),
  PNG: pngOfRaster(photo),
  'lossy WebP': await webpOf(photo),
  'lossless WebP': await webpOf(photo, { lossless: 1 }),
  'PNG with a palette': pngOf(
    WIDTH,
    HEIGHT,
    { colour: 3, depth: 4, extra: [PALETTE, CLEAR] },
    byRow,
  ),
  'WebP with alpha': await webpOf(glass),
};
type BaseName = keyof typeof BASE;
const NAMES = Object.keys(BASE) as BaseName[];
const FIVE = NAMES.slice(0, 5);
const isPng = (name: string): boolean => name.startsWith('PNG');

const baseline = BASE['baseline JPEG'];
const progressive = BASE['progressive JPEG'];
const png = BASE.PNG;
const lossy = BASE['lossy WebP'];
const lossless = BASE['lossless WebP'];
const glazed = BASE['WebP with alpha'];
/** The chunk `VP8 ` or `VP8L` of a WebP file that has nothing else. */
const chunksOf = (webp: Buffer): Buffer => webp.subarray(12);
const pngFile = (...chunks: Buffer[]): Buffer => Buffer.concat([PNG_START, ...chunks]);
const END = pngChunk('IEND');
const idatOf = (file: Buffer): Buffer => file.subarray(file.indexOf('IDAT') - 4, -12);

/** Where the tables and headers of a file lie, and where its packed pixels: `[from, to]`. */
interface Parts {
  tables: [number, number][];
  data: [number, number][];
}
function partsOf(name: BaseName, file: Buffer): Parts {
  const parts: Parts = { tables: [], data: [] };
  if (name.endsWith('JPEG')) {
    let at = 2;
    while (file[at + 1] !== 0xd9) {
      const marker = file[at + 1];
      const end = at + 2 + file.readUInt16BE(at + 2);
      parts.tables.push([at, end]);
      at = end;
      if (marker !== 0xda) continue;
      while (file[at] !== 0xff || file[at + 1] === 0) at += 1;
      parts.data.push([end, at]);
    }
    return parts;
  }
  const big = isPng(name);
  for (let at = big ? 8 : 12; at < file.length; ) {
    const size = big ? file.readUInt32BE(at) : file.readUInt32LE(at + 4);
    const isData = file.toString('latin1', at, at + 8).match(/IDAT|VP8 |VP8L|ALPH/) !== null;
    // The Huffman codes and probabilities of WebP lie in front of the pixels in the same chunk.
    const start = at + 8 + (isData ? (big ? 2 : Math.min(40, size >> 2)) : size);
    parts.tables.push([at, start]);
    if (isData) parts.data.push([start, at + 8 + size]);
    at += big ? 12 + size : 8 + size + (size & 1);
  }
  return parts;
}

// ---------- cut and flipped ----------

/** How much a file must have before anything of its picture is there. */
function startOfPixels(name: BaseName): number {
  const file = BASE[name];
  if (name === 'baseline JPEG' || name === 'progressive JPEG') {
    return (partsOf(name, file).data[0]?.[0] as number) + 1;
  }
  return isPng(name) ? file.length : 31;
}
const cut = (): Draft[] =>
  FIVE.flatMap((name) => {
    const file = BASE[name];
    const pixels = isPng(name) ? file.indexOf('IDAT') + 4 : startOfPixels(name) - 1;
    const places = [
      ...[5, 14, 21, pixels - 3, pixels, pixels + 1],
      ...[0.3, 0.5, 0.7, 0.9].map((part) => Math.round(pixels + (file.length - pixels) * part)),
      ...[file.length - 5, file.length - 1],
    ];
    return places.map((at) => ({
      name: `${name}, cut at ${at} of ${file.length}`,
      bytes: file.subarray(0, at),
      expect: at < startOfPixels(name) ? ('error' as const) : ('any' as const),
    }));
  });

/** The PNG with the sum of every chunk right again, so that its decoder gets to see the damage. */
function summed(file: Buffer): Buffer {
  const out = Buffer.from(file);
  for (let at = 8; at + 12 <= out.length; ) {
    const end = at + 8 + out.readUInt32BE(at);
    if (end + 4 > out.length) break;
    out.writeUInt32BE(crc32(out.subarray(at + 4, end)), end);
    at = end + 4;
  }
  return out;
}

function flipped(random: Random): Draft[] {
  const places = ['anywhere', 'tables', 'data'] as const;
  return places.flatMap((place) =>
    Array.from({ length: 60 }, (_, i) => {
      const name = NAMES[i % NAMES.length] as BaseName;
      const file = BASE[name];
      const parts = partsOf(name, file);
      const ranges: [number, number][] = place === 'anywhere' ? [[0, file.length]] : parts[place];
      const open = ranges.flatMap(([from, to]) =>
        Array.from({ length: to - from }, (_, n) => from + n),
      );
      // One byte, a few or many: each as often.
      const count = i % 3 === 0 ? 1 : i % 3 === 1 ? 2 + random(7) : 9 + random(56);
      const changed = Buffer.from(file);
      const at = new Set<number>();
      while (at.size < Math.min(count, open.length)) at.add(open[random(open.length)] as number);
      for (const n of at) changed.writeUInt8((file[n] as number) ^ (1 + random(255)), n);
      const bytes = isPng(name) && place !== 'anywhere' ? summed(changed) : changed;
      // Every chunk of these PNG files has its sum; the last one alone may be wrong, and the name
      // of the transparency makes it a chunk that is dropped.
      const clear = file.indexOf('tRNS');
      const loose = (n: number) =>
        n >= file.length - 4 || (clear > 0 && n >= clear && n < clear + 4);
      const sure = isPng(name) && place === 'anywhere' && ![...at].every(loose);
      return {
        name: `${name}, ${at.size} bytes changed, ${place}, ${i}`,
        bytes,
        expect: sure ? ('error' as const) : ('any' as const),
      };
    }),
  );
}

// ---------- JPEG by hand ----------

/** Codes of `0` for "nothing here" and `10` for "nothing in the next 16,384 blocks and more". */
const ZERO_DC = jpegSegment(0xc4, Buffer.from([0x00, 1, ...Array(15).fill(0), 0]));
const ZERO_AC = jpegSegment(0xc4, Buffer.from([0x10, 1, 1, ...Array(14).fill(0), 0, 0xe0]));
const QUANT = jpegSegment(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)]));
const TABLES = Buffer.concat([QUANT, ZERO_DC, ZERO_AC]);
const START = Buffer.from([0xff, 0xd8]);
const STOP = Buffer.from([0xff, 0xd9]);

type Sampling = readonly (readonly [number, number])[];
const GREY: Sampling = [[1, 1]];
const HALVED: Sampling = [
  [2, 2],
  [1, 1],
  [1, 1],
];
const FULL: Sampling = [
  [1, 1],
  [1, 1],
  [1, 1],
];

function jpegFrame(marker: number, width: number, height: number, sampling: Sampling): Buffer {
  const parts = sampling.flatMap(([across, down], i) => [i + 1, across * 16 + down, 0]);
  return jpegSegment(
    marker,
    Buffer.from([
      ...[8, height >> 8, height & 255, width >> 8, width & 255, sampling.length],
      ...parts,
    ]),
  );
}
/** A scan of the parts `ids` from coefficient `from` to `to`; `step` is the pair of bits Ah and Al. */
function jpegScan(ids: number[], from: number, to: number, step: number, data: Buffer): Buffer {
  const head = [ids.length, ...ids.flatMap((id) => [id, 0]), from, to, step];
  return Buffer.concat([jpegSegment(0xda, Buffer.from(head)), data]);
}
const blocksOf = (width: number, height: number, [across, down] = [1, 1] as readonly number[]) =>
  Math.ceil(width / 8 / (across as number)) * Math.ceil(height / 8 / (down as number));

/** One colour, in one pass. */
function flatJpeg(width: number, height: number, sampling: Sampling): Buffer {
  const units = blocksOf(width, height, sampling[0]);
  const inUnit = sampling.reduce((sum, [across, down]) => sum + across * down, 0);
  const ids = sampling.map((_, i) => i + 1);
  const data = Buffer.alloc(Math.ceil((units * inUnit) / 4)); // Two bits a block.
  const frame = jpegFrame(0xc0, width, height, sampling);
  return Buffer.concat([START, TABLES, frame, jpegScan(ids, 0, 63, 0, data), STOP]);
}
/** One colour in many passes: a pass over all blocks takes some 60 bytes and looks at them all. */
function passesJpeg(width: number, height: number, sampling: Sampling, passes: number): Buffer {
  const blocks = blocksOf(width, height);
  const units = blocksOf(width, height, sampling[0]);
  const inUnit = sampling.reduce((sum, [across, down]) => sum + across * down, 0);
  const first = jpegScan(
    sampling.map((_, i) => i + 1),
    0,
    0,
    0,
    Buffer.alloc(Math.ceil((units * inUnit) / 8)),
  );
  const run = Buffer.alloc(2 * Math.ceil(blocks / 32_766)).fill(Buffer.from([0xbf, 0xfe]));
  const early = sampling.map((_, i) => jpegScan([i + 1], 1, 63, 0x01, run));
  const refine = Array.from({ length: passes }, (_, i) =>
    jpegScan([(i % sampling.length) + 1], 1, 63, 0x10, run),
  );
  const frame = jpegFrame(0xc2, width, height, sampling);
  return Buffer.concat([START, TABLES, frame, first, ...early, ...refine, STOP]);
}

// ---------- WebP by hand ----------

/** A lossy picture whose every bit is 0, or whose colours are noise: both are valid. */
function plainVp8(width: number, height: number, data?: Buffer): Buffer {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const modes = Math.min(524_287, 100 + blocks);
  const head = Buffer.alloc(10);
  head.writeUIntLE((modes << 5) | 0x10, 0, 3);
  head.set([0x9d, 0x01, 0x2a], 3);
  head.writeUInt16LE(width & 0x3fff, 6);
  head.writeUInt16LE(height & 0x3fff, 8);
  return webpChunk(
    'VP8 ',
    Buffer.concat([head, Buffer.alloc(modes), data ?? Buffer.alloc(100 + 2 * blocks)]),
  );
}

/** Writes numbers bit by bit, the lowest bit first. */
class Bits {
  private readonly out: number[] = [];
  private used = 0;
  put(value: number, count: number): this {
    for (let i = 0; i < count; i += 1, this.used += 1) {
      if ((this.used & 7) === 0) this.out.push(0);
      this.out[this.out.length - 1] =
        (this.out.at(-1) as number) | (((value >>> i) & 1) << (this.used & 7));
    }
    return this;
  }
  /** A Huffman code of one symbol, which takes no bits, or of two, which take one. */
  code(...symbols: [number] | [number, number]): this {
    this.put(1, 1)
      .put(symbols.length - 1, 1)
      .put(1, 1);
    for (const symbol of symbols) this.put(symbol, 8);
    return this;
  }
  done(): Buffer {
    return Buffer.from(this.out);
  }
}
interface Lossless {
  /** Predict every pixel by this mode, move its colours, and add green. */
  mode?: number;
  /** Keep this many bits of colours seen. */
  cache?: number;
  /** One pixel in full, every other one as a copy of a single pixel. */
  copies?: boolean;
  /** Two values each for green and red, taken from these bytes. */
  data?: Buffer;
}
/** A lossless picture of a few bytes: every code has one symbol, so a pixel takes no bits. */
function plainVp8l(
  width: number,
  height: number,
  { mode, cache, copies, data }: Lossless = {},
): Buffer {
  const bits = new Bits()
    .put(0x2f, 8)
    .put(width - 1, 14)
    .put(height - 1, 14)
    .put(0, 4);
  const small = (green: number) => bits.put(0, 1).code(green).code(3).code(5).code(255).code(0);
  if (mode !== undefined) {
    bits.put(1, 1).put(0, 2).put(0, 3); // The smallest squares, 4 by 4 pixels.
    small(mode);
    bits.put(1, 1).put(1, 2).put(0, 3);
    small(33);
    bits.put(1, 1).put(2, 2);
  }
  bits.put(0, 1);
  if (cache) bits.put(1, 1).put(cache, 4);
  else bits.put(0, 1);
  bits.put(0, 1); // One group of codes for the whole picture.
  if (copies) {
    // Green has the symbols 0, a pixel, and 256, a copy of one pixel, by the long way to write it.
    bits.put(0, 1).put(0, 4).put(0, 3).put(1, 3).put(0, 3).put(1, 3).put(0, 1);
    bits.put(0, 1).put(1, 1).put(127, 7).put(1, 1).put(106, 7).put(0, 1).put(1, 1).put(12, 7);
    bits.code(60).code(70).code(255).code(1);
    const row = Buffer.alloc(Math.ceil((width * height) / 8) + 8, 0xff);
    bits.put(0, 1);
    return webpChunk('VP8L', Buffer.concat([bits.put(0x7f, 7).done(), row]));
  }
  if (data) bits.code(40, 200).code(10, 90).code(70).code(255).code(0);
  else bits.code(120).code(60).code(70).code(255).code(0);
  return webpChunk('VP8L', Buffer.concat([bits.done(), data ?? Buffer.alloc(8)]));
}

// ---------- PNG by hand ----------

/** The packed form of `size` zeros: a thousandth of them. */
function packedZeros(size: number, level = 9): Buffer {
  const block = 1_048_576;
  const part = deflateRawSync(Buffer.alloc(block), { level, finishFlush: constants.Z_FULL_FLUSH });
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE((((size % 65_521) << 16) | 1) >>> 0);
  return Buffer.concat([
    Buffer.from([0x78, 0x01]),
    ...Array<Buffer>(Math.floor(size / block)).fill(part),
    deflateRawSync(Buffer.alloc(size % block)),
    sum,
  ]);
}
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** One colour, black or clear, all of its rows there. */
function flatPng(width: number, height: number, colour: number, depth = 8, interlaced = false) {
  const rowOf = (w: number) => (w ? 1 + Math.ceil((w * (CHANNELS[colour] ?? 1) * depth) / 8) : 0);
  let size = rowOf(width) * height;
  const head = Buffer.from(pngHead(width, height, colour, depth));
  if (interlaced) {
    head[20] = 1;
    const seven = [
      [0, 0, 8, 8],
      [4, 0, 8, 8],
      [0, 4, 4, 8],
      [2, 0, 4, 4],
      [0, 2, 2, 4],
      [1, 0, 2, 2],
      [0, 1, 1, 2],
    ] as const;
    size = 0;
    for (const [x, y, across, down] of seven) {
      size += rowOf(Math.ceil((width - x) / across)) * Math.ceil((height - y) / down);
    }
  }
  const extra = colour === 3 ? [PALETTE] : [];
  return summed(pngFile(head, ...extra, pngChunk('IDAT', packedZeros(size)), END));
}

// ---------- lying ----------

function lying(): Draft[] {
  const jpegs = [
    ['baseline JPEG', baseline],
    ['progressive JPEG', progressive],
  ] as const;
  const frameOf = (file: Buffer): [number, number] => {
    const [at] = partsOf('baseline JPEG', file).tables.find(
      ([from]) => file[from + 1] === 0xc0 || file[from + 1] === 0xc2,
    ) as [number, number];
    return [at, at + 2 + file.readUInt16BE(at + 2)];
  };
  const inFront = (file: Buffer, at: number, more: Buffer) =>
    Buffer.concat([file.subarray(0, at), more, file.subarray(at)]);
  const list: Draft[] = jpegs.flatMap(([name, file]) => {
    const [from, to] = frameOf(file);
    const frame = file.subarray(from, to);
    const scan = file.indexOf('\xff\xda', to, 'latin1');
    const written = (at: number, value: number) => {
      const out = Buffer.from(file);
      out[at] = value;
      return out;
    };
    return [
      any(`${name}, sides larger than the data`, reframed(file, 900, 700)),
      any(`${name}, sides smaller than the data`, reframed(file, 9, 7)),
      error(`${name}, no width`, reframed(file, 0, HEIGHT)),
      error(`${name}, no height`, reframed(file, WIDTH, 0)),
      error(`${name}, 65,535 by 65,535`, reframed(file, 65_535, 65_535)),
      error(`${name}, two frames of other sides`, inFront(file, to, reframed(frame, 5000, 5000))),
      error(`${name}, two equal frames`, inFront(file, to, frame)),
      any(`${name}, a frame behind the first scan`, inFront(file, file.length - 2, frame)),
      any(`${name}, a table of codes longer than the file`, written(scan + 2, 0xff)),
      any(`${name}, sampled 4 by 4 where it is not`, written(from + 11, 0x44)),
      error(`${name}, four colours`, reframed(file, WIDTH, HEIGHT, 4)),
    ];
  });

  const data = idatOf(png);
  const pngWith = (width: number, height: number) => pngFile(pngHead(width, height), data, END);
  const head = pngHead(WIDTH, HEIGHT);
  const wrongSum = (file: Buffer, chunk: string) => {
    const out = Buffer.from(file);
    const at = out.indexOf(chunk);
    const sum = at + 4 + out.readUInt32BE(at - 4);
    out.writeUInt32BE((out.readUInt32BE(sum) ^ 1) >>> 0, sum);
    return out;
  };
  const wrongLength = (file: Buffer, chunk: string, length: number) => {
    const out = Buffer.from(file);
    out.writeUInt32BE(length, out.indexOf(chunk) - 4);
    return out;
  };
  const headWith = (at: number, value: number) => {
    const out = Buffer.from(head);
    out[8 + at] = value;
    return summed(pngFile(out, data, END));
  };
  const coloured = BASE['PNG with a palette'];
  list.push(
    error('PNG, sides larger than the data', pngWith(900, 700)),
    any('PNG, sides smaller than the data', pngWith(9, 7)),
    error('PNG, no width', pngWith(0, HEIGHT)),
    error('PNG, no height', pngWith(WIDTH, 0)),
    error('PNG, 65,535 by 65,535', pngWith(65_535, 65_535)),
    error('PNG, 2^31 - 1 wide', pngWith(0x7fffffff, 1)),
    error('PNG, 2^31 - 1 by 2^31 - 1', pngWith(0x7fffffff, 0x7fffffff)),
    error('PNG, two headers of other sides', pngFile(head, pngHead(5000, 5000), data, END)),
    error('PNG, two equal headers', pngFile(head, head, data, END)),
    error('PNG, a header behind the data', pngFile(head, data, pngHead(1, 1), END)),
    error('PNG, a wrong sum of the header', wrongSum(png, 'IHDR')),
    error('PNG, a wrong sum of the data', wrongSum(png, 'IDAT')),
    error('PNG, a wrong sum of the palette', wrongSum(coloured, 'PLTE')),
    error('PNG, data longer than the file', wrongLength(png, 'IDAT', 0x7fffffff)),
    error('PNG, data of 2^32 - 1 bytes', wrongLength(png, 'IDAT', 0xffffffff)),
    error('PNG, a palette longer than the file', wrongLength(coloured, 'PLTE', 100_000)),
    error('PNG, 3 bits a colour', headWith(8, 3)),
    error('PNG, colour type 5', headWith(9, 5)),
    error('PNG, colours of a palette that is not there', headWith(9, 3)),
  );

  const picture = chunksOf(lossy);
  const small = chunksOf(lossless);
  const vp8With = (width: number, height: number) => {
    const out = Buffer.from(picture);
    out.writeUInt16LE(width, 14);
    out.writeUInt16LE(height, 16);
    return riff(out);
  };
  const vp8lWith = (width: number, height: number) => {
    const out = Buffer.from(small);
    out.writeUInt32LE(((width - 1) | ((height - 1) << 14)) >>> 0, 9);
    return riff(out);
  };
  const lengthOf = (file: Buffer, at: number, length: number) => {
    const out = Buffer.from(file);
    out.writeUInt32LE(length, at);
    return out;
  };
  list.push(
    any('lossy WebP, sides larger than the data', vp8With(900, 700)),
    any('lossy WebP, sides smaller than the data', vp8With(9, 7)),
    error('lossy WebP, no width', vp8With(0, HEIGHT)),
    error('lossy WebP, no height', vp8With(WIDTH, 0)),
    error('lossy WebP, 16,383 by 16,383', vp8With(16_383, 16_383)),
    any('lossless WebP, sides larger than the data', vp8lWith(900, 700)),
    any('lossless WebP, sides smaller than the data', vp8lWith(9, 7)),
    error('lossless WebP, 16,384 by 16,384', vp8lWith(16_384, 16_384)),
    error('WebP, a canvas larger than its picture', riff(vp8x(900, 700, 0), picture)),
    error('WebP, a canvas smaller than its picture', riff(vp8x(9, 7, 0), picture)),
    error('WebP, a canvas of 2^24 by 2^24', riff(vp8x(16_777_216, 16_777_216, 0), picture)),
    error('WebP, a canvas of 65,535 by 65,535', riff(vp8x(65_535, 65_535, 0), small)),
    any('WebP, two pictures, the second larger', riff(picture, plainVp8(3000, 3000))),
    any('WebP, a chunk longer than the file', lengthOf(lossy, 16, 0x7ffffff0)),
    any('WebP, a file of 2^32 - 1 bytes by its first line', lengthOf(lossy, 4, 0xffffffff)),
    any('WebP, transparency longer than the file', lengthOf(glazed, 34, 0xfffffff0)),
    any('WebP, transparency promised and not there', riff(vp8x(WIDTH, HEIGHT, 16), picture)),
    error('WebP, a canvas and no picture', riff(vp8x(WIDTH, HEIGHT, 0))),
    any('lossless WebP, 9 pixels of 40 million', riff(plainVp8l(7000, 5000).subarray(0, 20))),
  );
  return list;
}

// ---------- huge ----------

const FEW: readonly [number, number] = [7980, 5000]; // 39.9 million pixels,
const MANY: readonly [number, number] = [8020, 5000]; // 40.1 million.

function huge(): Draft[] {
  const kinds: [string, (width: number, height: number) => Buffer][] = [
    ['grey JPEG', (w, h) => flatJpeg(w, h, GREY)],
    ['JPEG with halved colours', (w, h) => flatJpeg(w, h, HALVED)],
    ['JPEG with full colours', (w, h) => flatJpeg(w, h, FULL)],
    ['JPEG of 1 kB', (w, h) => reframed(baseline, w, h)],
    ['progressive JPEG', (w, h) => passesJpeg(w, h, HALVED, 2)],
    ['grey PNG', (w, h) => flatPng(w, h, 0)],
    ['PNG', (w, h) => flatPng(w, h, 2)],
    ['PNG with a palette of two', (w, h) => flatPng(w, h, 3, 1)],
    ['PNG with 16 bits', (w, h) => flatPng(w, h, 2, 16)],
    ['clear PNG with 16 bits', (w, h) => flatPng(w, h, 6, 16)],
    ['interlaced PNG', (w, h) => flatPng(w, h, 6, 8, true)],
    ['lossy WebP', (w, h) => riff(plainVp8(w, h))],
    ['lossless WebP', (w, h) => riff(plainVp8l(w, h))],
    ['lossless WebP on a canvas', (w, h) => riff(vp8x(w, h, 0), plainVp8l(w, h))],
  ];
  return [
    ...kinds.flatMap(([name, make]) => [
      any(`${name}, 39.9 million pixels`, make(...FEW)),
      error(`${name}, 40.1 million pixels`, make(...MANY)),
    ]),
    any('JPEG, 16,383 wide', flatJpeg(16_383, 2435, HALVED)),
    any('PNG, 16,383 wide', flatPng(16_383, 2435, 2)),
    any('WebP, 16,383 wide', riff(plainVp8(16_383, 2435))),
    error('JPEG, 16,384 wide', flatJpeg(16_384, 2435, HALVED)),
    error('PNG, 16,384 wide', flatPng(16_384, 2435, 2)),
    error('lossless WebP, 16,384 wide', riff(plainVp8l(16_384, 2435))),
    any('JPEG, 16,383 high', flatJpeg(2435, 16_383, HALVED)),
    any('PNG, 16,383 high and 1 wide', flatPng(1, 16_383, 6)),
    error('PNG, 16,384 high and 1 wide', flatPng(1, 16_384, 6)),
    any('progressive JPEG with full colours, 40 million pixels', passesJpeg(8000, 5000, FULL, 2)),
    any('the same as large as it may be', passesJpeg(6400, 4960, FULL, 2)),
    any('interlaced PNG with 16 bits, 16,383 high', flatPng(2441, 16_383, 6, 16, true)),
  ];
}

// ---------- slow ----------

function slow(random: Random): Draft[] {
  const data = idatOf(png);
  const head = pngHead(WIDTH, HEIGHT);
  const empty = (count: number) => Buffer.concat(Array<Buffer>(count).fill(pngChunk('IDAT')));
  const half = 8 + Math.floor((data.length - 12) / 2);
  const parts = [data.subarray(8, half), data.subarray(half, -4)].map((d) => pngChunk('IDAT', d));
  const bomb = packedZeros(104_857_600);
  const text = (name: string, start: string) => pngChunk(name, Buffer.concat([latin(start), bomb]));
  const words = text('zTXt', 'Comment\0\0');
  const international = text('iTXt', 'Comment\0\x01\0\0\0');
  const profile = text('iCCP', 'profile\0\0');
  const full = 10_485_760;
  const filled = (size: number, part: Buffer) =>
    Buffer.concat(Array<Buffer>(Math.floor(size / part.length)).fill(part));
  const block = noise(65_536, random);
  /** Noise without a marker for a JPEG. */
  const calm = Buffer.from(block.map((byte) => (byte === 0xff ? 0 : byte)));
  const large = flatJpeg(7980, 5000, GREY);
  const restart = jpegSegment(0xdd, Buffer.from([0, 1]));
  return [
    any('progressive JPEG, 64 by 48, 900 passes', passesJpeg(64, 48, GREY, 900)),
    any('progressive JPEG, 64 by 48, 50,000 passes', passesJpeg(64, 48, GREY, 50_000)),
    any('progressive JPEG, 1000 by 1000, 500 passes', passesJpeg(1000, 1000, GREY, 500)),
    any('progressive JPEG in colour, 1200 by 1000, 300 passes', passesJpeg(1200, 1000, FULL, 300)),
    any('progressive JPEG, 2500 by 2000, 200 passes', passesJpeg(2500, 2000, GREY, 200)),
    any('progressive JPEG, 7980 by 5000, 800 passes', passesJpeg(7980, 5000, GREY, 800)),
    any('progressive JPEG, 16,383 by 400, 300 passes', passesJpeg(16_383, 400, HALVED, 300)),
    any(
      'JPEG, 50,000 empty EXIF segments',
      withSegments(baseline, filled(200_000, latin('\xff\xe1\0\x02'))),
    ),
    any('JPEG, 10 MB of 0xff', withSegments(baseline, Buffer.alloc(full - 5000, 0xff))),
    any(
      'JPEG, noise in 40 million pixels',
      Buffer.concat([large.subarray(0, 300), filled(9_000_000, calm), STOP]),
    ),
    any('JPEG, a restart at every block', withSegments(large, restart)),
    any('PNG, 100,000 empty chunks in front', pngFile(head, empty(100_000), data, END)),
    any(
      'PNG, 100,000 empty chunks in between',
      pngFile(head, parts[0] as Buffer, empty(100_000), parts[1] as Buffer, END),
    ),
    any('PNG, 100,000 empty chunks behind', pngFile(head, data, empty(100_000), END)),
    any('PNG, 870,000 empty chunks', pngFile(head, empty(870_000), data, END)),
    any('PNG, text that unpacks to 100 MB', pngFile(head, words, data, END)),
    any('PNG, international text that unpacks to 100 MB', pngFile(head, international, data, END)),
    any('PNG, a colour profile that unpacks to 100 MB', pngFile(head, profile, data, END)),
    any(
      'PNG, twenty texts and a profile of 100 MB each',
      pngFile(head, profile, ...Array<Buffer>(20).fill(words), data, END),
    ),
    any('PNG, 100 MB behind 64 by 48 pixels', pngFile(head, pngChunk('IDAT', bomb), END)),
    any(
      'PNG, 1 GB behind 64 by 48 pixels',
      pngFile(head, pngChunk('IDAT', packedZeros(1024 ** 3)), END),
    ),
    any(
      'lossless WebP, every pixel predicted and moved',
      riff(plainVp8l(4000, 3000, { mode: 11 })),
    ),
    any(
      'lossless WebP, the same with colours kept',
      riff(plainVp8l(6900, 5000, { mode: 13, cache: 11 })),
    ),
    any(
      'lossless WebP, every pixel a copy',
      riff(plainVp8l(4000, 3000, { copies: true, mode: 13 })),
    ),
    any('lossless WebP, noise', riff(plainVp8l(5800, 5000, { data: filled(7_300_000, block) }))),
    any(
      'lossless WebP, noise that is predicted, colours kept',
      riff(plainVp8l(3000, 3000, { data: filled(2_300_000, block), mode: 11, cache: 11 })),
    ),
    any(
      'lossless WebP, noise at the end of 16,383 pixels',
      riff(plainVp8l(600, 16_383, { data: filled(2_500_000, block), mode: 13, cache: 1 })),
    ),
    any('lossy WebP, noise', riff(plainVp8(7980, 5000, filled(9_900_000, block)))),
    any('lossy WebP, noise, 1500 by 1500', riff(plainVp8(1500, 1500, filled(9_900_000, block)))),
    any(
      'WebP, 1.3 million empty chunks',
      riff(
        vp8x(WIDTH, HEIGHT, 0),
        filled(10_400_000, webpChunk('JUNK', Buffer.alloc(0))),
        chunksOf(lossy),
      ),
    ),
  ];
}

// ---------- disguised ----------

const PAGE = `<!doctype html><html><body><p>${PLANTED}</p><script>alert(document.domain)</script></body></html>`;
const ZIP = Buffer.from(
  zipSync(
    { 'run.html': [latin(PAGE), { level: 0 }] },
    { mtime: new Date(2020, 0, 1), comment: PLANTED },
  ),
);
const le32 = (...numbers: number[]): Buffer =>
  Buffer.concat(
    numbers.map((n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24])),
  );

const FOREIGN: Record<string, Buffer> = {
  SVG: latin(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48" onload="alert(1)"><script>alert(1)</script><text>${PLANTED}</text></svg>`,
  ),
  HTML: latin(PAGE),
  script: latin(`#!/bin/sh\necho ${PLANTED}; curl http://127.0.0.1/ | sh\n`),
  PDF: latin(
    `%PDF-1.7\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(app.alert("${PLANTED}"))>>>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`,
  ),
  ZIP,
  GIF: Buffer.concat([
    latin('GIF89a\x01\0\x01\0\x80\0\0\0\0\0\xff\xff\xff!\xfe\x0c'),
    latin(`${PLANTED}\0,\0\0\0\0\x01\0\x01\0\0\x02\x02D\x01\0;`),
  ]),
  AVIF: latin(`\0\0\0\x20ftypavif\0\0\0\0avifmif1miafMA1B\0\0\0\x14meta\0\0\0\0${PLANTED}`),
  BMP: Buffer.concat([
    latin('BM'),
    le32(70, 0, 54, 40, 2, 2, 0x180001, 0, 16, 0, 0, 0, 0),
    latin(PLANTED + PLANTED),
  ]),
  TIFF: Buffer.concat([
    latin('II*\0'),
    le32(8),
    latin(`\x01\0\x0e\x01\x02\0\x0c\0\0\0\x1a\0\0\0\0\0\0\0${PLANTED}`),
  ]),
  ICO: Buffer.concat([
    latin('\0\0\x01\0\x01\0\x40\x30\0\0\x01\0\x20\0'),
    le32(png.length, 22),
    png,
  ]),
  text: latin(`${PLANTED}: only words, in more than one line.\n`.repeat(20)),
};

function disguised(): Draft[] {
  const starts: [string, Buffer][] = [
    ['JPEG', baseline.subarray(0, 4)],
    ['PNG', PNG_START],
    ['WebP', lossy.subarray(0, 12)],
  ];
  // As much of a true file as says its kind and its sides.
  const headers: [string, Buffer, 'error' | 'any'][] = [
    ['JPEG', baseline.subarray(0, partsOf('baseline JPEG', baseline).data[0]?.[0]), 'any'],
    ['PNG', png.subarray(0, 33), 'error'],
    ['WebP', lossy.subarray(0, 30), 'any'],
  ];
  const kinds = Object.entries(FOREIGN);
  const list: Draft[] = [
    ...kinds.map(([name, bytes]) => error(`${name} alone`, bytes)),
    ...starts.flatMap(([start, first]) =>
      kinds.map(([name, bytes]) =>
        error(`${name} behind the first bytes of ${start}`, Buffer.concat([first, bytes])),
      ),
    ),
    ...headers.flatMap(([start, first, expect]) =>
      ['SVG', 'HTML', 'PDF', 'ZIP'].map((name) => ({
        name: `${name} behind the whole header of ${start}`,
        bytes: Buffer.concat([first, FOREIGN[name] as Buffer]),
        expect,
      })),
    ),
  ];
  for (const [name, bytes] of [
    ['HTML', latin(PAGE)],
    ['a ZIP', ZIP],
  ] as const) {
    const chunk = webpChunk('XMP ', bytes);
    const canvas = vp8x(WIDTH, HEIGHT, 4);
    list.push(
      any(`JPEG with ${name} behind it`, Buffer.concat([baseline, bytes])),
      any(`PNG with ${name} behind it`, Buffer.concat([png, bytes])),
      any(`lossy WebP with ${name} behind it`, Buffer.concat([lossy, bytes])),
      any(`lossless WebP with ${name} behind it`, Buffer.concat([lossless, bytes])),
      any(`JPEG with ${name} as its comment`, withSegments(progressive, jpegSegment(0xfe, bytes))),
      any(
        `PNG with ${name} as its text`,
        pngFile(
          png.subarray(8, 33),
          pngChunk('tEXt', Buffer.concat([latin('Comment\0'), bytes])),
          idatOf(png),
          END,
        ),
      ),
      any(`lossy WebP with ${name} as its XMP`, riff(canvas, chunksOf(lossy), chunk)),
      any(`lossless WebP with ${name} as its XMP`, riff(canvas, chunksOf(lossless), chunk)),
    );
  }

  const frame = webpChunk(
    'ANMF',
    Buffer.concat([
      Buffer.alloc(6),
      Buffer.from([WIDTH - 1, 0, 0, HEIGHT - 1, 0, 0, 40, 0, 0, 0]),
      chunksOf(lossy),
    ]),
  );
  const anim = webpChunk('ANIM', Buffer.alloc(6));
  const control = (frames: number) => {
    const bytes = Buffer.alloc(8);
    bytes.writeUInt32BE(frames);
    return pngChunk('acTL', bytes);
  };
  const frameControl = (number: number, width: number, height: number) => {
    const bytes = Buffer.alloc(26);
    for (const [i, n] of [number, width, height].entries()) bytes.writeUInt32BE(n, 4 * i);
    bytes[21] = 10;
    return pngChunk('fcTL', bytes);
  };
  const more = pngChunk(
    'fdAT',
    Buffer.concat([Buffer.from([0, 0, 0, 2]), idatOf(png).subarray(8, -4)]),
  );
  const animated = (frames: number, width: number, height: number) =>
    pngFile(
      ...[pngHead(WIDTH, HEIGHT), control(frames), frameControl(0, WIDTH, HEIGHT), idatOf(png)],
      ...[frameControl(1, width, height), more, END],
    );
  list.push(
    error('animated WebP', riff(vp8x(WIDTH, HEIGHT, 2), anim, frame, frame)),
    error('animated WebP that does not say so', riff(vp8x(WIDTH, HEIGHT, 0), anim, frame, frame)),
    error('animated WebP without a canvas', riff(frame, frame)),
    error(
      'WebP that says it is animated and is not',
      riff(vp8x(WIDTH, HEIGHT, 2), chunksOf(lossy)),
    ),
    any(
      'WebP with frames behind its picture',
      riff(vp8x(WIDTH, HEIGHT, 0), chunksOf(lossy), anim, frame),
    ),
    any('animated PNG', animated(2, WIDTH, HEIGHT)),
    any('animated PNG of 2^32 - 1 frames', animated(0xffffffff, WIDTH, HEIGHT)),
    any('animated PNG with a frame of 2^31 - 1 by 2^31 - 1', animated(2, 0x7fffffff, 0x7fffffff)),
  );
  return list;
}

// ---------- metadata ----------

interface Entry {
  tag: number;
  type: number;
  count: number;
  value: number;
}
/** An EXIF block without its first six bytes: one directory, then where the next one is. */
function tiff(entries: Entry[], { start = 8, next = 0, said = entries.length } = {}): Buffer {
  const out = Buffer.alloc(14 + 12 * entries.length);
  out.write('MM\0*', 'latin1');
  out.writeUInt32BE(start, 4);
  out.writeUInt16BE(said, 8);
  for (const [i, { tag, type, count, value }] of entries.entries()) {
    const at = 10 + 12 * i;
    out.writeUInt16BE(tag, at);
    out.writeUInt16BE(type, at + 2);
    out.writeUInt32BE(count, at + 4);
    out.writeUInt32BE(value, at + 8);
  }
  out.writeUInt32BE(next, 10 + 12 * entries.length);
  return Buffer.concat([out, latin(PLANTED)]);
}

function metadata(random: Random): Draft[] {
  const turn: Entry = { tag: 0x0112, type: 3, count: 1, value: 6 << 16 };
  const place: Entry = { tag: 0x8825, type: 4, count: 1, value: 8 };
  const blocks: [string, Buffer][] = [
    ['a directory that follows itself', tiff([turn], { next: 8 })],
    ['a place that is the directory itself', tiff([place, turn])],
    ['a directory beyond the end', tiff([turn], { start: 60_000 })],
    ['a directory at 2^32 - 1', tiff([turn], { start: 0xffffffff })],
    ['a directory at 0', tiff([turn], { start: 0 })],
    ['65,535 entries where one is', tiff([{ ...turn, tag: 1 }], { said: 65_535 })],
    [
      'a text of 2^32 - 1 bytes',
      tiff([{ tag: 0x010e, type: 2, count: 0xffffffff, value: 26 }, turn]),
    ],
    [
      'a small picture beyond the end',
      tiff([{ tag: 0x0201, type: 4, count: 1, value: 0xfffffff0 }, turn]),
    ],
    ['an orientation that is a text', tiff([{ ...turn, type: 2, count: 60_000 }])],
    ['noise', noise(300, random)],
  ];
  const long = Buffer.concat([tiff([turn]), latin(PLANTED.repeat(5400)).subarray(0, 60_000)]);
  const app1 = (block: Buffer) => jpegSegment(0xe1, Buffer.concat([latin('Exif\0\0'), block]));
  const profile = (from: number, of: number, bytes: Buffer) =>
    jpegSegment(0xe2, Buffer.concat([latin('ICC_PROFILE\0'), Buffer.from([from, of]), bytes]));
  const xmp = latin(
    `<!DOCTYPE x [<!ENTITY a "${PLANTED}"><!ENTITY b "&a;&a;&a;&a;"><!ENTITY c SYSTEM "file:///etc/passwd">]><x:xmpmeta>&b;&c;`,
  );
  const inPng = (...chunks: Buffer[]) => pngFile(png.subarray(8, 33), ...chunks, idatOf(png), END);
  const inWebp = (flags: number, ...chunks: Buffer[]) => {
    const isFirst = (chunk: Buffer) => chunk.toString('latin1', 0, 4) === 'ICCP';
    return riff(
      vp8x(WIDTH, HEIGHT, flags),
      ...chunks.filter(isFirst),
      chunksOf(lossless),
      ...chunks.filter((chunk) => !isFirst(chunk)),
    );
  };
  const badProfile = Buffer.concat([latin('p\0\0'), noise(400, random), latin(PLANTED)]);
  return [
    ...[0, 9, 65_535].flatMap((orientation) =>
      [false, true].map((little) =>
        any(
          `JPEG, orientation ${orientation}, ${little ? 'low' : 'high'} byte first`,
          withSegments(baseline, exif(orientation, PLANTED, little)),
        ),
      ),
    ),
    ...blocks.map(([name, block]) =>
      any(`JPEG, EXIF: ${name}`, withSegments(baseline, app1(block))),
    ),
    any('JPEG, EXIF of 60 kB', withSegments(progressive, app1(long))),
    any('JPEG, EXIF that is only its name', withSegments(baseline, app1(Buffer.alloc(0)))),
    any(
      'JPEG, two EXIF blocks that say otherwise',
      withSegments(baseline, exif(3, PLANTED), exif(8, PLANTED, true)),
    ),
    any(
      'JPEG, a colour profile of 3 parts that says 255',
      withSegments(baseline, ...[1, 1, 200].map((n) => profile(n, 255, xmp))),
    ),
    any(
      'JPEG, a colour profile that is noise',
      withSegments(baseline, profile(1, 1, noise(60_000, random))),
    ),
    any(
      'JPEG, broken XMP',
      withSegments(
        baseline,
        jpegSegment(0xe1, Buffer.concat([latin('http://ns.adobe.com/xap/1.0/\0'), xmp])),
      ),
    ),
    any('PNG, EXIF that follows itself', inPng(pngChunk('eXIf', tiff([turn], { next: 8 })))),
    any('PNG, EXIF of 60 kB', inPng(pngChunk('eXIf', long))),
    any(
      'PNG, a directory at 2^32 - 1',
      inPng(pngChunk('eXIf', tiff([turn], { start: 0xffffffff }))),
    ),
    any('PNG, a colour profile that is noise', inPng(pngChunk('iCCP', badProfile))),
    any('PNG, an empty colour profile, twice', inPng(pngChunk('iCCP'), pngChunk('iCCP'))),
    any(
      'PNG, a colour profile without the end of its name',
      inPng(pngChunk('iCCP', Buffer.alloc(200, 65))),
    ),
    any(
      'PNG, broken XMP',
      inPng(pngChunk('iTXt', Buffer.concat([latin('XML:com.adobe.xmp\0\0\0\0\0'), xmp]))),
    ),
    any(
      'PNG, no gamma, no white, no size',
      inPng(
        pngChunk('gAMA', Buffer.alloc(4)),
        pngChunk('cHRM', Buffer.alloc(32)),
        pngChunk('pHYs', Buffer.alloc(9, 255)),
      ),
    ),
    any('WebP, EXIF that follows itself', inWebp(8, webpChunk('EXIF', tiff([turn], { next: 8 })))),
    any('WebP, EXIF of 60 kB', inWebp(8, webpChunk('EXIF', long))),
    any(
      'WebP, a directory at 2^32 - 1',
      inWebp(8, webpChunk('EXIF', tiff([turn], { start: 0xffffffff }))),
    ),
    any('WebP, EXIF it does not speak of', inWebp(0, webpChunk('EXIF', tiff([turn])))),
    any('WebP, a colour profile that is noise', inWebp(32, webpChunk('ICCP', badProfile))),
    any('WebP, an empty colour profile', inWebp(32, webpChunk('ICCP', Buffer.alloc(0)))),
    any('WebP, broken XMP', inWebp(4, webpChunk('XMP ', xmp))),
    any(
      'WebP, EXIF in front of its picture',
      riff(vp8x(WIDTH, HEIGHT, 8), webpChunk('EXIF', long), chunksOf(lossy)),
    ),
    any('PNG, EXIF behind its picture', pngFile(png.subarray(8, -12), pngChunk('eXIf', long), END)),
    any('WebP, everything promised, nothing there', inWebp(0x2c)),
  ];
}

// ---------- edges ----------

function edges(): Draft[] {
  const most = 10_485_760;
  const filled = (file: Buffer, size: number) =>
    Buffer.concat([file, Buffer.alloc(size - file.length, `${PLANTED} `)]);
  return [
    error('0 bytes', Buffer.alloc(0)),
    error('1 byte, 0', Buffer.from([0])),
    error('1 byte, 255', Buffer.from([255])),
    any('JPEG filled up to 10,485,760 bytes', filled(baseline, most)),
    any('PNG filled up to 10,485,760 bytes', filled(png, most)),
    error('JPEG filled up to 10,485,761 bytes', filled(baseline, most + 1)),
    error('PNG filled up to 10,485,761 bytes', filled(png, most + 1)),
    error('only the first bytes of JPEG', baseline.subarray(0, 3)),
    error('only the first bytes of PNG', PNG_START),
    error('only the first bytes of WebP', lossy.subarray(0, 12)),
  ];
}

const FAMILIES: Record<Family, (random: Random) => Draft[]> = {
  cut,
  flipped,
  lying,
  huge,
  slow,
  disguised,
  metadata,
  edges,
};

export function hostileFiles(seed: number): HostileFile[] {
  return (Object.keys(FAMILIES) as Family[]).flatMap((family, i) =>
    FAMILIES[family](randomOf(seed + i)).map((file) => ({ ...file, family })),
  );
}
