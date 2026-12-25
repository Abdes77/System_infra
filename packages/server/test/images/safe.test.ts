// What safePicture makes of a picture that is in order (Q45.1804): new WebP files of the asked
// widths, turned the right way, with clean edges and with nothing of the old file in them.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createPictureMaker, type SafePicture, safePicture } from '../../src/images/safe.ts';
import {
  exif,
  gradient,
  jpegOf,
  jpegSegment,
  meanDifference,
  pixel,
  pngBomb,
  pngChunk,
  pngOf,
  pngOfRaster,
  quarters,
  type Raster,
  raster,
  readTurnedJpeg,
  readWebp,
  riff,
  vp8x,
  webpChunk,
  webpChunks,
  webpOf,
  withSegments,
} from './files.ts';

async function made(bytes: Uint8Array, widths: number[]): Promise<SafePicture> {
  const answer = await safePicture(bytes, { widths });
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}
const first = (picture: SafePicture): Uint8Array => picture.files[0]?.bytes ?? new Uint8Array();

function expectQuarters(picture: Raster): void {
  const near = (x: number, y: number, want: number[]) => {
    const got = pixel(picture, Math.floor(picture.width * x), Math.floor(picture.height * y));
    for (const [i, n] of want.entries()) expect(Math.abs((got[i] ?? 0) - n)).toBeLessThan(16);
  };
  near(0.25, 0.25, [220, 20, 20, 255]);
  near(0.75, 0.25, [20, 200, 20, 255]);
  near(0.25, 0.75, [20, 20, 220, 255]);
  near(0.75, 0.75, [240, 240, 240, 255]);
}

describe('the files', () => {
  const picture = quarters(640, 400);
  it.each([
    ['a JPEG', () => jpegOf(picture, { progressive: false, baseline: true })],
    ['a progressive JPEG', () => jpegOf(picture)],
    ['a PNG', async () => pngOfRaster(picture)],
    ['a WebP', () => webpOf(picture)],
    ['a lossless WebP', () => webpOf(picture, { lossless: 1 })],
  ])('come from %s in the asked widths, rising', async (_, file) => {
    const answer = await made(await file(), [320, 64, 200]);
    expect([answer.width, answer.height]).toEqual([640, 400]);
    expect(answer.files.map((f) => f.width)).toEqual([64, 200, 320]);
    for (const one of answer.files) {
      const back = await readWebp(one.bytes);
      expect([back.width, back.height]).toEqual([one.width, one.width * 0.625]);
      expectQuarters(back);
    }
  });

  it('are never wider than the picture, and never twice the same', async () => {
    const answer = await made(pngOfRaster(quarters(100, 50)), [2560, 100, 40, 1600]);
    expect(answer.files.map((f) => f.width)).toEqual([40, 100]);
    const narrow = await made(pngOfRaster(quarters(6, 3000)), [16]);
    expect(narrow.files.map((f) => f.width)).toEqual([6]);
    const flat = await made(pngOfRaster(quarters(3000, 4)), [16]);
    expect(await readWebp(first(flat))).toMatchObject({ width: 16, height: 1 });
  });

  it('come from every colour type of PNG', async () => {
    const palette = pngChunk('PLTE', Buffer.from([200, 0, 0, 0, 0, 200]));
    const clear = pngChunk('tRNS', Buffer.from([255, 0]));
    const cases: [number, number, Buffer[], number, number[]][] = [
      [0, 1, [], 0xff, [255, 255, 255, 255]],
      [0, 8, [], 100, [100, 100, 100, 255]],
      [2, 16, [], 100, [100, 100, 100, 255]],
      [3, 1, [palette, clear], 0, [200, 0, 0, 255]],
      [4, 16, [], 128, [128, 128, 128, 128]],
      [6, 16, [], 128, [128, 128, 128, 128]],
    ];
    for (const [colour, depth, extra, fill, want] of cases) {
      const file = pngOf(48, 48, { colour, depth, extra }, (line) => line.fill(fill));
      const got = pixel(await readWebp(first(await made(file, [48]))), 24, 24);
      for (const [i, n] of want.entries()) expect(Math.abs((got[i] ?? 0) - n)).toBeLessThan(5);
    }
  });

  it('are the same for the same picture, and the hash is over widths and bytes', async () => {
    const file = await jpegOf(gradient(500, 300));
    const [one, two] = [await made(file, [400, 100]), await made(file, [100, 400])];
    expect(two).toEqual(one);
    const hash = createHash('sha256');
    for (const { width, bytes } of one.files) {
      hash.update(Buffer.from([0, 0, width >> 8, width & 255])).update(bytes);
    }
    expect(one.sha256).toBe(hash.digest('hex'));
    expect((await made(file, [400, 101])).sha256).not.toBe(one.sha256);
  });

  it('leave the bytes of the caller alone', async () => {
    const file = pngOfRaster(quarters(64, 64));
    const before = Buffer.from(file);
    await made(file, [32]);
    expect(file.equals(before)).toBe(true);
  });
});

