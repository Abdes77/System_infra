// The package with what is around it, on small drawn pictures (seeds below 1000). How much it reads
// is measured by KIP10; here is what must always hold.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ABSENT_FRAMES, createConfirm } from '../../src/components/code-reader/confirm.ts';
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

  it('leaves the mark of a GS1 code out of a Data Matrix too', () => {
    const at = { format: 'data_matrix', module: 6, seed: 5, width: 240, height: 240 } as const;
    for (const [printed, text] of [
      ['^FNC110ABC^FNC121X7', '10ABC\u001D21X7'],
      ['\u001D10ABC', '\u001D10ABC'],
    ] as const) {
      const picture = drawCode({ ...at, text: printed }, true);
      expect(decodePixels(picture, ['data_matrix'], { kind: 'camera', attempt: 0 })).toEqual([
        { format: 'data_matrix', text },
      ]);
    }
  });

  it.each([
    // The check sign of the first four is 102, which is also the sign of a separator.
    ['C4`szG?L', 'C4`szG?L'],
    ['+:)?#1&_)-@', '+:)?#1&_)-@'],
    ['^FNC110ABC^FNC1XCO', '10ABC\u001DXCO'],
    // This one ends with a real U+001D.
    ['QCJ\u001D', 'QCJ\u001D'],
    ['AB12\u001D', 'AB12\u001D'],
    ['^FNC110ABC^FNC1', '10ABC'],
  ])('puts no separator behind a Code 128 that has none there: %j', (printed, text) => {
    const at = { module: 3, seed: 5, width: 800, height: 240 };
    const picture = drawCode({ ...at, format: 'code_128', text: printed }, true);
    expect(decodePixels(picture, ['code_128'], { kind: 'camera', attempt: 0 })).toEqual([
      { format: 'code_128', text },
    ]);
  });

  const bytes = (values: Iterable<number>) =>
    Array.from(values, (value) => `^${String(value).padStart(3, '0')}`).join('');
  const utf8 = (text: string) => bytes(new TextEncoder().encode(text));
  const latin = (text: string) => bytes(Array.from(text, (sign) => sign.charCodeAt(0)));
  const SQUARES = ['qr', 'data_matrix', 'pdf417'] as const;

  it.each<[string, string, string | null, readonly CodeFormat[]]>([
    ['UTF-8', utf8('مرحبا 中 ß'), 'مرحبا 中 ß', SQUARES],
    // So short that a Data Matrix and a PDF417 hold each byte on its own.
    ['one letter in UTF-8', utf8('é'), 'é', [...SQUARES, 'code_128']],
    ['UTF-8 that says so', `^ECI000026${utf8('é中')}`, 'é中', SQUARES],
    ['Latin letters', latin('Größe ü'), 'Größe ü', [...SQUARES, 'code_128']],
    ['Latin letters that say so', `^ECI000003${latin('25 °C')}`, '25 °C', SQUARES],
    ['Latin signs that stand alone', latin('25 °C ½ £5'), '25 °C ½ £5', SQUARES],
    // The bytes 0x80 to 0x9F: signs of windows-1252, in none of the two a control.
    [
      'a euro in Latin letters that say so',
      `^ECI000003${bytes([0x35, 0x20, 0x80])}`,
      '5 €',
      SQUARES,
    ],
    ['an apostrophe there', `^ECI000003${bytes([0x69, 0x74, 0x92, 0x73])}`, 'it’s', SQUARES],
    ['windows-1252 that says so', `^ECI000023${bytes([0x35, 0x20, 0x80])}`, '5 €', SQUARES],
    ['ASCII that says so', '^ECI000170LOT 7', 'LOT 7', ['qr', 'pdf417']],
    ['Japanese', bytes([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]), 'テスト', ['qr']],
    ['half Japanese signs', bytes([0xb1, 0xb2, 0xb3]), 'ｱｲｳ', ['qr']],
    // `don’t` in windows-1252: the package takes the sign and the letter behind it for a kanji.
    ['a windows-1252 sign alone', bytes([0x64, 0x6f, 0x6e, 0x92, 0x74]), null, ['qr']],
    ['two of them apart', `${bytes([0x93])}OK${bytes([0x94, 0x73, 0x20, 0xb0])}`, null, ['qr']],
    ['one kanji alone, which looks the same', bytes([0x92, 0x74]), null, ['qr']],
    // `l’école` and `l’élève`: there the letter behind the sign is beyond ASCII too.
    ['a sign before an accent', bytes([0x6c, 0x92, 0xe9, 0x63, 0x6f, 0x6c, 0x65]), null, ['qr']],
    [
      'a sign before an accent, and another accent',
      bytes([0x6c, 0x92, 0xe9, 0x6c, 0xe8, 0x76, 0x65]),
      null,
      ['qr'],
    ],
    ['a kanji of that sign, not behind a letter', bytes([0x35, 0x92, 0xe9, 0x35]), '5帝5', ['qr']],
    ['one with more behind it', bytes([0x41, 0x92, 0xe9, 0x8d, 0x91]), 'A帝国', ['qr']],
    ['two kanji of that kind', bytes([0x92, 0x74, 0x83, 0x65]), '稚テ', ['qr']],
    // These look like UTF-8 on the way, but are not.
    ['Chinese that says so', `^ECI000029${bytes([0xc4, 0xa3, 0xd6, 0xd0])}`, '模中', ['qr']],
    ['Chinese that does not', bytes([0xd6, 0xd0, 0xce, 0xc4]), null, ['qr']],
    ['bytes that are no text', bytes([1, 2, 0xff, 0xfe, 0x80, 9]), null, ['qr']],
    ['Arabic of a kind not read', `^ECI000024${bytes([0xe3, 0xd1])}`, null, SQUARES.slice(1)],
    ['Polish letters', `^ECI000004${bytes([0xb1, 0xe6])}`, null, SQUARES.slice(1)],
  ])('a text in %s is right or not there', (_name, printed, text, formats) => {
    for (const format of formats) {
      const module = format === 'qr' || format === 'data_matrix' ? 4 : 2;
      const picture = drawCode(
        { format, text: printed, module, seed: 5, width: 400, height: 200 },
        true,
      );
      const codes = decodePixels(picture, [format], { kind: 'camera', attempt: 0 });
      expect(codes, format).toEqual(text === null ? [] : [{ format, text }]);
    }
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

  it('reads no Code 39 with a sign covered: the rest is another code', () => {
    const picture = drawCode({ ...entryOf('code_39'), height: 90 });
    expect(decodePixels(picture, ['code_39'], PICTURE)).toHaveLength(1);
    // A sign and the gap behind it are 16 modules; before the third letter stand three signs.
    const module = 3;
    const from = Math.floor(320 - ((16 * 9 - 1) / 2) * module + 3 * 16 * module) - 1;
    for (let y = 0; y < 90; y += 1) {
      picture.data.fill(235, (y * 640 + from) * 4, (y * 640 + from + 16 * module) * 4);
    }
    expect(decodePixels(picture, ['code_39'], PICTURE)).toEqual([]);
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

  // Each a small and grainy Code 128 that the other formats are looked for in.
  it.each([
    ['lifted', 2, 4, '18442021', { text: '99371882', module: 1.4, seed: 8, turn: 6 }, 300],
    ['sharp', 10, -4, '50214921', { text: 'K625601-1', module: 1.5, seed: 79, turn: 3 }, 360],
  ] as const)(
    'a wrong bar code that %s sees from one side only does not count either',
    (light, attempt, aside, text, code, width) => {
      const entry: CodeEntry = { ...code, format: 'code_128', noise: 35, width, height: 110 };
      const picture = drawCode(entry);
      const wrong: FoundCode[] = [{ format: 'ean_8', text }];
      const [, one] = triesOf(attempt);
      expect(one.light).toBe(light);
      expect(decodeOnce(picture, NUMBERS, one)).toEqual(wrong);
      expect(decodeOnce(picture, NUMBERS, { ...one, turn: one.turn + aside })).toEqual(wrong);

      for (const { attempt: now, counts } of sceneOf(entry, NUMBERS)) {
        expect(counts).toBeNull();
        if (now === 2 * ATTEMPTS - 1) break;
      }
    },
  );

  it('a PDF417 of which nothing was seen, which the package calls AAAA, does not count', () => {
    const entry = { ...entryOf('pdf417'), height: 200 };
    const [one] = triesOf(0);
    expect(decodeOnce(drawCode({ ...entry, text: 'AAAA' }), ['pdf417'], one)).toEqual([]);
    expect(decodeOnce(drawCode({ ...entry, text: 'AAAB' }), ['pdf417'], one)).toHaveLength(1);
  });

  it.each([
    [0, 0],
    [47, 0],
    [100, 0],
    [160, 0],
    // It comes into view when the likely angles have just been looked at.
    [0, 3],
  ])('an EAN-13 turned by %i degrees counts within 1.5 s, from attempt %i', (turn, from) => {
    const entry = { ...entryOf('ean_13'), module: 3, turn };
    for (const { at, counts } of sceneOf(entry, ['ean_13'], from)) {
      expect(at).toBeLessThanOrEqual(1500);
      if (!counts) continue;
      expect(counts).toEqual({ format: 'ean_13', text: '0212345678909' });
      break;
    }
  });
});

describe('a code that lies still counts once while it is in view', () => {
  const FRAMES = 40;
  it.each<[CodeFormat, number]>([
    ['pdf417', 0],
    ['pdf417', 20],
    ['code_128', 0],
    ['code_128', 47],
    ['ean_13', 0],
    ['data_matrix', 0],
  ])('%s turned by %i degrees', (format, turn) => {
    const small = { module: 3, width: 480, height: 480 };
    const picture = drawCode({ ...entryOf(format), ...small, turn });
    const decode = createDecoder();
    // The same picture and the same attempt give the same answer, so each is read once.
    const read = new Map<number, FoundCode[]>();
    const answerOf = (attempt: number) => {
      const codes = read.get(attempt) ?? decode(picture, [format], { kind: 'camera', attempt });
      read.set(attempt, codes);
      return codes;
    };
    for (const beat of [150, 250, 400, 700]) {
      const [turns, confirm] = [createTurns(), createConfirm()];
      const counted: string[] = [];
      for (let frame = 0; frame < FRAMES; frame += 1) {
        const codes = answerOf(turns.next());
        turns.read(codes);
        const code = confirm(codes, frame * beat);
        if (code) counted.push(code.text);
      }
      expect(counted, `${beat} ms a frame`).toEqual([CODES[format].text]);
    }
  });
});

describe('two codes that lie still count once each while they are in view', () => {
  const SIDE = 480;
  /** Two pictures beside each other. */
  function beside(...entries: CodeEntry[]) {
    const width = SIDE * entries.length;
    const data = new Uint8ClampedArray(width * SIDE * 4);
    entries
      .map((one) => drawCode(one))
      .forEach((one, place) => {
        for (let y = 0; y < SIDE; y += 1) {
          const row = one.data.subarray(y * SIDE * 4, (y + 1) * SIDE * 4);
          data.set(row, (y * width + place * SIDE) * 4);
        }
      });
    return { data, width, height: SIDE };
  }
  const small = { module: 3, width: SIDE, height: SIDE };
  const EAN = { ...entryOf('ean_13'), ...small };

  it.each<[string, CodeEntry, CodeEntry]>([
    [
      'a QR code, which nearly every angle reads, and an EAN-13',
      { ...entryOf('qr'), ...small },
      EAN,
    ],
    ['a QR code and a PDF417', { ...entryOf('qr'), ...small }, { ...entryOf('pdf417'), ...small }],
    [
      'two EAN-13 at a right angle, which no attempt reads together',
      EAN,
      { ...EAN, text: '4006381333931', turn: 90 },
    ],
  ])('%s', (_name, one, two) => {
    const picture = beside(one, two);
    const formats = [...new Set([one.format, two.format])];
    const decode = createDecoder();
    const read = new Map<number, FoundCode[]>();
    const answerOf = (attempt: number) => {
      const way = attempt % (2 * ATTEMPTS);
      const codes = read.get(way) ?? decode(picture, formats, { kind: 'camera', attempt: way });
      read.set(way, codes);
      return codes;
    };
    for (const beat of [150, 250, 400, 700]) {
      const [turns, confirm] = [createTurns(), createConfirm(ABSENT_FRAMES)];
      const counted: string[] = [];
      for (let frame = 0; frame < 200; frame += 1) {
        const codes = answerOf(turns.next());
        turns.read(codes);
        const code = confirm(codes, frame * beat);
        if (code) counted.push(code.text);
      }
      expect(counted.sort(), `${beat} ms a frame`).toEqual([one.text, two.text].sort());
    }
  });
});
