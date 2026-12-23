// What the largest pictures cost (Q45.1804): each is made safe in a process of its own, which
// measures what that adds to its memory at the peak. At most 512 MB, in under 10 seconds.
import { describe, expect, it } from 'vitest';
import {
  type ChildResult,
  exif,
  gradient,
  jpegOf,
  pngOf,
  run,
  runAll,
  webpOf,
  withSegments,
} from './files.ts';

const WIDTHS = [2560, 1600, 800, 400];
const TIME = 60_000;

/** Fills with the noise of the worst photograph: no encoder finds anything to save in it. */
function noise(bytes: Uint8Array, seed: number): void {
  for (let i = 0, n = seed + 1; i < bytes.length; i += 1) {
    n = (Math.imul(n, 1_664_525) + 1_013_904_223) | 0;
    bytes[i] = n >>> 24;
  }
}
const LIGHT = { method: 0, quality: 50 };

const CASES: [string, [number, number], number[], () => Promise<Buffer>][] = [
  [
    // The most a JPEG takes: the coefficients of all its passes; then the whole picture is turned.
    'progressive JPEG, turned',
    [5000, 8000],
    WIDTHS,
    async () => withSegments(await jpegOf(gradient(8000, 5000)), exif(6)),
  ],
  [
    // As large as a file may be with so many pixels: 4.7 MB of it cannot be packed.
    'PNG without alpha',
    [8000, 5000],
    WIDTHS,
    async () =>
      pngOf(8000, 5000, { colour: 2 }, (line, y) => {
        if (y < 188) noise(line, y);
        else line.fill(y >> 5);
      }),
  ],
  ['WebP', [8000, 5000], WIDTHS, () => webpOf(gradient(8000, 5000), LIGHT)],
  [
    'lossless WebP',
    [7500, 5000],
    WIDTHS,
    () => webpOf(gradient(7500, 5000), { method: 0, quality: 0, lossless: 1 }),
  ],
  ['WebP with alpha', [6900, 5000], WIDTHS, () => webpOf(gradient(6900, 5000, 99), LIGHT)],
  [
    'tall PNG with alpha',
    [4799, 8335],
    WIDTHS,
    async () => pngOf(4799, 8335, {}, (line, y) => line.fill(y >> 5)),
  ],
  [
    'tallest file, full of noise',
    [2560, 10_300],
    WIDTHS,
    async () => pngOf(2560, 10_300, { colour: 0, depth: 1 }, noise),
  ],
  [
    // Not large, but packing its transparency takes the encoder three times as much as colours.
    'noise in the transparency',
    [3000, 3800],
    [2560],
    async () =>
      pngOf(3000, 3800, { colour: 4 }, (line, y) => {
        noise(line, y);
        for (let i = 0; i < line.length; i += 2)
          line.writeUInt16LE(line.readUInt16LE(i) & 0x1f00, i);
      }),
  ],
];

describe('the largest pictures add at most 512 MB and take under 10 s', () => {
  // Two at a time, to save time: each is measured in its own process.
  const pairs = CASES.flatMap((_, i) => (i % 2 === 0 ? [CASES.slice(i, i + 2)] : []));
  describe.each(pairs.map((pair) => ({ pair })))('pair %$', ({ pair }) => {
    it.concurrent.each(pair)(
      '%s',
      { timeout: TIME },
      async (name, [width, height], widths, file) => {
        const bytes = await file();
        expect(bytes.length).toBeLessThanOrEqual(10_485_760);
        const got: ChildResult = await run(name.replaceAll(/\W+/g, '-'), bytes, widths);
        expect(got).toMatchObject({ width, height, widths: [...widths].reverse() });
        expect(got.added).toBeGreaterThan(100); // It did measure.
        expect(got.added).toBeLessThanOrEqual(512);
        expect(got.ms).toBeLessThan(10_000);
      },
    );
  });
});

describe('the compiled codecs', () => {
  it('add at most 16 MB to the process, once and before any picture', async () => {
    const { code, codecs, ordinary } = await runAll('codecs', [], [16]);
    expect({ code, ordinary }).toEqual({ code: 0, ordinary: true });
    expect(codecs).toBeLessThanOrEqual(16);
  });
});
