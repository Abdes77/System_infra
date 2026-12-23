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
