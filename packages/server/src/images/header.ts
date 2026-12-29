// What a foreign picture says of itself, read from its bytes before anything is decoded (Q45.1804).
// Nothing here unpacks or copies; every loop goes forward through the file once. A header may lie:
// the decoding thread holds the decoder to what was read here (picture-worker.mjs).
import { fileTypeFromBuffer } from 'file-type';

export type PictureError =
  | 'picture_empty'
  | 'picture_bytes'
  | 'picture_kind'
  | 'picture_animated'
  | 'picture_sides'
  | 'picture_pixels'
  | 'picture_memory'
  | 'picture_broken'
  | 'picture_time'
  | 'picture_busy'
  /** This server lacks a file that pictures need: not worth another try. */
  | 'picture_unavailable';

export type PictureKind = 'jpeg' | 'png' | 'webp';

export interface PictureHeader {
  kind: PictureKind;
  /** The sides as they are stored, before turning. */
  width: number;
  height: number;
  /** The EXIF orientation of a JPEG, 1 to 8; 1 for the other kinds. */
  orientation: number;
  /** Bytes of memory the decoder needs for a pixel besides the picture itself, at most. */
  extra: number;
}

export const MAX_PICTURE_BYTES = 10_485_760;
/** The longest side a WebP file can have. */
export const MAX_SIDE = 16_383;
export const MAX_PIXELS = 40_000_000;

// file-type may unpack what looks like an archive: it gets the first bytes only.
const SNIFF_BYTES = 4096;
const KINDS: Record<string, PictureKind | undefined> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  // An animated PNG shows its still picture; the animation is dropped with the other chunks.
  'image/apng': 'png',
  'image/webp': 'webp',
};

/** What the header says, or why the picture is refused. */
export async function readHeader(
  bytes: Uint8Array,
): Promise<PictureHeader | { error: PictureError }> {
  if (bytes.byteLength === 0) return { error: 'picture_empty' };
  if (bytes.byteLength > MAX_PICTURE_BYTES) return { error: 'picture_bytes' };
  let mime: string | undefined;
  try {
    mime = (await fileTypeFromBuffer(new Uint8Array(bytes.subarray(0, SNIFF_BYTES))))?.mime;
  } catch {
    mime = undefined;
  }
  const kind = KINDS[mime ?? ''];
  // file-type also looks behind a byte order mark; a decoder does not.
  if (!kind || !startsAs(kind, bytes)) return { error: 'picture_kind' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let read: PictureHeader | 'picture_animated' | undefined;
  try {
    read = kind === 'jpeg' ? jpeg(view) : kind === 'png' ? png(view) : webp(view);
  } catch {
    read = undefined; // The file ends inside its header.
  }
  if (read === 'picture_animated') return { error: read };
  if (!read || read.width < 1 || read.height < 1) return { error: 'picture_broken' };
  if (read.width > MAX_SIDE || read.height > MAX_SIDE) return { error: 'picture_sides' };
  if (read.width * read.height > MAX_PIXELS) return { error: 'picture_pixels' };
  return read;
}

function startsAs(kind: PictureKind, b: Uint8Array): boolean {
  if (kind === 'jpeg') return b[0] === 0xff && b[1] === 0xd8;
  return kind === 'png' ? b[0] === 0x89 : b[0] === 0x52;
}

const text = (view: DataView, at: number): string =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2)) +
  String.fromCharCode(view.getUint8(at + 3));

function png(view: DataView): PictureHeader | undefined {
  if (view.getUint32(8) !== 13 || text(view, 12) !== 'IHDR') return undefined;
  const alpha = view.getUint8(25) === 6;
  return {
    kind: 'png',
    width: view.getUint32(16),
    height: view.getUint32(20),
    orientation: 1,
    // Unpacked to grey or RGB first, and from there to RGBA.
    extra: alpha ? 0 : 3,
  };
}

