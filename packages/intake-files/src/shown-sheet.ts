// The scan of one sheet for what a person sees of it. Cells of kept rows are judged and held as
// they are read; of the rows behind them only whether they are shown and hold a value is looked at,
// and no attribute of their cells is asked for. The text of a formula is never read.
import { EntryFault } from './archive.ts';
import { cutText, ownText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import { cover, MergeSearch, type Range, rangeOf } from './shown-merges.ts';
import { type Font, type ShownStyles, setFont } from './shown-styles.ts';
import { isoText, serialText } from './xlsx-formats.ts';
import { isNumber, reference, rowNumber } from './xlsx-sheet.ts';
import { joinedText, unescaped, type XmlEvents } from './xml.ts';

type Attribute = (name: string) => string | undefined;

/** The most columns a sheet of Excel has. */
const MOST_COLUMNS = 16_384;

/** What a cell with a shared text costs besides, taken before the count can use it up. */
const SHARED_STEPS = 17;

const corrupt = () => new EntryFault('corrupt');
/** A boolean of XML may have white space around it. */
const isTrue = (text: string | undefined) => /^\s*(?:1|true)\s*$/.test(text ?? '');

/** A text of the shared table that is not read yet, with the style of the cell that shows it. */
export interface SharedRef {
  index: number;
  style: number;
}

export interface KeptRow {
  /** The row number of the sheet. */
  at: number;
  /** Columns of the sheet in rising order, and what each holds; `null` once a merge covers it. */
  columns: number[];
  values: (string | SharedRef | null)[];
}

/** A limit of the count, which keeps what was read before. */
export class CountStop extends ReadStop {}

/** The budget of a read of what is shown; the count has a share of its own (`shown.ts`). */
export interface ScanBudget extends Budget {
  isCounting: boolean;
  /** No further sheet is read: what was kept for the parts behind them may be used. */
  startLast(): void;
}

export interface SheetContext {
  readonly budget: ScanBudget;
  readonly styles: ShownStyles;
  readonly is1904: boolean;
}

interface OpenCell {
  column: number;
  /** The column among the shown ones, from 1; 0 for a hidden column. */
  ordinal: number;
  type: string;
  style: number;
  hasFormula: boolean;
  value: string | undefined;
  /** The shown text of `<is>`, and whether any of it was hidden. */
  inline: string | undefined;
  isPartHidden: boolean;
}

export class ShownScan implements XmlEvents {
  readonly rows: KeptRow[] = [];
  /** Rows of values, shown, behind the kept ones. */
  counted = 0;
  /** The last shown column with a kept value, as an ordinal. */
  width = 0;
  hiddenRows = 0;
  hiddenCells = 0;
  readonly hiddenColumns = new Set<number>();
  cuts = 0;
  formulasWithoutValue = 0;
  readonly merges: Range[] = [];
  /** Whether a row is kept that shows something without a look at the shared texts. */
  isFirm = false;
  /** Whether a sheet that is only looked at has shown a value; nothing behind it matters. */
  isFound = false;

  readonly #book: SheetContext;
  /** Data rows to keep, or `null` to look for a value only, until `isFound`. */
  readonly #keep: number | null;
  readonly #isHiddenSheet: boolean;
  readonly #cols: { min: number; max: number; isHidden: boolean }[] = [];
  #isDefaultHidden = false;
  /** For each column its ordinal among the shown ones, or 0; missing while all are shown. */
  #ordinals: Int32Array | undefined;
  #hasData = false;
  #isDataDone = false;
  #firmRows = 0;
  /** The cells taken from the budget so far. */
  #cells = 0;

  #isInRow = false;
  #isRowHidden = false;
  /** Whether the open row holds a value. */
  #hasValue = false;
  #isRowFirm = false;
  #row: KeptRow | undefined;
  #rowNumber = 0;
  #isNumbered = false;
  #column = 0;
  #cell: OpenCell | undefined;
  #run: { text: string; font: Font | undefined } | undefined;
  #search: MergeSearch | undefined;

  constructor(book: SheetContext, keep: number | null, isHiddenSheet: boolean) {
    this.#book = book;
    this.#keep = keep;
    this.#isHiddenSheet = isHiddenSheet;
  }

  /** Whether the rows that follow are only counted. */
  get #isPast(): boolean {
    return this.#keep === null || this.#firmRows > this.#keep;
  }

  get isLooking(): boolean {
    return this.#keep === null;
  }

  /**
   * The place of a column among the shown ones, from 1, or 0 for a hidden one. Behind the last
   * column of Excel it is the column itself, which is more than any `maxColumns` for a value.
   */
  ordinalOf(column: number): number {
    return this.#ordinals && column <= MOST_COLUMNS ? (this.#ordinals[column] as number) : column;
  }

  /**
   * When the count ends early `<mergeCells>` was not reached: the rest of the part is searched for it
   * as text, and what it covers is left out.
   */
  isReadOn(error: unknown): boolean {
    return error instanceof CountStop && !this.isLooking && this.rows.length > 0;
  }

  behind(text: string): void {
    const { budget } = this.#book;
    if (!this.#search) {
      budget.startLast();
      this.#search = new MergeSearch(budget, (ref) => {
        budget.takeSteps(1);
        const range = rangeOf(ref);
        if (range) this.hiddenCells += cover(this.rows, range, budget);
      });
    }
    this.#search.add(text);
  }

  endSearch(): void {
    this.#search?.end();
  }

  open(name: string, parent: string, attribute: Attribute): void {
    if (name === 'c') {
      // Of a cell that is not kept nothing is asked.
      if (this.#isInRow && parent === 'row' && !this.#isPast && !this.#isRowHidden)
        this.#openCell(attribute);
    } else if (name === 'row') {
      if (parent === 'sheetData') this.#openRow(attribute);
    } else if (this.#cell) this.#openInCell(this.#cell, name, parent, attribute);
    else if (name === 'sheetData') this.#openData();
    else if (name === 'sheetFormatPr') {
      const width = attribute('defaultColWidth');
      this.#isDefaultHidden = width !== undefined && width !== '' && Number(width) === 0;
    } else if (name === 'col' && parent === 'cols') this.#openCol(attribute);
    else if (name === 'mergeCell' && parent === 'mergeCells') {
      const range = rangeOf(attribute('ref') ?? '');
      // A range below the last kept row covers nothing that is kept.
      if (range && (!this.#isDataDone || range.top <= (this.rows.at(-1)?.at ?? 0)))
        this.merges.push(range);
    }
  }

  #openInCell(cell: OpenCell, name: string, parent: string, attribute: Attribute): void {
    if (parent === 'c') {
      if (name === 'f') cell.hasFormula = true;
      else if (name === 'v') cell.value ??= '';
      else if (name === 'is') cell.inline ??= '';
    } else if (name === 'r' && parent === 'is') this.#run = { text: '', font: undefined };
    else if (this.#run && name === 'rPr' && parent === 'r') this.#run.font = {};
    else if (this.#run?.font && parent === 'rPr') setFont(this.#run.font, name, attribute);
  }

  text(text: string, name: string, parent: string): void {
    if (!this.#isInRow) return;
    const isValue = name === 'v' && parent === 'c';
    const isInline = name === 't' && (parent === 'is' || parent === 'r');
    if (!(isValue || isInline) || !text) return;
    const cell = this.#cell;
    if (!cell) {
      this.#hasValue = true;
      return;
    }
    if (isValue) cell.value = joinedText(cell.value ?? '', text);
    else if (cell.inline !== undefined) {
      if (parent === 'r' && this.#run) this.#run.text = joinedText(this.#run.text, text);
      else this.#addInline(cell, text, undefined);
    }
  }

  close(name: string, parent: string): void {
    if (name === 'c' && parent === 'row') {
      if (this.#cell) this.#closeCell(this.#cell);
      this.#cell = undefined;
    } else if (name === 'r' && parent === 'is') {
      if (this.#cell && this.#run?.text)
        this.#addInline(this.#cell, this.#run.text, this.#run.font);
      this.#run = undefined;
    } else if (name === 'row' && parent === 'sheetData') this.#closeRow();
    else if (name === 'sheetData') this.#isDataDone = true;
  }

  #addInline(cell: OpenCell, text: string, font: Font | undefined): void {
    const { styles } = this.#book;
    if (styles.isSeen(font ?? styles.fontOf(cell.style), styles.background(cell.style)))
      cell.inline = joinedText(cell.inline ?? '', text);
    else cell.isPartHidden = true;
  }

  #openCol(attribute: Attribute): void {
    if (this.#hasData) throw corrupt();
    const min = Number(attribute('min'));
    const max = Number(attribute('max'));
    if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max >= min))
      throw corrupt();
    const width = attribute('width');
    // One without a width of its own has the default one.
    const isNarrow =
      width === undefined || width === '' ? this.#isDefaultHidden : Number(width) === 0;
    this.#cols.push({
      min,
      max: Math.min(max, MOST_COLUMNS),
      isHidden: isTrue(attribute('hidden')) || isNarrow,
    });
  }

  #openData(): void {
    if (this.#hasData) return;
    this.#hasData = true;
    if (this.isLooking || (!this.#isDefaultHidden && !this.#cols.some((c) => c.isHidden))) return;
    const hidden = new Uint8Array(MOST_COLUMNS + 1);
    if (this.#isDefaultHidden) hidden.fill(1);
    for (const { min, max, isHidden } of this.#cols) {
      if (max < min) continue;
      // A step for each 32 columns: ranges that overlap could be written without end.
      this.#book.budget.takeSteps(Math.ceil((max - min + 1) / 32));
      hidden.fill(isHidden ? 1 : 0, min, max + 1);
    }
    const ordinals = new Int32Array(MOST_COLUMNS + 1);
    let shown = 0;
    for (let c = 1; c <= MOST_COLUMNS; c++) if (!hidden[c]) ordinals[c] = ++shown;
    this.#ordinals = ordinals;
  }

  #openRow(attribute: Attribute): void {
    this.#isInRow = true;
    this.#hasValue = false;
    this.#isRowFirm = false;
    this.#row = undefined;
    const height = attribute('ht');
    this.#isRowHidden =
      isTrue(attribute('hidden')) ||
      (height !== undefined && height !== '' && Number(height) === 0);
    if (this.#isPast) return;
    const given = attribute('r');
    const row = given === undefined ? this.#rowNumber + 1 : rowNumber(given);
    if (!(row > this.#rowNumber)) throw corrupt();
    this.#rowNumber = row;
    this.#isNumbered = given !== undefined;
    this.#column = 0;
  }

  #openCell(attribute: Attribute): void {
    const given = attribute('r');
    if (given === undefined) this.#column++;
    else {
      const { column, row } = reference(given);
      if (!this.#isNumbered && !this.#column && row > this.#rowNumber) this.#rowNumber = row;
      if (row !== this.#rowNumber || !(column > this.#column)) throw corrupt();
      this.#column = column;
    }
    this.#cell = {
      column: this.#column,
      ordinal: this.ordinalOf(this.#column),
      type: attribute('t') ?? 'n',
      style: this.#book.styles.styleOf(attribute('s')),
      hasFormula: false,
      value: undefined,
      inline: undefined,
      isPartHidden: false,
    };
  }

  #closeCell(cell: OpenCell): void {
    const { type, value, inline, isPartHidden } = cell;
    const hasText = type === 'inlineStr' ? !!inline || isPartHidden : !!value;
    if (!cell.ordinal) {
      if (hasText) this.hiddenColumns.add(cell.column);
      return;
    }
    // As `readSource` counts them.
    if (cell.hasFormula && !inline && !(type === 'str' ? value !== undefined : value?.trim()))
      this.formulasWithoutValue++;
    const shown = this.#shownValue(cell);
    if (shown === null) return;
    if (shown === 'hidden') this.hiddenCells++;
    else this.#put(cell, shown);
  }

  /** What a cell of a shown row and column gives: nothing, hidden content or its value. */
  #shownValue(cell: OpenCell): string | SharedRef | 'hidden' | null {
    const { type, style } = cell;
    const { styles, budget, is1904 } = this.#book;
    const value = cell.value?.trim() ?? '';
    const isSeen = () => styles.isSeen(styles.fontOf(style), styles.background(style));
    if (type === 's') {
      if (!/^\d+$/.test(value)) return null;
      // The text may have runs of their own colours, so only the format is judged now.
      return styles.formatHides(style, null) ? 'hidden' : { index: Number(value), style };
    }
    if (type === 'str' || type === 'inlineStr') {
      const isInline = type === 'inlineStr';
      const given = unescaped((isInline ? cell.inline : cell.value) ?? '', budget);
      if (!given) return cell.isPartHidden ? 'hidden' : null;
      if (styles.formatHides(style, null)) return 'hidden';
      // Each run of an inline text was judged by itself.
      return isInline || isSeen() ? this.#cut(given) : 'hidden';
    }
    let text: string | null = null;
    if (type === 'n' && isNumber(value)) {
      const number = Number(value);
      // Judged first: the kind of the format is then asked only of a code that was judged.
      if (styles.formatHides(style, number)) return 'hidden';
      text = serialText(number, styles.formats.kindOf(String(style)), is1904);
    } else {
      if (type === 'b') {
        if (value === '1' || value === 'true') text = 'true';
        else if (value === '0' || value === 'false') text = 'false';
      } else if (type === 'd') text = isoText(value);
      if (text !== null && styles.formatHides(style, type === 'b' ? null : 1)) return 'hidden';
    }
    if (text === null) return null;
    return isSeen() ? this.#cut(text) : 'hidden';
  }

  #cut(text: string): string | null {
    const short = cutText(text, this.#book.budget.limits.maxCellChars);
    if (short.length < text.length) this.cuts++;
    return short ? ownText(short) : null;
  }

  #put(cell: OpenCell, value: string | SharedRef): void {
    const { budget, styles } = this.#book;
    const { maxColumns } = budget.limits;
    if (cell.ordinal > maxColumns) throw new ReadStop('too_many_columns', 'maxColumns');
    if (typeof value === 'string') budget.takeCharacters(value.length);
    else budget.takeSteps(SHARED_STEPS);
    if (
      typeof value === 'string' ||
      styles.isSeen(styles.fontOf(value.style), styles.background(value.style))
    )
      this.#isRowFirm = true;
    if (!this.#row) {
      if (this.rows.length) budget.takeRow();
      else budget.takeTable();
      this.#row = { at: this.#rowNumber, columns: [], values: [] };
      this.rows.push(this.#row);
    }
    this.#row.columns.push(cell.column);
    this.#row.values.push(value);
    this.width = Math.max(this.width, cell.ordinal);
    // As many as the table will have, its empty ones included.
    const cells = this.rows.length * this.width;
    budget.takeCells(cells - this.#cells);
    this.#cells = cells;
  }

  #closeRow(): void {
    if (!this.#isInRow) return;
    this.#isInRow = false;
    if (this.#isPast) {
      if (!this.#hasValue) return;
      if (this.isLooking) {
        // Any value of a hidden sheet counts.
        if (this.#isHiddenSheet || !this.#isRowHidden) this.isFound = true;
      } else if (!this.#isRowHidden) this.counted++;
      return;
    }
    if (this.#isRowHidden) {
      if (this.#hasValue) this.hiddenRows++;
      return;
    }
    if (!this.#isRowFirm) return;
    this.isFirm = true;
    this.#firmRows++;
    if (this.#isPast) this.#book.budget.isCounting = true;
  }
}
