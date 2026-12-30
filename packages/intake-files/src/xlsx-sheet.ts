// The scan of one sheet of a workbook. It holds each cell against the limits before anything is
// built from it, and writes down again what it accepted: `read-excel-file` never sees the sheet
// itself, whose row and column numbers would decide how much memory it takes. The text of a formula
// is never read.
import { EntryFault } from './archive.ts';
import { cutText, ownText } from './cells.ts';
import type { Budget } from './limits.ts';
import { isoText, type NumberFormats, serialText } from './xlsx-formats.ts';
import { joinedText, unescaped, type XmlEvents } from './xml.ts';

const corrupt = () => new EntryFault('corrupt');

/** The text as the XML `read-excel-file` reads back to the same text. */
const escaped = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replace(/_(?=x[0-9A-F]{4}_)/gi, '_x005F_');

/** The text of an `<si>` or `<is>` is in its `<t>` and in those of its runs, not the phonetic ones. */
export const isTextOf = (item: 'si' | 'is', name: string, parent: string): boolean =>
  name === 't' && (parent === item || parent === 'r');

/**
 * A longer text is not written into the rows: escaped and packed once more, a row of 500 cells of
 * 100,000 `&` took 2 GB.
 */
const LONG = 1_000;

/** What all sheets of a workbook share. */
export interface WorkbookContext {
  readonly budget: Budget;
  /** Already cut, so that a text many cells name is cut once and held once. */
  readonly texts: readonly string[];
  /** The numbers of the texts that were cut. */
  readonly cutTexts: ReadonlySet<number>;
  readonly formats: NumberFormats;
  readonly is1904: boolean;
}

interface OpenCell {
  type: string;
  style: string | undefined;
  hasFormula: boolean;
  /** The text of `<v>`, and that of `<is>`; missing when the cell has none. */
  value: string | undefined;
  inline: string | undefined;
}

/** A row number of the file, which may be larger than any row of Excel. */
export function rowNumber(text: string): number {
  if (!/^\d+$/.test(text)) throw corrupt();
  return Number(text);
}

/** Such as `AB12`. Read by hand, since a regular expression took a tenth of the whole read. */
export function reference(text: string): { column: number; row: number } {
  let at = 0;
  let column = 0;
  for (; at < text.length; at++) {
    // Without the bit that makes a letter small.
    const letter = (text.charCodeAt(at) & ~0x20) - 64;
    if (letter < 1 || letter > 26) break;
    column = column * 26 + letter;
  }
  if (!at) throw corrupt();
  return { column, row: rowNumber(text.slice(at)) };
}

/**
 * `Number` alone reads an empty text as 0, and `0x10` too. The digits can be read in one way only: in
 * two, as by `\d+\.?\d*`, 200,000 of them with an `x` behind took 17 s.
 */
export const isNumber = (text: string): boolean =>
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i.test(text);

export class SheetScan implements XmlEvents {
  /** The last column with a value in any row. */
  width = 0;
  /** Cells, the header's included, that were longer than `maxCellChars`. */
  cuts = 0;
  formulasWithoutValue = 0;
  /** Whether a row has a value; the first such row is the header. */
  hasTable = false;

  readonly #book: WorkbookContext;
  /** The accepted rows since `take`, and the one being read. */
  #rows = '';
  /** The long texts of these rows by their number in the sheet. */
  readonly #long = new Map<number, string>();
  #longs = 0;
  #row = '';
  #rowNumber = 0;
  /** Whether the row says its number itself; else its first cell may. */
  #isNumbered = false;
  #column = 0;
  /** The last column written into `#row`. */
  #written = 0;
  /** The cells taken from the budget so far. */
  #cells = 0;
  #cell: OpenCell | undefined;

  constructor(book: WorkbookContext) {
    this.#book = book;
  }

  /** The length of what `take` would give. */
  get size(): number {
    return this.#rows.length;
  }

  /**
   * The `<row>` elements accepted since the last call. They hold only what `read-excel-file` needs:
   * no empty row, no number of a row or a cell, no style and no formula. A number, a day, a time and
   * a boolean are their final text as a raw number; `s12` is the shared text 12 and `x12` the
   * long text 12 (`takeLong`).
   */
  take(): string {
    const rows = this.#rows;
    this.#rows = '';
    return rows;
  }

  /** The long text a row names as `x12`, once: it is let go. */
  takeLong(number: number): string {
    const text = this.#long.get(number) ?? '';
    this.#long.delete(number);
    return text;
  }

