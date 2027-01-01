// The cutting of pictures for the assistant (TAS9 design D13): the bytes of a JPEG or PNG become
// a copy that holds only what is needed to show the picture. Nothing is ever decoded, so a picture
// made to do harm is only copied. One walk over the markers or chunks, every read bounded, each
// step consuming input, so the time is linear. Pure: no database, no I/O, no message and no log
// line, so no byte or name of a file can leave through one.
import { crc32 } from 'node:zlib';

export type PictureCode = 'picture_too_large' | 'picture_turned' | 'picture_kind' | 'damaged';
export type CutPicture =
  | {
      ok: true;
      mediaType: 'image/jpeg' | 'image/png';
      width: number;
      height: number;
      bytes: Uint8Array;
    }
  | { ok: false; code: PictureCode };

/** The longest side of a picture, in pixels. */
export const MAX_PICTURE_SIDE = 2576;
/** The largest copy, in bytes. */
export const MAX_PICTURE_BYTES = 3_750_000;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Why the walk stops; thrown inside this module only and turned into a result. */
class Stop {
  readonly code: PictureCode;
  constructor(code: PictureCode) {
    this.code = code;
  }
}

function stop(code: PictureCode): never {
  throw new Stop(code);
}

/**
 * The parts of the copy: ranges of the input and the few segments written anew. Nothing is copied
 * before the end, neighbouring ranges are one, and a copy over the limit stops at once. A range is
 * two numbers, not a view: a hostile picture can have hundreds of thousands of them.
 */
class Copy {
  private readonly source: Uint8Array;
  /** Start and end of each range, one after the other; `used` numbers are filled. */
  private ranges = new Uint32Array(64);
  private used = 0;
  /** The segments written anew, by the place in `ranges` they stand before. */
  private readonly written: { before: number; bytes: Uint8Array }[] = [];
  private length = 0;

  constructor(source: Uint8Array) {
    this.source = source;
  }

  private grow(by: number): void {
    this.length += by;
    if (this.length > MAX_PICTURE_BYTES) stop('picture_too_large');
  }

  /** Adds the bytes of the input from `start` up to `end`. */
  keep(start: number, end: number): void {
    this.grow(end - start);
    // A segment written anew takes the place of a cut one, so it never stands between neighbours.
    if (this.used > 0 && this.ranges[this.used - 1] === start) {
      this.ranges[this.used - 1] = end;
      return;
    }
    if (this.used === this.ranges.length) {
      const more = new Uint32Array(this.used * 2);
      more.set(this.ranges);
      this.ranges = more;
    }
    this.ranges[this.used++] = start;
    this.ranges[this.used++] = end;
  }

  /** Adds a segment written anew. */
  write(bytes: Uint8Array): void {
    this.grow(bytes.length);
    this.written.push({ before: this.used, bytes });
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    let next = 0;
    const put = (part: Uint8Array): void => {
      out.set(part, at);
      at += part.length;
    };
    for (let i = 0; i <= this.used; i += 2) {
      for (; this.written[next]?.before === i; next++) {
        put((this.written[next] as { bytes: Uint8Array }).bytes);
      }
      if (i < this.used) put(this.source.subarray(this.ranges[i], this.ranges[i + 1]));
    }
    return out;
  }
}

const u16 = (b: Uint8Array, at: number): number => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const u32 = (b: Uint8Array, at: number): number => u16(b, at) * 0x10000 + u16(b, at + 2);

function startsWith(b: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > b.length) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/**
 * Whether a TIFF block (the body of an Exif block) says in IFD0 that the picture is turned or
 * mirrored (tag 0x0112, values 2 to 8). No other directory is followed. A block that cannot be
 * read says nothing.
 */
function isTurned(tiff: Uint8Array): boolean {
  if (tiff.length < 8) return false;
  const little = startsWith(tiff, 0, 'II');
  if (!little && !startsWith(tiff, 0, 'MM')) return false;
  const short = (at: number): number =>
    little ? (tiff[at] ?? 0) | ((tiff[at + 1] ?? 0) << 8) : u16(tiff, at);
  const long = (at: number): number =>
    little ? short(at) + short(at + 2) * 0x10000 : u32(tiff, at);
  if (short(2) !== 42) return false;
  const directory = long(4);
  if (directory < 8 || directory + 2 > tiff.length) return false;
  const count = short(directory);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > tiff.length) return false;
    if (short(entry) !== 0x0112) continue;
    // A SHORT is the rule; some writers use a LONG.
    const value = short(entry + 2) === 4 ? long(entry + 8) : short(entry + 8);
    return value >= 2 && value <= 8;
  }
  return false;
}

