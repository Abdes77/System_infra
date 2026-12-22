// The reader of HTML (docs/design/part-40-documents.md 10.1, "Word and HTML tables", and D8): the
// lines and the tables a person sees on the page. Text nobody sees is left out and counted.
import { Collector } from './collect.ts';
import { Grid, type Line } from './html-table.ts';
import { type Element, type Visitor, visit } from './html-tree.ts';
import { decodeText } from './kind.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import type { ReadContext } from './reader.ts';
import type { Place } from './types.ts';

/** Everything is page 1. */
const page = 1;
/** A longer heading is no name for a table. */
const MAX_NAME = 200;

/** What a page gave. */
export interface HtmlGiven {
  lines: number;
  tables: number;
  /** Characters of hidden text, without white space. */
  hidden: number;
}

export async function readHtml({ bytes, limits, resume, emit }: ReadContext): Promise<Outcome> {
  const { text, guessed } = decodeText(bytes);
  const collect = new Collector({ emit, limits, resume });
  if (guessed) collect.notice({ code: 'encoding_guessed', page, detail: guessed });
  const given = await giveHtml([text], collect, limits);
  if (!given) return { code: 'too_large' };
  const isEmpty = given.lines + given.tables === 0;
  if (isEmpty && given.hidden === 0) return { code: 'empty' };
  await collect.send();
  await emit.page({ page, kind: isEmpty ? 'empty' : 'text', width: 0, height: 0 }, null);
}

/**
 * Gives the lines, tables and notices of `pages` to `collect`; the last of them wait there for a
 * `send`. Each page, or piece of one, ends for itself: what is left open in it, and its styles, do
 * not reach the next. Null when they have more than `maxElements` elements together: then what was
 * given so far does not count (`visit`).
 */
export async function giveHtml(
  pages: readonly string[],
  collect: Collector,
  { maxElements }: Pick<DocLimits, 'maxElements'>,
): Promise<HtmlGiven | null> {
  const reading = new Reading(collect);
  for (const html of pages) {
    if (!(await visit(html, maxElements - reading.elements, reading))) return null;
  }
  return reading.finish();
}

/** White space and signs without a width. */
const UNSEEN = /[\s\p{Default_Ignorable_Code_Point}]+/gu;
const SEEN = /[^\s\p{Default_Ignorable_Code_Point}]/u;

class Reading implements Visitor {
  readonly #collect: Collector;
  readonly #given: HtmlGiven = { lines: 0, tables: 0, hidden: 0 };
  /** Opened so far, in all pages. */
  elements = 0;
  /** Drawings with text in them, and whether the open one has any. */
  #drawings = 0;
  #drawn = false;

  /** The open line: its text, who said it, and whether a space comes before what follows. */
  #text = '';
  #role: Line['role'] = 'text';
  #space = false;

  /** The open tables, from the outermost. The first `#plain` of them are given as lines. */
  readonly #grids: Grid[] = [];
  #plain = 0;

  /** The heading nearest above, and the names of tables with the times each was used. */
  #heading = '';
  #inCaption = false;
  readonly #names = new Map<string, number>();

  constructor(collect: Collector) {
    this.#collect = collect;
  }

  get full(): boolean {
    return this.#collect.full;
  }

  rest(): Promise<void> {
    return this.#collect.send();
  }

  finish(): HtmlGiven {
    const { hidden } = this.#given;
    if (hidden > 0) this.#collect.notice({ code: 'hidden_text', page, count: hidden });
    if (this.#drawings > 0) {
      this.#collect.notice({ code: 'pictures_skipped', page, count: this.#drawings });
    }
    return this.#given;
  }

