// The reader of CSV (TAS9 design D13): one numbered line per row, cells joined by ` | `, line 1
// the header row. Parsing is `csv-parse` (MIT); the limits are applied in `limits.ts`, after it.
import { parse } from 'csv-parse/sync';
import { type ContentLine, MAX_CONTENT_LINES } from './limits.ts';
import type { FileContent } from './readers.ts';
import { decodeText, textLines } from './text.ts';

/** The longest open quote taken for one that was only cut off with the end of the file. */
export const MAX_CUT_QUOTE_CHARS = 10_000;

/** Of comma, semicolon and tab the one found most outside quotes in the first row. */
function separatorOf(text: string): ',' | ';' | '\t' {
  const count = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  let fieldStart = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') continue;
      if (text[i + 1] === '"') i++;
      else quoted = false;
      continue;
    }
    if (c === '\n' || c === '\r') break;
    // Only a quote at the start of a cell opens one: `5" pipe` is text.
    if (c === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
      continue;
    }
    fieldStart = c === ',' || c === ';' || c === '\t';
    if (c === ',' || c === ';' || c === '\t') count[c]++;
  }
  if (count[';'] > count[','] && count[';'] >= count['\t']) return ';';
  return count['\t'] > count[','] ? '\t' : ',';
}

/** The characters from the quote that is still open at the end of a row, that quote included. */
function openQuoteChars(row: string, separator: string): number {
  let open = -1;
  let fieldStart = true;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (open >= 0) {
      if (c !== '"') continue;
      if (row[i + 1] === '"') i++;
      else open = -1;
    } else if (c === '"' && fieldStart) {
      open = i;
      fieldStart = false;
    } else {
      fieldStart = c === separator;
    }
  }
  return open < 0 ? 0 : row.length - open;
}

/** The UTF-8 bytes of a text with every line end made `\n`, without a second string of it. */
function withLineFeeds(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf8');
  if (!bytes.includes(13)) return bytes;
  let to = 0;
  for (let from = 0; from < bytes.length; from++) {
    const byte = bytes[from] as number;
    if (byte === 13 && bytes[from + 1] === 10) continue;
    bytes[to++] = byte === 13 ? 10 : byte;
  }
  return bytes.subarray(0, to);
}

export const rowText = (cells: readonly string[]): string =>
  cells.map((cell) => cell.replaceAll('\n', ' ')).join(' | ');

const NO_CELLS: string[] = [];

/**
 * Runs `work`, which waits for nothing, while the errors made in it take no stack. `csv-parse`
 * makes an error for every row whose cells are not as many as the first row's, also when such rows
 * are allowed: in a file of short rows the stacks took most of the time.
 */
function withoutStacks(work: () => void): void {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 0;
  try {
    work();
  } finally {
    Error.stackTraceLimit = limit;
  }
}

export function readTable(bytes: Uint8Array, complete: boolean): FileContent {
  const decoded = decodeText(bytes, complete);
  if (!decoded) return { kind: 'other', code: 'damaged' };
  const { text } = decoded;
  const input = withLineFeeds(text);
  const separator = separatorOf(text);
  // Each row becomes its line at once, so its cells are not held.
  const rows: ContentLine[] = [];
  // The bytes of `input` the finished rows take, to know where an unfinished one starts.
  let finished = 0;
  let cut = decoded.partial;
  const table = (lines: ContentLine[], notices: string[]): FileContent => ({
    kind: 'table',
    pages: 1,
    lines,
    notices,
  });
  try {
    withoutStacks(() => {
      parse(input, {
        delimiter: separator,
        relax_column_count: true,
        relax_quotes: true,
        record_delimiter: '\n',
        // One more than a content holds, so the limits see and say that rows are left out.
        to: MAX_CONTENT_LINES + 1,
        on_record: (row: string[], context) => {
          rows.push({ n: rows.length + 1, page: 1, text: rowText(row) });
          finished = context.bytes;
          // Anything but null keeps the row counted for `to`; its cells are not held.
          return NO_CELLS;
        },
      });
    });
  } catch (error) {
    const onlyCut =
      decoded.partial &&
      (error as { code?: unknown }).code === 'CSV_QUOTE_NOT_CLOSED' &&
      openQuoteChars(input.subarray(finished).toString('utf8'), separator) <= MAX_CUT_QUOTE_CHARS;
    if (!onlyCut) {
      return table(textLines(text), [...(cut ? ['text_cut'] : []), 'table_damaged']);
    }
    cut = true;
  }
  return table(rows, cut ? ['text_cut'] : []);
}
