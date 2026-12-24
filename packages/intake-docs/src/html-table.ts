// The cells of one table of HTML or Word as they come, the places their spans give them, and the
// judgement whether they are a table for a person (docs/design/part-40-documents.md 10.1, "Word and
// HTML tables").
import { MAX_COLUMNS } from './process/protocol.ts';
import type { DocLine } from './types.ts';

/** A cell with more characters is there for the layout of the page. */
const MAX_CELL_CHARS = 500;
/** The limits of a browser. */
const MAX_COLSPAN = 1_000;
const MAX_ROWSPAN = 65_534;

export type Line = Pick<DocLine, 'role' | 'text' | 'maybeHidden'>;

interface GridCell {
  /** Columns from `from` to before `to`. */
  from: number;
  to: number;
  /** The last row it reaches. */
  last: number;
  isHeader: boolean;
  lines: Line[];
}
interface GridRow {
  index: number;
  group: Group;
  cells: GridCell[];
}
interface Group {
  kind: string;
  /** Cells that reach into later rows; they end with their group. */
  tall: GridCell[];
}

export interface FoundRows {
  /** A line over all columns that stood above the names of the columns. */
  title: Line[];
  header: (string | null)[];
  /** How many rows stand under the header, and each of them, made when it is asked for: a table of
   * empty places is far larger than its page. */
  count: number;
  row(index: number): (string | null)[];
  /** How many cells with text reach over other columns or rows. */
  merged: number;
}

type Span = string | number | undefined;

const spanOf = (given: Span, most: number): number => {
  const number = Number.parseInt(`${given}`, 10);
  return number >= 0 ? Math.min(number, most) : 1;
};

const textOf = (cell: GridCell, between: string): string =>
  cell.lines.map(({ text }) => text).join(between);

export class Grid {
  /** The first line of its `<caption>`. */
  caption = '';
  readonly #rows: GridRow[] = [];
  /** Columns in which a cell begins. */
  readonly #columns = new Set<number>();
  /** The last cell of each column that was given with its cell. */
  readonly #lowest = new Map<number, GridCell>();
  #group: Group = { kind: '', tall: [] };
  #row: GridRow | null = null;
  #cell: GridCell | null = null;
  #chars = 0;
  /** The next column of the open row, and the cells of earlier rows that reach into it. */
  #next = 0;
  #reaching: GridCell[] = [];
  #passed = 0;

  beginGroup(kind: string): void {
    this.endGroup();
    this.#group = { kind, tall: [] };
  }

  endGroup(): void {
    this.endRow();
    const last = this.#rows.length - 1;
    for (const cell of this.#group.tall) cell.last = Math.min(cell.last, last);
    this.#group = { kind: '', tall: [] };
    this.#reaching = [];
  }

  beginRow(): void {
    this.endRow();
    const index = this.#rows.length;
    const above = this.#rows[index - 1];
    const tall = above?.group === this.#group ? above.cells.filter((c) => c.last >= index) : [];
    if (tall.length + this.#reaching.length > 0) {
      this.#reaching = [...this.#reaching.filter(({ last }) => last >= index), ...tall].sort(
        (a, b) => a.from - b.from,
      );
    }
    this.#next = 0;
    this.#passed = 0;
    this.#row = { index, group: this.#group, cells: [] };
    this.#rows.push(this.#row);
  }

  endRow(): void {
    this.endCell();
    this.#row = null;
  }

