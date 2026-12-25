// What all pictures share: their sizes, and the canvas they are decoded, drawn and encoded with.
import { type Canvas, createCanvas, Image, type SKRSContext2D } from '@napi-rs/canvas';
import { imageDimensionsFromData } from 'image-dimensions';
import type { Turn } from '../types.ts';

/** Pixels across a drawn page: 162 dots an inch for A4, a width no model shrinks (D5). */
export const PAGE_WIDTH = 1_344;
/** Pixels of a drawn page. Its bands are cut in the caller's process and hold its event loop: at
 * this size for about 0.3 s. An A4 page has 2,560,000. */
export const MAX_DRAWN_PIXELS = 12_000_000;
/** Of a drawn page; a JPEG ends at 65,500. */
export const MAX_DRAWN_SIDE = 65_000;
/** Quality of the JPEG of a band, a crop and a whole picture (D5). */
export const QUALITY = 85;
/** The drawn page is encoded once more in its bands, so it keeps more. */
export const PAGE_QUALITY = 92;

export type { Canvas, SKRSContext2D };
export interface Size {
  width: number;
  height: number;
}

/** Whether a page may be drawn at this size. Asked before there is a canvas. */
export const isDrawable = ({ width, height }: Size, maxPixels = MAX_DRAWN_PIXELS): boolean =>
  width * height <= Math.min(maxPixels, MAX_DRAWN_PIXELS) &&
  Math.max(width, height) <= MAX_DRAWN_SIDE;

/** The size a picture has by its header, before it is turned by its mark; null when there is none. */
export function headerSize(bytes: Uint8Array): Size | null {
  try {
    const { width, height } = imageDimensionsFromData(bytes) ?? { width: 0, height: 0 };
    return width >= 1 && height >= 1 ? { width, height } : null;
  } catch {
    return null; // a header cut off
  }
}

/** Fixed room, above the markers and tables our encoder writes (about 660 bytes), for the smallest
 * JPEG; the rest of `oneBaselineJpeg`'s cap grows with the pixels. */
const JPEG_OVERHEAD = 65_536;
/** The marker of each segment our encoder (Skia) writes between the start and the scan, and no
 * other: APP0 (JFIF), APP2 (our colour profile), DQT, DHT, the baseline frame (SOF0), the scan
 * (SOS). A progressive frame (SOF2), an EXIF or Adobe block, a comment or a thumbnail is none of
 * these. */
const OWN_SEGMENTS = new Set([0xe0, 0xe2, 0xdb, 0xc4, 0xc0, 0xda]);

/** Whether `bytes` are one whole baseline JPEG as our own encoder writes it (`encoded` below, Skia):
 * the two-byte start, then only the segments it writes each whole and in bounds, one baseline frame
 * and one scan, the entropy with every `0xff` stuffed by `0x00` (it uses no restart markers), the
 * end marker, and nothing after it. A picture the reading process drew passes; a stranger's JPEG, a
 * progressive one, one carrying an EXIF, Adobe, comment, thumbnail or a second profile, or bytes
 * behind the end, does not. The caller holds this against a picture that a taken-over reader may
 * have made, before the native decoder sees it. `maxBytes` bounds it against a compressed bomb. */
export function oneBaselineJpeg(bytes: Uint8Array, width: number, height: number): boolean {
  const maxBytes = JPEG_OVERHEAD + 3 * width * height;
  const n = bytes.length;
  if (n < 4 || n > maxBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let at = 2;
  let frame = false;
  const once = new Set<number>();
  for (; at + 1 < n; ) {
    if (bytes[at] !== 0xff) return false;
    const marker = bytes[at + 1] as number;
    if (marker === 0xff) {
      at++; // a fill byte before a marker
      continue;
    }
    if (!OWN_SEGMENTS.has(marker) || at + 3 >= n) return false;
    const length = ((bytes[at + 2] as number) << 8) | (bytes[at + 3] as number);
    if (length < 2 || at + 2 + length > n) return false;
    // It writes one JFIF head (APP0) and one colour profile (APP2); a second of either is foreign.
    if (marker === 0xe0 || marker === 0xe2) {
      if (once.has(marker)) return false;
      once.add(marker);
    }
    if (marker === 0xc0) {
      if (frame) return false; // one frame only
      frame = true;
    }
    if (marker === 0xda) {
      if (!frame) return false;
      // The entropy to the end marker; no marker in it but stuffing, and the end is the last byte.
      for (let p = at + 2 + length; p + 1 < n; p++) {
        if (bytes[p] !== 0xff) continue;
        const next = bytes[p + 1];
        if (next === 0x00) p++;
        else return next === 0xd9 && p + 2 === n;
      }
      return false; // no end marker
    }
    at += 2 + length;
  }
  return false; // no scan
}

/** Null when the bytes are no picture by their header. The pixels are decoded when it is first drawn,
 * and one whose pixels cannot be decoded draws nothing, without a word: see `decoded`. Only bytes: a
 * string would be an address. */
export function pictureOf(bytes: Uint8Array): Image | null {
  const image = new Image();
  // Without a listener a failure is an exception of its own.
  image.onerror = () => {};
  image.src = bytes;
  return image.width >= 1 && image.height >= 1 ? image : null;
}

/** Whether its pixels can be decoded; then they are. */
export const decoded = (image: Image): Promise<boolean> =>
  image.decode().then(
    () => true,
    () => false,
  );

/** Whether a JPEG has all its rows: the canvas leaves those that are missing empty and says
 * nothing. */
export function hasLastRow(image: Image): boolean {
  const { context, canvas } = whiteCanvas({ width: image.width, height: 1 });
  context.clearRect(0, 0, image.width, 1);
  context.drawImage(image, 0, image.height - 1, image.width, 1, 0, 0, image.width, 1);
  const { data } = context.getImageData(0, 0, image.width, 1);
  release(canvas); // it holds the picture
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

/** Gives the pixels of a decoded picture back now, not when it is collected. */
export function forget(image: Image): void {
  image.src = new Uint8Array();
}

/** A white canvas. */
export function whiteCanvas({ width, height }: Size): { canvas: Canvas; context: SKRSContext2D } {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  // Pictures are made smaller: without it, thin strokes of letters are lost.
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/** Gives the memory of a canvas back now, not when it is collected. */
export function release(canvas: Canvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** The canvas as a JPEG, with nothing in it but pixels; the canvas is gone after it. */
export function encoded(canvas: Canvas, quality = QUALITY): Uint8Array {
  try {
    return new Uint8Array(canvas.encodeSync('jpeg', quality));
  } finally {
    release(canvas);
  }
}

/** The size of a picture after a turn. */
export const turnedSize = ({ width, height }: Size, turn: Turn): Size =>
  turn % 180 === 0 ? { width, height } : { width: height, height: width };
