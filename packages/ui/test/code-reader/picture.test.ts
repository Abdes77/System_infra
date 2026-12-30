import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPackageDetector } from '../../src/components/code-reader/package/package-detector.ts';
import { readPicture } from '../../src/components/code-reader/picture.ts';
import type { DetectOptions, FoundCode } from '../../src/components/code-reader/types.ts';
import { drawCode } from './support/pictures.ts';
import {
  type PretendBitmap,
  type PretendBitmaps,
  pretendBrowser,
  WorkingWorker,
} from './support/pretend-worker.ts';

const CODE: FoundCode = { text: 'SN-1', format: 'qr' };

let bitmaps: PretendBitmaps;
beforeEach(() => {
  bitmaps = pretendBrowser(WorkingWorker);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A reader as `types.ts` promises it: it closes the picture when it answers, not when it fails. */
function reader(answer: FoundCode[] | Error) {
  const asked: { width: number; options: DetectOptions }[] = [];
  return {
    asked,
    async detect(frame: ImageBitmap, options: DetectOptions) {
      asked.push({ width: frame.width, options });
      if (answer instanceof Error) throw answer;
      frame.close();
      return answer;
    },
    close() {},
  };
}

// The first bytes of each kind of file.

const text = (words: string) => [...words].map((letter) => letter.charCodeAt(0));
const big = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** (bytes - 1 - i)) % 256);
const small = (value: number, bytes: number) => big(value, bytes).reverse();

const part = (name: string, body: number[]) => [
  ...big(body.length, 4),
  ...text(name),
  ...body,
  ...[0, 0, 0, 0],
];
const png = (width: number, height: number, before: number[] | null = null) => [
  ...text('\x89PNG\r\n\x1a\n'),
  ...part('IHDR', [...big(width, 4), ...big(height, 4), 8, 2, 0, 0, 0]),
  ...part('gAMA', [0, 0, 0, 1]),
  ...(before ? part('eXIf', before) : []),
  ...part('IDAT', [1, 2, 3]),
];
const segment = (marker: number, body: number[]) => [
  0xff,
  marker,
  ...big(body.length + 2, 2),
  ...body,
];
const sof = (width: number, height: number, marker = 0xc0) =>
  segment(marker, [8, ...big(height, 2), ...big(width, 2), 1, 1, 0x11, 0]);
/** Notes of a photo with its orientation, and in them a small preview, a whole JPEG of its own. */
const notes = (orientation: number, little = false, kind = 3) => {
  const n = little ? small : big;
  return [
    ...text(little ? 'II' : 'MM'),
    ...n(42, 2),
    ...n(8, 4),
    ...n(2, 2),
    ...[...n(0x0100, 2), ...n(3, 2), ...n(1, 4), ...n(7, 2), 0, 0],
    ...[...n(0x0112, 2), ...n(kind, 2), ...n(1, 4), ...n(orientation, 2), 0, 0],
    ...n(0, 4),
    ...[0xff, 0xd8, ...sof(160, 120), 0xff, 0xd9],
  ];
};
const exif = (...about: Parameters<typeof notes>) =>
  segment(0xe1, [...text('Exif\0\0'), ...notes(...about)]);
const jpeg = (
  width: number,
  height: number,
  before: number[] = [],
  marker = 0xc0,
  behind: number[] = [],
) => [
  ...[0xff, 0xd8],
  ...segment(0xe0, text('JFIF\0')),
  ...before,
  ...segment(0xc4, [0, 1, 2]),
  0xff,
  ...sof(width, height, marker),
  ...behind,
  ...segment(0xda, [1, 1, 0]),
];
const gif = (width: number, height: number, first = [width, height]) => [
  ...text('GIF89a'),
  ...small(width, 2),
  ...small(height, 2),
  ...[0x80, 0, 0, ...[0, 0, 0, 255, 255, 255]],
  ...[0x21, 0xf9, 4, 0, 0, 0, 0, 0],
  ...[0x2c, 0, 0, 0, 0, ...small(first[0] ?? 0, 2), ...small(first[1] ?? 0, 2), 0],
];
const bmp = (width: number, height: number) => [
  ...text('BM'),
  ...small(0, 12),
  ...small(40, 4),
  ...small(width, 4),
  ...small(height < 0 ? 2 ** 32 + height : height, 4),
];
const oldBmp = (width: number, height: number) => [
  ...text('BM'),
  ...small(0, 12),
  ...small(12, 4),
  ...small(width, 2),
  ...small(height, 2),
];
const webp = (kind: string, body: number[]) => [
  ...text('RIFF'),
  ...small(100, 4),
  ...text(`WEBP${kind}`),
  ...small(body.length, 4),
  ...body,
];
const webpExtended = (width: number, height: number) =>
  webp('VP8X', [0, 0, 0, 0, ...small(width - 1, 3), ...small(height - 1, 3)]);
