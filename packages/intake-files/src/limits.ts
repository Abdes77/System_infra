// What one read may use (design part 40, 14.2). Every member of `ReadLimits` is enforced here,
// except `maxCellChars`, which cuts and never refuses (`cells.ts`).
import { DEFAULT_READ_LIMITS, type ReadErrorCode, type ReadLimits } from './result.ts';

/** A caller may only lower a limit: anything but a smaller whole number of at least 0 is the default. */
export function effectiveLimits(asked: Partial<ReadLimits> = {}): ReadLimits {
  const limits: ReadLimits = { ...DEFAULT_READ_LIMITS };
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
 * for seconds. They are followed by the word that says what there was too much of.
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
  // The elements `<c>` and `<row>` of workbooks, empty ones too (G8).
  cellElements: [5_000_000, 'too_many_cells', 'elements'],
  rowElements: [5_000_000, 'too_many_rows', 'elements'],
  // Different keys of JSON (G9).
  keys: [200_000, 'too_many_cells', 'keys'],
} as const satisfies Record<
  string,
  readonly [keyof ReadLimits, ReadErrorCode] | readonly [number, ReadErrorCode, string]
>;
type Counted = keyof typeof COUNTED;
const COUNTS = Object.keys(COUNTED) as Counted[];

/**
 * The budget of one read, shared by everything inside the file. Each `take...` is called before
 * the memory it stands for is used; exactly at a limit is allowed, and passing one throws a
 * `ReadStop` and takes nothing. Entries count for each archive, rows and columns for each table,
 * and everything else over the whole read.
 */
export class Budget {
  readonly limits: Readonly<ReadLimits>;
  readonly #left: Record<Counted, number>;
  /** The keys of JSON seen so far, each as a number made of it. */
  readonly #keys = new Set<number>();

  constructor(limits: Readonly<ReadLimits>) {
    this.limits = limits;
    const most = (counted: Counted): number => {
      const [limit] = COUNTED[counted];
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
    throw new ReadStop(code, typeof limit === 'number' ? word : limit);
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

  /** Unpacked bytes. */
  takeBytes(n: number): void {
    this.#take('bytes', n);
  }

  /** The entries of the next archive are counted afresh against `maxEntries`. */
  startArchive(): void {
    this.#left.entries = this.limits.maxEntries;
  }

  takeEntry(): void {
    this.#take('entries', 1);
    this.#take('allEntries', 1);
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

  /** The next value of JSON before it is parsed. */
  takeValue(): void {
    this.#take('values', 1);
  }

  /** The next key of JSON before it is parsed, as a number made of it; taken once for each number. */
  takeKey(key: number): void {
    if (this.#keys.has(key)) return;
    this.#take('keys', 1);
    this.#keys.add(key);
  }
}
