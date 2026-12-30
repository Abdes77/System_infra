// A photo or a screenshot as a document of one page, in the reading process. It is set upright by
// the mark in it (EXIF), and only its pixels go on.
import { Buffer } from 'node:buffer';
import type { Image } from '@napi-rs/canvas';
import { Unzlib } from 'fflate';
import type { Reader } from '../reader.ts';
import type { DocErrorCode, Turn } from '../types.ts';
import { type Canvas, decoded, hasLastRow, pictureOf, whiteCanvas } from './canvas.ts';
import { headerSize, isDrawable, type Size, turnedSize } from './sizes.ts';

/** How many quarters clockwise set the picture upright, for the marks 1 to 8, and whether it is
 * mirrored first. */
const MARKS: readonly { turn: Turn; mirrored: boolean }[] = [
  { turn: 0, mirrored: false },
  { turn: 0, mirrored: true },
  { turn: 180, mirrored: false },
  { turn: 180, mirrored: true },
  { turn: 270, mirrored: true },
  { turn: 90, mirrored: false },
  { turn: 90, mirrored: true },
  { turn: 270, mirrored: false },
];

interface Photo {
  image: Image;
  /** What is still to be done to set it upright. */
  mark: (typeof MARKS)[number];
  /** The upright picture. */
  size: Size;
}

const startsWith = (bytes: Uint8Array, start: number[]): boolean =>
  start.every((byte, i) => bytes[i] === byte);
const JPEG = [0xff, 0xd8];
/** Among the pixels it stands for nothing else. */
const JPEG_END = Uint8Array.of(0xff, 0xd9);
const PNG = [0x89, 0x50, 0x4e, 0x47];
const IDAT = 0x49444154;
/** So much goes to the unpacker at once: it can become a thousand times as much. */
const STEP = 16_384;
const GIF = [0x47, 0x49, 0x46];
const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0];

/** The mark in an EXIF block: number 0x0112 of its first list. */
function markIn(exif: Uint8Array): number {
  const data = new DataView(exif.buffer, exif.byteOffset, exif.byteLength);
  try {
    const little = data.getUint16(0) === 0x4949;
    const list = data.getUint32(4, little);
    for (let i = 0; i < data.getUint16(list, little); i++) {
      const entry = list + 2 + 12 * i;
      if (data.getUint16(entry, little) === 0x0112) return data.getUint16(entry + 8, little);
    }
  } catch {
    // A block cut off, or one that points outside of itself.
  }
  return 1;
}

/** The mark of a JPEG, and its bytes without any. The canvas turns a marked picture itself, but
 * needs three times its size for that: 655 MB for one of 50 megapixels, 275 without a mark.
 * `isCut`: it is a progressive one without its end. That has every row after its first pass, only
 * blurred, so its last row does not tell. */
function unmarked(bytes: Uint8Array): { plain: Uint8Array; mark: number; isCut: boolean } {
  const plain = bytes.slice();
  let mark: number | undefined;
  let inPasses = false;
  let at = 2;
  // Blocks begin with FF, their kind and their length; behind FFDA are the pixels.
  while (plain[at] === 0xff && plain[at + 1] !== 0xda) {
    if (plain[at + 1] === 0xff) {
      at++; // filled up
      continue;
    }
    const end = at + 2 + (((plain[at + 2] ?? 0) << 8) | (plain[at + 3] ?? 0));
    const block = plain.subarray(at + 4, end);
    if (plain[at + 1] === 0xc2) inPasses = true;
    if (plain[at + 1] === 0xe1 && startsWith(block, EXIF)) {
      mark ??= markIn(block.subarray(EXIF.length));
      block.fill(0);
    }
    at = end;
  }
  const rest = plain.subarray(at);
  const pixels = Buffer.from(rest.buffer, rest.byteOffset, rest.length);
  return { plain, mark: mark ?? 1, isCut: inPasses && pixels.indexOf(JPEG_END) < 0 };
}

/** Numbers for each pixel of a PNG, by the kind of its colours. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Whether a PNG has as many pixels as its header says. The canvas shows those that are missing as
 * see-through, as others are on purpose. */
function hasAllPixels(bytes: Uint8Array): boolean {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [width, height] = [data.getUint32(16), data.getUint32(20)];
  const bits = data.getUint8(24) * (CHANNELS[data.getUint8(25)] ?? 0);
  // Each row begins with a byte that says how it is packed, and ends with a whole byte. A picture in
  // passes has no fewer: each of its rows is whole rows of some of them.
  let missing = height * (1 + Math.ceil((width * bits) / 8));
  const unpack = new Unzlib((chunk) => {
    missing -= chunk.length;
  });
  try {
    // Blocks begin with their length and their name and end with a check sum.
    for (let at = 8; at + 8 <= bytes.length && missing > 0; at += 12 + data.getUint32(at)) {
      if (data.getUint32(at + 4) !== IDAT) continue;
      const end = at + 8 + data.getUint32(at);
      for (let from = at + 8; from < end && missing > 0; from += STEP) {
        unpack.push(bytes.subarray(from, Math.min(from + STEP, end)));
      }
    }
  } catch {
    // Not to be unpacked from here on, or cut off.
  }
  return missing <= 0;
}