  open(name: string, parent: string, attribute: (name: string) => string | undefined): void {
    // One without a value takes nothing else from the budget, and yet 80 million took 13 s.
    if (name === 'c') this.#book.budget.takeCellElement();
    else if (name === 'row') this.#book.budget.takeRowElement();
    if (name === 'row' && parent === 'sheetData') this.#openRow(attribute('r'));
    else if (name === 'c' && parent === 'row') {
      this.#openCell(attribute('r'));
      this.#cell = {
        type: attribute('t') ?? 'n',
        style: attribute('s'),
        hasFormula: false,
        value: undefined,
        inline: undefined,
      };
    } else if (this.#cell && parent === 'c') {
      if (name === 'f') this.#cell.hasFormula = true;
      else if (name === 'v') this.#cell.value ??= '';
      else if (name === 'is') this.#cell.inline ??= '';
    }
  }

  text(text: string, name: string, parent: string): void {
    const cell = this.#cell;
    if (!cell) return;
    if (name === 'v' && parent === 'c') cell.value = joinedText(cell.value ?? '', text);
    else if (cell.inline !== undefined && isTextOf('is', name, parent))
      cell.inline = joinedText(cell.inline, text);
  }

  close(name: string, parent: string): void {
    if (name === 'c' && parent === 'row' && this.#cell) {
      this.#closeCell(this.#cell);
      this.#cell = undefined;
    } else if (name === 'row' && parent === 'sheetData' && this.#row) {
      this.#rows += `${this.#row}</row>`;
      this.#row = '';
    }
  }

  #openRow(number: string | undefined): void {
    const row = number === undefined ? this.#rowNumber + 1 : rowNumber(number);
    // Twice the same number, or a falling one.
    if (!(row > this.#rowNumber)) throw corrupt();
    this.#rowNumber = row;
    this.#isNumbered = number !== undefined;
    this.#column = 0;
    this.#written = 0;
  }

  #openCell(text: string | undefined): void {
    if (text === undefined) {
      this.#column++;
      return;
    }
    const { column, row } = reference(text);
    if (!this.#isNumbered && !this.#column && row > this.#rowNumber) this.#rowNumber = row;
    if (row !== this.#rowNumber || !(column > this.#column)) throw corrupt();
    this.#column = column;
  }

  #closeCell(cell: OpenCell): void {
    const { type, style, value, inline } = cell;
    if (value === undefined && inline === undefined && !cell.hasFormula) return;
    // The empty text a formula gives is a value; `<v/>` in any other cell is none.
    if (cell.hasFormula && !inline && !(type === 'str' ? value !== undefined : value?.trim()))
      this.formulasWithoutValue++;

    if (type === 's') this.#putShared(value?.trim() ?? '');
    else if (type === 'str') this.#putText(unescaped(value ?? '', this.#book.budget));
    else if (type === 'inlineStr') this.#putText(unescaped(inline ?? '', this.#book.budget));
    else this.#putRaw(this.#rawText(type, value?.trim() ?? '', style));
  }

  /** A boolean, a date or a number; `null` for an error, no value and one that cannot be read. */
  #rawText(type: string, value: string, style: string | undefined): string | null {
    if (type === 'b') {
      if (value === '1' || value === 'true') return 'true';
      return value === '0' || value === 'false' ? 'false' : null;
    }
    if (type === 'd') return isoText(value);
    if (type !== 'n' || !isNumber(value)) return null;
    const { formats, is1904 } = this.#book;
    return serialText(Number(value), formats.kindOf(style), is1904);
  }

  #putShared(value: string): void {
    const index = /^\d+$/.test(value) ? Number(value) : -1;
    const text = this.#book.texts[index];
    if (!text) return;
    this.#place(text.length);
    if (this.#book.cutTexts.has(index)) this.cuts++;
    this.#row += `<c><v>s${index}</v></c>`;
  }

  #putText(text: string): void {
    if (!text) return;
    const short = cutText(text, this.#book.budget.limits.maxCellChars);
    if (short.length < text.length) this.cuts++;
    if (!short) return;
    this.#place(short.length);
    if (short.length > LONG) {
      this.#long.set(this.#longs, ownText(short));
      this.#row += `<c><v>x${this.#longs++}</v></c>`;
    } else this.#row += `<c t="str"><v>${escaped(short)}</v></c>`;
  }

  #putRaw(text: string | null): void {
    if (!text) return;
    this.#place(text.length);
    this.#row += `<c><v>${text}</v></c>`;
  }

  /** Takes a value of so many characters from the budget, and leaves the columns before it empty. */
  #place(characters: number): void {
    const { budget } = this.#book;
    budget.takeCharacters(characters);
    if (!this.#row) {
      if (this.hasTable) budget.takeRow();
      else budget.takeTable();
      this.hasTable = true;
      this.#row = '<row>';
    }
    if (this.#column > this.width) {
      budget.takeColumns(this.#column - this.width);
      this.width = this.#column;
    }
    // Every row down to this one but the header, the empty ones among and above them included.
    const cells = (this.#rowNumber - 1) * this.width;
    budget.takeCells(cells - this.#cells);
    this.#cells = cells;
    this.#row += '<c/>'.repeat(this.#column - this.#written - 1);
    this.#written = this.#column;
  }
}
