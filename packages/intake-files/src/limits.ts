// What one read may use (design part 40, 14.2). Every member of `ReadLimits` is enforced here,
// except `maxCellChars`, which cuts and never refuses (`cells.ts`).
import { DEFAULT_READ_LIMITS, type ReadErrorCode, type ReadLimits } from './result.ts';

/** A caller may only lower a limit: anything but a smaller whole number of at least 0 is the default. */
export function effectiveLimits(
  asked: Partial<ReadLimits> = {},
  highest: Readonly<ReadLimits> = DEFAULT_READ_LIMITS,
): ReadLimits {
  const limits: ReadLimits = { ...highest };
  for (const member of Object.keys(limits) as (keyof ReadLimits)[]) {
    const value: unknown = asked?.[member];
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0)
      limits[member] = Math.min(limits[member], value);
  }
  return limits;
}

/** Refuses the whole file. Only `readSource` catches it. */
export class ReadStop extends Error {
  readonly code: ReadErrorCode;
  /** One fixed English word or the name of a limit, never a value from the file. */
  readonly detail: string | undefined;

  constructor(code: ReadErrorCode, detail?: string) {
    super(code);
    this.name = 'ReadStop';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * What is counted, the limit it is counted against and the code of passing it. A number is fixed: no
 * member of `ReadLimits` counts these, yet a small file could hold so many that they kept a read busy
 * for seconds. They are followed by the word that says what there was too much of, and so is a limit
 * that holds something else than its name says.
 */
const COUNTED = {
  bytes: ['maxUnpackedBytes', 'unpacked_too_large'],
  entries: ['maxEntries', 'too_many_entries'],
  tables: ['maxTables', 'too_many_tables'],
  rows: ['maxRows', 'too_many_rows'],
  columns: ['maxColumns', 'too_many_columns'],
  cells: ['maxCells', 'too_many_cells'],
  // A workbook's cells may repeat one long text, so what they give out has the bound of the bytes.
  characters: ['maxUnpackedBytes', 'unpacked_too_large'],
  // What JSON holds inside its rows, whether or not it becomes a cell (TIMPR-DETAILS.md, G6).
  values: ['maxCells', 'too_many_cells'],
  // Of a zip and of every workbook in it together (G11).
  allEntries: [20_000, 'too_many_entries', 'entries'],
  // Bytes of their directories: 100 of an entry are usual, and one may have 64 kB of extra fields.
  directory: [50_000_000, 'too_many_entries', 'entries'],
  // The elements `<c>` and `<row>` of workbooks, empty ones too (G8).
  cellElements: [5_000_000, 'too_many_cells', 'elements'],
  rowElements: [5_000_000, 'too_many_rows', 'elements'],
  // Start elements of workbooks, whatever their name (G12).
  elements: [40_000_000, 'too_many_cells', 'elements'],
  // What reading the XML of workbooks costs besides, each step some 60 ns (`xml.ts`).
  steps: [80_000_000, 'too_many_cells', 'steps'],
  // Different keys of JSON (G9), and the long ones among them.
  keys: [200_000, 'too_many_cells', 'keys'],
  longKeys: [50, 'too_many_cells', 'keys'],
  // Lines of vCard and CSV files, empty ones too.
  lines: [10_000_000, 'too_many_rows', 'lines'],
  // Data rows of CSV, JSON and vCard files, over the whole read. A row that is kept has a cell, so
  // `maxCells` ends a file of those first; this ends one of rows of which nothing is kept.
  textRows: [5_000_000, 'too_many_rows', 'rows'],
  // Fields of CSV rows behind the last column of the header: they are parsed and become no cell.
  surplusFields: [10_000_000, 'too_many_cells', 'fields'],
  // Bytes of text files: those of a zip together are no more than a plain file may have, since the
  // slowest are read at 6 to 15 MB a second. A sheet is read in pieces and needs no such bound.
  text: ['maxBytes', 'unpacked_too_large', 'text'],
  // Values of vCard files that are no plain ASCII; 217,000 full cards have 3 million at most.
  decoded: [4_000_000, 'too_many_cells', 'values'],
  // Characters of the names of columns and sheets. A small file may repeat a long one: 5 kB gave 450 million.
  names: [10_000_000, 'unpacked_too_large', 'names'],
} as const satisfies Record<
  string,
  readonly [keyof ReadLimits, ReadErrorCode, string?] | readonly [number, ReadErrorCode, string]
>;
type Counted = keyof typeof COUNTED;
/**
 * V8 makes the hash of a longer text from its length alone, so that a map, and `JSON.parse`, compares
 * each such key with all others of its length.
 */
const LONG_KEY = 10_000;
/**
 * How much of a file its encoding is guessed from, while fewer bytes than `until` went into guesses:
 * `chardet` takes some 0.5 us for each, and a zip may hold 2,000 files. First 25 whole samples, then
 * enough for 200 more files, as many as a bundle may have tables; the rest is mostly of files that
 * give none, such as JSON without a list.
 */
const GUESS_SIZES = [
  { until: 25 * 65_536, size: 65_536 },
  { until: 25 * 65_536 + 200 * 4_096, size: 4_096 },
  { until: Number.POSITIVE_INFINITY, size: 1_024 },
];
const COUNTS = Object.keys(COUNTED) as Counted[];

/**
 * The budget of one read, shared by everything inside the file. Each `take...` is called before
 * the memory it stands for is used; exactly at a limit is allowed, and passing one throws a
 * `ReadStop` and takes nothing. Entries count for each archive, rows and columns for each table,
 * and everything else over the whole read.
 */
export class Budget {
  readonly limits: Readonly<ReadLimits>;
  /** A longer text or comment of XML is refused, when this is less than what `xml.ts` allows. */
  readonly longestToken: number = Number.POSITIVE_INFINITY;
  /** The unpacked bytes that come at a time. */
  readonly pieceBytes: number = 16_384;
  readonly #left: Record<Counted, number>;
  /** Bytes that went into guesses of an encoding. */
  #guessed = 0;
  /** The keys of JSON seen so far, each as a number made of it. */
  readonly #keys = new Set<number>();

  /** `lower` replaces fixed numbers of `COUNTED` with smaller ones (`shown.ts`). */
  constructor(limits: Readonly<ReadLimits>, lower: Partial<Record<Counted, number>> = {}) {
    this.limits = limits;
    const most = (counted: Counted): number => {
      const limit = lower[counted] ?? COUNTED[counted][0];
      return typeof limit === 'number' ? limit : limits[limit];
    };
    this.#left = Object.fromEntries(COUNTS.map((counted) => [counted, most(counted)])) as Record<
      Counted,
      number
    >;
  }

  /** What is left of each. */
  get left(): Readonly<Record<Counted, number>> {
    return { ...this.#left };
  }

  #check(counted: Counted, n: number): void {
    // Written so that a `NaN` is refused too.
    if (n <= this.#left[counted]) return;
    const [limit, code, word] = COUNTED[counted];
    throw new ReadStop(code, word ?? `${limit}`);
  }

  #take(counted: Counted, n: number): void {
    this.#check(counted, n);
    this.#left[counted] -= n;
  }

  /** The length of the file as given. */
  checkFile(bytes: number): void {
    if (!(bytes <= this.limits.maxBytes)) throw new ReadStop('too_large', 'maxBytes');
  }

  /** Refuses bytes an archive declares and the budget cannot hold, without taking them. */
  checkBytes(declared: number): void {
    this.#check('bytes', declared);
  }

  /** The next part of a workbook, of so many bytes, is read; nothing is refused for it here. */
  startPart(_declared: number): void {}

  /** Unpacked bytes. */
  takeBytes(n: number): void {
    this.#take('bytes', n);
  }

  /** The entries of the next archive are counted afresh against `maxEntries`. */
  startArchive(): void {
    this.#left.entries = this.limits.maxEntries;
  }

  /** The next entry, which takes so many bytes of the directory. */
  takeEntry(bytes = 0): void {
    this.#take('entries', 1);
    this.#take('allEntries', 1);
    this.#take('directory', bytes);
  }

  /** The next table; its rows and columns are counted afresh. */
  takeTable(): void {
    this.#take('tables', 1);
    this.#left.rows = this.limits.maxRows;
    this.#left.columns = this.limits.maxColumns;
  }

  /** Data rows of the current table, without its header. */
  takeRow(n = 1): void {
    this.#take('rows', n);
  }

  /** Data rows of text files, kept or not, counted over the whole read. */
  takeTextRow(n = 1): void {
    this.#take('textRows', n);
  }

  /** Further columns of the current table. */
  takeColumns(n: number): void {
    this.#take('columns', n);
  }

  /** Cells, the ones a short row is padded with included. */
  takeCells(n: number): void {
    this.#take('cells', n);
  }

  /** Characters the cells of a workbook give out, each repeat of a shared text counted. */
  takeCharacters(n: number): void {
    this.#take('characters', n);
  }

  /** The next `<row>` of a sheet, whatever it holds. */
  takeRowElement(): void {
    this.#take('rowElements', 1);
  }

  /** The next `<c>` of a sheet, whatever it holds. */
  takeCellElement(): void {
    this.#take('cellElements', 1);
  }

  /** Elements of a workbook, whatever their names; each is a step too. */
  takeElements(n: number): void {
    this.#take('elements', n);
    this.#take('steps', n);
  }

  takeSteps(n: number): void {
    this.#take('steps', n);
  }

  /** The next line of a text, whatever it holds. */
  takeLine(): void {
    this.#take('lines', 1);
  }

  /** Fields of a CSV row behind the last column of its header. */
  takeSurplusFields(n: number): void {
    this.#take('surplusFields', n);
  }

  /** Bytes before they are decoded to text. */
  takeText(n: number): void {
    this.#take('text', n);
  }

  /** Refuses text the budget cannot hold, without taking it. */
  checkText(declared: number): void {
    this.#check('text', declared);
  }

  /** The next value of a vCard that is decoded by itself. */
  takeDecoded(): void {
    this.#take('decoded', 1);
  }

  /** The names of the columns of a table, or of a sheet; of each as much as is kept. */
  takeNames(names: readonly string[]): void {
    const { maxCellChars } = this.limits;
    for (const { length } of names) this.#take('names', Math.min(length, maxCellChars));
  }

  /** How many bytes of a file of `length` the next encoding is guessed from. It refuses nothing. */
  takeGuess(length: number): number {
    const size = GUESS_SIZES.find(({ until }) => this.#guessed < until)?.size ?? 0;
    this.#guessed += Math.min(size, length);
    return size;
  }

  /** The next value of JSON before it is parsed. */
  takeValue(): void {
    this.#take('values', 1);
  }

  /**
   * The next key of JSON before it is parsed, as a number made of it, and its length; taken once for
   * each number.
   */
  takeKey(key: number, length: number): void {
    if (this.#keys.has(key)) return;
    this.#take('keys', 1);
    if (length > LONG_KEY) this.#take('longKeys', 1);
    this.#keys.add(key);
  }
}