// JPEG (ITU T.81, JFIF, Exif)

/** The frame markers that are not kept: lossless, differential and arithmetic kinds. */
const OTHER_FRAMES = new Set([0xc3, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** Whether the tables of a DQT segment fill it exactly, so nothing rides along. */
function quantTablesFill(body: Uint8Array): boolean {
  let at = 0;
  while (at < body.length) {
    const precision = (body[at] ?? 0) >> 4;
    if (precision > 1) return false;
    at += 1 + 64 * (precision + 1);
  }
  return body.length > 0 && at === body.length;
}

/** The same for a DHT segment. */
function huffmanTablesFill(body: Uint8Array): boolean {
  let at = 0;
  while (at + 17 <= body.length) {
    let values = 0;
    for (let i = 1; i <= 16; i++) values += body[at + i] ?? 0;
    at += 17 + values;
  }
  return body.length > 0 && at === body.length;
}

/** Where the data of a scan ends: the first marker that is neither a stuffed byte nor a restart. */
function scanEnd(b: Uint8Array, from: number): number {
  let at = b.indexOf(0xff, from);
  while (at !== -1) {
    let next = at + 1;
    while (b[next] === 0xff) next++;
    const marker = b[next];
    if (marker === undefined) break;
    if (marker !== 0x00 && (marker < 0xd0 || marker > 0xd7)) return at;
    at = b.indexOf(0xff, next + 1);
  }
  return stop('damaged');
}

function cutJpeg(b: Uint8Array): CutPicture {
  const copy = new Copy(b);
  copy.keep(0, 2);
  let width = 0;
  let height = 0;
  let scans = 0;
  let jfifSeen = false;
  let adobeSeen = false;
  let exifSeen = false;
  const iccSeen = new Set<number>();
  let iccCount = 0;
  let at = 2;
  for (;;) {
    if (b[at] !== 0xff) stop('damaged');
    // Fill bytes before a marker are not copied.
    while (b[at + 1] === 0xff) at++;
    const marker = b[at + 1];
    if (marker === undefined || marker === 0x00 || marker === 0xd8) stop('damaged');
    if (marker === 0xd9) {
      if (scans === 0) stop('damaged');
      copy.keep(at, at + 2);
      return { ok: true, mediaType: 'image/jpeg', width, height, bytes: copy.bytes() };
    }
    // TEM and restart markers outside a scan have no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    if (at + 4 > b.length) stop('damaged');
    const length = u16(b, at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > b.length) stop('damaged');
    const body = b.subarray(at + 4, end);
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (width !== 0 || body.length < 6 || body[0] !== 8) stop('damaged');
      const components = body[5] ?? 0;
      if (components !== 1 && components !== 3 && components !== 4) stop('damaged');
      height = u16(body, 1);
      width = u16(body, 3);
      if (width === 0 || height === 0 || body.length !== 6 + 3 * components) stop('damaged');
      if (Math.max(width, height) > MAX_PICTURE_SIDE) stop('picture_too_large');
      copy.keep(at, end);
    } else if (OTHER_FRAMES.has(marker)) {
      stop('picture_kind');
    } else if (marker === 0xc4) {
      if (!huffmanTablesFill(body)) stop('damaged');
      copy.keep(at, end);
    } else if (marker === 0xdb) {
      if (!quantTablesFill(body)) stop('damaged');
      copy.keep(at, end);
    } else if (marker === 0xdd) {
      if (body.length !== 2) stop('damaged');
      copy.keep(at, end);
    } else if (marker === 0xda) {
      const components = body[0] ?? 0;
      if (width === 0 || components < 1 || components > 4) stop('damaged');
      if (body.length !== 4 + 2 * components) stop('damaged');
      const dataEnd = scanEnd(b, end);
      copy.keep(at, dataEnd);
      scans++;
      at = dataEnd;
      continue;
    } else if (marker === 0xe0) {
      if (!jfifSeen && body.length >= 12 && startsWith(body, 0, 'JFIF\0')) {
        jfifSeen = true;
        // Version, units and density as they are; the thumbnail is 0 by 0.
        const jfif = new Uint8Array(18);
        jfif.set([0xff, 0xe0, 0x00, 0x10]);
        jfif.set(body.subarray(0, 12), 4);
        copy.write(jfif);
      }
    } else if (marker === 0xe1) {
      if (!exifSeen && startsWith(body, 0, 'Exif\0\0')) {
        exifSeen = true;
        if (isTurned(body.subarray(6))) stop('picture_turned');
      }
    } else if (marker === 0xe2) {
      // A colour profile may be split into numbered parts; each number is kept once.
      if (body.length >= 14 && startsWith(body, 0, 'ICC_PROFILE\0')) {
        const number = body[12] ?? 0;
        const count = body[13] ?? 0;
        iccCount ||= count;
        if (number >= 1 && number <= count && count === iccCount && !iccSeen.has(number)) {
          iccSeen.add(number);
          copy.keep(at, end);
        }
      }
    } else if (marker === 0xee) {
      if (!adobeSeen && body.length === 12 && startsWith(body, 0, 'Adobe')) {
        adobeSeen = true;
        // Version and colour transform as they are; the two flag words are 0.
        const adobe = new Uint8Array(b.subarray(at, end));
        adobe.fill(0, 11, 15);
        copy.write(adobe);
      }
    }
    at = end;
  }
}

// PNG (ISO/IEC 15948)

/** The chunks kept besides `IHDR`, `IDAT` and `IEND`; each at most once, with a sound length. */
const KEPT_ONCE: Record<string, (length: number) => boolean> = {
  PLTE: (n) => n >= 3 && n <= 768 && n % 3 === 0,
  tRNS: (n) => n <= 256,
  gAMA: (n) => n === 4,
  sRGB: (n) => n === 1,
  iCCP: () => true,
  pHYs: (n) => n === 9,
};

function cutPng(b: Uint8Array): CutPicture {
  const copy = new Copy(b);
  copy.keep(0, 8);
  let width = 0;
  let height = 0;
  let hasData = false;
  let exifSeen = false;
  const seen = new Set<string>();
  let at = 8;
  for (;;) {
    if (at + 12 > b.length) stop('damaged');
    const length = u32(b, at);
    const end = at + 12 + length;
    if (end > b.length) stop('damaged');
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    const body = b.subarray(at + 8, end - 4);
    const keep = (): void => {
      if (crc32(b.subarray(at + 4, end - 4)) !== u32(b, end - 4)) stop('damaged');
      copy.keep(at, end);
    };
    if (at === 8) {
      if (type !== 'IHDR' || length !== 13) stop('damaged');
      width = u32(body, 0);
      height = u32(body, 4);
      if (width === 0 || height === 0) stop('damaged');
      if (Math.max(width, height) > MAX_PICTURE_SIDE) stop('picture_too_large');
      keep();
    } else if (type === 'IHDR') {
      stop('damaged');
    } else if (type === 'IDAT') {
      hasData = true;
      keep();
    } else if (type === 'IEND') {
      if (!hasData || length !== 0) stop('damaged');
      keep();
      return { ok: true, mediaType: 'image/png', width, height, bytes: copy.bytes() };
    } else if (type === 'eXIf') {
      // Some writers put the JPEG prefix before the TIFF block.
      if (!exifSeen && isTurned(startsWith(body, 0, 'Exif\0\0') ? body.subarray(6) : body)) {
        stop('picture_turned');
      }
      exifSeen = true;
    } else if (Object.hasOwn(KEPT_ONCE, type) && !seen.has(type)) {
      if (KEPT_ONCE[type]?.(length)) {
        seen.add(type);
        keep();
      } else if (type === 'PLTE' || type === 'tRNS') {
        stop('damaged');
      }
    }
    at = end;
  }
}

/**
 * The copy of a JPEG or PNG without anything that is not needed to show it, or why there is none.
 * The kind is read from the first bytes. Never throws.
 */
export function cutPicture(bytes: Uint8Array): CutPicture {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return cutJpeg(bytes);
    if (PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return cutPng(bytes);
    return { ok: false, code: 'picture_kind' };
  } catch (error) {
    return { ok: false, code: error instanceof Stop ? error.code : 'damaged' };
  }
}
