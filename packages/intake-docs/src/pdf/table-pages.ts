// The tables and lines of a PDF, page after page: a table goes on over pages, and what is known of it
// at the end of one travels to the next, in one call or in many (design 10.1, "Going on").
import type { Collector, TableHead } from '../collect.ts';
import { columnNames } from '../columns.ts';
import { MAX_REST } from '../process/protocol.ts';
import type { Cell } from '../table.ts';
import type { Place } from '../types.ts';
import { proseBeside } from './beside.ts';
import { rowsOf, runsRightToLeft, usualHeight } from './columns.ts';
import {
  type Block,
  boxOf,
  isLevel,
  isMarked,
  lineOf,
  type PageText,
  pageLines,
  textOfPage,
} from './lines.ts';
import type { PageRead, TextRun } from './runs.ts';
import {
  canGoOn,
  headerAt,
  isBig,
  isOnEdge,
  isRestOf,
  type Judged,
  judge as judgeAll,
  rowOf,
  TABLE_RULES,
  type TableLine,
  type TableRow,
  type TableShape,
  textsOf,
} from './tables.ts';

/** A table that reached the end of the last page. Without a number it has ended, or was not certain:
 * then rows like its own on the next page are no new table. */
export interface OpenTable extends TableShape {
  rtl: boolean;
  /** Its header is certain, so names that are half of it are the header of another table. */
  isSure: boolean;
  /** Its number and the page it began on. */
  number?: number;
  page?: number;
  /** Its last row, when the rest of a cell of it can stand on the next page: it is not given yet. */
  held?: WaitingRows;
  /** Rows under it at the foot of its page: running feet when they stand on the next page too, else
   * the beginning of another table. */
  under?: WaitingRows;
}

/** Rows at the end of a page that are not yet given. */
export interface WaitingRows {
  page: number;
  text: PageText;
  lines: Omit<TableLine, 'page'>[];
}

/** A line at the top or the foot of a page that stood outside of the table: a running head, if it
 * stands on the next page as well. */
export interface EdgeLine {
  /** Its numbers are `#`. */
  text: string;
  baseline: number;
  foot: boolean;
}

/** What waits for the next page. */
export interface Kept {
  open?: OpenTable;
  waiting?: WaitingRows;
  edge?: EdgeLine[];
}

/** As the judgement of tables.ts. What has text in it that is perhaps hidden is no table: a cell has no
 * place for that mark. */
function judge(...[lines, from, around]: Parameters<typeof judgeAll>): Judged {
  const judged = judgeAll(lines, from, around);
  if (judged.is !== 'table') return judged;
  const { to, shape } = judged;
  const isSeen = lines.slice(from, to).every(({ runs }) => !isMarked(runs));
  return isSeen ? judged : { is: 'uncertain', to, shape };
}

/** Bytes that the numbers of the collector and the page of a cut take at most beside `Kept`. */
const REST_MARGIN = 400;
const plainOf = ({ runs }: Pick<TableLine, 'runs'>): string =>
  runs.map(({ text }) => text.replace(/\p{N}+/gu, '#')).join(' ');
const isSame = (line: Pick<TableLine, 'runs' | 'baseline'>, one: Omit<EdgeLine, 'foot'>): boolean =>
  Math.abs(line.baseline - one.baseline) <= TABLE_RULES.edgeMove && plainOf(line) === one.text;
const isShort = (line: TableLine): boolean => plainOf(line).length <= TABLE_RULES.edgeLength;

/** Numbers with two decimals: a hundredth of a point is nothing, and the state stays small. */
function rounded<T>(value: T): T {
  if (typeof value === 'number') return (Math.round(value * 100) / 100) as T;
  if (Array.isArray(value)) return value.map(rounded) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, rounded(one)])) as T;
}

const sizeOf = (kept: Kept): number => new TextEncoder().encode(JSON.stringify(kept)).length;

/** The table as far as the next page has to know that it is none of its own. */
function endedOf({ columns, header, height, distance, wraps, rtl, isSure }: OpenTable): OpenTable {
  return { columns, header, height, distance, wraps, cells: 0, filled: 0, rtl, isSure };
}
/** A table that is not certain. */
const doubtOf = (shape: TableShape): OpenTable => endedOf({ ...shape, rtl: false, isSure: false });

/** Gives the rows that waited as lines; `uncertain`: although they may be of a table. */
function giveWaiting(collect: Collector, { page, text, lines }: WaitingRows, uncertain = false) {
  for (const { runs } of lines) {
    const { runs: _, ...line } = lineOf(runs, text);
    collect.line({ page, ...line });
  }
  if (uncertain) collect.notice({ code: 'table_uncertain', page, count: lines.length });
}

