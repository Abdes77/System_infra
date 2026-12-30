// A zip archive held in memory, read without believing what it says about itself. `yauzl` reads
// the directory and finds the bytes of an entry; here the entries are counted, the bytes they
// share looked for, and what unpacking gives is held against what was declared.
import { crc32, createInflateRaw } from 'node:zlib';
import yauzl, { type Entry } from 'yauzl';
import { type Budget, ReadStop } from './limits.ts';

/** One entry cannot be read, or an archive cannot be listed; the rest of a read may go on. */
export class EntryFault extends Error {
  readonly code: 'corrupt' | 'encrypted';

  constructor(code: 'corrupt' | 'encrypted') {
    super(code);
    this.name = 'EntryFault';
    this.code = code;
  }
}

export interface ArchiveEntry {
  /**
   * As the archive decodes it, with `/` for `\`. A label only: it may be empty, repeated,
   * `../x.csv` or `__proto__`, so never join it to a path or use it as a key of an object. That of
   * a folder ends in `/`.
   */
  readonly name: string;
  readonly encrypted: boolean;
  /** The unpacked size the directory declares, which may be false. */
  readonly declared: number;
}

export interface Archive {
  readonly entries: readonly ArchiveEntry[];
  /**
   * The content of an entry, or only its first `upTo` bytes. Throws `EntryFault` when it cannot be
   * read or is not what the directory declares; a look at the beginning proves only what it saw.
   * The bytes are taken from the budget, once however often an entry is unpacked. They may be a
   * view of the archive: do not write to them.
   */
  unpack(entry: ArchiveEntry, upTo?: number): Promise<Uint8Array>;
  /**
   * The content of an entry in pieces of some kB, for one too large to be held whole. It is proven
   * only when the last piece was given: what was made of the others before is void when it throws.
   */
  pieces(entry: ArchiveEntry): AsyncIterable<Uint8Array>;
}

/** An entry with what is needed to unpack it. */
interface Listed extends ArchiveEntry {
  method: number;
  crc: number;
  /** `null` when the directory points at no entry. */
  packed: Uint8Array | null;
  /** The bytes already taken from the budget. */
  taken: number;
}

const DIRECTORY_HEADER = 0x02014b50;
const DIRECTORY_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const UNICODE_NAME = 0x7075;

/** What `yauzl` throws is not passed on: its message may hold a value from the file. */
const orCorrupt = <T>(work: Promise<T>): Promise<T> =>
  work.catch(() => {
    throw new EntryFault('corrupt');
  });

/**
 * The entries of the directory. They are listed until no further one follows, whatever number the
 * end record gives, so that all of them are counted; a false number then refuses the archive.
 */
async function* directory(file: Buffer, budget: Budget, zip: yauzl.ZipFile): AsyncGenerator<Entry> {
  const declared = zip.entryCount;
  zip.entryCount = Number.POSITIVE_INFINITY;
  // Where the next header lies; `@types/yauzl` calls this number a boolean.
  const at = () => Number(zip.readEntryCursor);
  const entries = zip.eachEntry();
  let count = 0;
  budget.startArchive();
  while (
    at() + DIRECTORY_HEADER_SIZE <= file.length &&
    file.readUInt32LE(at()) === DIRECTORY_HEADER
  ) {
    // Of its name, its extra fields and its comment.
    const sizes = [28, 30, 32].map((field) => file.readUInt16LE(at() + field));
    budget.takeEntry(sizes.reduce((sum, size) => sum + size, DIRECTORY_HEADER_SIZE));
    count++;
    // Strong encryption hides more than the content, and `yauzl` refuses the whole archive for it.
    if (file.readUInt16LE(at() + 8) & 0x40) throw new EntryFault('encrypted');
    yield (await orCorrupt(entries.next())).value;
  }
  if (count !== declared) throw new EntryFault('corrupt');
}

function nameOf(entry: Entry): string {
  // Only the first field: each costs a checksum of the whole name, and one entry may hold thousands.
  const unicode = entry.extraFields.find((field) => field.id === UNICODE_NAME);
  const { generalPurposeBitFlag: flags, fileNameRaw: raw } = entry;
  const name = yauzl.getFileNameLowLevel(flags, raw, unicode ? [unicode] : [], true);
  // Not left to `yauzl`, whose `replace` gives a text that holds 32 bytes for each character.
  return name.split('\\').join('/');
}

/** An entry as it can be unpacked, with the bytes of the file it uses. */
async function listed(
  file: Buffer,
  zip: yauzl.ZipFile,
  entry: Entry,
): Promise<{ entry: Listed; span: [start: number, end: number] }> {
  const start = entry.relativeOffsetOfLocalHeader;
  const data = await zip.readLocalFileHeaderPromise(entry, { minimal: true }).then(
    (header) => header.fileDataStart,
    () => null,
  );
  const end = Math.min((data ?? start + LOCAL_HEADER_SIZE) + entry.compressedSize, file.length);
  return {
    entry: {
      name: nameOf(entry),
      encrypted: entry.isEncrypted(),
      declared: entry.uncompressedSize,
      method: entry.compressionMethod,
      crc: entry.crc32,
      packed: data === null ? null : file.subarray(data, end),
      taken: 0,
    },
    span: [start, end],
  };
}

