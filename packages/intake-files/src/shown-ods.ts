// What a person sees of an OpenDocument spreadsheet, the counterpart of `shown-sheet.ts`: one part
// holds the styles and all sheets, and is read once. A row or cell that says it stands for many is
// judged once; what is kept of it goes through the budget before anything is built.
import { type Archive, EntryFault } from './archive.ts';
import { cutText, numberText, ownText } from './cells.ts';
import { ReadStop } from './limits.ts';
import type { ShownSheets } from './shown.ts';
import { cover, type Range } from './shown-merges.ts';
import { type Attribute, type Looks, NAMESPACES, OdsStyles } from './shown-ods-styles.ts';
import { CountStop, type KeptRow, type ScanBudget } from './shown-sheet.ts';
import { answer, type ScannedTable } from './shown-tables.ts';
import { Parts } from './xlsx.ts';
import { isoText, serialText } from './xlsx-formats.ts';
import { joinedText, type XmlEvents } from './xml.ts';

type Keep = { rows: number; tables: number } | undefined;

const CONTENT = '/content.xml';
/** The most columns a sheet has, as in Excel and LibreOffice. */
const MOST_COLUMNS = 16_384;
/** More than any sheet has rows or columns; a greater repeat means no more. */
const MOST_REPEATED = 2 ** 31;
/** Of the sheets without anything to say so many are given to the notices. */
const MOST_EMPTY = 100;
/** A space of `text:s` written many times costs a step for each so many. */
const CHARACTERS_A_STEP = 100;
/** What a row costs besides its elements while it is only counted, in steps. */
const ROW_STEPS = 6;
/** What a cell that spans others costs besides. */
const SPAN_STEPS = 3;
/** A tag of a sheet that is longer is not looked for by `TableSearch`. */
const LONGEST_TAG = 1_048_576;
/** `TableSearch` looks for the prefix of a tag and its style no further than this. */
const LONGEST_PREFIX = 64;
const LONGEST_HEAD = 1_000;
/** No program writes more sheets, and what looks like one so many times is none. */
const MOST_FOUND = 10_000;

/** What rows and columns stand in; within any other element of a sheet, such as a drawing, none is read. */
const PARTS = new Set(
  (
    'table-row-group table-header-rows table-rows table-column-group table-header-columns ' +
    'table-columns'
  )
    .split(' ')
    .map((name) => `table:${name}`),
);
const GROUPS = new Set(['table:table-row-group', 'table:table-column-group']);
/**
 * Elements of a paragraph whose text a person sees; of any other nothing is read. A field, such as
 * the title of the document, shows what the program works out and not the text in the file.
 */
const INLINE = new Set(['text:span', 'text:a', 'text:ruby', 'text:ruby-base']);
/** Values that stand in an attribute, so that their cell counts without a paragraph. */
const TYPED = new Set(['float', 'percentage', 'currency', 'date', 'time', 'boolean']);
const DURATION = /^(-)?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;
/** A paragraph of a row that is only looked at: its text is not judged. */
const UNJUDGED: Looks = [];

/**
 * Cells of a counted row that change nothing: without a value, and behind another of a plain text.
 * LibreOffice writes 80 MB for 60,000 rows of 10 columns; without them it is counted in half the time.
 */
