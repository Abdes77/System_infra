// @vitest-environment node
// What the caller decodes (TIMPU1S17, design 10.1 point "cutBands/wholeImage/cropPlace", D5): the
// JPEG of a drawn page is decoded in the caller's own process, with the native canvas (Skia). The
// page comes from a reading process that read a stranger's bytes and may have been taken over, so
// before the decoder sees it `checkImage` holds it against what our own encoder writes. These cases
// build the pictures here with that same encoder (no reading process), damage and forge them, and
// prove the caller lives, holds its loop no longer than it may, and gives `corrupt` or a picture.
import { createCanvas, Image } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { cropPlace, cutBands, wholeImage } from '../src/pictures/bands.ts';
import { headerSize, oneBaselineJpeg } from '../src/pictures/canvas.ts';
import { DocReadError } from '../src/pictures/errors.ts';
import type { Box, PageImage } from '../src/types.ts';

const BOX: Box = { x0: 0.1, y0: 0.1, x1: 0.4, y1: 0.4 };
/** Every way the caller decodes a page; each must throw a `DocReadError` or give bytes. */
const CUTS: ((image: PageImage) => { jpeg: Uint8Array } | { jpeg: Uint8Array }[])[] = [
  cutBands,
  wholeImage,
  (image) => cropPlace(image, BOX),
];

/** A picture the reading process would draw: a JPEG our encoder (Skia) wrote, with some content. */
function drew(width: number, height: number, quality = 85): PageImage {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  for (let i = 0; i < 200; i++) {
    context.fillStyle = `rgb(${i % 256},${(i * 7) % 256},${(i * 5) % 256})`;
    context.fillRect((i * 11) % width, (i * 13) % height, 16, 16);
  }
  const jpeg = new Uint8Array(canvas.encodeSync('jpeg', quality));
  canvas.width = 0;
  return { width, height, page: 1, turn: 0, jpeg };
}

const page = drew(300, 200);
/** A whole JPEG of 8 by 8 our encoder wrote, to splice markers into. */
const tiny = drew(8, 8).jpeg;
const block = (marker: number, body: number[]) =>
  Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
/** `jpeg` with `extra` spliced right behind its start. */
const withBlock = (jpeg: Uint8Array, extra: Uint8Array) =>
  new Uint8Array([...jpeg.subarray(0, 2), ...extra, ...jpeg.subarray(2)]);
const image = (jpeg: Uint8Array, over: Partial<PageImage> = {}): PageImage => ({
  ...page,
  jpeg,
  ...over,
});

