// The canvas that all pictures are decoded, drawn and encoded with, in the reading process. The
// caller's process never loads this file.
import { type Canvas, createCanvas, Image, type SKRSContext2D } from '@napi-rs/canvas';
import { QUALITY, type Rect, type Size } from './sizes.ts';

export { headerSize, oneBaselineJpeg } from './sizes.ts';
export type { Canvas, SKRSContext2D };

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

/** A part of a picture, or of a drawn page, in whole pixels, as a JPEG of the size `to`. */
export function cutOut(source: Image | Canvas, from: Rect, to: Size): Uint8Array {
  const { canvas, context } = whiteCanvas(to);
  context.drawImage(
    source,
    ...([from.x, from.y, from.width, from.height] as const),
    ...([0, 0, to.width, to.height] as const),
  );
  return encoded(canvas);
}