  open(element: Element): void {
    this.elements++;
    const { name, attributes, look } = element;
    if (look.none || element.text !== 'page') return;
    if (element.isBlock) this.lineEnd();
    else if (element.isApart) this.#space = true;
    const grid = this.#grids.at(-1);
    if (name === 'table') this.#grids.push(new Grid());
    else if (name === 'caption') this.#inCaption = true;
    else if (name === 'tr') grid?.beginRow();
    else if (name === 'td' || name === 'th') {
      grid?.beginCell(name === 'th', attributes.colspan, attributes.rowspan);
    } else if (name === 'thead' || name === 'tbody' || name === 'tfoot') grid?.beginGroup(name);
  }

  close(element: Element): void {
    const { name, look } = element;
    if (look.none) return;
    if (name === 'svg' && this.#drawn) {
      this.#drawings++;
      this.#drawn = false;
    }
    if (element.text !== 'page') return;
    if (element.isBlock) this.lineEnd();
    else if (element.isApart) this.#space = true;
    const grid = this.#grids.at(-1);
    if (name === 'table') this.#endTable();
    else if (name === 'caption') this.#inCaption = false;
    else if (name === 'tr') grid?.endRow();
    else if (name === 'td' || name === 'th') grid?.endCell();
    else if (name === 'thead' || name === 'tbody' || name === 'tfoot') grid?.endGroup();
  }

  text(text: string, { look, role, text: kind }: Element): void {
    if (kind === 'dropped') return;
    if (look.hidden) {
      this.#given.hidden += text.replace(UNSEEN, '').length;
      // It leaves its room on the page.
      if (!look.none) this.#space = true;
      return;
    }
    if (kind === 'svg') {
      this.#drawn ||= /\S/.test(text);
      return;
    }
    if (look.breaks) {
      const [first = '', ...others] = text.split(/\r\n|[\r\n]/);
      this.#add(first, role);
      for (const other of others) {
        this.lineEnd();
        this.#add(other, role);
      }
      return;
    }
    const words = text.replace(/\s+/g, ' ');
    if (words.startsWith(' ')) this.#space = true;
    if (words === ' ' || words === '') return;
    this.#add(words.trim(), role);
    this.#space = words.endsWith(' ');
  }

  lineEnd(): void {
    const text = this.#text.trim();
    this.#text = '';
    this.#space = false;
    if (!SEEN.test(text)) return;
    const line: Line = { text, role: this.#role };
    // A table with a table in it is there for the layout, but only when something stands in the
    // inner one.
    while (this.#plain < this.#grids.length - 1) this.#giveUp();
    const inner = this.#grids.at(-1);
    if (this.#inCaption && inner) inner.caption ||= text;
    const grid = this.#grids[this.#plain];
    if (!grid?.inCell) this.#give(line);
    else if (!grid.line(line)) this.#giveUp();
  }

  #add(text: string, role: Line['role']): void {
    if (text === '') return;
    if (this.#text === '') this.#role = role;
    else if (this.#space) this.#text += ' ';
    this.#text += text;
    this.#space = false;
  }

  #give({ text, role }: Line): void {
    this.#collect.line({ text, role, page });
    this.#given.lines++;
    if (role === 'heading') this.#heading = text;
  }

  /** The outermost table that could still be one is given as lines, as is what follows in it. */
  #giveUp(): void {
    for (const line of (this.#grids[this.#plain] as Grid).lines()) this.#give(line);
    this.#plain++;
  }

  #endTable(): void {
    const grid = this.#grids.pop();
    if (this.#plain > this.#grids.length) {
      this.#plain = this.#grids.length;
      return;
    }
    if (!grid) return;
    const found = grid.judge();
    if (typeof found === 'string') {
      let count = 0;
      for (const line of grid.lines()) {
        this.#give(line);
        count++;
      }
      if (found === 'uncertain') this.#collect.notice({ code: 'table_uncertain', page, count });
      return;
    }
    for (const line of found.title) this.#give(line);
    const title = found.title.map(({ text }) => text).join(' ');
    const name = this.#nameOf(grid.caption || title || this.#heading);
    const table = this.#collect.table({ header: found.header, page, ...(name && { name }) });
    this.#given.tables++;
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