const webpLossless = (width: number, height: number) =>
  webp('VP8L', [0x2f, ...small(width - 1 + (height - 1) * 2 ** 14, 4)]);
const webpLossy = (width: number, height: number) =>
  webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...small(width, 2), ...small(height, 2)]);

const file = (bytes: number[], type = '') => new Blob([new Uint8Array(bytes)], { type });

const KINDS: [string, (width: number, height: number) => number[]][] = [
  ['PNG', png],
  ['JPEG', jpeg],
  ['JPEG that comes in steps', (w, h) => jpeg(w, h, [], 0xc2)],
  ['JPEG with a preview in its notes', (w, h) => jpeg(w, h, exif(1))],
  ['GIF', gif],
  ['BMP', bmp],
  ['BMP stored from the top', (w, h) => bmp(w, -h)],
  ['old BMP', oldBmp],
  ['WebP, extended', webpExtended],
  ['WebP, lossless', webpLossless],
  ['WebP, lossy', webpLossy],
];

/** 1,300 × 200, and the same turned by a quarter. */
const LYING = { resizeWidth: 1280, resizeHeight: 197 };
const UPRIGHT = { resizeWidth: 197, resizeHeight: 1280 };

describe('the size before the picture', () => {
  it.each(KINDS)('%s: scaled only down, by the longer side', async (_name, make) => {
    for (const [width, height, options] of [
      [300, 200, undefined],
      [1280, 960, undefined],
      [4000, 3000, { resizeWidth: 1280, resizeHeight: 960 }],
      [3000, 4000, { resizeWidth: 960, resizeHeight: 1280 }],
      [9000, 2, { resizeWidth: 1280, resizeHeight: 1 }],
    ] as const) {
      const [picture, asked] = [file(make(width, height)), reader([CODE])];
      expect(await readPicture(picture, asked)).toEqual({ ok: true, code: CODE });
      expect(bitmaps.calls.at(-1), `${width} × ${height}`).toEqual({ source: picture, options });
      expect(asked.asked).toEqual([{ width: 8, options: { kind: 'picture' } }]);
    }
  });

  it('a photo turned on its side by its notes is as wide as it is shown', async () => {
    for (const [orientation, little, options] of [
      [1, false, LYING],
      [3, true, LYING],
      [6, false, UPRIGHT],
      [8, true, UPRIGHT],
    ] as const) {
      await readPicture(file(jpeg(1300, 200, exif(orientation, little))), reader([]));
      expect(bitmaps.calls.at(-1)?.options, `orientation ${orientation}`).toEqual(options);
      await readPicture(file(png(1300, 200, notes(orientation, little))), reader([]));
      expect(bitmaps.calls.at(-1)?.options, `PNG, orientation ${orientation}`).toEqual(options);
    }
  });

  // Each as Chromium 159 does it.
  it.each([
    ['behind the size', jpeg(1300, 200, [], 0xc0, exif(6)), UPRIGHT],
    ['twice: the first counts', jpeg(1300, 200, [...exif(6), ...exif(1)]), UPRIGHT],
    ['twice, the other way round', jpeg(1300, 200, [...exif(1), ...exif(6)]), LYING],
    ['a number of another kind', jpeg(1300, 200, exif(6, true, 4)), LYING],
    ['in a PNG behind the picture', [...png(1300, 200), ...part('eXIf', notes(6))], LYING],
  ])('the notes %s', async (_name, bytes, options) => {
    expect(await readPicture(file(bytes), reader([CODE]))).toMatchObject({ ok: true });
    expect(bitmaps.calls.at(-1)?.options).toEqual(options);
  });

  it.each([0x00, 0x01, 0xd0, 0xd7, 0xd8, 0xd9])(
    'a JPEG with a marker without a length, %i, before its size is not decoded',
    async (marker) => {
      // A browser reads the size behind the marker; a walk that takes two bytes for a length, the other.
      const real = sof(20_000, 20_000);
      const hidden = [0xff, 0xd8, 0xff, marker, ...big(real.length + 2, 2), ...real];
      const bytes = [...hidden, ...sof(64, 48), ...segment(0xda, [1, 1, 0])];
      expect(await readPicture(file(bytes), reader([CODE]))).toEqual({
        ok: false,
        reason: 'wrongFile',
      });
      expect(bitmaps.calls).toEqual([]);
    },
  );

  it.each(KINDS)('%s: too large is said without decoding it', async (name, make) => {
    // 48 million pixels pass; the lossless and the lossy WebP cannot be over a side of 16,384.
    expect(await readPicture(file(make(8000, 6000)), reader([CODE]))).toMatchObject({ ok: true });
    const calls = bitmaps.calls.length;
    const sizes = [
      [8001, 8000],
      ...(/less|lossy/.test(name) ? [] : [[16_385, 10] as const, [10, 16_385] as const]),
      ...(name === 'PNG' ? [[30_000, 30_000] as const] : []),
    ] as const;
    for (const [width, height] of sizes) {
      const answer = await readPicture(file(make(width, height)), reader([CODE]));
      expect(answer, `${width} × ${height}`).toEqual({ ok: false, reason: 'tooLarge' });
    }
    expect(bitmaps.calls).toHaveLength(calls);
  });

  it('a GIF is as large as its first picture, which browsers make room for', async () => {
    const answer = await readPicture(file(gif(1, 1, [30_000, 30_000])), reader([CODE]));
    expect(answer).toEqual({ ok: false, reason: 'tooLarge' });
    expect(bitmaps.calls).toEqual([]);
  });
});

