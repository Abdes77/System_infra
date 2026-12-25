// The cutting of JPEG and PNG pictures for the assistant (TAS9 design D13): what is kept, what is
// cut, the codes, pictures made to do harm, and that nothing marked in a photo reaches the copy.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type CutPicture,
  cutPicture,
  MAX_PICTURE_BYTES,
  MAX_PICTURE_SIDE,
  type PictureCode,
} from '../../src/assistant/files/pictures.ts';
import {
  chunk,
  exif,
  fixture,
  header,
  hostilePictures,
  insert,
  largeJpeg,
  MARK,
  markers,
  PNG_SIGNATURE,
  photos,
  segment,
  tiff,
} from './hostile.ts';

const jpeg = fixture('small.jpg');
const png = fixture('small.png');

function copyOf(bytes: Uint8Array): Buffer {
  const result = cutPicture(bytes);
  if (!result.ok) throw new Error(`no copy: ${result.code}`);
  return Buffer.from(result.bytes);
}

const codeOf = (bytes: Uint8Array): PictureCode | 'ok' => {
  const result: CutPicture = cutPicture(bytes);
  return result.ok ? 'ok' : result.code;
};

const at = (picture: Buffer, marker: number): number =>
  (markers(picture).find((m) => m.marker === marker) as { at: number }).at;

/** The JPEG with other numbers in its frame header. */
function framed(change: (bytes: Buffer, frame: number) => void): Buffer {
  const bytes = Buffer.from(jpeg);
  change(bytes, at(jpeg, 0xc0));
  return bytes;
}

const sized = (width: number, height: number): Buffer =>
  framed((bytes, frame) => {
    bytes.writeUInt16BE(height, frame + 5);
    bytes.writeUInt16BE(width, frame + 7);
  });

const pngSized = (width: number, height: number): Buffer =>
  Buffer.concat([PNG_SIGNATURE, header(width, height), png.subarray(33)]);

describe('what a copy is', () => {
  it.each([
    ['small.jpg', 'image/jpeg'],
    ['progressive.jpg', 'image/jpeg'],
    ['restart.jpg', 'image/jpeg'],
    ['small.png', 'image/png'],
  ])('a clean %s is copied byte for byte', (name, mediaType) => {
    const bytes = fixture(name);
    const result = cutPicture(bytes);
    expect(result).toMatchObject({ ok: true, mediaType, width: 64, height: 48 });
    expect(copyOf(bytes).equals(bytes)).toBe(true);
  });

  it('is new memory, and reads a view that does not start at 0', () => {
    const shifted = Buffer.concat([Buffer.from('xxx'), jpeg]).subarray(3);
    const result = cutPicture(shifted);
    expect(result.ok && result.bytes.buffer !== shifted.buffer).toBe(true);
    expect(copyOf(shifted).equals(jpeg)).toBe(true);
  });

  it('keeps a colour profile in parts, each number once', () => {
    const part = (number: number, count: number, data: string) =>
      segment(0xe2, `ICC_PROFILE\0${String.fromCharCode(number, count)}${data}`);
    const kept = [part(1, 2, 'first'), part(2, 2, 'second')];
    const cut = [
      part(1, 2, 'again'),
      part(3, 2, 'beyond'),
      part(0, 2, 'zero'),
      part(1, 3, 'other'),
    ];
    const where = at(jpeg, 0xdb);
    expect(copyOf(insert(jpeg, where, ...kept, ...cut)).equals(insert(jpeg, where, ...kept))).toBe(
      true,
    );
  });

  it('keeps the first Adobe segment with its flags as 0', () => {
    const adobe = (flags: string) => segment(0xee, `Adobe\0\x64${flags}\x01`);
    const copy = copyOf(insert(jpeg, 2, adobe('\x80\x01\xc0\x02'), adobe('abcd')));
    expect(copy.equals(insert(jpeg, 2, adobe('\0\0\0\0')))).toBe(true);
  });

  it('writes JFIF again without its thumbnail', () => {
    const start = 'JFIF\0\x01\x02\x01\0\x48\0\x48';
    const thumbed = Buffer.concat([
      jpeg.subarray(0, 2),
      segment(0xe0, `${start}\x01\x01rgb`),
      jpeg.subarray(at(jpeg, 0xdb)),
    ]);
    const expected = Buffer.concat([
      jpeg.subarray(0, 2),
      segment(0xe0, `${start}\0\0`),
      jpeg.subarray(at(jpeg, 0xdb)),
    ]);
    expect(copyOf(thumbed).equals(expected)).toBe(true);
  });

  it('keeps the PNG chunks that show the picture, each once', () => {
    const kept = [
      chunk('PLTE', 'rgbrgb'),
      chunk('tRNS', '\0'),
      chunk('gAMA', '\0\0\xb1\x8f'),
      chunk('sRGB', '\0'),
      chunk('iCCP', 'name\0\0data'),
      chunk('pHYs', '\0\0\x0b\x13\0\0\x0b\x13\x01'),
    ];
    const twice = insert(png, 33, ...kept, ...kept);
    expect(copyOf(twice).equals(insert(png, 33, ...kept))).toBe(true);
  });
});