/** The next page cannot be read: what waited is given, and an open table has ended. */
export function endOf(collect: Collector, { open, waiting }: Kept): Kept {
  if (waiting) giveWaiting(collect, waiting);
  if (open?.held) giveWaiting(collect, open.held, true);
  if (open?.under) giveWaiting(collect, open.under);
  return open ? { open: endedOf(open) } : {};
}

/** What the next page gets, inside of the size a state may have. */
function fitting(collect: Collector, kept: Kept): Kept {
  const room = MAX_REST - REST_MARGIN;
  const all = rounded(kept);
  if (sizeOf(all) <= room) return all;
  const { open, waiting } = all;
  if (waiting) giveWaiting(collect, waiting, true);
  if (open?.held) giveWaiting(collect, open.held, true);
  if (open?.under) giveWaiting(collect, open.under, true);
  if (!open) return {};
  // Without its header every row like its own is one of it.
  const ended = endedOf(open);
  for (const one of [ended, { ...ended, header: [] }]) {
    if (sizeOf({ open: one }) <= room) return { open: one };
  }
  // Its columns alone are too many: with a part of them, what the next page begins with is uncertain.
  const columns = ended.columns.slice(0, TABLE_RULES.columns);
  return { open: { ...ended, header: [], columns, isSure: false } };
}

/** The names of the columns as they stand: the lines of each joined. */
function namesOf({ header }: TableShape): Cell[] {
  return (header[0] ?? []).map((_, c) => {
    const name = header.flatMap((line) => line[c] ?? []).join(' ');
    return name === '' ? null : name;
  });
}

/** Gives rows to `table`, which gets its number here when it has none. */
async function giveRows(
  collect: Collector,
  table: OpenTable,
  rows: readonly TableRow[],
  sizeOn: (page: number) => Pick<PageText, 'width' | 'height'>,
): Promise<OpenTable> {
  const inOrder = <T>(cells: T[]): T[] => (table.rtl ? cells.toReversed() : cells);
  const header = inOrder(namesOf(table));
  const page = table.page ?? 1;
  const { number } = table;
  const head: TableHead =
    number === undefined
      ? collect.table({ header, page })
      : { number, name: `table_${number}`, columns: columnNames(header).columns, page };
  for (const row of rows) {
    const cells = inOrder(row.cells);
    collect.row(
      head,
      cells.map((runs) => (runs.length > 0 ? runs.map(({ text }) => text).join(' ') : null)),
      cells.map((runs): Place | null =>
        runs.length > 0 ? { page: row.page, box: boxOf(runs, sizeOn(row.page)) } : null,
      ),
    );
    if (collect.full) await collect.send();
  }
  return { ...table, number: head.number };
}

/** The lines of a page without prose beside a table. */
function tableLines(level: readonly TextRun[], page: number): TableLine[] {
  const beside = proseBeside(level);
  const rows = rowsOf(level.filter((run) => !beside.has(run)));
  return withGaps(
    rows.map(({ baseline, runs }) => ({
      page,
      baseline,
      height: usualHeight(runs),
      runs,
      gap: null,
    })),
  );
}

function withGaps(lines: readonly TableLine[]): TableLine[] {
  return lines.map((line, i) => {
    const above = lines[i - 1];
    return { ...line, gap: above ? line.baseline - above.baseline : null };
  });
}

/** Whether `line` would be a row of a table with these columns. */
function isLike(line: TableLine, { columns }: TableShape): boolean {
  return textsOf(line, columns) !== null && isBig(line, columns.length);
}

/** Boxes of text that is turned on the page, but for large words behind it. */
const turnedOn = ({ runs }: PageRead, { usual }: PageText): TextRun['box'][] =>
  runs
    .filter((run) => !isLevel(run) && run.height <= TABLE_RULES.line * usual)
    .map(({ box }) => box);

/** Whether a header over nothing stands where the texts of the columns do: any two texts at the foot
 * of a page could stand over the columns of the next. */
const isOverColumns = ({ runs }: Pick<TableLine, 'runs'>, { columns, height }: TableShape) =>
  runs.every((run) => {
    const column = columns.find(({ from, to }) => run.box.x0 < to && run.box.x1 > from);
    return column !== undefined && isOnEdge(run, column.edges, height);
  });

/** Whether line `i` stands so near over a line of several texts that it can be a part of its names. */
function isOverNames(lines: readonly TableLine[], i: number): boolean {
  for (let n = i + 1; n < lines.length; n++) {
    const { gap, height, runs } = lines[n] as TableLine;
    if (gap === null || gap > TABLE_RULES.line * height) return false;
    if (runs.length >= TABLE_RULES.columns) return true;
  }
  return false;
}

