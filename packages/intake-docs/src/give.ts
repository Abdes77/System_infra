// Gives the lines and tables of a page to the collector, for HTML and Word alike: names of tables,
// places of cells, and what is counted on the way (docs/design/part-40-documents.md 10.1, "Word and
// HTML tables").
import type { Collector } from './collect.ts';
import type { Grid, Line } from './html-table.ts';
import type { Place } from './types.ts';

/** Everything is page 1. */
export const page = 1;
/** A longer heading is no name for a table. */
const MAX_NAME = 200;

/** White space and signs without a width. */
export const UNSEEN = /[\s\p{Default_Ignorable_Code_Point}]+/gu;
export const SEEN = /[^\s\p{Default_Ignorable_Code_Point}]/u;

/** What a page gave. */
export interface Given {
  lines: number;
  tables: number;
  /** Characters of hidden text, without white space. */
  hidden: number;
  /** Of text that is perhaps hidden. */
  unsure: number;
  pictures: number;
}

export class Giver {
  readonly #collect: Collector;
  readonly given: Given = { lines: 0, tables: 0, hidden: 0, unsure: 0, pictures: 0 };
  /** The heading nearest above, and the names of tables with the times each was used. */
  #heading = '';
  readonly #names = new Map<string, number>();

  constructor(collect: Collector) {
    this.#collect = collect;
  }

  line({ text, role, maybeHidden }: Line): void {
    this.#collect.line({ text, role, page, ...(maybeHidden && { maybeHidden }) });
    this.given.lines++;
    // A name is no place for a text that is perhaps not seen.
    if (role === 'heading') this.#heading = maybeHidden ? '' : text;
  }

  /** All lines of a table that is none; answers how many. */
  grid(grid: Grid): number {
    let count = 0;
    for (const line of grid.lines()) {
      this.line(line);
      count++;
    }
    return count;
  }

  /** A table, or its lines when it is none. `between` stands between the lines of a cell. */
  table(grid: Grid, between?: string): void {
    const found = grid.judge(between);
    if (typeof found === 'string') {
      const count = this.grid(grid);
      if (found === 'uncertain') this.#collect.notice({ code: 'table_uncertain', page, count });
      return;
    }
    for (const line of found.title) this.line(line);
    const title = found.title.map(({ text }) => text).join(' ');
    const name = this.#nameOf(grid.caption || title || this.#heading);
    const table = this.#collect.table({ header: found.header, page, ...(name && { name }) });
    this.given.tables++;
    for (let row = 0; row < found.count; row++) {
      if (this.#collect.cut) {
        this.#collect.leaveOut(page, (found.count - row) * found.header.length);
        break;
      }
      const cells = found.row(row);
      const places = cells.map((cell, column): Place | null =>
        cell === null ? null : { page, cell: { table: table.number, row, column } },
      );
      this.#collect.row(table, cells, places);
    }
    if (found.merged > 0) {
      this.#collect.notice({ code: 'merged_cells', page, count: found.merged });
    }
  }

  /** The notices of the whole page, at its end. */
  finish(): Given {
    const { hidden, unsure, pictures } = this.given;
    if (hidden > 0) this.#collect.notice({ code: 'hidden_text', page, count: hidden });
    if (unsure > 0) this.#collect.notice({ code: 'hidden_unsure', page, count: unsure });
    if (pictures > 0) this.#collect.notice({ code: 'pictures_skipped', page, count: pictures });
    return this.given;
  }

  /** A name no other table of the page has; '' when there is none. */
  #nameOf(wanted: string): string {
    if (wanted === '' || wanted.length > MAX_NAME) return '';
    let count = (this.#names.get(wanted) ?? 0) + 1;
    let name = count === 1 ? wanted : `${wanted}_${count}`;
    while (this.#names.has(name) && name !== wanted) name = `${wanted}_${++count}`;
    this.#names.set(wanted, count);
    if (name !== wanted) this.#names.set(name, 1);
    return name;
  }
}