describe('the codes', () => {
  it('judges the kind by the first bytes', () => {
    for (const bytes of ['', 'GIF89a..', 'RIFF\0\0\0\0WEBPVP8 ', '%PDF-1.7', '\xff\xd8', 'PNG']) {
      expect(codeOf(Buffer.from(bytes, 'latin1'))).toBe('picture_kind');
    }
  });

  it('refuses other kinds of frame', () => {
    for (const marker of [0xc3, 0xc5, 0xc7, 0xc9, 0xca, 0xcf]) {
      expect(codeOf(framed((bytes, frame) => bytes.writeUInt8(marker, frame + 1)))).toBe(
        'picture_kind',
      );
    }
    for (const marker of [0xc1, 0xc2]) {
      expect(codeOf(framed((bytes, frame) => bytes.writeUInt8(marker, frame + 1)))).toBe('ok');
    }
  });

  it('refuses a frame that cannot be', () => {
    const frame = at(jpeg, 0xc0);
    const second = jpeg.subarray(frame, frame + 2 + jpeg.readUInt16BE(frame + 2));
    expect(codeOf(insert(jpeg, frame, second))).toBe('damaged');
    expect(codeOf(sized(0, 48))).toBe('damaged');
    expect(codeOf(sized(64, 0))).toBe('damaged');
    expect(codeOf(framed((b, f) => b.writeUInt8(12, f + 4)))).toBe('damaged');
    expect(codeOf(framed((b, f) => b.writeUInt8(2, f + 9)))).toBe('damaged');
    expect(codeOf(insert(jpeg, 2, segment(0xda, '\x01\x01\0\0?\0')))).toBe('damaged');
  });

  it('refuses a JPEG that is not whole', () => {
    expect(codeOf(jpeg.subarray(0, jpeg.length - 2))).toBe('damaged');
    expect(codeOf(Buffer.concat([jpeg.subarray(0, at(jpeg, 0xda)), jpeg.subarray(-2)]))).toBe(
      'damaged',
    );
    expect(codeOf(insert(jpeg, 2, Buffer.from([0xff, 0xfe, 0xff, 0xff])))).toBe('damaged');
    expect(codeOf(insert(jpeg, at(jpeg, 0xdb), Buffer.from('junk')))).toBe('damaged');
  });

  it('lets nothing ride along in a table segment', () => {
    expect(codeOf(insert(jpeg, 2, segment(0xdb, `\0${'q'.repeat(64)}junk`)))).toBe('damaged');
    expect(codeOf(insert(jpeg, 2, segment(0xc4, `\0${'\0'.repeat(16)}junk`)))).toBe('damaged');
    expect(codeOf(insert(jpeg, 2, segment(0xdd, '\0\x01junk')))).toBe('damaged');
  });

  it('refuses a PNG that is not whole or not sound', () => {
    expect(codeOf(png.subarray(0, png.length - 12))).toBe('damaged');
    expect(codeOf(Buffer.concat([png.subarray(0, 33), png.subarray(-12)]))).toBe('damaged');
    expect(codeOf(insert(png, 33, header(64, 48)))).toBe('damaged');
    expect(codeOf(insert(png, 8, chunk('CgBI', 'abcd')))).toBe('damaged');
    for (const offset of [29, png.length - 13, png.length - 1]) {
      const bytes = Buffer.from(png);
      bytes[offset] = (bytes[offset] as number) ^ 1;
      expect(codeOf(bytes)).toBe('damaged');
    }
    expect(codeOf(pngSized(0, 48))).toBe('damaged');
  });

  it('limits the longest side', () => {
    expect(codeOf(sized(MAX_PICTURE_SIDE, MAX_PICTURE_SIDE))).toBe('ok');
    expect(codeOf(sized(MAX_PICTURE_SIDE + 1, 1))).toBe('picture_too_large');
    expect(codeOf(sized(1, MAX_PICTURE_SIDE + 1))).toBe('picture_too_large');
    expect(codeOf(pngSized(MAX_PICTURE_SIDE, MAX_PICTURE_SIDE))).toBe('ok');
    expect(codeOf(pngSized(MAX_PICTURE_SIDE + 1, 1))).toBe('picture_too_large');
    expect(codeOf(pngSized(1, 0xffffffff))).toBe('picture_too_large');
  });

  it('limits the copy, not the file', () => {
    const frame = largeJpeg(0).length;
    expect(copyOf(largeJpeg(MAX_PICTURE_BYTES - frame)).length).toBe(MAX_PICTURE_BYTES);
    expect(codeOf(largeJpeg(MAX_PICTURE_BYTES - frame + 1))).toBe('picture_too_large');
    const padded = Buffer.concat([jpeg, Buffer.alloc(MAX_PICTURE_BYTES)]);
    expect(copyOf(padded).equals(jpeg)).toBe(true);
  });

  it.each([false, true])('refuses a turned picture (little endian: %s)', (little) => {
    for (let orientation = 2; orientation <= 8; orientation++) {
      expect(codeOf(insert(jpeg, 2, exif({ little, orientation })))).toBe('picture_turned');
      expect(codeOf(insert(png, 33, chunk('eXIf', tiff({ little, orientation }))))).toBe(
        'picture_turned',
      );
    }
    for (const orientation of [0, 1, 9, 0x0600]) {
      expect(codeOf(insert(jpeg, 2, exif({ little, orientation })))).toBe('ok');
      expect(codeOf(insert(png, 33, chunk('eXIf', tiff({ little, orientation }))))).toBe('ok');
    }
  });

  it('reads the first Exif block only, wherever it stands', () => {
    const turned = exif({ orientation: 6 });
    expect(codeOf(insert(jpeg, at(jpeg, 0xda), turned))).toBe('picture_turned');
    expect(codeOf(insert(jpeg, 2, exif(), turned))).toBe('ok');
    expect(codeOf(insert(jpeg, 2, segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0'), turned))).toBe(
      'picture_turned',
    );
  });

  it('says a code and nothing else', () => {
    for (const bytes of [sized(9000, 1), jpeg.subarray(0, 40), Buffer.from(MARK)]) {
      expect(Object.keys(cutPicture(bytes))).toEqual(['ok', 'code']);
    }
    const source = readFileSync(
      new URL('../../src/assistant/files/pictures.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toMatch(/console|Error\(|\blog\w*\(/);
  });
});

describe('hostile pictures', () => {
  it('each ends in a code or a valid copy, none throws, none takes over 2 s', () => {
    let count = 0;
    for (const { name, bytes } of hostilePictures()) {
      count++;
      const start = performance.now();
      const result = cutPicture(bytes);
      expect(performance.now() - start, name).toBeLessThan(2000);
      if (!result.ok) {
        expect(['picture_too_large', 'picture_turned', 'picture_kind', 'damaged'], name).toContain(
          result.code,
        );
        continue;
      }
      expect(result.bytes.length, name).toBeLessThanOrEqual(MAX_PICTURE_BYTES);
      expect(Math.max(result.width, result.height), name).toBeLessThanOrEqual(MAX_PICTURE_SIDE);
      expect(copyOf(result.bytes).equals(result.bytes), name).toBe(true);
    }
    expect(count).toBeGreaterThanOrEqual(120);
  }, 60_000);

  it('the whole set grows the memory of a process by at most 128 MB', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        fileURLToPath(new URL('./fixtures/memory.ts', import.meta.url)),
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 },
    );
    const { count, grown } = JSON.parse(out) as { count: number; grown: number };
    expect(count).toBeGreaterThanOrEqual(120);
    console.log(`KTAS9C picture memory ${(grown / 2 ** 20).toFixed(1)} MB over ${count} pictures`);
    expect(grown).toBeLessThanOrEqual(128 * 2 ** 20);
  }, 90_000);
});

describe('photos with things that must not leave', () => {
  const made = photos();

  it('are 40 and each holds marked texts', () => {
    expect(made).toHaveLength(40);
    for (const photo of made)
      expect(Buffer.from(photo.bytes).includes(MARK), photo.name).toBe(true);
  });

  it('no copy holds a marker; tables and picture data are the original ones', () => {
    for (const { name, bytes, clean } of made) {
      const copy = copyOf(bytes);
      expect(copy.includes(MARK), name).toBe(false);
      // The clean picture has its header, tables and data only, so this is byte for byte.
      expect(copy.equals(clean), name).toBe(true);
      expect(copyOf(copy).equals(copy), name).toBe(true);
    }
  });

  it('prints the time of a photo of 1.5 MB', () => {
    const photo = insert(largeJpeg(1_500_000), 2, exif({ mark: MARK }));
    const times = Array.from({ length: 50 }, () => {
      const start = performance.now();
      cutPicture(photo);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    expect(codeOf(photo)).toBe('ok');
    console.log(`KTAS9C picture p95 ${(times[47] as number).toFixed(2)} ms`);
  });
});