/** Two entries that use the same bytes are how a small archive unpacks to a large one. */
function refuseOverlap(spans: [start: number, end: number][]): void {
  let end = 0;
  for (const span of spans.sort((a, b) => a[0] - b[0])) {
    if (span[0] < end) throw new ReadStop('corrupt', 'overlap');
    end = Math.max(end, span[1]);
  }
}

/** What the bytes of an entry unpack to. Ending the loop over it early destroys the stream. */
function contentOf(
  entry: Listed,
  pieceBytes: number,
): Iterable<Uint8Array> | AsyncIterable<Uint8Array> {
  if (entry.packed && entry.method === 0) return [entry.packed];
  if (!entry.packed || entry.method !== 8) throw new EntryFault('corrupt');
  const inflate = createInflateRaw({ chunkSize: pieceBytes });
  inflate.end(entry.packed);
  return inflate;
}

/** The content held against the directory and the budget; a look ends with the piece it needs. */
async function* piecesOf(entry: Listed, budget: Budget, upTo: number): AsyncGenerator<Uint8Array> {
  if (entry.encrypted) throw new EntryFault('encrypted');
  let size = 0;
  let crc = 0;
  try {
    for await (const piece of contentOf(entry, budget.pieceBytes)) {
      size += piece.length;
      // A stored entry comes as one piece, a view: a look at it uses no more than it asked for.
      const used = entry.method === 0 && upTo < size ? upTo : size;
      const fresh = Math.min(used, entry.declared) - entry.taken;
      if (fresh > 0) {
        budget.takeBytes(fresh);
        entry.taken += fresh;
      }
      if (size > entry.declared) throw new EntryFault('corrupt');
      yield piece;
      if (upTo < entry.declared && size >= upTo) return;
      crc = crc32(piece, crc);
    }
  } catch (error) {
    if (error instanceof ReadStop) throw error;
    throw new EntryFault('corrupt');
  }
  if (size !== entry.declared || crc !== entry.crc) throw new EntryFault('corrupt');
}

async function unpacked(entry: Listed, budget: Budget, upTo: number): Promise<Uint8Array> {
  // Exactly so much is given, unless `piecesOf` throws; the budget has room for it.
  const most = Math.min(entry.declared, upTo);
  let first: Uint8Array | undefined;
  /** Written into as the pieces come: joined at the end, all of them would be held twice. */
  let all: Uint8Array | undefined;
  let length = 0;
  for await (const piece of piecesOf(entry, budget, upTo)) {
    if (first) {
      if (!all) {
        all = Buffer.allocUnsafeSlow(most);
        all.set(first);
      }
      all.set(piece.subarray(0, most - length), length);
    } else first = piece;
    length += piece.length;
  }
  return (all ?? first ?? new Uint8Array()).subarray(0, upTo);
}

// The names stay bytes, or `yauzl` refuses the archive for one like `../x.csv`.
const opened = (file: Buffer): Promise<yauzl.ZipFile> =>
  orCorrupt(yauzl.fromBufferPromise(file, { decodeStrings: false, validateEntrySizes: false }));

/**
 * The first `upTo` bytes of the first entry the directory gives this name, or `undefined` without
 * one. Nothing else of the archive is listed or judged, so that one which is not to be opened can
 * break no limit. Throws `EntryFault` as `unpack` does, and for a directory that cannot be found.
 */
export async function lookAt(
  bytes: Uint8Array,
  name: string,
  upTo: number,
  budget: Budget,
): Promise<Uint8Array | undefined> {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const zip = await opened(file);
  const wanted = Buffer.from(name);
  let at = Number(zip.readEntryCursor);
  while (at + DIRECTORY_HEADER_SIZE <= file.length && file.readUInt32LE(at) === DIRECTORY_HEADER) {
    const nameAt = at + DIRECTORY_HEADER_SIZE;
    const nameEnd = nameAt + file.readUInt16LE(at + 28);
    if (file.subarray(nameAt, nameEnd).equals(wanted)) {
      Object.assign(zip, { readEntryCursor: at, entryCount: 1 });
      const { value } = await orCorrupt(zip.eachEntry().next());
      const { entry } = await listed(file, zip, value);
      return unpacked(entry, budget, upTo);
    }
    at = nameEnd + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  return undefined;
}

/**
 * Lists an archive. Nothing is unpacked yet, but the whole is refused with a `ReadStop` for too
 * many entries, for two entries that share bytes and for declared sizes over what is left of the
 * budget. An archive whose directory cannot be read is an `EntryFault`.
 */
export async function openArchive(bytes: Uint8Array, budget: Budget): Promise<Archive> {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const zip = await opened(file);
  const entries: Listed[] = [];
  const spans: [number, number][] = [];
  // An entry of `yauzl` is let go at once: one of 64 kB may hold 16,000 extra fields.
  for await (const found of directory(file, budget, zip)) {
    const { entry, span } = await listed(file, zip, found);
    if (span[0] < span[1]) spans.push(span);
    entries.push(entry);
  }
  refuseOverlap(spans);
  budget.checkBytes(entries.reduce((sum, entry) => sum + entry.declared, 0));
  return {
    entries,
    unpack: (entry, upTo = Number.POSITIVE_INFINITY) => unpacked(entry as Listed, budget, upTo),
    pieces: (entry) => piecesOf(entry as Listed, budget, Number.POSITIVE_INFINITY),
  };
}
