// Gathers what a reader finds: it numbers lines and tables through the document, names columns,
// keeps to the limits of a document and hands all of it on in parts.
import { columnNames } from './columns.ts';
import type { DocLimits } from './limits.ts';
import {
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_ITEMS,
  PART_CELLS,
  type ReadPart,
  type ReadState,
} from './process/protocol.ts';
import type { Cell } from './table.ts';
import type { DocLine, DocNotice, FoundTable, Place } from './types.ts';

/** A table that takes rows. Plain JSON: a PDF's reader can keep it for the next call. */
export interface TableHead {
  number: number;
  name: string;
  columns: string[];
  page: number;
}

/** Where the numbering goes on. A PDF's reader keeps it as `rest.numbers` of its `Next`. */
export interface Numbers {
  /** Of the next line and the next table. */
  line: number;
  table: number;
  /** Characters given so far. */
  chars: number;
  /** The document was cut: nothing more is given. */
  cut?: true;
}

function numbersIn(rest: unknown): Numbers {
  const { line, table, chars, cut } = (rest as { numbers: Numbers }).numbers;
  const whole = (value: number, least: number) => Number.isSafeInteger(value) && value >= least;
  if (
    !whole(line, 1) ||
    !whole(table, 1) ||
    !whole(chars, 0) ||
    (cut !== undefined && cut !== true)
  ) {
    throw new TypeError('no numbers to go on from');
  }
  return { line, table, chars, ...(cut && { cut: true as const }) };
}

/** The first `length` characters, not ending in half of a pair. */
function head(text: string, length: number): string {
  const last = text.charCodeAt(length - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length);
}

/**
 * What it is given waits in it until `send`. A reader calls `send` whenever `full` is true, before
 * each `emit.page`, and at its end.
 *
 * `maxChars` counts the characters of lines, cells and names of columns. The line that passes it is
 * cut there, a row that does is left out whole, and so is everything after it: one `text_cut`,
 * whose `count` is the number of lines and cells left out. `MAX_CELLS` and `MAX_ITEMS` of the
 * protocol cut the same way.
 */
export class Collector {
  readonly #emit: { part(part: ReadPart): Promise<void> };
  readonly #maxChars: number;
  readonly #numbers: Numbers;
  #cells: number;
  #items = 0;
  /** Left out since the last `send`, and the page where this call was cut. */
  #left = 0;
  #cutPage: number | null = null;
  /** Tables of which this collector sent a part, or that it did not begin itself. */
  readonly #begun = new Map<number, boolean>();
  #lines: DocLine[] = [];
  #tables = new Map<number, FoundTable>();
  #notices: DocNotice[] = [];
  #waiting = 0;

  constructor(from: {
    emit: { part(part: ReadPart): Promise<void> };
    limits: Pick<DocLimits, 'maxChars'>;
    resume: ReadState | null;
  }) {
    this.#emit = from.emit;
    this.#maxChars = from.limits.maxChars;
    const { rest, cells = 0, cut } = from.resume ?? {};
    this.#numbers = rest === undefined ? { line: 1, table: 1, chars: 0 } : numbersIn(rest);
    if (cut) this.#numbers.cut = true;
    this.#cells = cells;
  }

