// A picture from the files. Its width and height are read from the file's own first bytes before
// the browser decodes it: a file of 100 kB can hold a picture of gigabytes, and the browser always
// decodes the whole of it, also when it is asked for a small copy.
import { LONGEST_SIDE } from './package/messages.ts';
import type { CodeDetector, FoundCode } from './types.ts';

// Chosen, not measured: a photo of 48 million pixels passes, the largest side is what browsers draw.
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 64_000_000;
const MAX_SIDE = 16_384;

export type ReadPicture =
  | { ok: true; code: FoundCode }
  | { ok: false; reason: 'wrongFile' | 'tooLarge' | 'noCode' };

/**
 * Asks the reader once for the code in a picture. The caller judges the text with `acceptCode`.
 * Rejects when the reader fails: that is not "no code".
 */
export async function readPicture(file: Blob, detector: CodeDetector): Promise<ReadPicture> {
  if (file.size > MAX_BYTES) return { ok: false, reason: 'tooLarge' };
  let picture: ImageBitmap;
  try {
    const size = pictureSize(new DataView(await file.arrayBuffer()));
    if (!size) return { ok: false, reason: 'wrongFile' };
    const { width, height } = size;
    if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
      return { ok: false, reason: 'tooLarge' };
    }
    picture = await decoded(file, size);
  } catch {
    // Gone since it was picked, cut off, or not what its first bytes say.
    return { ok: false, reason: 'wrongFile' };
  }
  try {
    const [code] = await detector.detect(picture, { kind: 'picture' });
    return code ? { ok: true, code } : { ok: false, reason: 'noCode' };
  } finally {
    picture.close();
  }
}

/** Only ever smaller, and by the longer side; the other side follows. */
function decoded(file: Blob, { width, height }: Size): Promise<ImageBitmap> {
  if (Math.max(width, height) <= LONGEST_SIDE) return createImageBitmap(file);
  return createImageBitmap(
    file,
    width >= height ? { resizeWidth: LONGEST_SIDE } : { resizeHeight: LONGEST_SIDE },
  );
}

/** As the picture is shown: a photo that says it is turned on its side has them changed over. */
interface Size {
  width: number;
  height: number;
}

/** From the first bytes of a PNG, GIF, BMP, WebP or JPEG; null for every other file. */
function pictureSize(bytes: DataView): Size | null {
  let size: Size | null = null;
  try {
    if (says(bytes, 0, '\x89PNG\r\n\x1a\n') && says(bytes, 12, 'IHDR')) {
      size = { width: bytes.getUint32(16), height: bytes.getUint32(20) };
    } else if (says(bytes, 0, 'GIF8')) {
      size = sizeOfGif(bytes);
    } else if (says(bytes, 0, 'BM')) {
      const old = bytes.getUint32(14, true) === 12;
      size = old
        ? { width: bytes.getUint16(18, true), height: bytes.getUint16(20, true) }
        : // A height below zero: the lines are stored from the top.
          { width: bytes.getInt32(18, true), height: Math.abs(bytes.getInt32(22, true)) };
    } else if (says(bytes, 0, 'RIFF') && says(bytes, 8, 'WEBP')) {
      size = sizeOfWebp(bytes);
    } else if (bytes.getUint16(0) === 0xffd8) {
      size = sizeOfJpeg(bytes);
    }
  } catch {
    // The file ends before its size.
  }
  return size && size.width > 0 && size.height > 0 ? size : null;
}

function says(bytes: DataView, at: number, text: string): boolean {
  if (at + text.length > bytes.byteLength) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes.getUint8(at + i) !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** Browsers make room for the first picture when it is larger than the size the file gives. */
function sizeOfGif(bytes: DataView): Size {
  const tableAt = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const size = { width: bytes.getUint16(6, true), height: bytes.getUint16(8, true) };
  let at = 13 + tableAt(bytes.getUint8(10));
  // Extensions: two bytes, then blocks that each begin with their length, the last one with 0.
  while (bytes.getUint8(at) === 0x21) {
    at += 2;
    while (bytes.getUint8(at) !== 0) at += 1 + bytes.getUint8(at);
    at += 1;
  }
  if (bytes.getUint8(at) !== 0x2c) return size;
  return {
    width: Math.max(size.width, bytes.getUint16(at + 1, true) + bytes.getUint16(at + 5, true)),
    height: Math.max(size.height, bytes.getUint16(at + 3, true) + bytes.getUint16(at + 7, true)),
  };
}

function sizeOfWebp(bytes: DataView): Size | null {
  const three = (at: number) => bytes.getUint16(at, true) + bytes.getUint8(at + 2) * 0x10000;
  if (says(bytes, 12, 'VP8X')) return { width: three(24) + 1, height: three(27) + 1 };
  if (says(bytes, 12, 'VP8L')) {
    const both = bytes.getUint32(21, true);
    return { width: (both & 0x3fff) + 1, height: ((both >>> 14) & 0x3fff) + 1 };
  }
  if (!says(bytes, 12, 'VP8 ')) return null;
  return { width: bytes.getUint16(26, true) & 0x3fff, height: bytes.getUint16(28, true) & 0x3fff };
}

/** Walks the segments, so that the small preview inside one of them is not taken for the picture. */
function sizeOfJpeg(bytes: DataView): Size | null {
  let sideways = false;
  let at = 2;
  while (bytes.getUint8(at) === 0xff) {
    const marker = bytes.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // The picture itself begins, or the file ends, and no size was given.
    if (marker === 0xda || marker === 0xd9) return null;
    // SOF0 to SOF15; three numbers among them are other things.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const [height, width] = [bytes.getUint16(at + 5), bytes.getUint16(at + 7)];
      return sideways ? { width: height, height: width } : { width, height };
    }
    const length = bytes.getUint16(at + 2);
    if (length < 2) return null;
    if (marker === 0xe1 && says(bytes, at + 4, 'Exif\0\0')) {
      sideways = isSideways(new DataView(bytes.buffer, at + 10, length - 8));
    }
    at += 2 + length;
  }
  return null;
}

/** Whether the notes of a photo say that it is shown turned by a quarter (orientation 5 to 8). */
function isSideways(notes: DataView): boolean {
  try {
    const little = notes.getUint16(0) === 0x4949;
    const list = notes.getUint32(4, little);
    for (let i = 0; i < notes.getUint16(list, little); i += 1) {
      const entry = list + 2 + i * 12;
      if (notes.getUint16(entry, little) !== 0x0112) continue;
      const value = notes.getUint16(entry + 8, little);
      return value >= 5 && value <= 8;
    }
  } catch {
    // Notes that cannot be read say nothing.
  }
  return false;
}
