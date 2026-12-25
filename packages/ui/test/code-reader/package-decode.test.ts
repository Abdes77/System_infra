// The package with what is around it, on small drawn pictures (seeds below 1000). How much it reads
// is measured by KIP10; here is what must always hold.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createConfirm } from '../../src/components/code-reader/confirm.ts';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/formats.ts';
import {
  ATTEMPTS,
  createDecoder,
  decodeOnce,
  decodePixels,
  LONGEST_SIDE,
  triesOf,
} from '../../src/components/code-reader/package/decode.ts';
import { createTurns } from '../../src/components/code-reader/package/turns.ts';
import type { CodeFormat, FoundCode } from '../../src/components/code-reader/types.ts';
import { type CodeEntry, drawCode, drawEmpty, type EmptyEntry } from './support/pictures.ts';

const PICTURE = { kind: 'picture' } as const;
const SIZE = { width: 640, height: 480 };
const CODES: Record<CodeFormat, Pick<CodeEntry, 'text' | 'module'>> = {
  qr: { text: 'https://unit.example.test/a/7?lot=B', module: 5 },
  data_matrix: { text: 'PART-5521-C', module: 7 },
  // It begins with digits, which the package alone reads only with nothing dark before the code.
  code_128: { text: '20417-0098', module: 3 },
  code_39: { text: 'RACK-12', module: 3 },
  // It begins with 0 and must not come back as a UPC-A of 12 digits.
  ean_13: { text: '0212345678909', module: 4 },
  ean_8: { text: '20123451', module: 5 },
  pdf417: { text: 'PALLET 0044', module: 3 },
};
const entryOf = (format: CodeFormat): CodeEntry => ({
  format,
  seed: 11,
  ...SIZE,
  ...CODES[format],
});

const said: unknown[][] = [];
beforeAll(() => {
  for (const way of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, way).mockImplementation((...all) => said.push(all));
  }
});
afterAll(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  expect(said).toEqual([]);
});

describe.each(SUPPORTED_FORMATS)('%s', (format) => {
  const right = [{ format, text: CODES[format].text }];
  const straight = drawCode(entryOf(format));

  it('straight, with every format asked for', () => {
    expect(decodePixels(straight, SUPPORTED_FORMATS, PICTURE)).toEqual(right);
  });

  it.each([
    ['turned by 20 degrees', { turn: 20 }],
    ['turned by 90 degrees', { turn: 90 }],
    ['in shade', { shade: 0.6, shadeTurn: 30 }],
  ])('%s', (_name, look) => {
    const picture = drawCode({ ...entryOf(format), ...look });
    expect(decodePixels(picture, [format], PICTURE)).toEqual(right);
  });

  it('gives nothing while only others are asked for', () => {
    const others = SUPPORTED_FORMATS.filter((one) => one !== format);
    // The attempts that look at a straight code: not turned, in each light.
    for (const attempt of [0, 8]) {
      const camera = { kind: 'camera', attempt } as const;
      expect(decodePixels(straight, others, camera)).toEqual([]);
    }
    expect(decodePixels(straight, [format], { kind: 'camera', attempt: 0 })).toEqual(right);
  });
});

describe('a picture without a code', () => {
  it.each<Omit<EmptyEntry, 'seed'>>([
    { shows: 'text', module: 3 },
    { shows: 'text', module: 2, turn: 15, shade: 0.5, shadeTurn: 40 },
    { shows: 'grid', module: 3, turn: 8 },
    { shows: 'stripes', module: 2 },
    { shows: 'stripes', module: 3, turn: 30, noise: 8 },
    { shows: 'noise', module: 2 },
    { shows: 'noise', module: 3, blur: 0.4 },
    { shows: 'surface', module: 4 },
  ])('$shows, $module', (entry) => {
    const picture = drawEmpty({ ...entry, seed: 77, width: 224, height: 168 });
    expect(decodePixels(picture, SUPPORTED_FORMATS, PICTURE)).toEqual([]);
  });

  it('of no size to speak of', () => {
    for (const [width, height] of [
      [1, 1],
      [3, 200],
      [200, 3],
    ] as const) {
      const data = new Uint8ClampedArray(width * height * 4);
      expect(decodePixels({ data, width, height }, SUPPORTED_FORMATS, PICTURE)).toEqual([]);
    }
  });
});