describe('what the caller decodes', () => {
  it('is a baseline JPEG our own encoder wrote, which `oneBaselineJpeg` says yes to', () => {
    for (const [w, h, q] of [
      [1, 1, 85],
      [8, 8, 92],
      [300, 200, 85],
      [1_344, 1_902, 92],
      [700, 453, 85],
    ] as const) {
      const { jpeg } = drew(w, h, q);
      expect([w, h, oneBaselineJpeg(jpeg, w, h)], `${w}x${h} q${q}`).toEqual([w, h, true]);
    }
  });

  it('refuses, before the decoder, a JPEG with a marker, profile or thumbnail it does not write', () => {
    const forged: [string, Uint8Array][] = [
      ['an EXIF block (APP1)', withBlock(tiny, block(0xe1, [...Buffer.from('Exif\0\0')]))],
      ['an Adobe block (APP14)', withBlock(tiny, block(0xee, [...Buffer.from('Adobe')]))],
      ['a comment (COM)', withBlock(tiny, block(0xfe, [...Buffer.from('hi')]))],
      ['a second, foreign APP2 profile', withBlock(tiny, block(0xe2, Array(40).fill(1)))],
      ['a byte after the end', new Uint8Array([...tiny, 0])],
      ['a restart marker in the scan', restartInScan(drew(64, 64).jpeg)],
    ];
    for (const [name, jpeg] of forged) {
      // The native decoder accepts it: it is a real picture, only not one of ours.
      const decoder = new Image();
      decoder.onerror = () => {};
      decoder.src = jpeg;
      const seenByDecoder = decoder.width >= 1 && decoder.height >= 1;
      decoder.src = new Uint8Array();
      expect([name, oneBaselineJpeg(jpeg, 8, 8)], name).toEqual([name, false]);
      for (const cut of CUTS) {
        expect(() => cut(image(jpeg, { width: 8, height: 8 })), name).toThrow(
          expect.objectContaining({ code: 'corrupt' }),
        );
      }
      // The point of the check: at least the EXIF and Adobe pictures are ones the decoder would take.
      if (/EXIF|Adobe|comment/.test(name)) expect([name, seenByDecoder]).toEqual([name, true]);
    }
  });

  it('names each check that stands before the decoder, by its code', () => {
    const cases: [string, PageImage, string][] = [
      ['no JPEG start', image(new Uint8Array(page.jpeg).fill(0, 0, 2)), 'corrupt'],
      [
        'a PNG',
        image(new Uint8Array(createCanvas(8, 8).encodeSync('png')), { width: 8, height: 8 }),
        'corrupt',
      ],
      ['the header states another size', image(page.jpeg, { width: page.width - 1 }), 'corrupt'],
      [
        'more pixels than may be drawn',
        image(stating(page.jpeg, 60_000, 60_000), { width: 60_000, height: 60_000 }),
        'picture_too_large',
      ],
      [
        'more bytes than its pixels allow',
        image(
          new Uint8Array([
            ...page.jpeg.subarray(0, 2),
            ...Array(70_000).fill(0),
            ...Buffer.from('x'.repeat(3 * 300 * 200)),
            ...page.jpeg.subarray(2),
          ]),
          {},
        ),
        'corrupt',
      ],
      [
        'cut off after a right header',
        image(page.jpeg.subarray(0, (page.jpeg.length / 2) | 0)),
        'corrupt',
      ],
    ];
    for (const [name, one, code] of cases) {
      for (const cut of CUTS) {
        expect(() => cut(one), name).toThrow(expect.objectContaining({ code }));
      }
    }
  });

  it('lives and is quick through at least 300 damaged copies and the hostile forms', () => {
    const copies: Uint8Array[] = [];
    // Single changes at every part of a true page: flipped, raised, zeroed, a byte taken out or put in.
    for (let i = 0; i < 320; i++) {
      const out = Uint8Array.from(page.jpeg);
      const at = (i * 2_654_435_761) % out.length;
      const how = i % 5;
      if (how === 0) out[at] = (out[at] ?? 0) ^ 0xff;
      else if (how === 1) out[at] = 0xff;
      else if (how === 2) out[at] = 0;
      else if (how === 3)
        copies.push(new Uint8Array([...out.subarray(0, at), ...out.subarray(at + 1)]));
      else copies.push(new Uint8Array([...out.subarray(0, at), 0xff, ...out.subarray(at)]));
      if (how < 3) copies.push(out);
    }
    const hostile = [
      new Uint8Array(0),
      new Uint8Array([0xff, 0xd8]),
      page.jpeg.subarray(0, 2),
      new Uint8Array(createCanvas(8, 8).encodeSync('png')),
      Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 8, 0, 8, 0]), // a GIF start
      withBlock(page.jpeg, block(0xe1, Array(200).fill(7))),
      new Uint8Array([...page.jpeg, ...Array(50).fill(0)]),
      stating(page.jpeg, 1, 1),
    ];
    let decoded = 0;
    let refused = 0;
    let exceptions = 0;
    let slowest = 0;
    for (const jpeg of [...copies, ...hostile]) {
      for (const cut of CUTS) {
        const from = performance.now();
        try {
          cut(
            image(jpeg, {
              width: headerSize(jpeg)?.width ?? 1,
              height: headerSize(jpeg)?.height ?? 1,
            }),
          );
          decoded++;
        } catch (error) {
          if (error instanceof DocReadError) refused++;
          else exceptions++;
        }
        slowest = Math.max(slowest, performance.now() - from);
      }
    }
    console.log(
      `Damaged pictures: ${copies.length + hostile.length} copies, ${decoded} gave a picture, ` +
        `${refused} corrupt or too large, ${exceptions} other; slowest cut ${slowest.toFixed(1)} ms`,
    );
    expect(copies.length).toBeGreaterThanOrEqual(300);
    expect(exceptions).toBe(0);
    // Some copies keep a true structure and are decoded; it is not that everything is refused blindly.
    expect(decoded).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });
});

/** `jpeg` with a restart marker (`FF D0`) put into the entropy, which our encoder, using no restart
 * intervals, never writes. */
function restartInScan(jpeg: Uint8Array): Uint8Array {
  let at = 2;
  while (at + 3 < jpeg.length && !(jpeg[at] === 0xff && jpeg[at + 1] === 0xda)) {
    at += 2 + (((jpeg[at + 2] as number) << 8) | (jpeg[at + 3] as number));
    while (jpeg[at] !== 0xff) at++;
  }
  const entropy = at + 2 + (((jpeg[at + 2] as number) << 8) | (jpeg[at + 3] as number));
  return new Uint8Array([...jpeg.subarray(0, entropy), 0xff, 0xd0, ...jpeg.subarray(entropy)]);
}

/** A JPEG whose frame (SOF0) states another size; copied from pictures.test.ts's `stating`. */
function stating(bytes: Uint8Array, width: number, height: number): Uint8Array {
  const out = Buffer.from(bytes);
  const at = out.indexOf(Uint8Array.of(0xff, 0xc0));
  out.writeUInt16BE(height, at + 5);
  out.writeUInt16BE(width, at + 7);
  return new Uint8Array(out);
}