// The markers are read the way libjpeg reads them: anything up to the next 0xff is skipped.
function jpeg(view: DataView): PictureHeader | undefined {
  let at = 2;
  let orientation = 0;
  let frame: { width: number; height: number; parts: number; coefficients: number } | undefined;
  let progressive = false;
  for (;;) {
    while (view.getUint8(at) !== 0xff) at += 1;
    while (view.getUint8(at) === 0xff) at += 1;
    const marker = view.getUint8(at);
    at += 1;
    if (marker === 0 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd8 || marker === 0xd9) return undefined;
    const size = view.getUint16(at);
    if (size < 2) return undefined;
    if (marker === 0xe1 && orientation === 0) {
      orientation = exifOrientation(view, at + 2, Math.min(at + size, view.byteLength));
    } else if (marker === 0xda) {
      if (!frame) return undefined;
      // Where the file ends here, or the next marker follows at once, there is no picture, and the
      // decoder would invent a grey one. A 0xff that belongs to the pixels has a 0 behind it.
      let data = at + size;
      while (view.getUint8(data) === 0xff) data += 1;
      if (data > at + size && view.getUint8(data) !== 0) return undefined;
      // Whatever comes in more than one pass is kept as coefficients until the last one, two
      // bytes each: progressive files, and those that send their colours one after the other.
      const passes = progressive || view.getUint8(at + 2) < frame.parts;
      return {
        kind: 'jpeg',
        width: frame.width,
        height: frame.height,
        orientation: orientation || 1,
        extra: passes ? 2 * frame.coefficients : 0,
      };
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (frame) return undefined;
      const parts = view.getUint8(at + 7);
      // Grey or three colours; the decoder knows no CMYK.
      if (parts !== 1 && parts !== 3) return undefined;
      const samples: number[] = [];
      let widest = 1;
      let tallest = 1;
      for (let i = 0; i < parts; i += 1) {
        const sampling = view.getUint8(at + 9 + 3 * i);
        const across = sampling >> 4;
        const down = sampling & 15;
        if (across < 1 || across > 4 || down < 1 || down > 4) return undefined;
        widest = Math.max(widest, across);
        tallest = Math.max(tallest, down);
        samples.push(across * down);
      }
      frame = {
        height: view.getUint16(at + 3),
        width: view.getUint16(at + 5),
        parts,
        coefficients: parts === 1 ? 1 : samples.reduce((sum, n) => sum + n, 0) / (widest * tallest),
      };
      progressive = (marker & 3) === 2;
    }
    at += size;
  }
}

/** The orientation in the first image directory of an EXIF segment; 0 when it names none. */
function exifOrientation(view: DataView, from: number, to: number): number {
  if (to - from < 14 || text(view, from) !== 'Exif') return 0;
  const start = from + 6;
  const little = view.getUint16(start) === 0x4949;
  const list = start + view.getUint32(start + 4, little);
  if (list + 2 > to) return 0;
  const count = view.getUint16(list, little);
  for (let i = 0; i < count; i += 1) {
    const entry = list + 2 + 12 * i;
    if (entry + 12 > to) return 0;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? value : 0;
  }
  return 0;
}

function webp(view: DataView): PictureHeader | 'picture_animated' | undefined {
  let canvas: { width: number; height: number } | undefined;
  let extra = 0;
  let at = 12;
  for (;;) {
    const name = text(view, at);
    const size = view.getUint32(at + 4, true);
    const data = at + 8;
    let sides: { width: number; height: number } | undefined;
    if (name === 'ANIM' || name === 'ANMF') return 'picture_animated';
    if (name === 'VP8X') {
      if ((view.getUint8(data) & 2) !== 0) return 'picture_animated';
      const side = (o: number) => view.getUint16(o, true) + view.getUint8(o + 2) * 65_536 + 1;
      canvas = { width: side(data + 4), height: side(data + 7) };
    } else if (name === 'ALPH') {
      // The plane itself, and four bytes a pixel while a packed one is read.
      extra = (view.getUint8(data) & 3) === 0 ? 1 : 5;
    } else if (name === 'VP8 ') {
      if (view.getUint8(data + 3) !== 0x9d || view.getUint16(data + 4) !== 0x012a) return undefined;
      sides = {
        width: view.getUint16(data + 6, true) & 0x3fff,
        height: view.getUint16(data + 8, true) & 0x3fff,
      };
    } else if (name === 'VP8L') {
      if (view.getUint8(data) !== 0x2f) return undefined;
      const bits = view.getUint32(data + 1, true);
      sides = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      extra = 4;
    }
    if (sides) {
      if (canvas && (canvas.width !== sides.width || canvas.height !== sides.height)) {
        // A canvas too large to be ours is refused as such; any other lie is a broken file.
        if (canvas.width <= MAX_SIDE && canvas.height <= MAX_SIDE) return undefined;
        sides = canvas;
      }
      return { kind: 'webp', ...sides, orientation: 1, extra };
    }
    at = data + size + (size & 1);
  }
}
