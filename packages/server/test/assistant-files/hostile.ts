// Generators of pictures made to do harm, and of small photos full of things that must not leave
// (TAS9S02). Everything is seeded or fixed, so every run sees the same bytes. Node runs this file
// with type stripping in the memory test: keep it to erasable TypeScript.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

export interface Case {
  name: string;
  bytes: Uint8Array;
}

export const fixture = (name: string): Buffer =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const text = (value: string): Buffer => Buffer.from(value, 'latin1');
const be16 = (n: number): Buffer => Buffer.from([(n >> 8) & 0xff, n & 0xff]);
const be32 = (n: number): Buffer =>
  Buffer.concat([be16(Math.floor(n / 0x10000)), be16(n % 0x10000)]);

// JPEG

/** A marker segment with its length. */
export const segment = (marker: number, body: Uint8Array | string): Buffer => {
  const data = typeof body === 'string' ? text(body) : body;
  return Buffer.concat([Buffer.from([0xff, marker]), be16(data.length + 2), data]);
};

/** Where the segment markers after `SOI` stand in a sound JPEG, `EOI` last. */
export function markers(jpeg: Buffer): { marker: number; at: number }[] {
  const found: { marker: number; at: number }[] = [];
  let at = 2;
  while (at < jpeg.length) {
    const marker = jpeg[at + 1] as number;
    found.push({ marker, at });
    if (marker === 0xd9) break;
    at += 2 + jpeg.readUInt16BE(at + 2);
    if (marker !== 0xda) continue;
    while (
      !(jpeg[at] === 0xff && jpeg[at + 1] !== 0 && ((jpeg[at + 1] as number) & 0xf8) !== 0xd0)
    ) {
      at++;
    }
  }
  return found;
}

export const insert = (into: Buffer, at: number, ...parts: Uint8Array[]): Buffer =>
  Buffer.concat([into.subarray(0, at), ...parts, into.subarray(at)]);

export interface ExifOptions {
  little?: boolean;
  orientation?: number;
  /** Texts for maker, model, place and thumbnail. */
  mark?: string;
}

/** A TIFF block as cameras write it: IFD0 with maker, model, orientation, a GPS IFD, a thumbnail. */
export function tiff({ little = false, orientation = 1, mark = 'x' }: ExifOptions = {}): Buffer {
  const n16 = (n: number) => {
    const b = Buffer.alloc(2);
    if (little) b.writeUInt16LE(n);
    else b.writeUInt16BE(n);
    return b;
  };
  const n32 = (n: number) => {
    const b = Buffer.alloc(4);
    if (little) b.writeUInt32LE(n);
    else b.writeUInt32BE(n);
    return b;
  };
  const entry = (tag: number, type: number, count: number, value: Buffer) =>
    Buffer.concat([n16(tag), n16(type), n32(count), value]);
  const maker = text(`${mark}-maker\0`);
  const model = text(`${mark}-model\0`);
  const place = text(`${mark}-place\0`);
  const thumbnail = Buffer.concat([text(`\xff\xd8${mark}-thumbnail`), Buffer.from([0xff, 0xd9])]);
  const ifd0 = 8;
  const gps = ifd0 + 2 + 4 * 12 + 4;
  const ifd1 = gps + 2 + 12 + 4;
  const data = ifd1 + 2 + 2 * 12 + 4;
  return Buffer.concat([
    text(little ? 'II' : 'MM'),
    n16(42),
    n32(ifd0),
    n16(4),
    entry(0x010f, 2, maker.length, n32(data)),
    entry(0x0110, 2, model.length, n32(data + maker.length)),
    entry(0x0112, 3, 1, Buffer.concat([n16(orientation), n16(0)])),
    entry(0x8825, 4, 1, n32(gps)),
    n32(ifd1),
    n16(1),
    entry(0x001b, 7, place.length, n32(data + maker.length + model.length)),
    n32(0),
    n16(2),
    entry(0x0201, 4, 1, n32(data + maker.length + model.length + place.length)),
    entry(0x0202, 4, 1, n32(thumbnail.length)),
    n32(0),
    maker,
    model,
    place,
    thumbnail,
  ]);
}

export const exif = (options: ExifOptions = {}): Buffer =>
  segment(0xe1, Buffer.concat([text('Exif\0\0'), tiff(options)]));

