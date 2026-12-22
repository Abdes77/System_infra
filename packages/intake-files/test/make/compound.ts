// Compound files (MS-CFB, version 3): the container of an encrypted workbook and of an old `.xls`.
// Sectors of 512 bytes; first the streams, then the directory, last the allocation table.
import { joined, utf8, utf16 } from './bytes.ts';

const SECTOR = 512;
const END = 0xfffffffe;
const FREE = 0xffffffff;
const TABLE = 0xfffffffd;
/** A smaller stream would have to lie in the mini stream, which is not written here. */
const LEAST = 4096;

type Stream = [name: string, data: Uint8Array];

/** The streams must come in the order of a directory: by length of the name, then by the name. */
export function compound(streams: Stream[]): Uint8Array {
  const table: number[] = [];
  /** Takes the next `count` sectors as one chain and gives the first. */
  const chain = (count: number): number => {
    const first = table.length;
    for (let i = 1; i <= count; i++) table.push(i === count ? END : first + i);
    return first;
  };
  const body = streams.map(([name, data]) => {
    if (data.length < LEAST) throw new Error(`${name} is shorter than ${LEAST} bytes`);
    const sectors = Math.ceil(data.length / SECTOR);
    const padded = new Uint8Array(sectors * SECTOR);
    padded.set(data);
    return { name, size: data.length, first: chain(sectors), padded };
  });
  const directorySectors = Math.ceil((streams.length + 1) / 4);
  const directoryAt = chain(directorySectors);
  let tableSectors = 1;
  while ((table.length + tableSectors) * 4 > tableSectors * SECTOR) tableSectors++;
  const tableAt = table.length;
  for (let i = 0; i < tableSectors; i++) table.push(TABLE);

  const directory = new Uint8Array(directorySectors * SECTOR);
  const entry = (i: number, name: string, type: number, links: number[], size: number) => {
    const view = new DataView(directory.buffer, i * 128, 128);
    directory.set(utf16(name, 'le'), i * 128);
    view.setUint16(64, name ? (name.length + 1) * 2 : 0, true);
    view.setUint8(66, type);
    view.setUint8(67, 1);
    const [left = FREE, right = FREE, child = FREE, first = 0] = links;
    for (const [k, link] of [left, right, child].entries()) view.setUint32(68 + k * 4, link, true);
    view.setUint32(116, first, true);
    view.setUint32(120, size, true);
  };
  for (let i = 0; i < directorySectors * 4; i++) entry(i, '', 0, [], 0);
  entry(0, 'Root Entry', 5, [FREE, FREE, 1, END], 0);
  for (const [i, s] of body.entries()) {
    const next = i + 1 < body.length ? i + 2 : FREE;
    entry(i + 1, s.name, 2, [FREE, next, FREE, s.first], s.size);
  }

  const header = new DataView(new ArrayBuffer(SECTOR));
  for (const [i, b] of [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].entries())
    header.setUint8(i, b);
  for (const [at, value] of [
    [24, 0x3e], // minor version
    [26, 3], // major version
    [28, 0xfffe], // little-endian
    [30, 9], // sectors of 2^9 bytes
    [32, 6], // mini sectors of 2^6 bytes
  ] as const)
    header.setUint16(at, value, true);
  for (const [at, value] of [
    [44, tableSectors],
    [48, directoryAt],
    [56, LEAST],
    [60, END], // no mini table
    [68, END], // no further list of table sectors
  ] as const)
    header.setUint32(at, value, true);
  for (let i = 0; i < 109; i++)
    header.setUint32(76 + i * 4, i < tableSectors ? tableAt + i : FREE, true);

  const allocation = new DataView(new ArrayBuffer(tableSectors * SECTOR));
  for (let i = 0; i < tableSectors * (SECTOR / 4); i++)
    allocation.setUint32(i * 4, table[i] ?? FREE, true);
  return joined(
    new Uint8Array(header.buffer),
    ...body.map((s) => s.padded),
    directory,
    new Uint8Array(allocation.buffer),
  );
}

/** Bytes without a pattern, the same on every call. */
export function noise(length: number, seed = 1): Uint8Array {
  let state = seed;
  return Uint8Array.from({ length }, () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return state >>> 24;
  });
}

const AGILE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="AAAAAAAAAAAAAAAAAAAAAA=="/></encryption>';

/** A workbook with a password: Excel puts the encrypted `.xlsx` into the stream `EncryptedPackage`. */
export function encryptedWorkbook(packageBytes = 4_608): Uint8Array {
  const size = new Uint8Array(8);
  new DataView(size.buffer).setUint32(0, packageBytes - 8, true);
  return compound([
    // Version 4.4 and the flag of agile encryption, then the description.
    [
      'EncryptionInfo',
      joined(Uint8Array.of(4, 0, 4, 0, 0x40, 0, 0, 0), utf8(AGILE.padEnd(LEAST, ' '))),
    ],
    ['EncryptedPackage', joined(size, noise(packageBytes - 8))],
  ]);
}

/** An old `.xls`: the stream `Workbook` with an empty BIFF8 workbook. */
export function oldWorkbook(): Uint8Array {
  const biff = new Uint8Array(LEAST);
  // BOF (0x0809) of the workbook, 16 bytes, version 0x0600; then EOF (0x000a).
  biff.set([0x09, 0x08, 16, 0, 0, 6, 5, 0, 0xbb, 0x0d, 0xcc, 0x07, 0, 0, 0, 0, 6, 0, 0, 0]);
  biff.set([0x0a, 0, 0, 0], 20);
  return compound([['Workbook', biff]]);
}
