// Documents for the assistant (TAS12S02): PDF, Word, e-mail and HTML become numbered lines, and pages
// without text become pictures. Nothing is parsed or decoded here: a registered `DocumentReading` does
// it outside the server. The switch is asked at each call and has two parts, the reader and the
// feature `intake.documents`; without both a document is `reading_off`. Notices are codes and numbers.
// Nothing logs: an error of a reader may hold text of the file.
import type { DocErrorCode, DocNoticeCode, DocResult, DocResume } from '@erp/intake-docs';
import { type DocumentReading, documentReading } from '../../adapters/document-reader.ts';
import { normalizeContentType } from '../../files/detect.ts';
import { visibleLines } from '../../intake/documents/visible.ts';
import { MAX_CONTENT_CHARS } from './limits.ts';
import { cutPicture, MAX_PICTURE_BYTES, MAX_PICTURE_SIDE } from './pictures.ts';
import { contentWithin, type FileCode, type FileContent, READ_TIMEOUT_MS } from './readers.ts';
import { rowText } from './table.ts';
import { decodeText } from './text.ts';

// ---------- the switch ----------

/** The reader for a workspace with these features; undefined when reading is off for it. */
export function readingFor(features: readonly string[]): DocumentReading | undefined {
  return features.includes('intake.documents') ? documentReading() : undefined;
}

/** The codes that are not the last word on a document: the next call may read it after all. */
export const UNSETTLED_CODES: readonly FileCode[] = ['reading_off', 'reading_failed', 'too_slow'];

// ---------- what is a document ----------

export type DocumentFormat = 'pdf' | 'docx' | 'eml' | 'html';