  /** `column`: where the cell stands, from 0, when that is known; else its place comes from the
   * spans of the cells before and above it. */
  beginCell(isHeader: boolean, colspan?: Span, rowspan?: Span, column?: number): void {
    this.endCell();
    if (!this.#row) this.beginRow();
    const { cells, index } = this.#row as unknown as GridRow;
    for (
      let cell = this.#reaching[this.#passed];
      cell && cell.from <= this.#next;
      cell = this.#reaching[++this.#passed]
    ) {
      this.#next = Math.max(this.#next, cell.to);
    }
    const from = column ?? this.#next;
    const down = spanOf(rowspan, MAX_ROWSPAN);
    // None means all rows that are left.
    const last = down === 0 ? Number.POSITIVE_INFINITY : index + down - 1;
    this.#next = from + Math.max(1, spanOf(colspan, MAX_COLSPAN));
    this.#cell = { from, to: this.#next, last, isHeader, lines: [] };
    this.#chars = 0;
    if (column !== undefined) this.#lowest.set(column, this.#cell);
    // Wider than any table that is given: then nobody asks for its places.
    if (this.#columns.size > MAX_COLUMNS) this.#cell.last = index;
    else this.#columns.add(from);
    if (this.#cell.last > index) this.#group.tall.push(this.#cell);
    cells.push(this.#cell);
  }

  /** The last cell that was begun in `column`, which was given then, reaches into the open row. */
  reachOn(column: number): void {
    const cell = this.#lowest.get(column);
    if (cell) cell.last = this.#rows.length - 1;
  }

  endCell(): void {
    this.#cell = null;
  }

  /** A cell is open: lines go into it. */
  get inCell(): boolean {
    return this.#cell !== null;
  }

  /** False when the cell is too long for a cell of a table. */
  line(line: Line): boolean {
    const { lines } = this.#cell as GridCell;
    lines.push(line);
    this.#chars += line.text.length + (lines.length > 1 ? 1 : 0);
    return this.#chars <= MAX_CELL_CHARS;
  }

  /** All its lines in their order. */
  *lines(): Generator<Line, void> {
    for (const row of this.#rows) for (const cell of row.cells) yield* cell.lines;
  }

  /** The table, or why it is none: `lines` when it is there for the layout, `uncertain` when it
   * looks like a table whose columns nobody can name, that is too wide, or of which nobody can tell
   * whether all of it is seen. `between` stands between
   * the lines of a cell. */
  judge(between = '\n'): FoundRows | 'lines' | 'uncertain' {
    this.endGroup();
    const rows = this.#inOrder().filter(({ cells }) => cells.some(hasText));
    const title = this.#titleOf(rows);
    if (title) rows.shift();
    const places = new Set<number>();
    for (const { cells } of rows)
      for (const cell of cells) if (hasText(cell)) places.add(cell.from);
    if (rows.length < 2 || places.size < 2) return 'lines';
    if (this.#columns.size > MAX_COLUMNS || namesRows(rows)) return 'uncertain';
    for (const { maybeHidden } of this.lines()) if (maybeHidden) return 'uncertain';

    // A column in which no cell with text begins is none: a `colspan` of a million makes one.
    const columns = [...places].sort((a, b) => a - b);
    const columnOf = new Map(columns.map((from, i) => [from, i]));
    let merged = 0;
    for (const [i, { cells, group }] of rows.entries()) {
      const below = rows[i + 1];
      for (const cell of cells) {
        if (!hasText(cell)) continue;
        const next = columns[(columnOf.get(cell.from) as number) + 1];
        const isWide = next !== undefined && next < cell.to;
        if (isWide || (below?.group === group && below.index <= cell.last)) merged++;
      }
    }
    const filled = (row: GridRow, joint: string): (string | null)[] => {
      const out: (string | null)[] = Array(columns.length).fill(null);
      for (const cell of row.cells) {
        if (hasText(cell)) out[columnOf.get(cell.from) as number] = textOf(cell, joint);
      }
      return out;
    };
    return {
      title: title?.lines ?? [],
      header: filled(rows[0] as GridRow, ' '),
      count: rows.length - 1,
      row: (index) => filled(rows[index + 1] as GridRow, between),
      merged,
    };
  }

  /** The first `<thead>` is shown on top and the first `<tfoot>` at the end, wherever they stand. */
  #inOrder(): GridRow[] {
    const firstOf = (kind: string) => this.#rows.find(({ group }) => group.kind === kind)?.group;
    const head = firstOf('thead');
    const foot = firstOf('tfoot');
    if (!head && !foot) return this.#rows;
    return [
      ...this.#rows.filter(({ group }) => group === head),
      ...this.#rows.filter(({ group }) => group !== head && group !== foot),
      ...this.#rows.filter(({ group }) => group === foot),
    ];
  }

  /** The only cell of the first row, when it reaches over the whole table and the row under it is
   * marked as the header. */
  #titleOf([first, second]: GridRow[]): GridCell | undefined {
    const [cell, ...others] = first?.cells ?? [];
    if (!cell || others.length > 0 || cell.last > (first as GridRow).index) return undefined;
    if (cell.to - cell.from < 2 || cell.to <= Math.max(...this.#columns)) return undefined;
    const isHeader =
      second?.group.kind === 'thead' || second?.cells.every((one) => one.isHeader) === true;
    return isHeader ? cell : undefined;
  }
}

const hasText = (cell: GridCell): boolean => cell.lines.length > 0;

/** Every row begins with its own name (`<th>`) and the first one goes on with a value: then the
 * first row does not name the columns. */
function namesRows(rows: GridRow[]): boolean {
  const isNamed = ({ cells }: GridRow) => cells.find(hasText)?.isHeader === true;
  const isValue = (cell: GridCell) => hasText(cell) && !cell.isHeader;
  return rows.every(isNamed) && (rows[0] as GridRow).cells.some(isValue);
}
