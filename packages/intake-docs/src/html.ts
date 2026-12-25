// The reader of HTML (docs/design/part-40-documents.md 10.1, "Word and HTML tables", and D8): the
// lines and the tables a person sees on the page. Text nobody sees is left out and counted.
import { Collector } from './collect.ts';
import { type Given, Giver, page, SEEN, UNSEEN } from './give.ts';
import { Grid, type Line } from './html-table.ts';
import { type Element, type Visitor, visit } from './html-tree.ts';
import { decodeText } from './kind.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import type { ReadContext } from './reader.ts';
import { seenSigns } from './signs.ts';

/** So much of a text is looked at once: what the patterns below make of 20 MB takes 300 MB. */
const STEP = 65_536;

/** `text` in pieces of `STEP`, none of which ends in half of a character. */
function* piecesOf(text: string): Generator<string, void> {
  for (let at = 0; at < text.length; ) {
    let end = at + STEP;
    if (/[\ud800-\udbff]/.test(text.charAt(end - 1))) end++;
    yield text.slice(at, end);
    at = end;
  }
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
 * given so far does not count (`visit`). `elements` is how many they had.
 */
export async function giveHtml(
  pages: readonly string[],
  collect: Collector,
  { maxElements }: Pick<DocLimits, 'maxElements'>,
): Promise<(Given & { elements: number }) | null> {
  const reading = new Reading(collect);
  for (const html of pages) {
    if (!(await visit(html, maxElements - reading.elements, reading))) return null;
    // A style can make parts of a line of all elements, the page itself among them.
    reading.lineEnd();
  }
  return { ...reading.finish(), elements: reading.elements };
}

class Reading implements Visitor {
  readonly #collect: Collector;
  readonly #give: Giver;
  /** Opened so far, in all pages. */
  elements = 0;
  /** The open drawing has text in it. */
  #drawn = false;

  /** The open line: its text, who said it, and whether a space comes before what follows. */
  #text = '';
  #role: Line['role'] = 'text';
  #space = false;
  /** Some of it is perhaps not seen. */
  #unsure = false;
  /** It is the first line of its block: only that one begins off its place. */
  #isFirst = true;

  /** The open tables, from the outermost. The first `#plain` of them are given as lines. */
  readonly #grids: Grid[] = [];
  #plain = 0;

  #inCaption = false;

  constructor(collect: Collector) {
    this.#collect = collect;
    this.#give = new Giver(collect);
  }

  get full(): boolean {
    return this.#collect.full;
  }

  rest(): Promise<void> {
    return this.#collect.send();
  }

  finish(): Given {
    return this.#give.finish();
  }

  open(element: Element): void {
    if (!element.isImplied) this.elements++;
    const { name, attributes, look } = element;
    if (look.none || element.text !== 'page') return;
    if (element.isBlock) {
      this.lineEnd();
      this.#isFirst = name !== 'br';
    } else if (element.isApart) this.#space = true;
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
      this.#give.given.pictures++;
      this.#drawn = false;
    }
    if (element.text !== 'page') return;
    if (element.isBlock) {
      this.lineEnd();
      this.#isFirst = false;
    } else if (element.isApart) this.#space = true;
    const grid = this.#grids.at(-1);
    if (name === 'table') this.#endTable();
    else if (name === 'caption') this.#inCaption = false;
    else if (name === 'tr') grid?.endRow();
    else if (name === 'td' || name === 'th') grid?.endCell();
    else if (name === 'thead' || name === 'tbody' || name === 'tfoot') grid?.endGroup();
  }

  text(text: string, element: Element): void {
    if (element.text === 'dropped') return;
    for (const piece of piecesOf(text)) this.#piece(piece, element);
  }

  #piece(text: string, { look, role, text: kind }: Element): void {
    // Of a text whose first line begins off the page the others do not.
    const isIndented = look.hidden && look.room < Number.POSITIVE_INFINITY;
    const isLong = isIndented && (!this.#isFirst || text.length > look.room);
    if (look.hidden && !isLong) {
      this.#give.given.hidden += text.replace(UNSEEN, '').length;
      // It leaves its room on the page.
      if (!look.none) this.#space = true;
      return;
    }
    if (kind === 'svg') {
      this.#drawn ||= /\S/.test(text);
      return;
    }
    const unsure = look.unsure || isLong;
    if (unsure) this.#give.given.unsure += text.replace(UNSEEN, '').length;
    if (look.breaks) {
      const [first = '', ...others] = text.split(/\r\n|[\r\n]/);
      this.#add(first, role, unsure);
      for (const other of others) {
        this.lineEnd();
        this.#add(other, role, unsure);
      }
      return;
    }
    // U+FEFF counts as white space here and has no width: it is no gap in a word.
    const words = text.replace(/[^\S\ufeff]+/g, ' ');
    if (words.startsWith(' ')) this.#space = true;
    if (words === ' ' || words === '') return;
    this.#add(words.trim(), role, unsure);
    this.#space = words.endsWith(' ');
  }

  lineEnd(): void {
    // Of the whole line: a sign written by its number comes as a text of its own.
    const { text: seen, hidden } = seenSigns(this.#text);
    this.#give.given.hidden += hidden;
    const text = seen.trim();
    const mark = this.#unsure && { maybeHidden: true as const };
    this.#unsure = false;
    this.#text = '';
    this.#space = false;
    if (!SEEN.test(text)) return;
    const line: Line = { text, role: this.#role, ...mark };
    // A table with a table in it is there for the layout, but only when something stands in the
    // inner one.
    while (this.#plain < this.#grids.length - 1) this.#giveUp();
    const inner = this.#grids.at(-1);
    if (this.#inCaption && inner && !mark) inner.caption ||= text;
    const grid = this.#grids[this.#plain];
    if (!grid?.inCell) this.#give.line(line);
    else if (!grid.line(line)) this.#giveUp();
  }

  #add(text: string, role: Line['role'], unsure: boolean): void {
    if (text === '') return;
    this.#unsure ||= unsure && SEEN.test(text);
    if (this.#text === '') this.#role = role;
    else if (this.#space) this.#text += ' ';
    this.#text += text;
    this.#space = false;
  }

  /** The outermost table that could still be one is given as lines, as is what follows in it. */
  #giveUp(): void {
    this.#give.grid(this.#grids[this.#plain] as Grid);
    this.#plain++;
  }

  #endTable(): void {
    const grid = this.#grids.pop();
    if (this.#plain > this.#grids.length) {
      this.#plain = this.#grids.length;
      return;
    }
    if (grid) this.#give.table(grid);
  }
}
