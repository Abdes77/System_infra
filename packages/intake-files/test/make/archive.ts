// Zip archives. Honest ones are packed by `fflate`; `archive` writes one byte by byte, so that a
// header can say what is not true. A file that is committed uses no `node:zlib` deflate: its
// output may change with the version of Node.
import { constants, crc32, deflateRawSync } from 'node:zlib';
import { type Zippable, zipSync } from 'fflate';
import { joined, utf8 } from './bytes.ts';

/** `[name, content]`; a folder is a name ending in `/` with no content. */
export type File = [name: string, content: Uint8Array | string];

const bytesOf = (content: Uint8Array | string) =>
  typeof content === 'string' ? utf8(content) : content;

/** An honest archive, its entries in the order given. `fflate` writes local time: so a local date. */
export function zipped(files: File[], level: 0 | 1 | 6 = 6): Uint8Array {
  const entries: Zippable = {};
  for (const [name, content] of files) {
    if (name === '__proto__' || name in entries)
      throw new Error(`write ${name} with archive(), not with an object`);
    entries[name] = bytesOf(content);
  }
  return zipSync(entries, { level, mtime: new Date(1980, 0, 1) });
}

/** What a header says about packed bytes. */
export interface Packed {
  bytes: Uint8Array;
  /** Unpacked size. */
  size: number;
  /** CRC-32 of the unpacked bytes. */
  crc: number;
}

/** One entry. Everything but `name` and the content is true unless it is given here. */
export interface Entry {
  /** Text is written as UTF-8 and must be ASCII, since no flag says UTF-8. */
  name: string | Uint8Array;
  /** The content; stored, or packed when `method` is 8. */
  data?: Uint8Array;
  /** The content already packed by method 8, in place of `data`. */
  packed?: Packed;
  /** Default 0, or 8 for `packed`. Any other number is only written down: the content is stored. */
  method?: number;
  /** The unpacked size both headers declare. */
  declared?: number;
  /** The CRC-32 both headers declare. */
  crc?: number;
  /** General purpose flags; bit 0 is "encrypted". */
  flags?: number;
  /**
   * The offset the directory gives for this entry, from the offsets of the entries before it. The
   * entry then has no bytes of its own: it uses those of another.
   */
  at?: (offsets: number[]) => number;
}

const u16 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff);
const u32 = (n: number) => joined(u16(n & 0xffff), u16(n >>> 16));
/** 1 January 1980, 00:00. */
const TIME = joined(u16(0), u16(0x21));

function described(e: Entry) {
  const data = e.data ?? new Uint8Array();
  const method = e.method ?? (e.packed ? 8 : 0);
  const packed: Packed = e.packed ?? {
    bytes: method === 8 ? new Uint8Array(deflateRawSync(data)) : data,
    size: data.length,
    crc: crc32(data),
  };
  const name = bytesOf(e.name);
  if (typeof e.name === 'string' && name.length !== e.name.length)
    throw new Error(`${e.name} is not ASCII`);
  // From "version needed" to "length of the extra field": the same in both headers.
  const common = joined(
    u16(20),
    u16(e.flags ?? 0),
    u16(method),
    TIME,
    u32(e.crc ?? packed.crc),
    u32(packed.bytes.length),
    u32(e.declared ?? packed.size),
    u16(name.length),
    u16(0),
  );
  return { name, common, bytes: packed.bytes };
}

/** The local header of an entry with its packed bytes. */
export function local(e: Entry): Uint8Array {
  const { name, common, bytes } = described(e);
  return joined(u32(0x04034b50), common, name, bytes);
}

export function archive(entries: Entry[]): Uint8Array {
  const records: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  const offsets: number[] = [];
  let end = 0;
  for (const e of entries) {
    const offset = e.at?.(offsets) ?? end;
    offsets.push(offset);
    if (!e.at) {
      const record = local(e);
      records.push(record);
      end += record.length;
    }
    const { name, common } = described(e);
    // Comment length, disk, internal and external attributes are 0.
    directory.push(joined(u32(0x02014b50), u16(20), common, new Uint8Array(10), u32(offset), name));
  }
  const listed = joined(...directory);
  const count = u16(entries.length);
  return joined(
    ...records,
    listed,
    joined(u32(0x06054b50), u32(0), count, count, u32(listed.length), u32(end), u16(0)),
  );
}

/**
 * `head`, then `block` `times` times, then `tail`, packed without holding it unpacked: each piece
 * is packed alone and ends on a whole byte, so the packed pieces follow one another.
 */
export function repeatedly(head: string, block: string, times: number, tail = ''): Packed {
  const pieces: [Uint8Array, number][] = [
    [utf8(head), 1],
    [utf8(block), times],
    [utf8(tail), 1],
  ];
  const out: Uint8Array[] = [];
  let size = 0;
  let crc = 0;
  for (const [piece, count] of pieces) {
    if (!piece.length) continue;
    const packed = deflateRawSync(piece, { finishFlush: constants.Z_FULL_FLUSH, level: 9 });
    for (let i = 0; i < count; i++) {
      out.push(packed);
      crc = crc32(piece, crc);
    }
    size += piece.length * count;
  }
  // The last block of the stream, empty.
  out.push(Uint8Array.of(3, 0));
  return { bytes: joined(...out), size, crc };
}