/** One page: its lines are looked at from top to bottom. */
class Page {
  readonly #collect: Collector;
  readonly #number: number;
  readonly #read: PageRead;
  readonly #isLast: boolean;
  readonly #text: PageText;
  readonly #turned: TextRun['box'][];
  /** All lines, those that are running heads or feet, and the others. */
  readonly #lines: TableLine[];
  readonly #running: ReadonlySet<TableLine>;
  readonly #body: TableLine[];
  /** The feet of the page before. */
  readonly #feet: readonly EdgeLine[];
  /** What was taken out of the lines of the page. */
  readonly #taken = new Set<TextRun>();
  readonly #blocks: Block[] = [];
  /** The last table of the page, its first line and the line after it. */
  #last: { table: OpenTable; from: number; to: number } | null = null;
  #waiting: WaitingRows | undefined;

  constructor(
    collect: Collector,
    { number, read, isLast }: PageInput,
    text: PageText,
    lines: TableLine[],
    edge: readonly EdgeLine[],
  ) {
    this.#collect = collect;
    this.#number = number;
    this.#read = read;
    this.#isLast = isLast;
    this.#text = text;
    this.#turned = turnedOn(read, text);
    this.#lines = lines;
    this.#running = new Set(lines.filter((line) => edge.some((one) => isSame(line, one))));
    this.#body = withGaps(lines.filter((line) => !this.#running.has(line)));
    this.#feet = edge.filter(({ foot }) => foot);
  }

