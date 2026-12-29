// The pictures of these tests, made here: no binary fixtures. PNG files are written by hand, so that
// every chunk can be wrong; JPEG and WebP come from the encoders of the packages under test.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { constants, crc32, deflateRawSync, deflateSync } from 'node:zlib';
import decodeJpeg, { init as initJpegDecoder } from '@jsquash/jpeg/decode.js';
import encodeJpeg, { init as initJpegEncoder } from '@jsquash/jpeg/encode.js';
import decodeWebp, { init as initWebpDecoder } from '@jsquash/webp/decode.js';
import encodeWebp, { init as initWebpEncoder } from '@jsquash/webp/encode.js';

export interface Raster {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}
type Rgba = readonly [number, number, number, number];

const wasm = (path: string): WebAssembly.Module =>
  new WebAssembly.Module(readFileSync(fileURLToPath(import.meta.resolve(`@jsquash/${path}`))));
let ready: Promise<unknown> | undefined;
const load = (): Promise<unknown> => {
  ready ??= Promise.all([
    initJpegDecoder(wasm('jpeg/codec/dec/mozjpeg_dec.wasm')),
    initJpegEncoder(wasm('jpeg/codec/enc/mozjpeg_enc.wasm')),
    initWebpDecoder(wasm('webp/codec/dec/webp_dec.wasm')),
    initWebpEncoder(wasm('webp/codec/enc/webp_enc_simd.wasm')),
  ]);
  return ready;
};

export function raster(width: number, height: number, at: (x: number, y: number) => Rgba): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, i = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, i += 4) data.set(at(x, y), i);
  }
  return { data, width, height };
}

/** Large and soft, quick to make: `alpha` for a picture that is half transparent. */
export function gradient(width: number, height: number, alpha = 255): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  const pixels = new Uint32Array(data.buffer);
  for (let y = 0, i = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, i += 1) {
      pixels[i] =
        (alpha << 24) | (((x >> 4) & 255) << 16) | (((y >> 4) & 255) << 8) | (((x + y) >> 5) & 255);
    }
  }
  return { data, width, height };
}

/** Red, green, blue and white quarters: every turn and mirroring looks different. */
export const quarters = (width: number, height: number): Raster =>
  raster(width, height, (x, y) =>
    y < height / 2
      ? x < width / 2
        ? [220, 20, 20, 255]
        : [20, 200, 20, 255]
      : x < width / 2
        ? [20, 20, 220, 255]
        : [240, 240, 240, 255],
  );

export async function jpegOf(
  picture: Raster,
  options: Parameters<typeof encodeJpeg>[1] = {},
): Promise<Buffer> {
  await load();
  return Buffer.from(await encodeJpeg(picture as unknown as ImageData, options));
}
/** A one-pass JPEG, the quickest to write. */
export const BASELINE = { baseline: true, progressive: false, optimize_coding: false } as const;

export async function webpOf(
  picture: Raster,
  options: Parameters<typeof encodeWebp>[1] = {},
): Promise<Buffer> {
  await load();
  return Buffer.from(await encodeWebp(picture as unknown as ImageData, options));
}

const exact = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;
export async function readWebp(bytes: Uint8Array): Promise<Raster> {
  await load();
  return (await decodeWebp(exact(bytes))) as unknown as Raster;
}
/** A JPEG turned by its decoder: another implementation than the one under test. */
export async function readTurnedJpeg(bytes: Uint8Array): Promise<Raster> {
  await load();
  return (await decodeJpeg(exact(bytes), { preserveOrientation: true })) as unknown as Raster;
}

export function pixel(picture: Raster, x: number, y: number): number[] {
  const at = (y * picture.width + x) * 4;
  return [...picture.data.subarray(at, at + 4)];
}
/** The mean difference of a colour between two pictures of the same size. */
export function meanDifference(a: Raster, b: Raster): number {
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 1) {
    sum += Math.abs((a.data[i] as number) - (b.data[i] as number));
  }
  return sum / a.data.length;
}

// ---------- PNG ----------

