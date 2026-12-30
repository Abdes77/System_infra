// The reader of XLSX and ODS (TAS12S01c): what a person sees of each sheet, as numbered lines. Each
// sheet is one page: its name, its header, then its first rows, cells joined as in a CSV. Reading,
// hidden content and the limits against a hostile file are `readShownSheets` of
// `@erp/intake-files`. Notices are codes and numbers, never a name or a text of the file. Pure: no
// database, no I/O, no log line.
import { readShownSheets, type ShownSheets, type ShownTable } from '@erp/intake-files';
import { cut } from '../../knowledge/model.ts';
import { type ContentLine, cleaned, limitContent, MAX_CONTENT_CHARS } from './limits.ts';
import type { FileCode, FileContent } from './readers.ts';
import { rowText } from './table.ts';

/** The rows kept of a sheet and the sheets kept of a file. */
const KEEP = { rows: 500, tables: 20 } as const;
/** The longest name of a sheet in its title line. */
const MAX_TITLE_CHARS = 200;
/** The longest `notices` as JSON that the registry takes (`readers.ts`). */
const MAX_NOTICES_BYTES = 1000;

type Read = Extract<ShownSheets, { ok: true }>;
type Failure = Extract<ShownSheets, { ok: false }>['code'];

/**
 * A file refused as `too_large` is only too large to be read here, while a person waits: it can
 * still be imported.
 */
function codeOf(code: Failure): FileCode {
  if (code === 'encrypted') return 'password';
  if (code === 'too_large' || code === 'unpacked_too_large' || code.startsWith('too_many_')) {
    return 'too_large';
  }
  return 'damaged';
}

interface Built {
  page: number;
  text: string;
}

/** The lines of the sheets, up to the first that no longer fits a content: `limitContent` says so. */
function built(tables: readonly ShownTable[]): Built[] {
  const lines: Built[] = [];
  let used = 0;
  const add = (page: number, cells: readonly string[]): boolean => {
    const text = rowText(cells);
    lines.push({ page, text });
    used += cleaned(text).text.length + 1;
    return used <= MAX_CONTENT_CHARS;
  };
  for (const [i, { name, columns, rows }] of tables.entries()) {
    const page = i + 1;
    if (!add(page, [cut(name, MAX_TITLE_CHARS)])) return lines;
    if (!add(page, columns)) return lines;
    for (const row of rows) {
      const cells = row.map((cell) => cell ?? '');
      if (!add(page, cells)) return lines;
    }
  }
  return lines;
}

/** The content of the first `given` sheets; the others are counted as left. */
export function contentOf(read: Read, given: number): { lines: ContentLine[]; notices: string[] } {
  const tables = read.tables.slice(0, given);
  const source = built(tables);
  // The page of a line carries its place in `source` through the limits, which split and drop lines.
  const limited = limitContent(
    source.map(({ text }, i) => ({ n: i + 1, page: i, text })),
    [],
  );
  const linesKept = tables.map(() => new Set<number>());
  const lines = limited.lines.map((line) => {
    const { page } = source[line.page] as Built;
    linesKept[page - 1]?.add(line.page);
    return { ...line, page };
  });

  const notices: string[] = [];
  for (const [i, { count, isCounted, rows }] of tables.entries()) {
    notices.push(`${isCounted ? 'sheet_rows' : 'sheet_rows_min'}:${i + 1}:${count}`);
    // Behind the name and the header; a sheet without rows is cut too when its header is left out.
    const kept = (linesKept[i]?.size ?? 0) - 2;
    if (kept < rows.length) notices.push(`sheet_cut:${i + 1}:${Math.max(kept, 0)}`);
  }
  const more = read.more + read.tables.length - tables.length;
  if (more) notices.push(`sheets_left:${more}`);
  if (read.unread) notices.push(`sheets_unread:${read.unread}`);
  const hidden = Object.entries(read.hidden).filter(([, n]) => n > 0);
  if (hidden.length) notices.push('hidden_text');
  for (const [what, n] of hidden) notices.push(`hidden_${what}:${n}`);
  for (const code of ['formula_without_value', 'cell_cut'] as const) {
    if (read.notices.some((notice) => notice.code === code)) notices.push(code);
  }
  return { lines, notices: [...notices, ...limited.notices] };
}

/**
 * What was read as a content. When the notices are too long, fewer sheets are given: never is one
 * about hidden content left out.
 */
export function tableOf(read: Read): FileContent {
  for (let given = read.tables.length; ; given--) {
    const { lines, notices } = contentOf(read, given);
    if (given === 0 || Buffer.byteLength(JSON.stringify(notices)) <= MAX_NOTICES_BYTES) {
      return { kind: 'table', pages: given, lines, notices };
    }
  }
}

export async function readSheets(bytes: Uint8Array): Promise<FileContent> {
  const read = await readShownSheets({ bytes, keep: KEEP });
  return read.ok ? tableOf(read) : { kind: 'other', code: codeOf(read.code) };
}