const WITHOUT_VALUE = /(?:<table:(?:covered-)?table-cell(?: table:[\w-]+="[^"<]*")*\/>)+/g;
const WITH_TEXT = '<table:table-cell(?: [^<>]*[^<>/])?><text:p>[^<]+</text:p></table:table-cell>';
const WITH_TEXTS = new RegExp(`(${WITH_TEXT})(?:${WITH_TEXT})+`, 'g');
const WITH_NUMBER =
  '<table:table-cell(?: table:[\\w-]+="[^"<]*")* office:value-type="(?:float|percentage|currency|date|time|boolean)"[^<>]*/>';
const WITH_NUMBERS = new RegExp(`(${WITH_NUMBER})(?:${WITH_NUMBER})+`, 'g');
/** Where a sheet ends or begins, with any prefix. */
const TABLE_TAG = /table(?<=[<:/]table)[\s/>]/;

const NO_COLUMNS: number[] = [];
const NO_VALUES: string[] = [];

const corrupt = () => new EntryFault('corrupt');

function repeats(text: string | undefined): number {
  if (text === undefined) return 1;
  const n = Number(text);
  if (!(Number.isInteger(n) && n >= 1)) throw corrupt();
  return Math.min(n, MOST_REPEATED);
}

const isFolded = (visibility: string | undefined) =>
  visibility === 'collapse' || visibility === 'filter';

/** A time of a day or a length of time, as XLSX gives both here. */
function timeText(text: string): string | null {
  const match = DURATION.exec(text.trim());
  if (!match) return null;
  const [, sign, days = 0, hours = 0, minutes = 0, seconds = 0] = match;
  const total = Number(days) * 86_400 + Number(hours) * 3_600 + Number(minutes) * 60;
  return serialText(((sign ? -1 : 1) * (total + Number(seconds))) / 86_400, 'elapsed', false);
}

interface Cell {
  isCovered: boolean;
  /** The column of its first place, and how many it stands for. */
  column: number;
  repeat: number;
  /** Its own style; `looks` is worked out when there is something to see. */
  style: string | undefined;
  looks: Looks | undefined;
  type: string | undefined;
  value: string | undefined;
  stringValue: string | undefined;
  hasFormula: boolean;
  columnsSpanned: number;
  rowsSpanned: number;
  /** The seen text of the paragraphs, how many there are and the last one that gave some. */
  text: string;
  paragraphs: number;
  written: number;
  hasText: boolean;
  isPartHidden: boolean;
}

interface Row {
  repeat: number;
  isHidden: boolean;
  /** The row number of the first of those it stands for. */
  at: number;
  defaultStyle: string | undefined;
  /** Only whether it holds a value is looked at, and no more of its cells than that needs. */
  isLookedAt: boolean;
  hasValue: boolean;
  columns: number[];
  values: string[];
  width: number;
  characters: number;
  hiddenCells: number;
  cuts: number;
  formulas: number;
}

/** Columns that one element stands for. */
interface Run {
  from: number;
  to: number;
  isHidden: boolean;
  style: string | undefined;
  /** The hidden columns before these. */
  hiddenBefore: number;
}

/** One sheet as far as it is read. */
class Sheet {
  readonly rows: KeptRow[] = [];
  counted = 0;
  cuts = 0;
  formulasWithoutValue = 0;
  hiddenRows = 0;
  hiddenCells = 0;
  readonly hiddenColumns = new Set<number>();
  readonly merges: Range[] = [];
  /** The columns as they are written, up to the last of a sheet. */
  readonly runs: Run[] = [];
  /** How many of the columns of `runs` are hidden. */
  hiddenWidth = 0;
  rowNumber = 0;
  width = 0;
  cells = 0;
  hasRows = false;
  /** Whether a kept value stood in its attribute alone, without a paragraph. */
  isBare = false;
  isPast: boolean;
  isFound = false;

  readonly name: string;
  readonly isNameCut: boolean;
  readonly isHidden: boolean;
  /** Cells whose style hides their content on a protected sheet are hidden. */
  readonly isProtected: boolean;
  /** Only whether it holds a value is looked at. */
  readonly isLook: boolean;

  constructor(
    name: string,
    isNameCut: boolean,
    isHidden: boolean,
    isProtected: boolean,
    isLook: boolean,
  ) {
    this.name = name;
    this.isNameCut = isNameCut;
    this.isHidden = isHidden;
    this.isProtected = isProtected;
    this.isLook = isLook;
    this.isPast = isLook;
  }

  /** The place of a column among the shown ones, from 1, or 0 for a hidden one. */
  ordinalOf(column: number): number {
    // Past the last column of a sheet it is the column itself, which is over `maxColumns`.
    if (!this.hiddenWidth || column > MOST_COLUMNS) return column;
    const run = this.runs[this.#runOf(column)];
    if (!run) return column - this.hiddenWidth;
    return run.isHidden ? 0 : column - run.hiddenBefore;
  }

  /** The default styles of the shown columns from one to another, each a step. */
  defaultStylesOf(from: number, to: number, budget: ScanBudget): Set<string | undefined> {
    const styles = new Set<string | undefined>();
    const first = this.#runOf(from);
    let i = first;
    for (; i < this.runs.length && (this.runs[i] as Run).from <= to; i++) {
      const { isHidden, style } = this.runs[i] as Run;
      if (!isHidden) styles.add(style);
    }
    budget.takeSteps(i - first);
    // Behind the last column that is written.
    if ((this.runs.at(-1)?.to ?? 0) < to) styles.add(undefined);
    return styles;
  }

  /** The place in `runs` of a column, or behind the last one. */
  #runOf(column: number): number {
    let low = 0;
    for (let high = this.runs.length; low < high; ) {
      const middle = (low + high) >> 1;
      if ((this.runs[middle] as Run).to < column) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

interface Found {
  sheets: number;
  rows: number;
  columns: number;
  cells: number;
}

/** The events of `content.xml`. */
class Content implements XmlEvents {
  readonly namespaces = NAMESPACES;
  readonly scanned: ScannedTable[] = [];
  readonly hidden: Found = { sheets: 0, rows: 0, columns: 0, cells: 0 };
  more = 0;
  /** Sheets that are not hidden, as far as they were opened. */
  shown = 0;
  sheet: Sheet | undefined;

  readonly #budget: ScanBudget;
  readonly #styles: OdsStyles;
  readonly #before: XmlEvents;
  readonly #keep: Keep;
  #isInBody = false;
  /** Sheets kept, against `keep.tables`. */
  #kept = 0;
  #empty = 0;
  /** The elements that are open within the body. */
  #depth = 0;
  #sheetDepth = 0;
  /** The open element of a sheet of which nothing is read. */
  #skipDepth = 0;
  /** Whether each open group of rows or columns is hidden, and how many of them are. */
  readonly #groups: boolean[] = [];
  #hiddenGroups = 0;
  #row: Row | undefined;
  #cell: Cell | undefined;
  #cellDepth = 0;
  #column = 0;
  /** The look within each open element of the cell, `null` where no text is read. */
  readonly #frames: (Looks | null)[] = [];
  /** `shown` before the piece that is read. */
  #shownBefore = 0;
  #search: TableSearch | undefined;

  constructor(budget: ScanBudget, styles: OdsStyles, keep: Keep) {
    this.#budget = budget;
    this.#styles = styles;
    this.#before = styles.events(true);
    this.#keep = keep;
  }

  thin(xml: string): string {
    this.#shownBefore = this.shown;
    if (!this.sheet?.isPast) return xml;
    const end = xml.search(TABLE_TAG);
    const rows = end < 0 ? xml : xml.slice(0, end);
    let thinned = rows.replace(WITHOUT_VALUE, '').replace(WITH_TEXTS, '$1');
    // Only then a value without a paragraph is looked for.
    if (this.sheet.isBare || this.sheet.isLook) thinned = thinned.replace(WITH_NUMBERS, '$1');
    return end < 0 ? thinned : thinned + xml.slice(end);
  }

  /** Whether what was read before a limit is given, and the sheets behind it are only counted. */
  isReadOn(error: unknown): boolean {
    if (error instanceof CountStop) return this.hasRows || this.isGiven(error);
    // The budget is used up: the sheets before this one are given, as for a workbook.
    const isFull = error instanceof ReadStop && error.code === 'too_many_cells';
    return isFull && this.#keep !== undefined && this.hasRows;
  }

  /** Whether the open sheet is given with what was counted of it. */
  isGiven(error: unknown): boolean {
    return error instanceof CountStop && !!this.sheet?.rows.length && !this.sheet.isLook;
  }

  behind(text: string): void {
    this.#search ??= new TableSearch(this.#styles);
    this.#search.add(text);
  }

  /** The sheets that are not hidden and stand behind the last one that was opened. */
  get tablesBehind(): number {
    return Math.max((this.#search?.count ?? 0) - (this.shown - this.#shownBefore), 0);
  }

  open(name: string, parent: string, attribute: Attribute): void {
    if (!this.#isInBody) {
      if (name === 'office:body') this.#isInBody = true;
      else this.#before.open?.(name, parent, attribute);
      return;
    }
    this.#depth++;
    if (this.#skipDepth) return;
    if (this.#cellDepth) this.#openInCell(name, attribute);
    else if (this.#row) {
      if (name === 'table:table-cell' || name === 'table:covered-table-cell')
        this.#openCell(name === 'table:covered-table-cell', attribute);
      else this.#skipDepth = this.#depth;
    } else if (this.sheet) this.#openInSheet(this.sheet, name, attribute);
    else if (name === 'table:table' && parent === 'office:spreadsheet' && this.#depth === 2)
      this.#openSheet(attribute);
    // Styles behind the body would come too late to hide anything.
    else if (name === 'office:automatic-styles' || name === 'office:styles') throw corrupt();
  }

  #openSheet(attribute: Attribute): void {
    const given = attribute('table:name') ?? '';
    const { maxCellChars } = this.#budget.limits;
    const name = ownText(cutText(given, maxCellChars));
    const isHidden = this.#styles.isHiddenSheet(attribute('table:style-name'));
    if (!isHidden) this.shown++;
    const isLook = isHidden || (this.#keep !== undefined && this.#kept >= this.#keep.tables);
    const isProtected = attribute('table:protected') === 'true';
    this.sheet = new Sheet(name, name.length < given.length, isHidden, isProtected, isLook);
    this.#sheetDepth = this.#depth;
    this.#budget.isCounting = isLook;
  }

  #openInSheet(sheet: Sheet, name: string, attribute: Attribute): void {
    if (GROUPS.has(name)) {
      const isHidden = attribute('table:display') === 'false';
      this.#groups.push(isHidden);
      if (isHidden) this.#hiddenGroups++;
    } else if (name === 'table:table-row') this.#openRow(sheet, attribute);
    else if (name === 'table:table-column') {
      if (!sheet.isLook) this.#openColumn(sheet, attribute);
    } else if (!PARTS.has(name)) this.#skipDepth = this.#depth;
  }

  #openColumn(sheet: Sheet, attribute: Attribute): void {
    if (sheet.hasRows) throw corrupt();
    const repeat = repeats(attribute('table:number-columns-repeated'));
    const from = (sheet.runs.at(-1)?.to ?? 0) + 1;
    if (from > MOST_COLUMNS) return;
    const style = attribute('table:default-cell-style-name');
    const to = Math.min(from + repeat - 1, MOST_COLUMNS);
    const isHidden =
      this.#hiddenGroups > 0 ||
      isFolded(attribute('table:visibility')) ||
      this.#styles.isFlat('table-column', attribute('table:style-name'));
    sheet.runs.push({
      from,
      to,
      isHidden,
      style: style === undefined ? undefined : ownText(cutText(style, 255)),
      hiddenBefore: sheet.hiddenWidth,
    });
    if (isHidden) sheet.hiddenWidth += to - from + 1;
  }

  #openRow(sheet: Sheet, attribute: Attribute): void {
    sheet.hasRows = true;
    if (this.#budget.isCounting) this.#budget.takeSteps(ROW_STEPS);
    const repeat = repeats(attribute('table:number-rows-repeated'));
    const isHidden =
      this.#hiddenGroups > 0 ||
      isFolded(attribute('table:visibility')) ||
      this.#styles.isFlat('table-row', attribute('table:style-name'));
    const isLookedAt = isHidden || sheet.isPast;
    this.#row = {
      repeat,
      isHidden,
      at: sheet.rowNumber + 1,
      defaultStyle: isLookedAt ? undefined : attribute('table:default-cell-style-name'),
      isLookedAt,
      // Nothing behind the first value of a sheet that is only looked at matters.
      hasValue: sheet.isFound,
      // Nothing is put into the row of one that is only looked at.
      columns: isLookedAt ? NO_COLUMNS : [],
      values: isLookedAt ? NO_VALUES : [],
      width: 0,
      characters: 0,
      hiddenCells: 0,
      cuts: 0,
      formulas: 0,
    };
    sheet.rowNumber += repeat;
    this.#column = 0;
  }

  #openCell(isCovered: boolean, attribute: Attribute): void {
    const row = this.#row as Row;
    if (row.isLookedAt) {
      const sheet = this.sheet as Sheet;
      // What a covered cell holds is no value, and after the first value no other is looked at.
      this.#cellDepth = this.#depth;
      const isDone = isCovered || row.hasValue;
      // A counted row is asked only where a kept one showed that values come without paragraphs.
      const isAsked = !isDone && (sheet.isLook || sheet.isBare);
      if (
        isAsked &&
        (TYPED.has(attribute('office:value-type') ?? '') || attribute('office:string-value'))
      )
        row.hasValue = true;
      // Nothing within it is read, also not a table in a drawing.
      if (isDone || row.hasValue) this.#frames.push(null);
      return;
    }
    const repeat = repeats(attribute('table:number-columns-repeated'));
    const column = this.#column + 1;
    this.#column += repeat;
    const type = attribute('office:value-type');
    this.#cell = {
      isCovered,
      column,
      repeat,
      style: attribute('table:style-name'),
      looks: undefined,
      type,
      value:
        type === 'date'
          ? attribute('office:date-value')
          : type === 'time'
            ? attribute('office:time-value')
            : type === 'boolean'
              ? attribute('office:boolean-value')
              : attribute('office:value'),
      stringValue: attribute('office:string-value'),
      hasFormula: attribute('table:formula') !== undefined,
      columnsSpanned: repeats(attribute('table:number-columns-spanned')),
      rowsSpanned: repeats(attribute('table:number-rows-spanned')),
      text: '',
      paragraphs: 0,
      written: 0,
      hasText: false,
      isPartHidden: false,
    };
    this.#cellDepth = this.#depth;
  }

  /**
   * The looks of a cell. One without a style has that of its row, which LibreOffice does not apply,
   * and those of the columns it stands in: a text one of them hides is left out of all.
   */
  #looksOf(cell: Cell): Looks {
    if (!cell.looks) {
      const styles = this.#styles;
      if (cell.style !== undefined) cell.looks = styles.cell(cell.style);
      else {
        const { defaultStyle } = this.#row as Row;
        const last = cell.column + cell.repeat - 1;
        const names = (this.sheet as Sheet).defaultStylesOf(cell.column, last, this.#budget);
        if (defaultStyle !== undefined) names.add(defaultStyle);
        cell.looks =
          names.size > 1
            ? [...names].flatMap((name) => styles.cell(name))
            : styles.cell([...names][0]);
      }
    }
    return cell.looks;
  }

  #openInCell(name: string, attribute: Attribute): void {
    const cell = this.#cell;
    const around = this.#frames.at(-1);
    let look: Looks | null = null;
    if (this.#frames.length === 0) {
      if (name === 'text:p') {
        if (cell) {
          cell.paragraphs++;
          look = this.#styles.within(
            this.#looksOf(cell),
            'paragraph',
            attribute('text:style-name'),
          );
        } else look = UNJUDGED;
      }
    } else if (around) {
      if (INLINE.has(name))
        look = cell ? this.#styles.within(around, 'text', attribute('text:style-name')) : around;
      else if (cell) {
        if (name === 'text:s') {
          const count = Math.min(
            repeats(attribute('text:c')),
            this.#budget.limits.maxCellChars + 1,
          );
          this.#budget.takeSteps(1 + Math.ceil(count / CHARACTERS_A_STEP));
          this.#add(cell, around, ' '.repeat(count));
        } else if (name === 'text:tab') this.#add(cell, around, '\t');
        else if (name === 'text:line-break') this.#add(cell, around, '\n');
      }
    }
    this.#frames.push(look);
  }

  text(text: string, name: string, parent: string): void {
    if (!this.#isInBody) {
      this.#before.text?.(text, name, parent);
      return;
    }
    const look = this.#frames.at(-1);
    if (!look || !text) return;
    if (this.#cell) this.#add(this.#cell, look, text);
    else (this.#row as Row).hasValue = true;
  }

  #add(cell: Cell, look: Looks, text: string): void {
    cell.hasText = true;
    if (!this.#styles.isSeen(look)) {
      cell.isPartHidden = true;
      return;
    }
    const most = this.#budget.limits.maxCellChars;
    if (cell.text.length > most) return;
    const ends = Math.min(cell.paragraphs - (cell.written || 1), most + 1);
    cell.written = cell.paragraphs;
    if (ends > 0) cell.text = joinedText(cell.text, '\n'.repeat(ends));
    cell.text = joinedText(cell.text, cutText(text, most + 1));
  }

  close(name: string, parent: string): void {
    if (!this.#isInBody) {
      this.#before.close?.(name, parent);
      return;
    }
    const depth = this.#depth--;
    if (this.#skipDepth) {
      if (depth === this.#skipDepth) this.#skipDepth = 0;
    } else if (this.#cellDepth) {
      if (depth > this.#cellDepth) this.#frames.pop();
      else {
        if (this.#cell) this.#closeCell(this.#cell);
        this.#frames.length = 0;
        this.#cell = undefined;
        this.#cellDepth = 0;
      }
    } else if (this.#row) this.#closeRow(this.sheet as Sheet, this.#row);
    else if (this.sheet) {
      if (depth === this.#sheetDepth) this.#closeSheet(this.sheet);
      else if (GROUPS.has(name) && this.#groups.pop()) this.#hiddenGroups--;
    }
  }

  /** What a cell gives: nothing, hidden content or its text. */
  #shown(cell: Cell): { text: string; isCut: boolean } | 'hidden' | null {
    const { type, value } = cell;
    const styles = this.#styles;
    let text: string | null = null;
    let number: number | null = null;
    if (type === 'float' || type === 'percentage' || type === 'currency') {
      number = value === undefined || value.trim() === '' ? Number.NaN : Number(value);
      text = numberText(number);
    } else if (type === 'date' || type === 'time') {
      number = 1;
      text = value === undefined ? null : type === 'date' ? isoText(value) : timeText(value);
    } else if (type === 'boolean') {
      if (value === 'true' || value === '1') text = 'true';
      else if (value === 'false' || value === '0') text = 'false';
    }
    if (TYPED.has(type ?? '')) {
      if (text === null) return null;
      // A span that hides all of what is written hides the value too.
      if (cell.isPartHidden && !cell.text) return 'hidden';
      if (!styles.isSeen(this.#looksOf(cell))) return 'hidden';
    } else {
      // Of a type that does not exist nothing is shown.
      if (type !== undefined && type !== 'string') return null;
      // Each run was judged by itself.
      text = cell.text;
      const { stringValue } = cell;
      if (stringValue !== undefined && !this.#isWritten(cell, stringValue)) {
        // The value is what is shown, and not paragraphs that say something else.
        if (cell.isPartHidden) return 'hidden';
        text = stringValue;
        if (text && !styles.isSeen(this.#looksOf(cell))) return 'hidden';
      }
      if (!text) return cell.isPartHidden ? 'hidden' : null;
    }
    const looks = this.#looksOf(cell);
    if ((this.sheet as Sheet).isProtected && looks.some(({ isSecret }) => isSecret))
      return 'hidden';
    if (styles.formatHides(looks, number)) return 'hidden';
    const short = cutText(text, this.#budget.limits.maxCellChars);
    return short ? { text: ownText(short), isCut: short.length < text.length } : null;
  }

  /** Whether the paragraphs of a cell say what its `string-value` does, as far as they are kept. */
  #isWritten(cell: Cell, value: string): boolean {
    // An empty one stands for a formula without a result, such as one with an error, only.
    if (!value) return !cell.hasFormula;
    if (!cell.paragraphs) return false;
    // A line end of an attribute is read as a space.
    const start = (text: string) =>
      text.slice(0, this.#budget.limits.maxCellChars).replace(/\s/g, ' ');
    return start(cell.text) === start(value);
  }

  #closeCell(cell: Cell): void {
    const row = this.#row as Row;
    const sheet = this.sheet as Sheet;
    const shown = this.#shown(cell);
    if (shown !== null && !cell.paragraphs && TYPED.has(cell.type ?? '')) sheet.isBare = true;
    const { column, repeat } = cell;
    if (cell.columnsSpanned > 1 || cell.rowsSpanned > 1) {
      this.#budget.takeSteps(SPAN_STEPS);
      sheet.merges.push({
        top: row.at,
        left: column,
        bottom: row.at + cell.rowsSpanned - 1,
        right: column + cell.columnsSpanned - 1,
      });
    }
    const isFormulaAlone =
      cell.hasFormula && cell.type === undefined && !cell.paragraphs && !cell.stringValue;
    if (shown === null && !isFormulaAlone) return;
    const { maxColumns } = this.#budget.limits;
    // Past the last column of a sheet each place has its own number, which is over `maxColumns`.
    const end = Math.min(column + repeat, Math.max(column, MOST_COLUMNS) + 2);
    // A step a column: one element may stand for all of them, in every row.
    this.#budget.takeSteps(end - column);
    for (let c = column; c < end; c++) {
      const ordinal = sheet.ordinalOf(c);
      if (!ordinal) {
        if (shown !== null) sheet.hiddenColumns.add(c);
        continue;
      }
      if (isFormulaAlone) row.formulas++;
      if (shown === null) continue;
      if (shown === 'hidden' || cell.isCovered) {
        row.hiddenCells++;
        continue;
      }
      if (ordinal > maxColumns) throw new ReadStop('too_many_columns', 'maxColumns');
      row.columns.push(c);
      row.values.push(shown.text);
      row.width = Math.max(row.width, ordinal);
      row.characters += shown.text.length;
      if (shown.isCut) row.cuts++;
    }
  }

  #closeRow(sheet: Sheet, row: Row): void {
    this.#row = undefined;
    const { repeat } = row;
    if (row.isLookedAt) {
      if (!row.hasValue) return;
      if (sheet.isLook) {
        // Any value of a hidden sheet counts.
        if (sheet.isFound || (row.isHidden && !sheet.isHidden)) return;
        sheet.isFound = true;
        if (sheet.isHidden) this.hidden.sheets++;
        else this.more++;
      } else if (!sheet.isPast) sheet.hiddenRows += repeat;
      else if (!row.isHidden) sheet.counted += repeat;
      return;
    }
    if (!row.values.length) {
      sheet.hiddenCells += row.hiddenCells * repeat;
      sheet.formulasWithoutValue += row.formulas * repeat;
      return;
    }
    const keep = this.#keep;
    // The header and so many rows.
    const copies = keep ? Math.min(repeat, keep.rows + 1 - sheet.rows.length) : repeat;
    this.#keepRow(sheet, row, copies);
    sheet.counted += repeat - copies;
    if (keep && sheet.rows.length > keep.rows) {
      sheet.isPast = true;
      this.#budget.isCounting = true;
    }
  }

  /** The budget is asked for all copies of a row before one of them is built. */
  #keepRow(sheet: Sheet, row: Row, copies: number): void {
    const budget = this.#budget;
    const isFirst = !sheet.rows.length;
    const width = Math.max(sheet.width, row.width);
    const cells = (sheet.rows.length + copies) * width;
    budget.takeCells(cells - sheet.cells);
    if (isFirst) budget.takeTable();
    budget.takeRow(copies - (isFirst ? 1 : 0));
    budget.takeCharacters(row.characters * copies);
    sheet.width = width;
    sheet.cells = cells;
    sheet.hiddenCells += row.hiddenCells * copies;
    sheet.formulasWithoutValue += row.formulas * copies;
    sheet.cuts += row.cuts * copies;
    for (let i = 0; i < copies; i++)
      sheet.rows.push({ at: row.at + i, columns: row.columns, values: row.values.slice() });
  }

  #closeSheet(sheet: Sheet): void {
    this.sheet = undefined;
    this.#groups.length = 0;
    this.#hiddenGroups = 0;
    this.#budget.isCounting = false;
    if (!sheet.isLook) this.end(sheet, true);
  }

  /** Takes a sheet into the answer. */
  end(sheet: Sheet, isCounted: boolean): void {
    for (const range of sheet.merges) sheet.hiddenCells += cover(sheet.rows, range, this.#budget);
    sheet.merges.length = 0;
    if (sheet.rows.length) this.#kept++;
    const isEmpty =
      !sheet.rows.length &&
      !sheet.hiddenRows &&
      !sheet.hiddenCells &&
      !sheet.hiddenColumns.size &&
      !sheet.counted;
    if (isEmpty && ++this.#empty > MOST_EMPTY) return;
    this.scanned.push({ name: sheet.name, isNameCut: sheet.isNameCut, scan: sheet, isCounted });
  }

  get hasRows(): boolean {
    return this.scanned.some(({ scan }) => scan.rows.length);
  }
}

/**
 * The sheets of a text that are not hidden: for those behind a limit, which no one parses. One named
 * in a comment counts too.
 */
class TableSearch {
  count = 0;
  #found = 0;
  readonly #styles: OdsStyles;
  #held = '';

  constructor(styles: OdsStyles) {
    this.#styles = styles;
  }

  add(text: string): void {
    if (this.#found >= MOST_FOUND) return;
    // The name is looked for first and what stands before it after: a search for `<` with any prefix
    // took three times as long over the tags of a large sheet.
    const name = /table(?<=[<:]table)(?=[\s/>])/g;
    const before = /<(?:[\w.-]+:)?$/;
    const styleName = /:style-name\s*=\s*["']([^"']*)["']/;
    const held = this.#held + text;
    // A tag may be cut in two by the pieces: it is looked at with the next one.
    const open = held.lastIndexOf('<');
    const isOpen = open >= 0 && held.indexOf('>', open) < 0 && held.length - open <= LONGEST_TAG;
    const whole = isOpen ? open : held.length;
    for (let found = name.exec(held); found && found.index < whole; found = name.exec(held)) {
      if (++this.#found > MOST_FOUND) return;
      if (!before.test(held.slice(Math.max(found.index - LONGEST_PREFIX, 0), found.index)))
        continue;
      const [tag = ''] = held.slice(found.index, found.index + LONGEST_HEAD).split('>', 1);
      if (!this.#styles.isHiddenSheet(styleName.exec(tag)?.[1])) this.count++;
    }
    this.#held = held.slice(whole);
  }
}

/** The manifest of a file with a password says how its parts were encrypted. */
const encryption: XmlEvents = {
  open(name) {
    if (name === 'encryption-data') throw new ReadStop('encrypted');
  },
};

export async function readSpreadsheet(
  archive: Archive,
  budget: ScanBudget,
  keep: Keep,
): Promise<ShownSheets> {
  const parts = new Parts(archive, budget);
  if (parts.has('/META-INF/manifest.xml')) await parts.read('/META-INF/manifest.xml', encryption);
  const styles = new OdsStyles(budget);
  if (parts.has('/styles.xml')) await parts.read('/styles.xml', styles.events(false));

  const content = new Content(budget, styles, keep);
  let unread = 0;
  try {
    await parts.read(CONTENT, content);
  } catch (error) {
    if (!content.isReadOn(error)) throw error;
    budget.startLast();
    const { sheet } = content;
    const isGiven = content.isGiven(error);
    if (sheet && isGiven) content.end(sheet, false);
    // The open sheet is none of those given, unless it was kept or has shown a value already.
    const isOpen = !!sheet && !isGiven && !sheet.isHidden && !sheet.isFound;
    unread = content.tablesBehind + (isOpen ? 1 : 0);
  }
  const none = () => null;
  const { scanned, hidden, more } = content;
  return answer('ods', scanned, none, { hidden, more, unread }, keep, budget);
}