/** The most pixels a GIF takes with any of its frames. The canvas makes room for a frame where it
 * stands, also when that is outside of the picture, whose size is another number in the file: 2 GB
 * for one of 886 bytes. */
function mostWithFrame(bytes: Uint8Array): number {
  const at = (place: number) => bytes[place] ?? 0;
  const short = (place: number) => at(place) + at(place + 1) * 256;
  // Three bytes for each colour of a table; bit 128 says that there is one.
  const colours = (flags: number) => (flags & 128 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Behind pieces that begin with their length; the last one has none. */
  const behind = (place: number) => {
    let next = place;
    while (at(next) > 0) next += 1 + at(next);
    return next + 1;
  };
  let most = 0;
  let place = 13 + colours(at(10));
  for (;;) {
    if (at(place) === 0x21) place = behind(place + 2);
    else if (at(place) === 0x2c) {
      // Its place from the left and from the top, then its width and height.
      const width = Math.max(short(6), short(place + 1) + short(place + 5));
      const height = Math.max(short(8), short(place + 3) + short(place + 7));
      most = Math.max(most, width * height);
      place = behind(place + 11 + colours(at(place + 9)));
    } else return most; // its end, or nothing a GIF has
  }
}

/** Whether the file goes on to its end. The canvas leaves the rows that are missing empty and says
 * nothing; it refuses a WebP cut off by itself. */
function isWhole(bytes: Uint8Array, image: Image): boolean {
  if (startsWith(bytes, JPEG)) return hasLastRow(image);
  if (startsWith(bytes, PNG)) {
    const hasEnd = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).includes('IEND');
    // One that comes in passes (byte 28) has a last row after the first of them, and in one of greys
    // (byte 25) the canvas shows what is missing as black.
    const lastRowTells = bytes[25] !== 0 && bytes[28] === 0;
    return hasEnd && ((lastRowTells && hasLastRow(image)) || hasAllPixels(bytes));
  }
  // A GIF ends with `;`.
  return !startsWith(bytes, GIF) || bytes.findLast((byte) => byte !== 0) === 0x3b;
}

/** Decodes a picture whose size, by its header, is inside the limit; else says why not. */
export async function openPicture(
  bytes: Uint8Array,
  maxPixels: number,
): Promise<Photo | DocErrorCode> {
  const stated = headerSize(bytes);
  if (!stated) return 'corrupt';
  if (stated.width * stated.height > maxPixels) return 'picture_too_large';
  const {
    plain,
    mark: number,
    isCut,
  } = startsWith(bytes, JPEG) ? unmarked(bytes) : { plain: bytes, mark: 1, isCut: false };
  if (isCut) return 'corrupt';
  if (startsWith(bytes, GIF) && mostWithFrame(bytes) > maxPixels) return 'picture_too_large';
  const image = pictureOf(plain);
  if (!image) return 'corrupt';
  if (image.width * image.height > maxPixels) return 'picture_too_large';
  // The canvas has turned what is no JPEG already.
  const sides = (size: Size) => [size.width, size.height].sort((one, two) => one - two).join();
  if (sides(image) !== sides(stated)) return 'corrupt';
  if (!(await decoded(image)) || !isWhole(bytes, image)) return 'corrupt';
  const mark = MARKS[number - 1] ?? (MARKS[0] as Photo['mark']);
  return { image, mark, size: turnedSize(image, mark.turn) };
}

/** Draws the upright picture, turned clockwise. A small one is made at most twice as wide. */
export function drawPicture(
  { image, mark, size }: Photo,
  { width, turn, maxPixels }: { width: number; turn: Turn; maxPixels: number },
): Canvas | DocErrorCode {
  const shown = turnedSize(size, turn);
  const across = Math.min(width, 2 * shown.width);
  const scale = across / shown.width;
  const to = { width: across, height: Math.max(1, Math.round(shown.height * scale)) };
  if (!isDrawable(to, maxPixels)) return 'picture_too_large';
  const { canvas, context } = whiteCanvas(to);
  const all = (mark.turn + turn) % 360;
  const drawn = turnedSize(to, all as Turn);
  context.translate(to.width / 2, to.height / 2);
  context.rotate((all * Math.PI) / 180);
  if (mark.mirrored) context.scale(-1, 1);
  context.drawImage(image, -drawn.width / 2, -drawn.height / 2, drawn.width, drawn.height);
  return canvas;
}

/** A picture is a document of one picture page; nothing in it is a line. */
export const readPicture: Reader = async ({ bytes, limits, emit }) => {
  const photo = await openPicture(bytes, limits.maxPixels);
  if (typeof photo === 'string') return { code: photo };
  await emit.page({ page: 1, kind: 'picture', ...photo.size }, null);
};