  /** Whether the feet that stood under `baseline` on the page before stand on this one too: else they
   * were none, and what stood over them did not reach the end of its page. */
  #isNext(baseline = Number.NEGATIVE_INFINITY): boolean {
    return this.#feet.every(
      (one) => one.baseline <= baseline || this.#lines.some((line) => isSame(line, one)),
    );
  }

  /** Whether rows that waited stand at the same place here: running heads or feet. */
  #isAgain({ lines }: WaitingRows): boolean {
    return lines.every((one) => {
      const own = { text: plainOf(one), baseline: one.baseline };
      return this.#lines.some((line) => isSame(line, own));
    });
  }

  async give(kept: Kept): Promise<Kept> {
    let { open, waiting } = kept;
    if (open) {
      const { under, ...table } = open;
      waiting = under;
      open = await this.#goOnWith(table);
    }
    if (waiting) {
      if (this.#isAgain(waiting)) giveWaiting(this.#collect, waiting);
      else {
        await this.#goOnFrom(waiting);
        if (this.#last) open = undefined;
      }
    }
    await this.#own(open);
    for (const { runs: _, ...line } of pageLines(this.#read, this.#blocks, this.#taken)) {
      this.#collect.line({ page: this.#number, ...line });
      if (this.#collect.full) await this.#collect.send();
    }
    return this.#rest();
  }

  /** Lines `from` to before `to` are a table, or its rows are lines as they stand. */
  #take(from: number, to: number, isTable: boolean): void {
    const own = this.#body.slice(from, to);
    const [first, last] = [own[0], own.at(-1)];
    if (!first || !last) return;
    this.#takeRuns(from, to);
    const rows = isTable ? [] : own.map(({ runs }) => runs);
    this.#blocks.push({ from: first.baseline, to: last.baseline, rows });
  }

  #takeRuns(from: number, to: number): void {
    for (const { runs } of this.#body.slice(from, to)) for (const run of runs) this.#taken.add(run);
  }

  /** Lines `from` to before `to` as rows that wait for the next page. */
  #wait(from: number, to: number): WaitingRows {
    const lines = this.#body.slice(from, to).map(({ page: _, ...line }) => line);
    return { page: this.#number, text: this.#text, lines };
  }

  /** Another table comes on this page after the last one. A row of that one which was held is given as
   * a line: it is not known whether the rest of it stands on the next page. */
  #letGo(): void {
    const held = this.#last?.table.held;
    if (!held) return;
    const rows = held.lines.map(({ runs }) => runs);
    const [first, last] = [held.lines[0], held.lines.at(-1)];
    this.#blocks.push({ from: first?.baseline ?? 0, to: last?.baseline ?? 0, rows });
    this.#collect.notice({ code: 'table_uncertain', page: held.page, count: rows.length });
  }

  /** A table that is certain. `rows`: those under the header; `over`: rows of it that waited. */
  async #found(
    table: OpenTable,
    rows: TableRow[],
    from: number,
    to: number,
    over?: WaitingRows,
  ): Promise<void> {
    this.#letGo();
    this.#take(from, to, true);
    const last = rows.at(-1);
    const isHeld = !this.#isLast && last?.page === this.#number && this.#reachesEnd(to);
    const held = isHeld && canGoOn(last, table) ? this.#wait(to - last.lines, to) : undefined;
    const given = await giveRows(this.#collect, table, held ? rows.slice(0, -1) : rows, (page) =>
      page === over?.page ? over.text : this.#read,
    );
    this.#last = { table: { ...given, ...(held && { held }) }, from, to };
  }

  /** Rows that are lines, as it is not certain what they are. */
  #doubted(shape: TableShape, from: number, to: number, over?: WaitingRows): void {
    this.#letGo();
    this.#take(from, to, false);
    const page = over?.page ?? this.#number;
    const count = to - from + (over?.lines.length ?? 0);
    this.#collect.notice({ code: 'table_uncertain', page, count });
    this.#last = { table: doubtOf(shape), from, to };
  }

  /** A table whose first rows stand on the page before. */
  async #goOnFrom(waiting: WaitingRows): Promise<void> {
    const over = waiting.lines.map((line) => ({ ...line, page: waiting.page }));
    const judged = judge([...over, ...this.#body], 0, { turned: this.#turned });
    const to = judged.to - over.length;
    if (to <= 0 || judged.is === 'none' || !this.#isNext(over.at(-1)?.baseline)) {
      giveWaiting(this.#collect, waiting);
    } else if (judged.is === 'table' && isOverColumns(over[0] as TableLine, judged.shape)) {
      const [head, ...rows] = judged.rows;
      const rtl = runsRightToLeft(head?.cells.flat() ?? []);
      const table = { ...judged.shape, rtl, isSure: true, page: waiting.page };
      await this.#found(table, rows, 0, to, waiting);
    } else {
      giveWaiting(this.#collect, waiting);
      if (judged.is === 'short') this.#last = { table: doubtOf(judged.shape), from: 0, to };
      else this.#doubted(judged.shape, 0, to, waiting);
    }
  }

  /** The table of the page before: gives the rows it has here. Answers what is still to be known of
   * it when it has none. */
  async #goOnWith({ held, ...table }: OpenTable): Promise<OpenTable | undefined> {
    const again = headerAt(this.#body, 0, table);
    const start = again === 'all' ? table.header.length : 0;
    const first = this.#body[start];
    let open = table;
    if (held) {
      const isCut =
        first !== undefined && first.runs.length < table.columns.length && isRestOf(first, table);
      if (isCut) giveWaiting(this.#collect, held, true);
      else {
        const lines = held.lines.map((line) => ({ ...line, page: held.page }));
        open = await giveRows(this.#collect, table, [rowOf(lines, table)], () => held.text);
      }
    }
    if (open.number === undefined || !this.#isNext() || again === 'some') return open;
    if (!first) {
      // Only the header stands on this page, or nothing of the table at all.
      this.#take(0, start, true);
      this.#last = { table: start > 0 ? open : endedOf(open), from: 0, to: start };
      return;
    }
    const body = this.#body.with(start, { ...first, gap: null });
    const judged = judge(body, start, { open });
    if (judged.is !== 'table' && judged.is !== 'uncertain') return open;
    // Words where the table has only numbers: more likely the header of another one.
    const isOther =
      again === null &&
      first.runs.every(({ text }) => !/\p{N}/u.test(text)) &&
      textsOf(first, open.columns)?.some((text, c) => text !== null && open.columns[c]?.digits);
    if (judged.is === 'table' && !isOther) {
      await this.#found({ ...open, ...judged.shape }, judged.rows, 0, judged.to);
    } else {
      this.#doubted(judged.shape, 0, judged.to);
      // Its header stays certain, so under it another table can begin.
      if (this.#last) this.#last.table = endedOf(open);
    }
    return;
  }

  /** The tables that begin on this page. `before`: one of the page before that does not go on. */
  async #own(before: OpenTable | undefined): Promise<void> {
    const body = this.#body;
    let open = before;
    for (let i = this.#last?.to ?? 0; i < body.length; ) {
      const line = body[i] as TableLine;
      if (line.runs.length < TABLE_RULES.columns) {
        i++;
        continue;
      }
      const above = this.#last;
      const known = above?.table ?? open;
      const again = known ? headerAt(body, i, known) : null;
      const isHeader = again === 'all' || (again === 'some' && known?.isSure === true);
      const judged = judge(body, i, { isHeader, turned: this.#turned });
      const { to } = judged;
      // Rows like those of the table before, or at the head of the page under one that was not
      // certain: what looks like their header can be a row. Under the header of a table that was not
      // certain the rows are as doubtful as they were.
      const isRest =
        open !== undefined &&
        (open.isSure ? !isHeader && isLike(line, open) : i === 0 || isHeader || isLike(line, open));
      if (judged.is === 'none') i = to;
      else if (judged.is === 'short') {
        // Right under a table that was not certain they can be rows of it.
        const isUnder =
          above !== null &&
          above.table.number === undefined &&
          body
            .slice(above.to, i + 1)
            .every(({ gap }) => (gap ?? 0) <= TABLE_RULES.apart * above.table.distance);
        if (this.#reachesEnd(to) && isUnder) return;
        if (this.#reachesEnd(to) && !this.#isLast) {
          const waiting = this.#wait(i, to);
          if (above?.table.number !== undefined && this.#reachesEnd(above.to)) {
            // Running feet, or the beginning of another table: the next page shows it.
            above.table = { ...above.table, under: waiting };
            this.#takeRuns(i, to);
            return;
          }
          this.#last = {
            table: isRest && open ? endedOf(open) : doubtOf(judged.shape),
            from: i,
            to,
          };
          if (isRest) return;
          this.#waiting = waiting;
          this.#takeRuns(i, to);
          return;
        }
        i++;
      } else {
        if (judged.is === 'table' && !isRest) {
          const [head, ...rows] = judged.rows;
          const rtl = runsRightToLeft(head?.cells.flat() ?? []);
          const table = { ...judged.shape, rtl, isSure: true, page: this.#number };
          await this.#found(table, rows, i, to);
        } else {
          this.#doubted(judged.shape, i, to);
          if (isRest && open && this.#last) this.#last.table = endedOf(open);
        }
        open = undefined;
        i = to;
      }
    }
  }

  /** Nothing but what can be running feet stands under the line before `to`. */
  #reachesEnd(to: number): boolean {
    const foot = this.#body[to - 1]?.baseline ?? 0;
    const after = this.#lines.filter(({ baseline }) => baseline > foot);
    return after.length <= TABLE_RULES.edgeLines && after.every(isShort);
  }

  /** What the next page has to know. */
  #rest(): Kept {
    const last = this.#last;
    if (this.#isLast || !last) return {};
    const { table, from, to } = last;
    if (!this.#reachesEnd(to)) {
      // What was not certain can go on further down, where nothing was found; and a table can go on
      // in lines right under it that were none of its rows.
      const gap = this.#body[to]?.gap ?? Number.POSITIVE_INFINITY;
      const goesOn = table.number === undefined || gap <= TABLE_RULES.apart * table.distance;
      return goesOn ? fitting(this.#collect, { open: endedOf(table) }) : {};
    }
    const top = this.#blocks[0]?.from ?? this.#body[from]?.baseline ?? 0;
    const end = this.#body[to - 1]?.baseline ?? 0;
    const edge = this.#lines.flatMap((line, i): EdgeLine[] => {
      const { baseline } = line;
      const foot = baseline > end;
      // Nearer to the table it can be a part of its header.
      const isApart =
        this.#running.has(line) || top - baseline > TABLE_RULES.apart * table.distance;
      const isHead =
        i < TABLE_RULES.edgeLines && baseline < top && isApart && !isOverNames(this.#lines, i);
      return (foot || isHead) && isShort(line) ? [{ text: plainOf(line), baseline, foot }] : [];
    });
    return fitting(this.#collect, {
      ...(this.#waiting ? { waiting: this.#waiting } : { open: table }),
      ...(edge.length > 0 && { edge }),
    });
  }
}

/** A page of a document: its number, and whether there is one after it. */
export interface PageInput {
  number: number;
  read: PageRead;
  isLast: boolean;
}

/** Reads one page: gives its lines and tables to `collect`, and answers what waits for the next. */
export async function givePage(collect: Collector, page: PageInput, kept: Kept): Promise<Kept> {
  // A picture page is read from its picture: a few words over it are a part of that.
  const read = page.read.kind === 'picture' ? { ...page.read, runs: [] } : page.read;
  const lines = tableLines(read.runs.filter(isLevel), page.number);
  const own = new Page(collect, { ...page, read }, textOfPage(read), lines, kept.edge ?? []);
  const next = await own.give(kept);
  // On a page without a line nothing can be told of the table before it.
  return lines.length === 0 && kept.open && !page.isLast ? { open: endedOf(kept.open) } : next;
}
