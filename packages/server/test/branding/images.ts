// Image files of the theme tests: real PNGs of any size (signature, IHDR, one IDAT of blank rows,
// IEND, each chunk with its CRC), a JPEG and WebP start, and text that is no image at all.
import { crc32, deflateSync } from 'node:zlib';

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.byteLength, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A blank RGB PNG of `width` by `height` pixels. */
export function png(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  // Each row: filter byte 0 and three blank bytes per pixel.
  const rows = Buffer.alloc((1 + width * 3) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array()),
  ]);
}

/**
 * Apple's `CgBI` variant of a PNG of `width` by `height` pixels: the PNG signature, then a `CgBI`
 * chunk before the header chunk. No browser draws it.
 */
export function applePng(width: number, height: number): Buffer {
  const plain = png(width, height);
  return Buffer.concat([
    plain.subarray(0, 8),
    chunk('CgBI', Buffer.from([0x50, 0x00, 0x20, 0x02])),
    plain.subarray(8),
  ]);
}

/** The start of a JPEG (SOI, APP0 JFIF) and a frame header of 192 by 192 pixels. */
export function jpeg(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc0, 0x00, 0xc0, 0x03, 0x01, 0x22,
    0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
  ]);
}

/** The start of a WebP file (RIFF, size, WEBP, a VP8L chunk). */
export function webp(): Buffer {
  return Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
    0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
    0x07, 0x00,
  ]);
}

/** Text that starts like no image. */
export const notAnImage = (): Buffer => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

export const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
