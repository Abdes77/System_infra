// The tar entries of a tenant export (ustar, names of at most 100 bytes), moved here from
// `procedures/export.ts` (T11FS07): an entry is built whole, as bytes or as the pieces of them, so
// the export runner (`export.ts`) appends complete entries to its writer and an entry never spans
// two slices.
// Every entry has mode 0644, owner 0 and the export's time; the archive ends with two zero blocks.

const BLOCK = 512;

/** The ustar header of an entry of `size` bytes written at `mtime` (seconds since 1970). */
function header(name: string, size: number, mtime: number): Buffer {
  const nameBytes = Buffer.from(name, 'utf8');
  if (nameBytes.length > 100) throw new Error(`tar entry name too long: ${name}`);
  const h = Buffer.alloc(BLOCK);
  nameBytes.copy(h, 0);
  const octal = (value: number, width: number): string =>
    `${value.toString(8).padStart(width - 1, '0')}\0`;
  h.write(octal(0o644, 8), 100, 'ascii');
  h.write(octal(0, 8), 108, 'ascii');
  h.write(octal(0, 8), 116, 'ascii');
  h.write(octal(size, 12), 124, 'ascii');
  h.write(octal(mtime, 12), 136, 'ascii');
  h.write('        ', 148, 'ascii');
  h.write('0', 156, 'ascii');
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

/** The zero bytes after an entry of `size` bytes, to the next block. */
const padding = (size: number): Buffer => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

/** One whole tar entry: its header, its bytes and the padding to the next block. */
export function tarEntry(name: string, data: Uint8Array, mtime: number): Buffer {
  const size = data.byteLength;
  return Buffer.concat([header(name, size, mtime), data, padding(size)]);
}

/** The same entry in pieces, without a copy of its bytes: header, `data` in order, padding. */
export function tarEntryPieces(
  name: string,
  data: readonly Uint8Array[],
  mtime: number,
): Uint8Array[] {
  const size = data.reduce((sum, piece) => sum + piece.byteLength, 0);
  return [header(name, size, mtime), ...data, padding(size)];
}

/** The end of a tar archive: two zero blocks. */
export const tarEnd = (): Buffer => Buffer.alloc(BLOCK * 2);