// PNG

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const chunk = (type: string, body: Uint8Array | string): Buffer => {
  const data = typeof body === 'string' ? text(body) : body;
  const named = Buffer.concat([text(type), data]);
  return Buffer.concat([be32(data.length), named, be32(crc32(named))]);
};

export const header = (width: number, height: number): Buffer =>
  chunk('IHDR', Buffer.concat([be32(width), be32(height), Buffer.from([8, 2, 0, 0, 0])]));

// Photos full of markers

export const MARK = 'KTAS9-SECRET';

export interface Photo extends Case {
  /** The clean picture the photo was made from: what its copy must be, byte for byte. */
  clean: Buffer;
}

function jpegPhoto(name: string, index: number): Photo {
  const clean = fixture(name);
  const mark = `${MARK}-${index}`;
  // The JFIF segment again with a 2 by 2 thumbnail that holds the marker.
  const jfif = markers(clean)[0] as { marker: number; at: number };
  const jfifLength = clean.readUInt16BE(jfif.at + 2);
  const thumbnail = Buffer.from(`${mark}-jfif`.padEnd(3 * 4 * 8, '.').slice(0, 12));
  const withThumbnail = segment(
    0xe0,
    Buffer.concat([clean.subarray(jfif.at + 4, jfif.at + 16), Buffer.from([2, 2]), thumbnail]),
  );
  const extras = [
    exif({ little: index % 2 === 0, orientation: index % 3 === 0 ? 0 : 1, mark }),
    segment(0xe1, `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${mark}-xmp</x:xmpmeta>`),
    segment(0xed, `Photoshop 3.0\x008BIM${mark}-iptc`),
    segment(0xfe, `${mark}-comment`),
    segment(0xe2, `MPF\0II*\0${mark}-mpf`),
    segment(0xe0, `JFXX\0\x10${mark}-jfxx`),
    segment(0xe0, `JFIF\0\x01\x02\0\0\x01\0\x01\0\0${mark}-second-jfif`),
    segment(0xee, `Adobe-${mark}-long`),
    segment(0xe2, `ICC_PROFILE-${mark}`),
    exif({ mark: `${mark}-second` }),
  ];
  // Some extras before the first table, some before a later marker (between scans when
  // the picture has several), with fill bytes before them.
  const found = markers(clean).slice(1);
  const later = (found[1 + (index % (found.length - 1))] as { at: number }).at;
  const split = 1 + (index % (extras.length - 1));
  const late = insert(clean, later, ...extras.slice(split), Buffer.from([0xff, 0xff, 0xff]));
  const early = insert(late, jfif.at + 2 + jfifLength, ...extras.slice(0, split));
  const thumbed = Buffer.concat([
    early.subarray(0, jfif.at),
    withThumbnail,
    early.subarray(jfif.at + 2 + jfifLength),
  ]);
  const after = Buffer.concat([exif({ mark }), text(`${mark}-after-the-end`)]);
  return { name: `${name}#${index}`, clean, bytes: Buffer.concat([thumbed, after]) };
}

function pngPhoto(index: number): Photo {
  const clean = fixture('small.png');
  const mark = `${MARK}-${index}`;
  const extras = [
    chunk('eXIf', tiff({ little: index % 2 === 0, mark })),
    chunk('tEXt', `Comment\0${mark}-comment`),
    chunk('zTXt', `Raw profile type iptc\0\0${mark}-iptc`),
    chunk('iTXt', `XML:com.adobe.xmp\0\0\0\0\0${mark}-xmp`),
    chunk('tIME', `${mark}-time`),
    chunk('acTL', `${mark}-animation`),
    chunk('fdAT', `${mark}-frame`),
    chunk('idat', `${mark}-lower-case`),
    chunk('prVt', `${mark}-private`),
    chunk('gAMA', `${mark}-long-gamma`),
    chunk('pHYs', `${mark}-long-size`),
  ];
  const end = clean.length - 12;
  const split = 1 + (index % (extras.length - 1));
  const late = insert(clean, end, ...extras.slice(split));
  const bytes = insert(late, 33, ...extras.slice(0, split));
  return {
    name: `small.png#${index}`,
    clean,
    bytes: Buffer.concat([bytes, chunk('tEXt', `${mark}-after-the-end`), text(mark)]),
  };
}