describe('a file that is no picture', () => {
  const svg = text('<svg xmlns="http://www.w3.org/2000/svg" width="30000" height="30000"/>');

  it.each([
    ['0 bytes', file([])],
    ['an SVG', file(svg, 'image/svg+xml')],
    ['an SVG named .png', new File([new Uint8Array(svg)], 'code.png', { type: 'image/png' })],
    ['an SVG without a type', file(svg)],
    ['a PNG that ends before its size', file(png(300, 200).slice(0, 20))],
    ['a JPEG that ends before its size', file(jpeg(300, 200).slice(0, 14))],
    ['a JPEG without a size', file([0xff, 0xd8, ...segment(0xda, [1, 1, 0]), ...sof(300, 200)])],
    ['a JPEG with a broken segment', file([0xff, 0xd8, 0xff, 0xe0, 0, 0, ...sof(300, 200)])],
    ['a PNG of 0 pixels', file(png(0, 200))],
    ['a PDF', file(text('%PDF-1.7 and more of it'))],
  ])('%s: wrongFile, not decoded', async (_name, picture) => {
    const asked = reader([CODE]);
    expect(await readPicture(picture, asked)).toEqual({ ok: false, reason: 'wrongFile' });
    expect(bitmaps.calls).toEqual([]);
    expect(asked.asked).toEqual([]);
  });

  it('over 20 MB: tooLarge, not even read; 20 MB are read', async () => {
    const picture = file(png(300, 200));
    const read = vi.spyOn(picture, 'arrayBuffer');
    const size = vi.spyOn(picture, 'size', 'get').mockReturnValue(20 * 1024 * 1024 + 1);
    expect(await readPicture(picture, reader([]))).toEqual({ ok: false, reason: 'tooLarge' });
    expect(read).not.toHaveBeenCalled();
    size.mockReturnValue(20 * 1024 * 1024);
    expect(await readPicture(picture, reader([]))).toEqual({ ok: false, reason: 'noCode' });
  });

  it('a file that has vanished: wrongFile', async () => {
    const picture = file(png(300, 200));
    vi.spyOn(picture, 'arrayBuffer').mockRejectedValue(new DOMException('', 'NotFoundError'));
    expect(await readPicture(picture, reader([]))).toEqual({ ok: false, reason: 'wrongFile' });
    expect(bitmaps.calls).toEqual([]);
  });

  it.each(['read', 'decoded'])('a file that is never %s: wrongFile after 20 s', async (what) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const picture = file(png(300, 200));
      let release = () => {};
      const never = new Promise<void>((resolve) => {
        release = resolve;
      });
      if (what === 'read') {
        vi.spyOn(picture, 'arrayBuffer').mockReturnValue(never.then(() => new ArrayBuffer(0)));
      } else bitmaps.wait = never;
      const answers: unknown[] = [];
      const asked = reader([CODE]);
      const reading = readPicture(picture, asked).then((answer) => answers.push(answer));
      await vi.advanceTimersByTimeAsync(19_000);
      expect(answers).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      await reading;
      expect(answers).toEqual([{ ok: false, reason: 'wrongFile' }]);
      expect(vi.getTimerCount()).toBe(0);
      // It comes after all.
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(bitmaps.made).toHaveLength(what === 'read' ? 0 : 1);
      expect(bitmaps.allEnded()).toBe(true);
      expect(asked.asked).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('half a file whose first bytes are whole: the browser refuses it, wrongFile', async () => {
    bitmaps.refuse = true;
    expect(await readPicture(file(png(300, 200)), reader([]))).toEqual({
      ok: false,
      reason: 'wrongFile',
    });
  });
});

describe('the picture and the reader', () => {
  it('no code: the reader was asked once and the picture is closed', async () => {
    // A reader that forgets to close it.
    const asked = { ...reader([]), detect: vi.fn(async () => []) };
    expect(await readPicture(file(png(300, 200)), asked)).toEqual({ ok: false, reason: 'noCode' });
    expect(asked.detect).toHaveBeenCalledTimes(1);
    expect(bitmaps.allEnded()).toBe(true);
  });

  it('of several codes the first that can be used counts, else the first', async () => {
    const empty: FoundCode = { text: '', format: 'qr' };
    const beside: FoundCode = { text: 'GOOD-1', format: 'code_128' };
    const picture = file(png(300, 200));
    expect(await readPicture(picture, reader([empty, beside, CODE]))).toEqual({
      ok: true,
      code: beside,
    });
    expect(await readPicture(picture, reader([empty]))).toEqual({ ok: true, code: empty });
  });

  it('a reader that fails is not "no code": it rejects, and the picture is closed', async () => {
    const failure = new Error('failed');
    await expect(readPicture(file(png(300, 200)), reader(failure))).rejects.toBe(failure);
    expect(bitmaps.made).toHaveLength(1);
    expect(bitmaps.allEnded()).toBe(true);
  });

  it('reads a bar code of lines at once, through the worker, and leaves no picture', async () => {
    const address = vi.spyOn(URL, 'createObjectURL');
    bitmaps.pixels = drawCode({
      format: 'code_128',
      text: 'A-1',
      module: 2,
      seed: 4,
      turn: 20,
      width: 240,
      height: 180,
    });
    const detector = await openPackageDetector(['code_128']);
    if (!detector) throw new Error('It did not open');
    expect(await readPicture(file(png(240, 180)), detector)).toEqual({
      ok: true,
      code: { text: 'A-1', format: 'code_128' },
    });
    expect(bitmaps.made.map((one: PretendBitmap) => one.ended)).toEqual(['closed', 'handed over']);
    expect(address).not.toHaveBeenCalled();
    detector.close();
  });
});
