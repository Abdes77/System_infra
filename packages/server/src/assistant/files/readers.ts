// One registry that turns the bytes of a clean file into content (TAS9 design D13). Its shape is
// a contract: later readers register here and get the same
// limits and the same time limit. Nothing here logs: an error of a reader may hold text of the
// file, so only a code leaves. Documents (PDF, Word, e-mail, HTML) are not in this registry: they are
// read only while they are switched on for the workspace (`documents.ts`, called by `stored.ts`).
import { normalizeContentType } from '../../files/detect.ts';
import { limitContent } from './limits.ts';
import { cutPicture, type PictureCode } from './pictures.ts';
import { readSheets } from './sheets.ts';
import { readTable } from './table.ts';
import { readText } from './text.ts';

export interface FileReader {
  /** Content types. */
  kinds: readonly string[];
  /** `info.complete` is false when the bytes are only the start of the file. */
  read(
    bytes: Uint8Array,
    name: string,
    signal: AbortSignal,
    info: { complete: boolean },
  ): Promise<FileContent>;
}

export type FileContent =
  | { kind: 'picture'; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number }
  | {
      kind: 'text' | 'table' | 'document';
      pages: number;
      lines: { n: number; page: number; text: string }[];
      notices: string[];
    }
  | { kind: 'other'; code: FileCode };

export type FileCode =
  | 'kind_not_readable'
  | 'too_large'
  | 'damaged'
  | 'password'
  | 'reading_off'
  | 'reading_failed'
  | 'too_slow'
  | PictureCode;

export const READ_TIMEOUT_MS = 8000;

const readers = new Map<string, FileReader>();

export function registerFileReader(r: FileReader): void {
  const kinds = r.kinds.map(normalizeContentType);
  const taken = kinds.find((kind, i) => readers.has(kind) || kinds.indexOf(kind) !== i);
  if (taken !== undefined) throw new Error(`a file reader for ${taken} is already registered`);
  for (const kind of kinds) readers.set(kind, r);
}

/** The longest `notices` as JSON, well below what `tenant.assistant_files` takes. */
const MAX_NOTICES_BYTES = 1000;
const isPage = (page: number): boolean =>
  Number.isInteger(page) && page >= 0 && page <= 2_147_483_647;

/**
 * The content within the limits. Page numbers or notices the assistant's table would refuse throw
 * here, without a word of the file: the database's own error would quote the row, lines included.
 */
function limited(content: FileContent): FileContent {
  if (content.kind === 'picture' || content.kind === 'other') return content;
  const { lines, notices } = limitContent(content.lines, content.notices);
  const sound =
    isPage(content.pages) &&
    lines.every((line) => isPage(line.page)) &&
    Buffer.byteLength(JSON.stringify(notices)) <= MAX_NOTICES_BYTES;
  if (!sound) throw new Error('a file reader broke its contract');
  return { ...content, lines, notices };
}

/** Whether a reader for the content type is registered; without one its bytes need not be read. */
export function canRead(contentType: string): boolean {
  return readers.has(normalizeContentType(contentType));
}

/** The content of a file of a content type. It never rejects: what fails is a code. */
export async function readContent(
  bytes: Uint8Array,
  contentType: string,
  name: string,
  options: { complete?: boolean; timeoutMs?: number } = {},
): Promise<FileContent> {
  const reader = readers.get(normalizeContentType(contentType));
  if (!reader) return { kind: 'other', code: 'kind_not_readable' };
  const info = { complete: options.complete ?? true };
  return contentWithin(
    (signal) => reader.read(bytes, name, signal, info),
    options.timeoutMs ?? READ_TIMEOUT_MS,
  );
}

/** What `read` gives, within the limits and the time: `too_slow` after it. It never rejects. */
export async function contentWithin(
  read: (signal: AbortSignal) => Promise<FileContent>,
  timeoutMs: number,
): Promise<FileContent> {
  const controller = new AbortController();
  const slow: FileContent = { kind: 'other', code: 'too_slow' };
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const content = await Promise.race([read(controller.signal), timeout]);
    // A reader that never yields answers before the timer can fire: the clock decides too.
    if (content === null || performance.now() - started > timeoutMs) {
      controller.abort();
      return slow;
    }
    return limited(content);
  } catch {
    return { kind: 'other', code: 'damaged' };
  } finally {
    clearTimeout(timer);
  }
}

/** What sort of file a content type is, whether or not a reader for it is registered. */
export function kindOf(contentType: string): 'picture' | 'text' | 'table' | 'document' | 'other' {
  const type = normalizeContentType(contentType);
  if (type.startsWith('image/')) return 'picture';
  if (type === 'text/plain') return 'text';
  if (TABLE_TYPES.has(type)) return 'table';
  if (DOCUMENT_TYPES.has(type)) return 'document';
  return 'other';
}

const OFFICE = 'application/vnd.openxmlformats-officedocument';
const OPEN_DOCUMENT = 'application/vnd.oasis.opendocument';

const TABLE_TYPES: ReadonlySet<string> = new Set([
  'text/csv',
  `${OFFICE}.spreadsheetml.sheet`,
  `${OPEN_DOCUMENT}.spreadsheet`,
  'application/vnd.ms-excel',
]);

const DOCUMENT_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  `${OFFICE}.wordprocessingml.document`,
  `${OFFICE}.presentationml.presentation`,
  `${OPEN_DOCUMENT}.text`,
  `${OPEN_DOCUMENT}.presentation`,
  'application/msword',
  'application/vnd.ms-powerpoint',
  'message/rfc822',
  'text/html',
]);

registerFileReader({
  kinds: ['image/jpeg', 'image/png'],
  async read(bytes) {
    const cut = cutPicture(bytes);
    if (!cut.ok) return { kind: 'other', code: cut.code };
    const { mediaType, width, height } = cut;
    return { kind: 'picture', mediaType, width, height };
  },
});
registerFileReader({
  kinds: ['image/gif', 'image/webp'],
  async read() {
    return { kind: 'other', code: 'picture_kind' };
  },
});
registerFileReader({
  kinds: ['text/plain'],
  async read(bytes, _name, _signal, { complete }) {
    return readText(bytes, complete);
  },
});
registerFileReader({
  kinds: ['text/csv'],
  async read(bytes, _name, _signal, { complete }) {
    return readTable(bytes, complete);
  },
});
registerFileReader({
  kinds: [`${OFFICE}.spreadsheetml.sheet`, `${OPEN_DOCUMENT}.spreadsheet`],
  async read(bytes) {
    return readSheets(bytes);
  },
});
