// What a model gets of a file (TAS9, design part 46 D13): the only two functions that give one.
// `fileForModel` is for the caller's own upload (`ownFile`), `attachmentForModel` for a file a
// record holds, reached only through that record with the caller's own store, exactly as
// `files.download` does (permissions.md §5.4): no byte is read before that check gave the file,
// and nothing of it is kept, neither a row nor a copy in memory. A picture is its cut copy, made
// anew at each call; everything else is numbered lines inside a `<file>` block that no text and
// no name of a file can close or open, and the pages of a document that have no text are pictures
// beside them, drawn outside the server at each call (`documents.ts`). Nothing here logs: a name or
// a line is the user's.
import { type DownloadRefusal, fileForDownload, NotFoundError } from '@erp/records';
import { MAX_FILE_NAME, UNSAFE_CHARS } from '../../files/detect.ts';
import { neutral } from '../../knowledge/model.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { drawScanned, type PagePicture, readingFor, scannedPages } from './documents.ts';
import { TAG_CHARS } from './limits.ts';
import { cutPicture } from './pictures.ts';
import type { FileCode } from './readers.ts';
import { mayUseFiles, ownFile } from './store.ts';
import { readStored, storedSha256, storeOrThrow } from './stored.ts';

export type FileForModel =
  | {
      kind: 'picture';
      /** Made safe to stand in a prompt, as in every kind. */
      name: string;
      mediaType: 'image/jpeg' | 'image/png';
      width: number;
      height: number;
      /** The cut copy, not the stored original. */
      bytes: Uint8Array;
      /** The hash of the stored original. */
      sha256: string;
    }
  | {
      kind: 'text' | 'table' | 'document';
      name: string;
      pages: number;
      /** How many lines there are. */
      count: number;
      notices: string[];
      sha256: string;
      /**
       * Of a spreadsheet: the data rows of all sheets given, also those without a line. `isExact` is
       * false when there may be more. A CSV has none: its `count` of lines says it.
       */
      rows?: { count: number; isExact: boolean };
      /**
       * Whole lines from line `from` on, at most `count` of them and at most `MAX_SLICE_CHARS`
       * characters with the marks, one closed `<file>` block for each page; `next` is the line to
       * go on with, or null at the end.
       */
      lines(from: number, count: number): { text: string; next: number | null };
      /**
       * Of a document: the pages the notices `scanned_page:<page>` name, at most 4, as pictures.
       * Not there when there is none, or when the caller asked for none.
       */
      pictures?: PagePicture[];
    }
  | { kind: 'other'; code: FileCode | DownloadRefusal };

/** The most characters one call of `lines` gives, marks included. */
export const MAX_SLICE_CHARS = 8000;
const CLOSE = '</file>';

/**
 * The name as it may stand in `name="…"`. `neutral` first: were a mark between two lone halves of
 * a surrogate pair removed before it, they would become a character nobody wrote.
 */
function safeName(name: string): string {
  const clean = neutral(name)
    .replace(UNSAFE_CHARS, '')
    .replace(TAG_CHARS, '')
    .replace(/[\u2028\u2029]/g, '')
    .replaceAll('"', "'");
  return Array.from(clean).slice(0, MAX_FILE_NAME).join('');
}

/** A number of the model as a whole number of at least 1; anything else is 1. */
const whole = (value: number): number =>
  Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1;

interface Text {
  kind: 'text' | 'table' | 'document';
  name: string;
  pages: number;
  /** Through `limitContent`: no line is longer than `MAX_LINE_CHARS`, so one always fits a slice. */
  lines: readonly { page: number; text: string }[];
  notices: string[];
  sha256: string;
  pictures?: PagePicture[];
}

const SHEET_ROWS = /^sheet_rows(_min)?:\d+:(\d+)$/;

/**
 * The rows the notices of the reader of spreadsheets tell of; undefined for any other file. Only a
 * spreadsheet can have no page: one of which no sheet is given.
 */
function rowsOf(
  pages: number,
  notices: readonly string[],
): { count: number; isExact: boolean } | undefined {
  let isSheets = pages === 0;
  let count = 0;
  let isExact = !notices.some((notice) => notice.startsWith('sheets_unread:'));
  for (const notice of notices) {
    const found = SHEET_ROWS.exec(notice);
    if (!found) continue;
    isSheets = true;
    count += Number(found[2]);
    if (found[1]) isExact = false;
  }
  return isSheets ? { count, isExact } : undefined;
}

/**
 * Which lines are headers: of a CSV the first one, of a spreadsheet the second kept line of each
 * page, behind the name of its sheet.
 */
function headersOf(lines: readonly { page: number }[], isSheets: boolean): ReadonlySet<number> {
  if (!isSheets) return new Set([0]);
  const headers = new Set<number>();
  let first = 0;
  for (const [i, { page }] of lines.entries()) {
    if (lines[first]?.page !== page) first = i;
    if (i === first + 1) headers.add(i);
  }
  return headers;
}