  /** The state of the numbering now, to go on from. */
  get numbers(): Numbers {
    return { ...this.#numbers };
  }

  /** Nothing more is taken; what comes is only counted. */
  get cut(): boolean {
    return this.#numbers.cut === true;
  }

  /** Enough waits for a part: time to `send`. */
  get full(): boolean {
    return this.#waiting >= PART_CELLS;
  }

  /** The number of a line that is not given itself: a row of a table in plain text. */
  takeLine(): number {
    return this.#numbers.line++;
  }

  /** Gives a line and answers its number. */
  line(line: Omit<DocLine, 'line' | 'role'> & { role?: DocLine['role'] }): number {
    const number = this.takeLine();
    const { page, text } = line;
    if (this.cut || this.#items === MAX_ITEMS) {
      this.leaveOut(page, 1);
      return number;
    }
    // A later call can have a smaller limit than the characters given so far.
    const room = Math.max(0, this.#maxChars - this.#numbers.chars);
    const kept = text.length <= room ? text : head(text, room);
    if (kept !== '' || text === '') {
      this.#lines.push({ role: 'text', ...line, line: number, text: kept });
      this.#items++;
      this.#waiting++;
      this.#numbers.chars += kept.length;
    }
    if (kept.length < text.length) this.leaveOut(page, 1);
    return number;
  }

  /** Begins a table; its rows follow with `row`. At most `MAX_COLUMNS` columns: a reader gives a
   * wider table as lines. */
  table(table: { header: readonly Cell[]; page: number; name?: string }): TableHead {
    const { header, page } = table;
    if (header.length === 0 || header.length > MAX_COLUMNS) {
      throw new RangeError(`a table has 1 to ${MAX_COLUMNS} columns`);
    }
    const number = this.#numbers.table++;
    const { columns, renamed } = columnNames(header);
    const found = { number, name: table.name ?? `table_${number}`, columns, page };
    if (this.#fits('items', columns.length, columns)) {
      this.#begun.set(number, false);
      this.#part(found);
      if (renamed > 0) this.notice({ code: 'header_renamed', page, count: renamed });
    } else this.#cutHere(page);
    return found;
  }

  /** Gives a row of `table`, which can be of an earlier call. `places` has one for each cell, null
   * for an empty one. */
  row(table: TableHead, cells: Cell[], places: (Place | null)[]): void {
    const { columns, number } = table;
    if (cells.length !== columns.length || places.length !== columns.length) {
      throw new RangeError('a row has as many cells and places as its table has columns');
    }
    if (!this.#begun.has(number) && !this.#fits('items', columns.length, [])) {
      this.#cutHere(table.page);
    }
    if (!this.#fits('cells', cells.length, cells)) {
      const page = places.find((place) => place !== null)?.page ?? table.page;
      this.leaveOut(page, cells.length);
      return;
    }
    const part = this.#part(table);
    part.table.rows.push(cells);
    part.places.push(places);
    this.#waiting += cells.length;
  }

  notice(notice: DocNotice): void {
    this.#notices.push(notice);
    this.#waiting++;
  }

  /** `count` lines or cells are not given, nor is anything that comes after them. */
  leaveOut(page: number, count: number): void {
    this.#cutHere(page);
    this.#left += count;
  }

  /** Hands on everything that waits. */
  async send(): Promise<void> {
    if (this.#left > 0) {
      this.notice({ code: 'text_cut', page: this.#cutPage as number, count: this.#left });
      this.#left = 0;
    }
    const part = {
      lines: this.#lines,
      tables: [...this.#tables.values()],
      notices: this.#notices,
    };
    this.#lines = [];
    this.#tables = new Map();
    this.#notices = [];
    this.#waiting = 0;
    await this.#emit.part(part);
  }

  /** True when `size` cells, or a table with `size` columns, and their `texts` fit: then they are
   * counted. */
  #fits(what: 'cells' | 'items', size: number, texts: readonly Cell[]): boolean {
    let chars = this.#numbers.chars;
    for (const text of texts) chars += text?.length ?? 0;
    const cells = this.#cells + (what === 'cells' ? size : 0);
    const items = this.#items + (what === 'items' ? size : 0);
    if (this.cut || chars > this.#maxChars || cells > MAX_CELLS || items > MAX_ITEMS) return false;
    this.#numbers.chars = chars;
    this.#cells = cells;
    this.#items = items;
    return true;
  }

  #cutHere(page: number): void {
    this.#numbers.cut = true;
    this.#cutPage ??= page;
  }

  /** The part of `table` that waits. */
  #part({ number, name, columns, page }: TableHead): FoundTable {
    let part = this.#tables.get(number);
    if (!part) {
      const continues = this.#begun.get(number) !== false;
      part = {
        number,
        ...(continues && { continues: true as const }),
        table: { name, columns, rows: [] },
        places: [],
        page,
      };
      this.#begun.set(number, true);
      this.#tables.set(number, part);
      this.#waiting++;
    }
    return part;
  }
}