describe('the answer', () => {
  it('is the same for the same picture, whatever was read before it', () => {
    const small = { module: 2, width: 360, height: 270 };
    const picture = drawCode({ ...entryOf('code_39'), ...small, turn: 24, noise: 10 });
    const first = decodePixels(picture, SUPPORTED_FORMATS, PICTURE);
    expect(first).toEqual([{ format: 'code_39', text: 'RACK-12' }]);
    const decode = createDecoder();
    decode(drawCode(entryOf('qr')), ['qr'], PICTURE);
    expect(decode(picture, SUPPORTED_FORMATS, PICTURE)).toEqual(first);
    expect(decode(picture, SUPPORTED_FORMATS, PICTURE)).toEqual(first);
  });

  it('is nothing when the clock stopped it; the clock is asked before each try', () => {
    const picture = drawCode({ ...entryOf('ean_8'), turn: 45 });
    expect(decodePixels(picture, ['ean_8'], { ...PICTURE, stop: () => true })).toEqual([]);
    const stop = vi.fn(() => stop.mock.calls.length > 3);
    expect(decodePixels(picture, ['ean_8'], { ...PICTURE, stop })).toEqual([]);
    expect(stop).toHaveBeenCalledTimes(4);
    const both = vi.fn(() => false);
    decodePixels(picture, ['ean_8'], { kind: 'camera', attempt: 0, stop: both });
    expect(both).toHaveBeenCalledTimes(2);
  });

  it('keeps the separators of a GS1 code and leaves the mark of the package out', () => {
    const straight = { kind: 'camera', attempt: 0 } as const;
    const at = { module: 3, seed: 5, width: 640, height: 240 };
    const gs1 = drawCode({ ...at, format: 'code_128', text: '^FNC110ABC^FNC121X7' }, true);
    expect(decodePixels(gs1, ['code_128'], straight)).toEqual([
      { format: 'code_128', text: '10ABC\u001D21X7' },
    ]);
    // A code that itself begins like the mark.
    const like = drawCode({ ...at, format: 'code_128', text: ']C1-7' });
    expect(decodePixels(like, ['code_128'], straight)).toEqual([
      { format: 'code_128', text: ']C1-7' },
    ]);
  });

  it('takes no EAN from between bars that stand close to it', () => {
    const at = { module: 4, seed: 5, width: 640, height: 240 };
    const straight = { kind: 'camera', attempt: 0 } as const;
    const picture = drawCode({ ...at, format: 'ean_8', text: '20123451' });
    expect(decodePixels(picture, ['ean_8'], straight)).toHaveLength(1);
    // A bar 4 modules before the first one: the package alone is content with 3.
    const before = 320 - (67 / 2) * at.module - 4 * at.module;
    for (let y = 0; y < at.height; y += 1) {
      for (let x = before - 8; x < before; x += 1)
        picture.data.fill(25, (y * 640 + x) * 4, (y * 640 + x) * 4 + 3);
    }
    expect(decodePixels(picture, ['ean_8'], straight)).toEqual([]);
  });

  it('uses the same few buffers for every frame', () => {
    const decode = createDecoder();
    const picture = drawEmpty({ shows: 'surface', module: 4, seed: 6, width: 200, height: 150 });
    let large = 0;
    const Real = Uint8ClampedArray;
    vi.stubGlobal(
      'Uint8ClampedArray',
      new Proxy(Real, {
        construct(target, all: [number]) {
          if (all[0] >= 200 * 150) large += 1;
          return new target(...all);
        },
      }),
    );
    try {
      for (let frame = 0; frame < ATTEMPTS; frame += 1) {
        decode(picture, SUPPORTED_FORMATS, { kind: 'camera', attempt: frame });
      }
    } finally {
      vi.unstubAllGlobals();
    }
    // The picture, turned and with its light changed: each may grow while the angles are new.
    expect(large).toBeGreaterThan(2);
    expect(large).toBeLessThanOrEqual(12);
  });

  it('looks at no picture larger than 1,280 pixels on the page or in the worker', () => {
    expect(LONGEST_SIDE).toBe(1280);
  });
});

/** The frames of a camera that sees the same picture all the time, 150 ms apart, as the worker. */
function* sceneOf(entry: CodeEntry | EmptyEntry, formats: readonly CodeFormat[], from = 0) {
  const picture = 'text' in entry ? drawCode(entry) : drawEmpty(entry);
  const decode = createDecoder();
  const [turns, confirm] = [createTurns(), createConfirm()];
  for (let skipped = 0; skipped < from; skipped += 1) turns.next();
  for (let at = 0; ; at += 150) {
    const attempt = turns.next();
    const codes = decode(picture, formats, { kind: 'camera', attempt });
    turns.read(codes);
    yield { at, attempt, counts: confirm(codes, at) };
  }
}

describe('a scene that lies still', () => {
  const NUMBERS: CodeFormat[] = ['ean_13', 'ean_8'];
  // One of the 999 pictures searched (seeds 1 to 999, stripes, noise and text by turns).
  const at = { width: 400, height: 300 };
  const stripes: EmptyEntry = { shows: 'stripes', module: 2, seed: 795, ...at };

  it('a wrong bar code that every frame shows does not count', () => {
    const picture = drawEmpty(stripes);
    const wrong: FoundCode[] = [{ format: 'ean_8', text: '68902902' }];
    const [one] = triesOf(2);
    expect(decodeOnce(picture, NUMBERS, one)).toEqual(wrong);

    for (const { attempt, counts } of sceneOf(stripes, NUMBERS)) {
      expect(counts).toBeNull();
      if (attempt === 2 * ATTEMPTS - 1) break;
    }
  });

  it.each([0, 47, 100, 160])('an EAN-13 turned by %i degrees counts within 1.5 s', (turn) => {
    const entry = { ...entryOf('ean_13'), module: 3, turn };
    for (const { at, counts } of sceneOf(entry, ['ean_13'])) {
      expect(at).toBeLessThanOrEqual(1500);
      if (!counts) continue;
      expect(counts).toEqual({ format: 'ean_13', text: '0212345678909' });
      break;
    }
  });
});
