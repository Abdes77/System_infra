// The types an attachment may have and the check of what arrived (docs/design/part-03.md D12 to
// D14, section 4.4). A file is judged by its first bytes, never by its name or the type the
// browser claimed: `detectType` answers the type the bytes are, and only when that is the type
// the uploader named. Binary signatures are read by `file-type` (MIT); plain text and CSV are
// bytes that are valid UTF-8 without a NUL byte. DOCX, XLSX, PPTX, ODT and ODS are ZIP
// containers: when `file-type` names the format inside, it must be the claimed one; when the
// first bytes show only a ZIP (the part that names the format lies further on), the claimed
// container type stands. What only a member may upload, a web page and an e-mail, is a list of its
// own (`MEMBER_TYPES`), so that nothing a stranger sends is judged by it.
import { fileTypeFromBuffer } from 'file-type';
import { MAX_ATTACHMENT_BYTES } from '../adapters/object-store.ts';

export { MAX_ATTACHMENT_BYTES };

/** How many first bytes the server reads to judge an upload. */
export const DETECT_BYTES = 4096;
/** The longest file name kept, in characters. */
export const MAX_FILE_NAME = 255;

/** The states of a `tenant.file_objects` row (design 3.1). */
export const FILE_STATUSES = ['uploading', 'scanning', 'clean', 'infected', 'failed'] as const;
export type FileStatus = (typeof FILE_STATUSES)[number];

export interface AttachmentType {
  /** The media type, lower case, without parameters. */
  contentType: string;
  /** The file extensions of the type, lower case, without the dot. */
  extensions: readonly string[];
  /** How the first bytes are judged. */
  kind: 'binary' | 'text' | 'zip-container' | 'zip' | 'mail';
}

/** The types an attachment may have (design 4.4). */
export const ATTACHMENT_TYPES: readonly AttachmentType[] = [
  { contentType: 'application/pdf', extensions: ['pdf'], kind: 'binary' },
  { contentType: 'image/png', extensions: ['png'], kind: 'binary' },
  { contentType: 'image/jpeg', extensions: ['jpg', 'jpeg'], kind: 'binary' },
  { contentType: 'image/gif', extensions: ['gif'], kind: 'binary' },
  { contentType: 'image/webp', extensions: ['webp'], kind: 'binary' },
  { contentType: 'text/plain', extensions: ['txt', 'text', 'log', 'md'], kind: 'text' },
  { contentType: 'text/csv', extensions: ['csv'], kind: 'text' },
  {
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extensions: ['docx'],
    kind: 'zip-container',
  },
  {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extensions: ['xlsx'],
    kind: 'zip-container',
  },
  {
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    extensions: ['pptx'],
    kind: 'zip-container',
  },
  {
    contentType: 'application/vnd.oasis.opendocument.text',
    extensions: ['odt'],
    kind: 'zip-container',
  },
  {
    contentType: 'application/vnd.oasis.opendocument.spreadsheet',
    extensions: ['ods'],
    kind: 'zip-container',
  },
  { contentType: 'application/zip', extensions: ['zip'], kind: 'zip' },
];

/**
 * What a member may upload beside `ATTACHMENT_TYPES` (`checkUploadStart` with `member`). A web page
 * is kept as the text its bytes are: `text/html` is a type nothing here takes or sends, so no way
 * out can ever serve a file as a page.
 */
export const MEMBER_TYPES: readonly AttachmentType[] = [
  { contentType: 'text/plain', extensions: ['html', 'htm'], kind: 'text' },
  { contentType: 'message/rfc822', extensions: ['eml'], kind: 'mail' },
];

/** The claimed type as stored: lower case, without parameters (`text/csv; charset=utf-8`). */
export function normalizeContentType(contentType: string): string {
  const [type = ''] = String(contentType ?? '').split(';');
  return type.trim().toLowerCase();
}

/** The attachment type of a media type; undefined for any other type. */
export function attachmentType(contentType: string): AttachmentType | undefined {
  const type = normalizeContentType(contentType);
  return ATTACHMENT_TYPES.find((t) => t.contentType === type);
}

/** The extension of a file name, lower case, without the dot; '' when it has none. */
export function extensionOf(name: string): string {
  const base = String(name ?? '');
  const dot = base.lastIndexOf('.');
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : '';
}

/** True when the name's extension belongs to the attachment type of `contentType`. */
export function nameFitsType(name: string, contentType: string): boolean {
  const type = attachmentType(contentType);
  return !!type && type.extensions.includes(extensionOf(name));
}