/** 40 photos: 30 JPEG (baseline, progressive, with restart markers) and 10 PNG. */
export function photos(): Photo[] {
  const jpegs = ['small.jpg', 'progressive.jpg', 'restart.jpg'];
  return Array.from({ length: 40 }, (_, i) =>
    i < 30 ? jpegPhoto(jpegs[i % 3] as string, i) : pngPhoto(i),
  );
}

/** A JPEG with about `size` bytes of scan data: the header of the small one, seeded data. */
export function largeJpeg(size: number, seed = 1): Buffer {
  const small = fixture('small.jpg');
  const scan = markers(small).find((m) => m.marker === 0xda) as { at: number };
  const start = scan.at + 2 + small.readUInt16BE(scan.at + 2);
  const next = seeded(seed);
  const data = Buffer.alloc(size);
  for (let i = 0; i < size; i++) {
    const value = Math.floor(next() * 256);
    data[i] = value === 0xff && i + 1 < size ? 0xff : value % 0xff;
    if (data[i] === 0xff) data[++i] = 0x00;
  }
  return Buffer.concat([small.subarray(0, start), data, Buffer.from([0xff, 0xd9])]);
}

// Hostile pictures

const repeat = (part: Buffer, times: number): Buffer => Buffer.alloc(part.length * times, part);

