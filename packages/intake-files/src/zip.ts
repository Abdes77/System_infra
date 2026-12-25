// A zip into tables (design part 40, 14.2; TIMPR-DETAILS.md, F). Each entry is unpacked, read by
// its content and released before the next, all on one budget. A name is only a label: it names the
// tables and notices of its entry and nothing is done with it.
import { fileTypeFromBuffer } from 'file-type';
import { type Archive, type ArchiveEntry, EntryFault, lookAt, openArchive } from './archive.ts';
import { cutText } from './cells.ts';
import { CONTENT_TYPES, detect, isArchive, isDocument, isWorkbook, LOOK } from './detect.ts';
import { Budget, ReadStop } from './limits.ts';
import { MOST_DETAIL_CHARS, Notices } from './notices.ts';
import { type Place, readFound } from './readers.ts';
import type { ReadErrorCode } from './result.ts';
import { giveWay } from './stretch.ts';
import type { SourceTable } from './table.ts';
import { decodeText } from './text.ts';

/** So much of an entry says whether it is a picture or the like. */
const HEAD = 65_536;

/** Why an entry gives no table: it is an archive, no kind of ours, or cannot be read. */
type Skipped = 'nested' | ReadErrorCode;

/** What an entry is named after: its path without the last extension. */
function pathOf(name: string): string {
  const dot = name.lastIndexOf('.');
  // A dot that begins a file name begins no extension.
  return dot > name.lastIndexOf('/') + 1 ? name.slice(0, dot) : name;
}

/** Surely no text, and of a kind that is known; then the rest of it need not be unpacked. */
async function isBinary(head: Uint8Array, budget: Budget): Promise<boolean> {
  if (!head.includes(0) || decodeText(head, budget, true)) return false;
  const type = await fileTypeFromBuffer(head.subarray(0, 4_100)).catch(() => undefined);
  // A compound file may be a workbook with a password, which is said further in.
  return type !== undefined && type.ext !== 'cfb';
}

/**
 * The workbook an entry holds, or `'nested'` for any other archive. Only a workbook is opened: of
 * another archive no entry is counted and only what was looked at is taken from the budget.
 */
async function workbookIn(bytes: Uint8Array, budget: Budget): Promise<Archive | 'nested'> {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!file.includes(CONTENT_TYPES)) return 'nested';
  // Apart, since a workbook takes the same bytes again when it is opened.
  const look = new Budget({ ...budget.limits, maxUnpackedBytes: Number.MAX_SAFE_INTEGER });
  let isBook = false;
  try {
    const types = await lookAt(bytes, CONTENT_TYPES, LOOK, look);
    isBook = types !== undefined && isWorkbook(types);
  } finally {
    if (!isBook) budget.takeBytes(Number.MAX_SAFE_INTEGER - look.left.bytes);
  }
  return isBook ? openArchive(bytes, budget) : 'nested';
}

async function readEntry(
  archive: Archive,
  entry: ArchiveEntry,
  budget: Budget,
  notices: Notices,
): Promise<SourceTable[] | Skipped> {
  const head = await archive.unpack(entry, HEAD);
  const isWhole = head.length >= entry.declared;
  const zipped = isArchive(head);
  if (!zipped && !isWhole) {
    if (isDocument(head) || (await isBinary(head, budget))) return 'unknown_format';
    // Said before the rest of what is most likely a text is unpacked.
    if (!head.includes(0)) budget.checkText(entry.declared);
  }
  const bytes = isWhole ? head : await archive.unpack(entry);

  const path = pathOf(entry.name);
  const place: Place = { name: path, vcard: path, prefix: `${path}/` };
  if (zipped) {
    const book = await workbookIn(bytes, budget);
    if (book === 'nested') return book;
    return readFound({ kind: 'xlsx', archive: book }, bytes, place, budget, notices);
  }
  const found = await detect(bytes, entry.name, budget);
  if (typeof found === 'string') return found;
  // `detect` gives no zip for bytes that do not begin as one.
  if (found.kind === 'zip') return 'nested';
  return readFound(found, bytes, place, budget, notices);
}

/** A broken limit and an overlap refuse the whole file; every other fault is the entry's. */
function faultOf(error: unknown): ReadErrorCode {
  if (error instanceof EntryFault) return error.code;
  if (!(error instanceof ReadStop)) return 'corrupt';
  const isOwn = error.code === 'corrupt' || error.code === 'unknown_format';
  if (!isOwn || error.detail === 'overlap') throw error;
  return error.code;
}

/**
 * The tables of an archive that is no workbook, in the order of its entries. Throws a `ReadStop`:
 * for a broken limit, and when no entry gives a table, `encrypted` if one was that, else `corrupt`
 * if one was that, else `empty`.
 */
export async function readZip(
  archive: Archive,
  budget: Budget,
  notices: Notices,
): Promise<SourceTable[]> {
  const tables: SourceTable[] = [];
  const faults = new Set<ReadErrorCode>();
  for (const entry of archive.entries) {
    // A folder.
    if (entry.name.endsWith('/')) continue;
    // Kept apart, since an entry that fails halfway leaves no notice of its tables.
    const own = new Notices();
    let read: SourceTable[] | Skipped;
    // Many short texts end no stretch of their own, and a stored one is not waited for.
    await giveWay();
    try {
      read = await readEntry(archive, entry, budget, own);
    } catch (error) {
      read = faultOf(error);
    }
    if (typeof read !== 'string') {
      notices.absorb(own);
      for (const table of read) tables.push(table);
      if (read.length) continue;
      read = 'empty';
    }
    if (read === 'nested') notices.add('nested_archive_skipped', { detail: entry.name });
    else if (read === 'unknown_format') notices.add('entry_skipped', { detail: entry.name });
    else {
      faults.add(read);
      // A long path is cut, never the reason behind it.
      const reason = `: ${read}`;
      const name = cutText(entry.name, MOST_DETAIL_CHARS - reason.length);
      notices.add('entry_skipped', { detail: name + reason });
    }
  }
  if (tables.length) return tables;
  throw new ReadStop(
    faults.has('encrypted') ? 'encrypted' : faults.has('corrupt') ? 'corrupt' : 'empty',
  );
}
