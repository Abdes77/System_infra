// The kind of a file, from its bytes (TIMPR-DETAILS.md, B). What is decoded, parsed or listed to
// decide is handed on, so that it is done once.
import { fileTypeFromBuffer } from 'file-type';
import { type Archive, EntryFault, openArchive } from './archive.ts';
import { scanJson } from './json-scan.ts';
import type { Budget } from './limits.ts';
import type { ReadErrorCode } from './result.ts';
import { type Decoded, decodeText } from './text.ts';

export type Detected =
  | { kind: 'csv' | 'vcard'; text: Decoded }
  /**
   * `json` is missing when the text is meant as JSON and cannot be read: the file is `corrupt`. An
   * integer a double cannot hold is in the value as `JSON.rawJSON`, which keeps its digits.
   */
  | { kind: 'json'; text: Decoded; json?: { value: unknown } }
  | { kind: 'xlsx'; archive: Archive }
  | { kind: 'zip'; archive: Archive };

/** The part every workbook has; what it says is the kind of the archive. */
export const CONTENT_TYPES = '[Content_Types].xml';
/** More of a part of an archive is not needed to know what it says. */
export const LOOK = 1_000_000;
/** The longest signature `file-type` needs is far shorter. */
const HEAD = 4_100;

const WORKBOOK =
  /["']application\/vnd\.(?:openxmlformats-officedocument\.spreadsheetml\.sheet|ms-excel\.sheet\.macroEnabled)\.main\+xml["']/i;
/** What the part `mimetype` says in an OpenDocument file, its forerunner and an EPUB. */
const DOCUMENT = /^application\/(?:vnd\.oasis\.opendocument|vnd\.sun\.xml|epub\+zip)/i;
const PROGRAMS = ['META-INF/MANIFEST.MF', 'AndroidManifest.xml'];
const PRINTED = /^(?:%PDF-|%!PS|\{\\rtf)/;
const MARKUP = /^<[a-z!?]/i;

/** The first entry of an archive, or the end record of one without entries. */
export const isArchive = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));

const textIn = (part: Uint8Array, budget: Budget): string => decodeText(part, budget)?.text ?? '';

/**
 * Whether the part `CONTENT_TYPES` of an archive is that of a workbook. The words looked for are ASCII,
 * in UTF-16 with a NUL beside each letter, so no encoding is guessed: for 2,000 archives in a zip of
 * 4 MB that took 43 s.
 */
export const isWorkbook = (types: Uint8Array): boolean =>
  WORKBOOK.test(Buffer.from(types).toString('latin1').replaceAll('\0', ''));

/**
 * Whether bytes begin as a page or a document, which is no kind of ours whatever follows; said
 * without decoding them, since a zip may hold 2,000 of these.
 */
export const isDocument = (bytes: Uint8Array): boolean => {
  const head = Buffer.from(bytes.subarray(0, HEAD)).toString('latin1');
  return PRINTED.test(head) || /^[\t\n\f\r ]*<[a-z!?]/i.test(head);
};

function unreadable(error: unknown): undefined {
  if (!(error instanceof EntryFault)) throw error;
}

/** The kind is said by the content of the parts, since a folder may have any name. */
async function kindOfArchive(
  archive: Archive,
  budget: Budget,
): Promise<'xlsx' | 'zip' | ReadErrorCode> {
  if (!archive.entries.length) return 'empty';
  const lookIn = async (part: string): Promise<Uint8Array | undefined> => {
    const entry = archive.entries.find(({ name }) => name === part);
    return entry && archive.unpack(entry, LOOK);
  };
  const types = await lookIn(CONTENT_TYPES);
  if (types) return isWorkbook(types) ? 'xlsx' : 'unknown_format';
  const isOther =
    archive.entries.some(({ name }) => PROGRAMS.includes(name)) ||
    // A file of this name that cannot be read says nothing; it is one entry of a zip.
    DOCUMENT.test(textIn((await lookIn('mimetype').catch(unreadable)) ?? new Uint8Array(), budget));
  return isOther ? 'unknown_format' : 'zip';
}

/** Whether a compound file has a stream `EncryptedPackage`: a workbook with a password. */
function isEncryptedPackage(bytes: Uint8Array): boolean {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = Buffer.from('EncryptedPackage\0', 'utf16le');
  // An entry of the directory: 128 bytes at a multiple of 128, the name first, its length at 64.
  for (let at = file.indexOf(name); at >= 0; at = file.indexOf(name, at + 1))
    if (at % 128 === 0 && at + 66 <= file.length && file.readUInt16LE(at + 64) === name.length)
      return true;
  return false;
}

/** The value, or why there is none: the text is no JSON, or more than 1,000 levels deep. */
function parseJson(text: string, budget: Budget): { value: unknown } | 'invalid' | 'deep' {
  const scan = scanJson(text, budget);
  if (typeof scan === 'string') return scan;
  // Both are in Node 22 and not yet in the types of ES2023.
  const { rawJSON } = JSON as unknown as { rawJSON(source: string): unknown };
  const keepDigits = (_key: string, value: unknown, context?: { source?: string }): unknown => {
    const source = context?.source;
    const loses = typeof value === 'number' && !Number.isSafeInteger(value);
    return loses && source && /^-?\d+$/.test(source) ? rawJSON(source) : value;
  };
  try {
    return { value: scan.longIntegers ? JSON.parse(text, keepDigits) : JSON.parse(text) };
  } catch {
    return 'invalid';
  }
}

function detectText(text: Decoded, fileName: string, budget: Budget): Detected | ReadErrorCode {
  const body = text.text.trimStart();
  if (PRINTED.test(text.text) || MARKUP.test(body)) return 'unknown_format';
  if (/^BEGIN:VCARD/i.test(body)) return { kind: 'vcard', text };
  const isNamedJson = /\.json$/i.test(fileName);
  const looksLikeJson = body.startsWith('{') || body.startsWith('[');
  if (looksLikeJson || isNamedJson) {
    const json = parseJson(body, budget);
    if (typeof json === 'object') return { kind: 'json', text, json };
    if (json === 'deep' || (looksLikeJson && isNamedJson)) return { kind: 'json', text };
  }
  return { kind: 'csv', text };
}

/**
 * The kind of a file with what was read to know it, or the code that ends the read. The name is a
 * hint between text formats only. Throws a `ReadStop` for a broken limit and an `EntryFault` for an
 * archive that cannot be read.
 */
export async function detect(
  bytes: Uint8Array,
  fileName: string | undefined,
  budget: Budget,
): Promise<Detected | ReadErrorCode> {
  if (!bytes.length) return 'empty';
  if (isArchive(bytes)) {
    const archive = await openArchive(bytes, budget);
    const kind = await kindOfArchive(archive, budget);
    return kind === 'xlsx' || kind === 'zip' ? { kind, archive } : kind;
  }
  if (isDocument(bytes)) return 'unknown_format';
  const text = decodeText(bytes, budget);
  if (text) return detectText(text, fileName ?? '', budget);
  // Asked last: to `file-type` the text `BMI;Name` is a picture.
  const type = await fileTypeFromBuffer(bytes.subarray(0, HEAD)).catch(() => undefined);
  return type?.ext === 'cfb' && isEncryptedPackage(bytes) ? 'encrypted' : 'unknown_format';
}