/** The hostile pictures, one at a time so that only one is in memory. */
export function* hostilePictures(): Generator<Case> {
  const sources = ['small.jpg', 'progressive.jpg', 'restart.jpg', 'small.png'];
  // Cut at many places.
  for (const name of sources) {
    const whole = fixture(name);
    for (let i = 0; i < 24; i++) {
      const length = Math.floor((whole.length * i) / 24);
      yield { name: `${name} cut at ${length}`, bytes: whole.subarray(0, length) };
    }
    yield { name: `${name} without its last byte`, bytes: whole.subarray(0, whole.length - 1) };
  }
  // Wrong lengths.
  for (const name of sources.slice(0, 3)) {
    const whole = fixture(name);
    for (const { marker, at } of markers(whole).slice(0, 6)) {
      for (const length of [0, 1, 2, 0xffff]) {
        const bytes = Buffer.from(whole);
        bytes.writeUInt16BE(length, at + 2);
        yield { name: `${name} marker ${marker} at ${at} length ${length}`, bytes };
      }
    }
  }
  const png = fixture('small.png');
  for (const length of [0, 1, 12, 14, 0x7fffffff, 0xffffffff]) {
    for (const at of [8, 33]) {
      const bytes = Buffer.from(png);
      bytes.writeUInt32BE(length, at);
      yield { name: `png chunk at ${at} length ${length}`, bytes };
    }
  }
  // Seeded damage.
  const next = seeded(9);
  for (let i = 0; i < 200; i++) {
    const bytes = Buffer.from(fixture(sources[i % sources.length] as string));
    for (let k = 0; k <= i % 5; k++) {
      bytes[Math.floor(next() * bytes.length)] = i % 2 === 0 ? 0xff : Math.floor(next() * 256);
    }
    yield { name: `damage ${i}`, bytes };
  }
  // Repeated headers, wrong order, wrong kind, huge sizes.
  const jpeg = fixture('small.jpg');
  const at = (marker: number) =>
    (markers(jpeg).find((m) => m.marker === marker) as { at: number }).at;
  const frame = jpeg.subarray(at(0xc0), at(0xc0) + 2 + jpeg.readUInt16BE(at(0xc0) + 2));
  const soi = Buffer.from([0xff, 0xd8]);
  const eoi = Buffer.from([0xff, 0xd9]);
  yield { name: 'two frames', bytes: insert(jpeg, at(0xda), frame) };
  yield { name: 'scan before frame', bytes: insert(jpeg, 2, segment(0xda, '\x01\x01\0\0?\0')) };
  yield { name: 'many starts', bytes: repeat(soi, 500_000) };
  yield { name: 'no scan', bytes: Buffer.concat([soi, frame, eoi]) };
  yield { name: 'png called jpeg', bytes: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), png]) };
  yield { name: 'jpeg after png signature', bytes: Buffer.concat([PNG_SIGNATURE, jpeg]) };
  for (const [width, height] of [
    [0xffff, 0xffff],
    [2577, 1],
    [1, 2577],
    [0, 8],
    [8, 0],
  ] as const) {
    const bytes = Buffer.from(jpeg);
    bytes.writeUInt16BE(height, at(0xc0) + 5);
    bytes.writeUInt16BE(width, at(0xc0) + 7);
    yield { name: `jpeg of ${width} by ${height}`, bytes };
    yield {
      name: `png of ${width} by ${height}`,
      bytes: Buffer.concat([PNG_SIGNATURE, header(width, height), png.subarray(33)]),
    };
  }
  yield {
    name: 'png of the largest numbers',
    bytes: Buffer.concat([PNG_SIGNATURE, header(0xffffffff, 0xffffffff), png.subarray(33)]),
  };
  yield { name: 'png with two headers', bytes: insert(png, 33, header(1, 1)) };
  yield {
    name: 'png without data',
    bytes: Buffer.concat([png.subarray(0, 33), chunk('IEND', '')]),
  };
  // Endless segments.
  const empty = segment(0xfe, '');
  yield { name: 'endless comments', bytes: insert(jpeg, 2, repeat(empty, 1_000_000)) };
  yield { name: 'endless comments, no end', bytes: Buffer.concat([soi, repeat(empty, 1_000_000)]) };
  yield { name: 'endless fill', bytes: Buffer.concat([soi, Buffer.alloc(4_000_000, 0xff)]) };
  yield {
    name: 'endless restarts',
    bytes: Buffer.concat([soi, repeat(Buffer.from([0xff, 0xd0]), 2_000_000)]),
  };
  yield {
    name: 'endless fill in a scan',
    bytes: Buffer.concat([jpeg.subarray(0, jpeg.length - 2), Buffer.alloc(4_000_000, 0xff)]),
  };
  yield {
    name: 'endless stuffed bytes',
    bytes: insert(jpeg, jpeg.length - 2, repeat(Buffer.from([0xff, 0x00]), 2_000_000)),
  };
  yield {
    name: 'endless empty scans',
    bytes: insert(jpeg, jpeg.length - 2, repeat(segment(0xda, '\x01\x01\0\0?\0'), 500_000)),
  };
  yield {
    name: 'endless tables',
    bytes: insert(jpeg, at(0xc0), repeat(segment(0xdd, '\0\x01'), 700_000)),
  };
  yield { name: 'endless data chunks', bytes: insert(png, 33, repeat(chunk('IDAT', ''), 400_000)) };
  yield { name: 'endless texts', bytes: insert(png, 33, repeat(chunk('tEXt', ''), 400_000)) };
  // Kept and cut parts in turn: the copy is made of as many pieces as its limit allows.
  yield {
    name: 'endless tables between comments',
    bytes: insert(jpeg, 2, repeat(Buffer.concat([segment(0xdd, '\0\x01'), empty]), 620_000)),
  };
  yield {
    name: 'endless data chunks between texts',
    bytes: insert(png, 33, repeat(Buffer.concat([chunk('IDAT', ''), chunk('tEXt', '')]), 300_000)),
  };
  yield { name: 'a scan over the limit', bytes: largeJpeg(5_000_000, 3) };
  // Exif that points at itself, past its end, or claims too much.
  const block = (body: string) => insert(jpeg, 2, segment(0xe1, `Exif\0\0${body}`));
  const loops = {
    'directory at the header': 'MM\0*\0\0\0\0',
    'next directory is itself': 'MM\0*\0\0\0\x08\0\0\0\0\0\x08',
    'sub directory is itself': 'MM\0*\0\0\0\x08\0\x01\x87\x69\0\x04\0\0\0\x01\0\0\0\x08\0\0\0\x08',
    'directory past the end': 'II*\0\xff\xff\xff\xff',
    'count past the end': 'MM\0*\0\0\0\x08\xff\xff',
    'entry cut short': 'MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03',
    'no magic': 'MM\0\0\0\0\0\x08',
    'no byte order': 'XX\0*\0\0\0\x08',
    nothing: '',
  };
  for (const [name, body] of Object.entries(loops)) {
    yield { name: `exif: ${name}`, bytes: block(body) };
    yield { name: `png exif: ${name}`, bytes: insert(png, 33, chunk('eXIf', body)) };
  }
}

// Hostile texts and tables (TAS9S03)