export const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function pngChunk(name: string, data: Uint8Array = new Uint8Array()): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(name, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function pngHead(width: number, height: number, colour = 6, depth = 8): Buffer {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = depth;
  data[9] = colour;
  return pngChunk('IHDR', data);
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** A PNG of any colour type; `row` fills the packed bytes of one row. */
export function pngOf(
  width: number,
  height: number,
  { colour = 6, depth = 8, extra = [] as Buffer[] },
  row: (line: Buffer, y: number) => void,
): Buffer {
  const size = Math.ceil((width * (CHANNELS[colour] as number) * depth) / 8) + 1;
  const raw = Buffer.alloc(size * height);
  for (let y = 0; y < height; y += 1) row(raw.subarray(y * size + 1, (y + 1) * size), y);
  return Buffer.concat([
    PNG_START,
    pngHead(width, height, colour, depth),
    ...extra,
    pngChunk('IDAT', deflateSync(raw, { level: 1 })),
    pngChunk('IEND'),
  ]);
}

export const pngOfRaster = (picture: Raster, extra: Buffer[] = []): Buffer =>
  pngOf(picture.width, picture.height, { extra }, (line, y) =>
    line.set(picture.data.subarray(y * picture.width * 4, (y + 1) * picture.width * 4)),
  );

/** 16 by 16 pixels whose data unpack to `megabytes`: a thousandth of that as a file. */
export function pngBomb(megabytes: number): Buffer {
  const block = deflateRawSync(Buffer.alloc(1_048_576), {
    level: 9,
    finishFlush: constants.Z_FULL_FLUSH,
  });
  const data = [Buffer.from([0x78, 0x01]), ...Array<Buffer>(megabytes).fill(block)];
  return Buffer.concat([
    PNG_START,
    pngHead(16, 16),
    pngChunk('IDAT', Buffer.concat(data)),
    pngChunk('IEND'),
  ]);
}

// ---------- JPEG and WebP containers ----------

export function jpegSegment(marker: number, data: Uint8Array): Buffer {
  const out = Buffer.alloc(4 + data.length);
  out.writeUInt16BE(0xff00 | marker, 0);
  out.writeUInt16BE(2 + data.length, 2);
  out.set(data, 4);
  return out;
}
/** The JPEG with other sides, or another number of colours, in its frame header. */
export function reframed(jpeg: Buffer, width: number, height: number, parts?: number): Buffer {
  const out = Buffer.from(jpeg);
  const at = [0xc0, 0xc1, 0xc2]
    .map((marker) => out.indexOf(Buffer.from([0xff, marker, 0])))
    .find((n) => n >= 0) as number;
  out.writeUInt16BE(height, at + 5);
  out.writeUInt16BE(width, at + 7);
  if (parts) out[at + 9] = parts;
  return out;
}
/** The JPEG with segments right behind its start. */
export const withSegments = (jpeg: Buffer, ...segments: Buffer[]): Buffer =>
  Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);

/** An EXIF segment with an orientation and a description, in either byte order. */
export function exif(orientation: number, note = '', little = false): Buffer {
  const text = Buffer.from(`${note}\0\0\0\0\0`, 'latin1');
  const data = Buffer.alloc(6 + 8 + 2 + 24 + 4 + text.length);
  const u16 = (n: number, at: number) =>
    little ? data.writeUInt16LE(n, 6 + at) : data.writeUInt16BE(n, 6 + at);
  const u32 = (n: number, at: number) =>
    little ? data.writeUInt32LE(n, 6 + at) : data.writeUInt32BE(n, 6 + at);
  data.write('Exif', 0, 'latin1');
  data.write(little ? 'II' : 'MM', 6, 'latin1');
  u16(42, 2);
  u32(8, 4);
  u16(2, 8);
  u16(0x010e, 10); // ImageDescription, text behind the directory
  u16(2, 12);
  u32(text.length, 14);
  u32(38, 18);
  u16(0x0112, 22); // Orientation
  u16(3, 24);
  u32(1, 26);
  u16(orientation, 30);
  u32(0, 34);
  data.set(text, 6 + 38);
  return jpegSegment(0xe1, data);
}

export function webpChunk(name: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(8 + data.length + (data.length & 1));
  out.write(name, 0, 'latin1');
  out.writeUInt32LE(data.length, 4);
  out.set(data, 8);
  return out;
}
export function riff(...chunks: Buffer[]): Buffer {
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  const out = Buffer.concat([head, ...chunks]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}
export function vp8x(width: number, height: number, flags: number): Buffer {
  const data = Buffer.alloc(10);
  data[0] = flags;
  data.writeUIntLE(width - 1, 4, 3);
  data.writeUIntLE(height - 1, 7, 3);
  return webpChunk('VP8X', data);
}
/** The chunks of a WebP file, by name. */
export function webpChunks(file: Uint8Array): string[] {
  const view = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (view.toString('latin1', 0, 4) !== 'RIFF' || view.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('not a WebP file');
  }
  if (view.readUInt32LE(4) !== view.length - 8) throw new Error('bytes behind the file');
  const names: string[] = [];
  for (let at = 12; at < view.length; ) {
    const size = view.readUInt32LE(at + 4);
    names.push(view.toString('latin1', at, at + 4));
    at += 8 + size + (size & 1);
  }
  return names;
}

// ---------- in a process of its own ----------

/** What became of one picture in the child process. */
export interface ChildAnswer {
  /** Its place in the list that was handed in. */
  at: number;
  ms: number;
  error?: string;
  /** What `safePicture` threw: it never should. */
  thrown?: string;
  width?: number;
  height?: number;
  files?: { width: number; bytes: Uint8Array }[];
}
export interface ChildRun {
  /** The exit code; null when a signal ended the process. */
  code: number | null;
  /** In the order they came; one that is missing died with the process. */
  answers: ChildAnswer[];
  /** What the compiled codecs added to the process, once, before any picture, in MB. */
  codecs?: number;
  /** What all of them together added to the memory of the process at its peak, in MB. */
  added?: number;
  /** The peak of the whole process, in MB. */
  absolute?: number;
  /** Whether an ordinary picture was made after them. */
  ordinary?: boolean;
}

const FOLDER = fileURLToPath(new URL('../../../../.tmp/images/', import.meta.url));

/** Makes the pictures safe in a new process (child.ts), `atOnce` at a time, and tells what that took. */
export function runAll(
  name: string,
  pictures: readonly Uint8Array[],
  widths: readonly number[],
  atOnce = 1,
): Promise<ChildRun> {
  mkdirSync(FOLDER, { recursive: true });
  const path = `${FOLDER}${process.pid}-${name}`;
  const all = [...pictures, pngOfRaster(quarters(40, 40))];
  const sizes = `${all.map((p) => p.length).join(',')}\n`;
  writeFileSync(path, Buffer.concat([Buffer.from(sizes), ...all]));
  const script = fileURLToPath(new URL('./child.ts', import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', script, path, widths.join(','), String(atOnce)],
      { env: {}, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const out: Buffer[] = [];
    child.stdout.on('data', (part: Buffer) => out.push(part));
    child.on('error', reject);
    child.on('close', (code) => {
      rmSync(path, { force: true });
      const done: ChildRun = { code, answers: [] };
      // The last piece is empty, or half a line of a process that died.
      for (const line of Buffer.concat(out).toString().split('\n').slice(0, -1)) {
        const said = JSON.parse(line);
        if (!('at' in said)) Object.assign(done, said);
        else {
          for (const file of said.files ?? []) file.bytes = Buffer.from(file.bytes, 'base64');
          done.answers.push(said);
        }
      }
      resolve(done);
    });
  });
}

export interface ChildResult {
  error?: string;
  width?: number;
  height?: number;
  widths?: number[];
  added: number;
  absolute: number;
  ms: number;
}

/** One picture in a process of its own; rejects when the process dies. */
export async function run(name: string, file: Uint8Array, widths: number[]): Promise<ChildResult> {
  const { code, answers, added, absolute } = await runAll(name, [file], widths);
  const [answer] = answers;
  if (code !== 0 || !answer || answer.thrown || added === undefined || absolute === undefined) {
    throw new Error(`child.ts ended with ${code}: ${answer?.thrown ?? 'no answer'}`);
  }
  const { error, width, height, files, ms } = answer;
  return { error, width, height, widths: files?.map((f) => f.width), added, absolute, ms };
}