// Control characters (C0, DEL, C1) and the marks that turn the writing direction (one placed
// before `fdp.exe` makes `evil` + it + `fdp.exe` show as `evilexe.pdf`); all are dropped from a name.
export const UNSAFE_CHARS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are removed on purpose
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The name a file is kept under: the last part of a path (`/` or `\`), without control
 * characters or reordering marks, without spaces and dots at either end, at most 255 characters
 * (a long name loses the end of its stem, never its extension). '' when nothing is left.
 */
export function cleanFileName(name: string): string {
  const parts = String(name ?? '')
    .normalize('NFC')
    .split(/[/\\]/);
  const last = (parts[parts.length - 1] ?? '').replace(UNSAFE_CHARS, '');
  const trimmed = last.replace(/^[\s.]+|[\s.]+$/g, '');
  const chars = Array.from(trimmed);
  if (chars.length <= MAX_FILE_NAME) return trimmed;
  const ext = extensionOf(trimmed);
  // The extension as written (lower-casing may change its length, as `İ` does).
  const tail = ext ? Array.from(trimmed.slice(trimmed.lastIndexOf('.'))) : [];
  if (tail.length >= MAX_FILE_NAME) return chars.slice(0, MAX_FILE_NAME).join('');
  const stem = chars.slice(0, chars.length - tail.length).slice(0, MAX_FILE_NAME - tail.length);
  return `${stem.join('').replace(/[\s.]+$/g, '')}${tail.join('')}`;
}

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0): boolean =>
  bytes.length >= at + signature.length && signature.every((v, i) => bytes[at + i] === v);

/** A ZIP local file header, or the end record of an empty archive. */
const isZip = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]);

/**
 * True for text: valid UTF-8 without a NUL byte. `whole` says the bytes are the whole file; when
 * they are only its start, a character cut at the end is no fault.
 */
export function isUtf8Text(bytes: Uint8Array, whole: boolean): boolean {
  if (bytes.length === 0 || bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: !whole });
    return true;
  } catch {
    return false;
  }
}

/** A header field at the start of a line; its name is letters, digits and `-`. */
const HEADER_FIELD = /^([a-z0-9-]+):/i;
/** The fields of which a mail has at least one. */
const MAIL_FIELDS: ReadonlySet<string> = new Set([
  'from',
  'to',
  'subject',
  'date',
  'received',
  'return-path',
  'message-id',
  'mime-version',
]);

/**
 * True for the start of an e-mail: no NUL byte, first a header field or the `From ` line of a
 * mailbox, and one of `MAIL_FIELDS` before the empty line that ends the header. The bytes need not
 * be UTF-8 (old mail is not), and nothing is parsed or decoded.
 */
function isMail(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  // One character a byte: header names are ASCII.
  const lines = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .toString('latin1')
    .split(/\r\n|\r|\n/);
  const first = lines.findIndex((line) => line.trim() !== '');
  const start = lines[first];
  if (start === undefined || !(HEADER_FIELD.test(start) || start.startsWith('From '))) return false;
  for (const line of lines.slice(first)) {
    if (line === '') return false;
    const name = HEADER_FIELD.exec(line)?.[1];
    if (name && MAIL_FIELDS.has(name.toLowerCase())) return true;
  }
  return false;
}

/** What `file-type` reads from the bytes; undefined when it knows no signature there. */
async function sniff(bytes: Uint8Array): Promise<{ ext: string; mime: string } | undefined> {
  if (bytes.length === 0) return undefined;
  try {
    return await fileTypeFromBuffer(bytes);
  } catch {
    return undefined;
  }
}

export interface DetectOptions {
  /** The bytes are the whole file (default: only its first bytes). */
  whole?: boolean;
}

/**
 * The type the first bytes of an upload are, when that is the claimed type of `ATTACHMENT_TYPES` or
 * `MEMBER_TYPES` (who may claim one of the latter is decided at the start of the upload); null when
 * the claimed type is none of them or the bytes are something else (a renamed program, a
 * PNG sent as a PDF, a binary sent as text).
 */
export async function detectType(
  firstBytes: Uint8Array,
  claimedType: string,
  options: DetectOptions = {},
): Promise<string | null> {
  const claimed = normalizeContentType(claimedType);
  const type =
    attachmentType(claimed) ?? MEMBER_TYPES.find(({ contentType }) => contentType === claimed);
  if (!type) return null;
  const bytes = firstBytes.subarray(0, DETECT_BYTES);
  const whole = options.whole ?? false;
  if (type.kind === 'text') return isUtf8Text(bytes, whole) ? type.contentType : null;
  if (type.kind === 'mail') return isMail(bytes) ? type.contentType : null;
  if (type.kind === 'zip') return isZip(bytes) ? type.contentType : null;
  const found = await sniff(bytes);
  if (!found) return null;
  if (type.kind === 'zip-container') {
    if (!isZip(bytes)) return null;
    if (found.mime === type.contentType) return type.contentType;
    // Only the container is visible in the first bytes: the claimed format stands.
    return found.mime === 'application/zip' ? type.contentType : null;
  }
  switch (type.contentType) {
    case 'image/png':
      // An animated PNG is a PNG.
      return found.mime === 'image/png' || found.mime === 'image/apng' ? type.contentType : null;
    case 'application/pdf':
      // An Illustrator file saved as PDF is a PDF.
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) &&
        (found.mime === 'application/pdf' || found.ext === 'ai')
        ? type.contentType
        : null;
    default:
      return found.mime === type.contentType ? type.contentType : null;
  }
}