export interface Document extends Case {
  contentType: 'text/plain' | 'text/csv';
  /** False when the bytes are only the start of the file. */
  complete: boolean;
}

const MB = 1_048_576;
const utf8 = (value: string): Buffer => Buffer.from(value, 'utf8');
const fill = (part: string, size = MB): Buffer => {
  const bytes = utf8(part);
  return Buffer.alloc(Math.floor(size / bytes.length) * bytes.length, bytes);
};

/** Contents made to be slow, large or unreadable; each is read as a text and as a table. */
function hostileContents(): Record<string, () => Buffer> {
  return {
    empty: () => Buffer.alloc(0),
    'one long line': () => fill('a'),
    'line ends only': () => fill('\n'),
    'returns only': () => fill('\r'),
    'returns and line ends': () => fill('\r\n'),
    'spaces only': () => fill(' '),
    'quotes only': () => fill('"'),
    'quote pairs': () => fill('""'),
    'open quote, then text': () => Buffer.concat([utf8('"'), fill('a,b\n', MB - 1)]),
    'quote and letter': () => fill('"a'),
    'quoted then letter': () => fill('"a"b,'),
    'quoted then letter on rows': () => fill('"a"b\n'),
    'quotes after separators': () => fill(',"'),
    'commas only': () => fill(','),
    'semicolons only': () => fill(';'),
    'tabs only': () => fill('\t'),
    'short rows': () => Buffer.concat([utf8('a,b,c,d\n'), fill('1\n', MB - 8)]),
    'long rows': () => Buffer.concat([utf8('a\n'), fill('1,', MB - 2)]),
    'one quoted cell of line ends': () => Buffer.concat([utf8('"'), fill('\n', MB - 2), utf8('"')]),
    'control characters': () => fill('\x01\x02\x1b\x7f'),
    'control characters between lines': () => fill('\x07\n'),
    'direction marks': () => fill('‮⁦‏'),
    'tag characters': () => fill('\u{E0001}\u{E0041}'),
    'joined emoji': () => fill('\u{1F468}‍\u{1F469}'),
    'pairs at every split': () => Buffer.concat([utf8('a'), fill('\u{1F600}', MB - 4)]),
    'many short lines': () => fill('x\n'),
    'lines of 2001': () => fill(`${'x'.repeat(2001)}\n`),
    'nul at the end': () => Buffer.concat([fill('a', MB - 1), Buffer.from([0])]),
    'bytes that are no utf-8': () => Buffer.alloc(MB, 0xff),
    'continuation bytes': () => Buffer.alloc(MB, 0x80),
    'far over the limit': () => fill('word ', 4 * MB),
  };
}

const HIGH_HALF = [0x00, 0xd8] as const;
const LOW_HALF = [0x00, 0xdc] as const;
const utf16 = (body: Uint8Array, big = false): Buffer => {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), body]);
  return big ? bytes.swap16() : bytes;
};

/** The hostile texts and tables, one at a time so that only one is in memory. */
export function* hostileDocuments(): Generator<Document> {
  const types = ['text/plain', 'text/csv'] as const;
  for (const [name, make] of Object.entries(hostileContents())) {
    for (const contentType of types) {
      for (const complete of [true, false]) {
        yield {
          name: `${name} (${contentType}, ${complete})`,
          bytes: make(),
          contentType,
          complete,
        };
      }
    }
  }
  const halves = {
    'lone high halves': Buffer.alloc(MB, Buffer.from(HIGH_HALF)),
    'lone low halves': Buffer.alloc(MB, Buffer.from(LOW_HALF)),
    'halves around a control': Buffer.alloc(MB, Buffer.from([0x40, 0xdb, 1, 0, 0x41, 0xdc])),
    'cut in a pair': Buffer.from([0x61, 0, ...HIGH_HALF, 0x62]),
    'one byte': Buffer.from([0x61]),
  };
  for (const [name, body] of Object.entries(halves)) {
    for (const contentType of types) {
      for (const big of [false, true]) {
        const even = body.length % 2 === 0 || !big;
        const bytes = utf16(even ? body : Buffer.concat([body, Buffer.alloc(1)]), big);
        yield {
          name: `utf-16 ${name} (${contentType}, ${big})`,
          bytes,
          contentType,
          complete: true,
        };
      }
    }
  }
}
