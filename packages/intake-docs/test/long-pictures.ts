// Three pictures that pdf.js makes smaller, for pictures.test.ts, where each has a page of its own, and
// for three-pictures.test.ts, where all three stand on one.
import { deflateSync } from 'node:zlib';
import { expect } from 'vitest';
import { PdfWriter } from './pdf-write.ts';
import { BLACK, BLUE, find, type Pixels, RED, type Rgb, size } from './pixels.ts';

export const FLATE = '/Filter /FlateDecode';

/** Three pictures that pdf.js makes smaller, as it does with one over 32,768 pixels a side or 12.5
 * megapixels, and that are no JPEG: of one bit, a mask that is painted red, and of three colours.
 * Each has a box from about 1/10 to 2/10 of its sides. On one page all three stand beside each
 * other; on three pages each has one of its own, at the same place. */
export function longPictures(): { onOnePage: Uint8Array; onThree: Uint8Array } {
  const [across, down] = [33_000, 200];
  const pixels = (bytes: number, ink: number[]) => {
    const out = Buffer.alloc((across * down * bytes) | 0, 255);
    const box = Buffer.alloc((across / 10) * bytes, Buffer.from(ink));
    const row = across * bytes;
    for (let y = 20; y < 40; y++) box.copy(out, y * row + Math.ceil(row / 10));
    return deflateSync(out, { level: 1 });
  };
  const kinds: [string, Uint8Array][] = [
    ['/BitsPerComponent 1 /ColorSpace /DeviceGray', pixels(1 / 8, [0])],
    ['/BitsPerComponent 1 /ImageMask true', pixels(1 / 8, [0])],
    ['/BitsPerComponent 8 /ColorSpace /DeviceRGB', pixels(3, [...BLUE])],
  ];
  const [one, three] = [new PdfWriter(), new PdfWriter()];
  const picture = (writer: PdfWriter, i: number) => {
    const [kind, data] = kinds[i] as [string, Uint8Array];
    const entries = `/Type /XObject /Subtype /Image /Width ${across} /Height ${down}`;
    return `/P${i} ${writer.stream(`${entries} ${kind} ${FLATE}`, data)}`;
  };
  const content = kinds.map((_, i) => `q .9 .08 .08 rg 100 0 0 52 ${100 * i} 0 cm /P${i} Do Q\n`);
  const box = [0, 0, 300, 52];
  const all = kinds.map((_, i) => picture(one, i));
  one.page(content.join(''), { box, resources: `/XObject << ${all.join(' ')} >>` });
  content.forEach((own, i) => {
    three.page(own, { box, resources: `/XObject << ${picture(three, i)} >>` });
  });
  return { onOnePage: one.bytes(), onThree: three.bytes() };
}

/** The box of the long picture `i` in its colour, where it was put. */
export const expectLong = (pixels: Pixels, i: number) => {
  expect(size(pixels)).toEqual([1_344, 233]);
  const box = find(pixels, [BLACK, RED, BLUE][i] as Rgb) as number[];
  [448 * i + 45, 23, 448 * i + 90, 47].forEach((side, j) => {
    expect(Math.abs((box[j] as number) - side), `${i}`).toBeLessThanOrEqual(2);
  });
};
