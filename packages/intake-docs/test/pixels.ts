// Looking at the pictures that the package gives, for its tests: the colour of a pixel, and the box
// around a colour.
import { createCanvas, Image } from '@napi-rs/canvas';

export type Rgb = readonly [number, number, number];
export const WHITE: Rgb = [255, 255, 255];
export const RED: Rgb = [230, 20, 20];
export const GREEN: Rgb = [20, 160, 20];
export const BLUE: Rgb = [20, 20, 230];
export const BLACK: Rgb = [0, 0, 0];
export const YELLOW: Rgb = [240, 200, 0];

export const size = ({ width, height }: { width: number; height: number }) => [width, height];

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and opacity of each pixel. */
  data: Uint8ClampedArray;
}
const looked = new WeakMap<Uint8Array, Pixels>();
export function look(jpeg: Uint8Array): Pixels {
  const before = looked.get(jpeg);
  if (before) return before;
  const image = new Image();
  image.src = jpeg;
  const { width, height } = image;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = { width, height, data: context.getImageData(0, 0, width, height).data };
  looked.set(jpeg, pixels);
  return pixels;
}
/** Whether the pixel has this colour, up to `by` in each part. */
export function has({ width, data }: Pixels, x: number, y: number, color: Rgb, by = 40): boolean {
  const i = 4 * (y * width + x);
  for (let part = 0; part < 3; part++) {
    if (Math.abs((data[i + part] as number) - (color[part] as number)) >= by) return false;
  }
  return true;
}

/** The box around the pixels of a colour, in pixels; null when there is none. */
export function find(pixels: Pixels, color: Rgb): [number, number, number, number] | null {
  const { width, height, data } = pixels;
  const [red, green, blue] = color;
  const found = [width, height, 0, 0] as [number, number, number, number];
  for (let i = 0; i < data.length; i += 4) {
    // As `has`, but a page has millions of them.
    if (Math.abs((data[i] as number) - red) >= 60) continue;
    if (Math.abs((data[i + 1] as number) - green) >= 60) continue;
    if (Math.abs((data[i + 2] as number) - blue) >= 60) continue;
    const [x, y] = [(i >> 2) % width, Math.floor((i >> 2) / width)];
    found[0] = Math.min(found[0], x);
    found[1] = Math.min(found[1], y);
    found[2] = Math.max(found[2], x + 1);
    found[3] = Math.max(found[3], y + 1);
  }
  return found[2] > 0 ? found : null;
}