function textForModel({
  kind,
  name,
  pages,
  lines: all,
  notices,
  sha256,
  pictures,
}: Text): FileForModel {
  const safe = safeName(name);
  const rows = kind === 'table' ? rowsOf(pages, notices) : undefined;
  const headers = kind === 'table' ? headersOf(all, rows !== undefined) : new Set<number>();
  const lines = (from: number, count: number): { text: string; next: number | null } => {
    const start = whole(from) - 1;
    const slice = all.slice(start, start + whole(count));
    let text = '';
    let page: number | null = null;
    let at = start;
    for (const line of slice) {
      const header = headers.has(at) ? ' (header)' : '';
      let more = `${at + 1}${header}: ${neutral(line.text)}\n`;
      if (line.page !== page) {
        more = `${page === null ? '' : `${CLOSE}\n`}<file name="${safe}" page="${line.page}">\n${more}`;
      }
      if (text.length + more.length + CLOSE.length > MAX_SLICE_CHARS) break;
      text += more;
      page = line.page;
      at += 1;
    }
    return { text: page === null ? '' : text + CLOSE, next: at < all.length ? at + 1 : null };
  };
  return {
    kind,
    name: safe,
    pages,
    count: all.length,
    notices,
    sha256,
    ...(rows && { rows }),
    lines,
    ...(pictures?.length && { pictures }),
  };
}

export interface ForModelOptions {
  /** False leaves out the pictures of a document's pages, and nothing is drawn. Default: true. */
  pictures?: boolean;
}

/** The text with the pictures of the pages its notices name; `bytes` is asked only for those. */
async function withPictures(
  text: Text,
  { features }: Pick<TenantContext, 'features'>,
  options: ForModelOptions,
  bytes: () => Promise<Uint8Array | null>,
): Promise<FileForModel> {
  const isDrawn = options.pictures !== false && text.kind === 'document';
  if (!isDrawn || scannedPages(text.notices).length === 0) return textForModel(text);
  return textForModel({
    ...text,
    ...(await drawScanned(readingFor(features), await bytes(), text.notices)),
  });
}

function pictureForModel(name: string, bytes: Uint8Array | null, sha256: string): FileForModel {
  if (!bytes) return { kind: 'other', code: 'damaged' };
  const cut = cutPicture(bytes);
  if (!cut.ok) return { kind: 'other', code: cut.code };
  const { mediaType, width, height } = cut;
  return {
    kind: 'picture',
    name: safeName(name),
    mediaType,
    width,
    height,
    bytes: cut.bytes,
    sha256,
  };
}

/**
 * The caller's own upload, handed over with `assistantFiles.add` before. `NotFoundError` for every
 * file the caller does not reach, and whenever files may not be used in this request.
 */
export async function fileForModel(
  ctx: TenantContext,
  fileId: string,
  options: ForModelOptions = {},
): Promise<FileForModel> {
  const file = await ownFile(ctx, fileId);
  if (file.state === 'waiting') return { kind: 'other', code: 'file_not_ready' };
  // Read without a hash: its bytes went while they were read.
  if (file.code || !file.sha256) return { kind: 'other', code: file.code ?? 'damaged' };
  const { name, sha256, lines } = file;
  const ref = { tenantId: ctx.db.tenantId, fileId: fileId.toLowerCase() };
  if (lines) {
    const kind = file.kind === 'text' || file.kind === 'table' ? file.kind : 'document';
    const text: Text = { kind, name, pages: file.pages ?? 1, lines, notices: file.notices, sha256 };
    return withPictures(text, ctx, options, () => storeOrThrow().read(ref));
  }
  return pictureForModel(name, await storeOrThrow().read(ref), sha256);
}

/**
 * File `at.fileId` in attachment field `at.fieldId` of a record, as `files.download` gives it to
 * the same caller. `NotFoundError` for a record that is missing or unreadable, a field that is
 * hidden or no attachment field, a file that is not in the value, and whenever files may not be
 * used in this request.
 */
export async function attachmentForModel(
  ctx: TenantContext,
  at: { typeId: string; recordId: string; fieldId: string; fileId: string },
  options: ForModelOptions = {},
): Promise<FileForModel> {
  if (!mayUseFiles(ctx)) throw new NotFoundError('unknown file');
  const { db, store, schema, policy } = ctx;
  const check = await fileForDownload({ db, store, schema, policy }, at);
  if ('refused' in check) return { kind: 'other', code: check.refused };
  const { file } = check;
  const ref = { tenantId: db.tenantId, fileId: file.id };
  const reading = await readStored(ref, file, ctx.features);
  const { content } = reading;
  if (content.kind === 'other') return content;
  const [row] = await db.read((tx) =>
    tx.query<{ sha256: string | null }>(
      'select sha256 from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, file.id],
    ),
  );
  const sha256 = row?.sha256 ?? (await storedSha256(ref, reading));
  if (!sha256) return { kind: 'other', code: 'damaged' };
  if (content.kind === 'picture') return pictureForModel(file.name, reading.bytes, sha256);
  const text = { ...content, name: file.name, sha256 };
  return withPictures(text, ctx, options, async () => reading.bytes);
}
