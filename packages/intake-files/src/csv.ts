// CSV text into one table. `papaparse` finds the separator and `csv-parse` reads the rows; what is
// written here cuts the text into small pieces first, because `csv-parse` says nothing of a row
// before it has built all of it: 50 MB of commas are one row of 50 million fields.
import { parse } from 'csv-parse/sync';
import Papa from 'papaparse';
import { cutText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import { columnNames } from './names.ts';
import type { Notices } from './notices.ts';
import type { Cell, SourceTable } from './table.ts';
import type { Decoded } from './text.ts';

const SEPARATORS = [',', ';', '\t', '|'];
/** For a file of one column, whose commas are text. No text holds a NUL (`text.ts`). */
const NO_SEPARATOR = '\0';
/** The separator is looked for in so many characters, and there in the first rows. */
const SAMPLE = 65_536;
const SAMPLE_ROWS = 10;
/**
 * A piece ends with the first row or field that ends behind so many characters. It is small because
 * `csv-parse` copies as much as its longest field for each field with a loose quote (`"a"b`).
 */
const PIECE = 1_024;

const QUOTE = 0x22;
const LF = 0x0a;
const CR = 0x0d;

/** The separator that splits the first rows most evenly. */
function findSeparator(text: string): string {
  let sample = text.slice(0, SAMPLE).replace(/\r\n?/g, '\n');
  // A row cut off by the sample has too few fields.
  if (text.length > SAMPLE && sample.includes('\n'))
    sample = sample.slice(0, sample.lastIndexOf('\n'));
  const options = { newline: '\n', preview: SAMPLE_ROWS, skipEmptyLines: true } as const;
  const { meta, errors } = Papa.parse(sample, { ...options, delimitersToGuess: SEPARATORS });
  if (!errors.some((error) => error.code === 'UndetectableDelimiter')) return meta.delimiter;
  // `papaparse` wants two fields a row on average, which one short row among pairs prevents.
  let best = NO_SEPARATOR;
  let most = 0;
  for (const delimiter of SEPARATORS) {
    const [header, ...rows] = Papa.parse<string[]>(sample, { ...options, delimiter }).data;
    const even = rows.filter((row) => row.length === header?.length).length;
    if (header && header.length > 1 && even * 2 > rows.length && even > most) {
      best = delimiter;
      most = even;
    }
  }
  return best;
}

interface Piece {
  text: string;
  /** It goes on with the row the last piece ended in, and begins with the separator there. */
  fromRow: boolean;
  /** It ends inside a row, with the separator the next piece begins with. */
  intoRow: boolean;
}

/**
 * Cuts the text at ends of fields into pieces `csv-parse` reads one by one, and refuses a row of
 * more than `maxColumns` fields where it passes them. It follows the quotes as `csv-parse` does: a
 * quote opens a field only as its first character, `""` inside is a quote, and any other quote
 * closes it, also when more text follows. A field left open by the end of the text is closed.
 *
 * The rows of a piece have the same number of fields, since `csv-parse` makes an error of 15 us for
 * each other one, relaxed or not. Rows without a value at the beginning of a piece are left out.
 */
export function* piecesOf(text: string, separator: string, maxColumns: number): Generator<Piece> {
  const comma = separator.charCodeAt(0);
  let start = 0;
  let fromRow = false;
  let rowStart = 0;
  let fields = 1;
  let fieldsBefore = 1;
  let hasValue = false;
  let open = false;
  let at = 0;
  while (at < text.length) {
    const field = at;
    if (text.charCodeAt(at) === QUOTE) {
      at = text.indexOf('"', at + 1);
      while (at >= 0 && text.charCodeAt(at + 1) === QUOTE) at = text.indexOf('"', at + 2);
      open = at < 0;
      at = open ? text.length : at + 1;
    }
    let c = text.charCodeAt(at);
    while (at < text.length && c !== comma && c !== LF && c !== CR) c = text.charCodeAt(++at);
    if (at > field && !(at === field + 2 && text.startsWith('""', field))) hasValue = true;
    if (at === text.length) break;

    if (c === comma) {
      if (++fields > maxColumns) throw new ReadStop('too_many_columns', 'maxColumns');
      if (at - Math.max(start, rowStart) >= PIECE) {
        yield { text: text.slice(start, at + 1), fromRow, intoRow: true };
        start = at;
        fromRow = true;
      }
      at++;
      continue;
    }

    const next = at + (c === CR && text.charCodeAt(at + 1) === LF ? 2 : 1);
    if (rowStart > start && fields !== fieldsBefore) {
      yield { text: text.slice(start, rowStart), fromRow, intoRow: false };
      start = rowStart;
    }
    if (rowStart === start && !fromRow && !hasValue) start = next;
    else if (fromRow || next - start >= PIECE) {
      yield { text: text.slice(start, next), fromRow, intoRow: false };
      start = next;
      fromRow = false;
    }
    rowStart = next;
    fieldsBefore = fields;
    fields = 1;
    hasValue = false;
    at = next;
  }
  if (start < text.length)
    yield { text: text.slice(start) + (open ? '"' : ''), fromRow, intoRow: false };
}

/** The rows, without most of the empty ones. Only the rows of one piece are held at a time. */
export function* rowsOf(text: string, separator: string, maxColumns: number): Generator<string[]> {
  let begun: string[] = [];
  for (const piece of piecesOf(text, separator, maxColumns)) {
    const rows = parse(piece.text, {
      delimiter: separator,
      record_delimiter: ['\r\n', '\n', '\r'],
      relax_quotes: true,
      relax_column_count: true,
      skip_empty_lines: true,
    });
    // A separator at an edge of the piece gives one empty field too many there.
    if (piece.fromRow) rows[0] = [...begun, ...(rows[0]?.slice(1) ?? [])];
    begun = piece.intoRow ? (rows.pop()?.slice(0, -1) ?? []) : [];
    yield* rows;
  }
}

/**
 * The table of a CSV file, or `null` when no row of it has a value. `name` is the name of the
 * table before it is cut.
 */
export function readCsv(
  { text: whole, encoding, guessed }: Decoded,
  name: string,
  budget: Budget,
  notices: Notices,
): SourceTable | null {
  const { maxCellChars, maxColumns } = budget.limits;
  const [line, said] = /^sep=([^"\r\n])(?:\r\n?|\n|$)/i.exec(whole) ?? [];
  const text = line ? whole.slice(line.length) : whole;
  let cuts = 0;
  const short = (value: string): string => {
    if (value.length > maxCellChars) cuts++;
    return cutText(value, maxCellChars);
  };

  let header: string[] | undefined;
  /** The columns with a name or a value so far; the ones behind them are dropped. */
  let width = 0;
  let ragged = 0;
  const rows: Cell[][] = [];
  for (const fields of rowsOf(text, said ?? findSeparator(text), maxColumns)) {
    if (!fields.some(Boolean)) continue;
    if (header && fields.length !== header.length) ragged++;
    const used = fields.slice(0, header?.length).findLastIndex(Boolean) + 1;
    if (!header) {
      budget.takeTable();
      header = fields.map(short);
      width = used;
      continue;
    }
    // Counted though it may be left out: each such row costs the parser as much as a kept one.
    budget.takeRow();
    // Every value of the row was behind the last column.
    if (!used) continue;
    const wider = used - width;
    if (wider > 0) {
      budget.takeCells(wider * rows.length);
      width += wider;
    }
    budget.takeCells(width);
    const row: Cell[] = [];
    for (let i = 0; i < width; i++) {
      const field = fields[i];
      row.push(field ? short(field) : null);
    }
    rows.push(row);
  }
  if (!header) return null;
  for (const row of rows) while (row.length < width) row.push(null);

  const { names, changed } = columnNames(header.slice(0, width));
  const table: SourceTable = { name: short(name), columns: names, rows };
  if (guessed) notices.add('encoding_guessed', { table, detail: encoding });
  if (changed) notices.add('header_renamed', { table, count: changed });
  if (cuts) notices.add('cell_cut', { table, count: cuts });
  if (ragged) notices.add('ragged_rows', { table, count: ragged });
  return table;
}