describe('turning', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('follows EXIF orientation %i', async (orientation) => {
    const file = withSegments(
      await jpegOf(quarters(96, 64), { quality: 95 }),
      exif(orientation, '', orientation % 2 === 0),
    );
    const want = await readTurnedJpeg(file);
    const answer = await made(file, [2560]);
    const [width, height] = orientation < 5 ? [96, 64] : [64, 96];
    expect([answer.width, answer.height]).toEqual([width, height]);
    const got = await readWebp(first(answer));
    expect([got.width, got.height]).toEqual([want.width, want.height]);
    expect(meanDifference(got, want)).toBeLessThan(6);
  });

  it('is right after a picture was made smaller first', async () => {
    const file = withSegments(await jpegOf(quarters(1200, 700)), exif(6));
    const answer = await made(file, [100]);
    expect([answer.width, answer.height]).toEqual([700, 1200]);
    const got = await readWebp(first(answer));
    expect([got.width, got.height]).toEqual([100, 171]);
    expect(pixel(got, 25, 42)[2]).toBeGreaterThan(200); // Blue, at the bottom left before.
    expect(pixel(got, 75, 42)[0]).toBeGreaterThan(200); // Red, at the top left before.
  });
});

describe('what stays behind', () => {
  const SECRET = 'GPS 52.3702 N 4.8952 E';
  const secret = Buffer.from(SECRET, 'latin1');
  const xmp = Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${SECRET}`, 'latin1');
  const profile = Buffer.from(`ICC_PROFILE\0\x01\x01${SECRET}`, 'latin1');
  it.each([
    [
      'a JPEG',
      async () =>
        Buffer.concat([
          withSegments(
            await jpegOf(quarters(80, 60)),
            exif(1, SECRET),
            jpegSegment(0xe1, xmp),
            jpegSegment(0xe2, profile),
            jpegSegment(0xfe, secret),
          ),
          secret,
        ]),
    ],
    [
      'a PNG',
      async () =>
        Buffer.concat([
          pngOfRaster(quarters(80, 60), [
            pngChunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0])),
            pngChunk('tEXt', Buffer.concat([Buffer.from('Comment\0'), secret])),
            pngChunk('iCCP', Buffer.concat([Buffer.from('p\0\0'), secret])),
            pngChunk('eXIf', secret),
          ]),
          secret,
        ]),
    ],
    [
      'a WebP',
      async () => {
        const plain = await webpOf(quarters(80, 60));
        const whole = riff(
          vp8x(80, 60, 0x2c),
          webpChunk('ICCP', profile),
          plain.subarray(12),
          webpChunk('EXIF', secret),
          webpChunk('XMP ', xmp),
        );
        return Buffer.concat([whole, secret]);
      },
    ],
  ])('is everything of %s but its pixels', async (_, file) => {
    const bytes = await file();
    expect(bytes.includes(secret)).toBe(true);
    const answer = await made(bytes, [40, 80]);
    expect(answer.files).toHaveLength(2);
    for (const one of answer.files) {
      expect(webpChunks(one.bytes)).toEqual(['VP8 ']);
      const text = Buffer.from(one.bytes).toString('latin1');
      for (const word of [SECRET, 'Exif', 'ICC', 'xmp', 'Comment'])
        expect(text).not.toContain(word);
      expectQuarters(await readWebp(one.bytes));
    }
  });
});

describe('transparent pictures', () => {
  // A white disc on transparent black, with a soft edge as drawing programs make it.
  const logo = (size: number): Raster =>
    raster(size, size, (x, y) => {
      const inside = size * 0.4 - Math.hypot(x - size / 2, y - size / 2);
      const alpha = Math.max(0, Math.min(255, Math.round((inside + 0.5) * 255)));
      return alpha === 0 ? [0, 0, 0, 0] : [255, 255, 255, alpha];
    });

  it.each([
    ['at its own size', 200, 200],
    ['made smaller', 200, 130],
    ['halved first and made smaller', 1000, 130],
  ])('a white logo keeps white edges %s', async (_, size, width) => {
    const back = await readWebp(first(await made(pngOfRaster(logo(size)), [width])));
    let edge = 0;
    let darkest = 255;
    for (let i = 0; i < back.data.length; i += 4) {
      const alpha = back.data[i + 3] as number;
      if (alpha < 24) continue;
      if (alpha < 232) edge += 1;
      darkest = Math.min(darkest, ...back.data.subarray(i, i + 3));
    }
    expect(edge).toBeGreaterThan(40);
    expect(darkest).toBeGreaterThan(235);
    expect(pixel(back, 0, 0)[3]).toBe(0);
    expect(pixel(back, width / 2, width / 2)[3]).toBe(255);
  });

  it('do not carry what was drawn under the transparent part', async () => {
    const hidden = raster(128, 128, (x, y) =>
      y < 64 ? [90, 90, 90, 255] : (x >> 3) & 1 ? [255, 255, 255, 0] : [0, 0, 0, 0],
    );
    const back = await readWebp(first(await made(pngOfRaster(hidden), [128])));
    const seen = [];
    for (let x = 4; x < 128; x += 8) seen.push(pixel(back, x, 100)[0] as number);
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(8);
  });
});

describe('the options', () => {
  const file = pngOfRaster(quarters(32, 32));
  it.each([
    [[]],
    [[100, 200, 300, 400, 500]],
    [[15]],
    [[2561]],
    [[99.5]],
    [[Number.NaN]],
    [['100']],
    [undefined],
  ])('widths %j are a TypeError', async (widths) => {
    await expect(safePicture(file, { widths: widths as number[] })).rejects.toThrow(TypeError);
  });
  it.each([-1, 60_001, 1.5, Number.NaN])('waitMs %d is a TypeError', async (waitMs) => {
    await expect(safePicture(file, { widths: [16], waitMs })).rejects.toThrow(TypeError);
  });
});

// Each of these was repaired because a file of hostile.test.ts found it (TWS18S03b).
describe('the codecs', () => {
  it('importing safe.ts reads, resolves and compiles nothing; the first call does, and once', () => {
    const script = fileURLToPath(new URL('./watch.ts', import.meta.url));
    const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script], {
      env: {},
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    const [atImport, first, later] = JSON.parse(run.stdout) as string[][];
    expect(atImport).toEqual([]);
    const count = (what: string) => first?.filter((one) => one.startsWith(what)).length;
    // Beside the module, where they lie in a hosted function, and then in the packages.
    expect([count('readFile '), count('resolve'), count('compile')]).toEqual([10, 5, 5]);
    expect(later).toEqual(['existsSync picture-worker.mjs']);
  });
});

describe('found by hostile pictures', () => {
  it('a JPEG that ends before its first pixel is broken, and is not made grey', async () => {
    const file = await jpegOf(quarters(64, 48), { baseline: true, progressive: false });
    const scan = file.indexOf(Buffer.from([0xff, 0xda]));
    const pixels = scan + 2 + file.readUInt16BE(scan + 2);
    for (const end of [scan + 2, scan + 5, pixels - 3, pixels]) {
      const answer = await safePicture(file.subarray(0, end), { widths: [64] });
      expect([end, answer]).toEqual([end, { error: 'picture_broken' }]);
    }
    // The same when a marker comes where the pixels should: the end, one behind filling, a restart,
    // a comment; or only the filling.
    for (const next of [
      '\xff\xd9',
      '\xff\xff\xff\xd9',
      '\xff\xd0',
      '\xff\xfe\0\x05<p>\xff\xd9',
      '\xff',
    ]) {
      const nothing = Buffer.concat([file.subarray(0, pixels), Buffer.from(next, 'latin1')]);
      const answer = await safePicture(nothing, { widths: [64] });
      expect([next, answer]).toEqual([next, { error: 'picture_broken' }]);
    }
    // Pixels may begin with 0xff.
    const begun = Buffer.concat([file.subarray(0, pixels), Buffer.from([0xff, 0, 0x12, 0x34])]);
    expect(await made(begun, [64])).toMatchObject({ width: 64, height: 48 });
    // What is left of a picture that has begun is shown.
    expect(await made(file.subarray(0, -40), [64])).toMatchObject({ width: 64, height: 48 });
  });

  it('the answer that the time is over comes within that time', async () => {
    const make = createPictureMaker({ workMs: 1250 });
    const start = performance.now();
    expect(await make(pngBomb(8000), { widths: [100] })).toEqual({ error: 'picture_time' });
    expect(performance.now() - start).toBeLessThan(1250);
  });
});