const FORMATS: ReadonlyMap<string, DocumentFormat> = new Map([
  ['application/pdf', 'pdf'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['message/rfc822', 'eml'],
  ['text/html', 'html'],
]);

/** The types a web page can be kept as. */
const TEXT_TYPES: ReadonlySet<string> = new Set(['text/plain', 'text/csv']);
/** `page.html`, `PAGE.HTM`, and with an ending more, as an upload has to have one: `page.html.txt`. */
const PAGE_NAME = /\.html?(?:\.[^.]*)?$/i;

/** The format of a document as its type and name tell it; null for any other file. */
export function documentFormat(file: { contentType: string; name: string }): DocumentFormat | null {
  const type = normalizeContentType(file.contentType);
  if (TEXT_TYPES.has(type)) return PAGE_NAME.test(file.name.trim()) ? 'html' : null;
  return FORMATS.get(type) ?? null;
}

/** Whether a file of the type can be a web page kept as text, which only its bytes tell. */
export const mayBePage = (contentType: string): boolean =>
  TEXT_TYPES.has(normalizeContentType(contentType));

const PAGE_START = /<(?:!doctype\s*html|html|head|body)/iy;

/**
 * Whether a text starts as a web page, behind a byte order mark, white space, comments and
 * `<?xml …?>`. A comment that is still open where the bytes were cut (`complete` is false) hides what
 * follows it: such a text is taken for a page.
 */
export function startsAsPage(bytes: Uint8Array, complete: boolean): boolean {
  const text = decodeText(bytes, complete)?.text;
  if (text === undefined) return false;
  let at = 0;
  /** Goes on behind the next match of `pattern`; false when there is none. */
  const pass = (pattern: RegExp): boolean => {
    pattern.lastIndex = at;
    if (!pattern.test(text)) return false;
    at = pattern.lastIndex;
    return true;
  };
  for (;;) {
    pass(/\s*/y);
    // As browsers read them: `<!-->` and `<!--->` are whole comments, and `--!>` ends one.
    if (pass(/<!---?>/y)) continue;
    if (pass(/<!--/y)) {
      if (!pass(/--!?>/g)) return !complete;
    } else if (pass(/<\?xml/iy)) {
      if (!pass(/>/g)) return !complete;
    } else return pass(PAGE_START);
  }
}

// ---------- reading ----------

/** The clock of the first call of the reader. */
const FIRST_CALL_MS = 6500;
/** What a further call leaves of the time, to give its answer. */
const ANSWER_MS = 500;
/** No further call with less time than this left. */
const MIN_LEFT_MS = 1500;
/** A further call that did not answer by then is given up: what was read before is given. */
const LAST_MS = 200;
/** A little over what a content holds, so the limits see that something is over. */
const MAX_READ_CHARS = MAX_CONTENT_CHARS + 10_000;
/** The most pages of a file given as pictures. */
const MAX_PAGE_PICTURES = 4;

/** The notices of the reader that are passed on as they are. */
const PASSED_ON: ReadonlySet<DocNoticeCode> = new Set<DocNoticeCode>([
  'hidden_text',
  'hidden_unsure',
  'bodies_differ',
  'page_unread',
  'text_cut',
  'pictures_skipped',
  'table_uncertain',
]);

function codeOf(code: DocErrorCode): FileCode {
  switch (code) {
    case 'encrypted':
      return 'password';
    case 'too_large':
    case 'unpacked_too_large':
    case 'too_many_pages':
    case 'picture_too_large':
      return 'too_large';
    case 'time':
      return 'too_slow';
    default:
      return 'damaged';
  }
}

/** What `work` gives, or null when `ms` are over first; how `work` ends then is not looked at. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work, over]);
  } finally {
    clearTimeout(timer);
  }
}

type Read = Extract<DocResult, { ok: true }>['document'];

/** What the calls of one document gave. */
class Gathered {
  readonly #pages = new Set<number>();
  readonly #scanned: number[] = [];
  readonly #lines: Read['lines'] = [];
  /** The rows of found tables, as lines, by their page. */
  readonly #rows = new Map<number, string[]>();
  /** The page of the last row of a table. */
  readonly #tables = new Map<number, number>();
  readonly #said = new Set<string>();
  #attachments = 0;
  #chars = 0;

  /** The text holds all a content can. */
  get full(): boolean {
    return this.#chars >= MAX_CONTENT_CHARS || this.#said.has('text_cut');
  }

  /** Whether a page of `document` is new. */
  hasNews(document: Read): boolean {
    return document.pages.some(({ page }) => !this.#pages.has(page));
  }

  add({ pages, lines, tables, attachments, notices }: Read): void {
    for (const { page, kind } of pages) {
      if (kind === 'picture' && !this.#pages.has(page)) this.#scanned.push(page);
      this.#pages.add(page);
    }
    for (const line of lines) {
      this.#lines.push(line);
      this.#chars += line.text.length + 1;
    }
    for (const found of tables) this.#table(found);
    this.#attachments += attachments.length;
    for (const { code, count } of notices) {
      if (PASSED_ON.has(code)) this.#said.add(code);
      if (code === 'attachment_skipped') this.#attachments += count ?? 1;
    }
  }

  /** The header stands on the page of the table; a row on its own, where the table runs over. */
  #table({ number, page, table, places }: Read['tables'][number]): void {
    let at = this.#tables.get(number);
    if (at === undefined) {
      at = page;
      this.#row(page, table.columns);
    }
    for (const [i, row] of table.rows.entries()) {
      at = Math.max(at, places[i]?.find((place) => place !== null)?.page ?? at);
      this.#row(
        at,
        row.map((cell) => cell ?? ''),
      );
    }
    this.#tables.set(number, at);
  }

  #row(page: number, cells: readonly string[]): void {
    const text = rowText(cells);
    const rows = this.#rows.get(page);
    if (rows) rows.push(text);
    else this.#rows.set(page, [text]);
    this.#chars += text.length + 1;
  }

  content(hasPagesLeft: boolean): FileContent {
    // Which lines may be shown is decided in one place, for the import and here.
    const visible = visibleLines(this.#lines);
    const byPage = new Map<number, string[]>();
    const put = (page: number, texts: readonly string[]): void => {
      const known = byPage.get(page);
      if (known) for (const text of texts) known.push(text);
      else byPage.set(page, [...texts]);
    };
    for (const { page, text } of visible.lines) put(page, [text]);
    for (const [page, rows] of this.#rows) put(page, rows);
    const lines = [...byPage]
      .sort(([a], [b]) => a - b)
      .flatMap(([page, texts]) => texts.map((text) => ({ n: 0, page, text })));

    const said = new Set(this.#said);
    if (visible.leftOut.size > 0) said.add('hidden_text');
    if (hasPagesLeft) said.add('pages_left');
    if (this.#attachments > 0) said.add(`attachments_left:${this.#attachments}`);
    const notices = withScanned(
      [...said],
      this.#scanned.slice(0, MAX_PAGE_PICTURES),
      Math.max(0, this.#scanned.length - MAX_PAGE_PICTURES),
    );
    return { kind: 'document', pages: this.#pages.size, lines, notices };
  }
}

async function readAll(
  reading: DocumentReading,
  bytes: Uint8Array,
  format: DocumentFormat,
  signal: AbortSignal,
  until: number,
): Promise<FileContent> {
  const failed = (code: FileCode): FileContent => ({ kind: 'other', code });
  const hint = format === 'html' || format === 'eml' ? { hint: format } : {};
  const ask = (left: number, resume?: DocResume, own?: AbortSignal): Promise<DocResult> =>
    reading.read({
      bytes,
      ...hint,
      ...(resume && { resume }),
      limits: {
        maxMs: Math.floor(Math.min(FIRST_CALL_MS, left - ANSWER_MS)),
        maxChars: MAX_READ_CHARS,
      },
      signal: own ? AbortSignal.any([signal, own]) : signal,
    });

  let first: DocResult;
  try {
    first = await ask(until - performance.now());
  } catch {
    // No machine is to be had: no fault of the file.
    return failed('reading_failed');
  }
  if (!first.ok) return failed(codeOf(first.code));
  if (first.document.format !== format) return failed('damaged');
  const gathered = new Gathered();
  gathered.add(first.document);

  let { resume } = first;
  while (resume !== null && !gathered.full) {
    const left = until - performance.now();
    if (left <= MIN_LEFT_MS) break;
    const own = new AbortController();
    let next: DocResult | null;
    try {
      next = await within(ask(left, resume, own.signal), left - LAST_MS);
    } catch {
      next = null;
    }
    // Whatever stops a further call, the pages before it are read.
    if (!next?.ok) {
      own.abort();
      break;
    }
    if (next.document.format !== format) return failed('damaged');
    // Without a new page the end of the last one can still come, but only as the end of all.
    const isEnd = next.resume === null && next.document.pages.length === 0;
    if (!isEnd && !gathered.hasNews(next.document)) break;
    gathered.add(next.document);
    resume = next.resume;
  }
  return gathered.content(resume !== null);
}

/** The content of a document through `reading`, within one time limit. It never rejects. */
export function readAsDocument(
  reading: DocumentReading,
  bytes: Uint8Array,
  format: DocumentFormat,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<FileContent> {
  const until = performance.now() + timeoutMs;
  return contentWithin((signal) => readAll(reading, bytes, format, signal, until), timeoutMs);
}

// ---------- pages as pictures ----------

/** A page without text, drawn outside the server; its bytes went through `cutPicture`. */
export interface PagePicture {
  page: number;
  mediaType: 'image/jpeg';
  width: number;
  height: number;
  bytes: Uint8Array;
}

const SCANNED_PAGE = /^scanned_page:(\d+)$/;
const SCANNED_LEFT = /^scanned_pages_left:(\d+)$/;

/** The pages the notices name as pictures. */
export function scannedPages(notices: readonly string[]): number[] {
  return notices.flatMap((notice) => {
    const page = SCANNED_PAGE.exec(notice)?.[1];
    return page === undefined ? [] : [Number(page)];
  });
}

/** `notices` with these pages named as pictures and `left` more counted, in place of what they said. */
function withScanned(notices: readonly string[], pages: readonly number[], left: number): string[] {
  return [
    ...notices.filter((notice) => !SCANNED_PAGE.test(notice) && !SCANNED_LEFT.test(notice)),
    ...pages.map((page) => `scanned_page:${page}`),
    ...(left > 0 ? [`scanned_pages_left:${left}`] : []),
  ];
}

/**
 * The second width of a page that was refused as too large, so that nobody knows its height: up to
 * nearly 13 times as high as wide it then fits `MAX_PICTURE_SIDE`.
 */
const REFUSED_WIDTH = 200;

/** With less time than this left no page is begun: a timer may also ring a moment early. */
const MIN_DRAW_MS = 100;

type Drawn = Awaited<ReturnType<DocumentReading['drawPage']>>;

/** The width at which a picture that is too large fits, by its height and its bytes. */
function fittingWidth({ width, height, jpeg }: Drawn): number {
  const byHeight = MAX_PICTURE_SIDE / (height + 1);
  const byBytes = 0.9 * Math.sqrt(MAX_PICTURE_BYTES / jpeg.length);
  return Math.max(1, Math.floor(width * Math.min(1, byHeight, byBytes)));
}

/** A page as a picture, the notice why it is not given, or null when it cannot be drawn. */
async function drawnPage(
  page: number,
  draw: (width?: number) => Promise<Drawn | null>,
): Promise<PagePicture | 'hidden_text' | 'hidden_unsure' | null> {
  let width: number | undefined;
  for (let turn = 1; turn <= 2; turn++) {
    try {
      const drawn = await draw(width);
      if (drawn?.page !== page) return null;
      // Only a page of which the reader says that nothing is hidden on it is given to a model.
      if (drawn.hiddenText !== 'none') {
        return drawn.hiddenText === 'some' ? 'hidden_text' : 'hidden_unsure';
      }
      const cut = cutPicture(drawn.jpeg);
      if (cut.ok) {
        if (cut.mediaType !== 'image/jpeg') return null;
        const { mediaType, height, bytes } = cut;
        return { page, mediaType, width: cut.width, height, bytes };
      }
      if (cut.code !== 'picture_too_large') return null;
      width = fittingWidth(drawn);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 'picture_too_large') return null;
      width = REFUSED_WIDTH;
    }
  }
  return null;
}

/**
 * The pages `notices` name, drawn one after the other within one time limit, and the notices as they
 * are then: a page that is not given counts into `scanned_pages_left`. It never rejects.
 */
export async function drawScanned(
  reading: DocumentReading | undefined,
  bytes: Uint8Array | null,
  notices: readonly string[],
  timeoutMs = READ_TIMEOUT_MS,
): Promise<{ pictures: PagePicture[]; notices: string[] }> {
  const until = performance.now() + timeoutMs;
  const over = new AbortController();
  const pages = scannedPages(notices).slice(0, MAX_PAGE_PICTURES);
  const pictures: PagePicture[] = [];
  const said = new Set(notices);
  for (const page of reading && bytes ? pages : []) {
    const drawn = await drawnPage(page, async (width) => {
      const left = until - performance.now();
      if (!reading || !bytes || left < MIN_DRAW_MS) return null;
      const input = { bytes, page, ...(width !== undefined && { width }), signal: over.signal };
      return within(reading.drawPage(input), left);
    });
    // The clock decides too: a picture that came late is not given.
    if (performance.now() >= until) break;
    if (typeof drawn === 'string') said.add(drawn);
    else if (drawn) pictures.push(drawn);
  }
  over.abort();
  const before = notices.reduce(
    (sum, notice) => sum + Number(SCANNED_LEFT.exec(notice)?.[1] ?? 0),
    0,
  );
  return {
    pictures,
    notices: withScanned(
      [...said],
      pictures.map(({ page }) => page),
      before + pages.length - pictures.length,
    ),
  };
}
