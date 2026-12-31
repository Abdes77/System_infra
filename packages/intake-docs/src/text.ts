// The reader of plain text (docs/design/part-40-documents.md 10.1, "Text"): every line that is not
// blank, and tables of separated lines. The rule is never a wrong cell: when it is not sure that
// lines are a table, or which one is the header, they stay lines.
import { Collector } from './collect.ts';
import { decodeText } from './kind.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import { MAX_CELLS, MAX_COLUMNS, MAX_ITEMS } from './process/protocol.ts';
import type { ReadContext } from './reader.ts';
import { seenSigns } from './signs.ts';
import type { Cell } from './table.ts';
import type { Place } from './types.ts';

/** Fewer lines are no table; the header is one of them. */
const MIN_LINES = 3;

/** Everything is page 1. */
const page = 1;

/** Neighbouring lines of a block, `from` to before `to`, each with `count` parts. The parts are
 * not kept: a block can have a million lines. */
interface Run {
  separator: string;
  from: number;
  to: number;
  count: number;
}
/** A run that is a table. Its cells are the parts `first` to before `last`. */
interface Table extends Run {
  first: number;
  last: number;
}

export async function readText({ bytes, limits, resume, emit }: ReadContext): Promise<Outcome> {
  const { text, guessed } = decodeText(bytes);
  const collect = new Collector({ emit, limits, resume });
  if (guessed) collect.notice({ code: 'encoding_guessed', page, detail: guessed });
  if (!(await giveText(text, collect, limits))) return { code: 'empty' };
  await collect.send();
  await emit.page({ page, kind: 'text', width: 0, height: 0 }, null);
}

/**
 * Gives the lines, tables and notices of `text`, a document or a piece of one, to `collect`; the
 * last of them wait there for a `send`. False when every line is blank. Lines and places are those
 * of the text without the signs that show nothing.
 */
export async function giveText(
  given: string,
  collect: Collector,
  { maxChars }: Pick<DocLimits, 'maxChars'>,
): Promise<boolean> {
  // A block is lines with no blank one between them. One that is longer than all that a document may
  // give is not gathered to its end: the document is cut there. Separators are no characters of the
  // document, and a row in a frame has more of them than cells, at most three for two.
  const { text, hidden } = seenSigns(given);
  if (hidden > 0) collect.notice({ code: 'hidden_text', page, count: hidden });
  let block: string[] = [];
  let chars = 0;
  let any = false;
  for (const line of linesOf(text)) {
    if (line.trim() === '') {
      if (block.length === 0) continue;
      await readBlock(block, collect);
      block = [];
      chars = 0;
      continue;
    }
    any = true;
    if (collect.cut) {
      collect.leaveOut(page, 1);
      continue;
    }
    block.push(line);
    chars += line.length;
    if (block.length > MAX_ITEMS + MAX_CELLS || chars > maxChars + 2 * MAX_CELLS) {
      await readBlock(block, collect);
      collect.leaveOut(page, 0);
      block = [];
      chars = 0;
    }
  }
  if (any) await readBlock(block, collect);
  return any;
}

/** The lines of `text`, which end in CR LF, LF or CR. */
function* linesOf(text: string): Generator<string, void> {
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code !== 10 && code !== 13) continue;
    yield text.slice(start, i);
    if (code === 13 && text.charCodeAt(i + 1) === 10) i++;
    start = i + 1;
  }
  yield text.slice(start);
}

async function readBlock(block: string[], collect: Collector): Promise<void> {
  const { table, uncertain } = findTable(block);
  if (uncertain > 0) collect.notice({ code: 'table_uncertain', page, count: uncertain });
  let into: ReturnType<Collector['table']> | null = null;
  for (const [i, text] of block.entries()) {
    if (!table || i < table.from || i >= table.to || isRule(text)) collect.line({ text, page });
    else {
      const line = collect.takeLine();
      const cells: Cell[] = [];
      const places: (Place | null)[] = [];
      let from = 0;
      for (const [n, part] of text.split(table.separator).entries()) {
        const to = from + part.length;
        if (n >= table.first && n < table.last) {
          cells.push(part || null);
          places.push(part ? { page, line, from, to } : null);
        }
        from = to + 1;
      }
      if (into) collect.row(into, cells, places);
      else into = collect.table({ header: cells, page });
    }
    if (collect.full) await collect.send();
  }
}

// ---------- tables ----------

/** The table of a block, if it has one, and how many of its lines look like one but are not taken. */
function findTable(block: string[]): { table: Table | null; uncertain: number } {
  if (block.length < MIN_LINES) return { table: null, uncertain: 0 };
  for (const separator of ['\t', ';', '|']) {
    // Only the first run surely begins with its header: over a later one stands a line of another
    // number of parts, or a table that a line without a separator has interrupted.
    const [first, ...later] = runsOf(block, separator);
    if (!first) continue;
    const table = isTable(first, block) ? withoutFrame(first, block) : null;
    const uncertain = (table ? later : [first, ...later])
      .filter((run) => run.to - run.from >= MIN_LINES && hasColumns(run, block))
      .reduce((sum, run) => sum + run.to - run.from, 0);
    if (table || uncertain > 0) return { table, uncertain };
  }
  return { table: commaTable(block), uncertain: 0 };
}

function countParts(line: string, separator: string): number {
  let count = 1;
  for (let at = line.indexOf(separator); at >= 0; at = line.indexOf(separator, at + 1)) count++;
  return count;
}

/** The runs of neighbouring lines with the same number of parts, at least 2. */
function runsOf(block: string[], separator: string): Run[] {
  const runs: Run[] = [];
  for (const [i, line] of block.entries()) {
    const count = countParts(line, separator);
    const last = runs.at(-1);
    if (count > 1 && last?.to === i && last.count === count) last.to++;
    else if (count > 1) runs.push({ separator, from: i, to: i + 1, count });
  }
  return runs;
}

function isTable(run: Run, block: string[]): boolean {
  if (run.to - run.from < MIN_LINES || run.count > MAX_COLUMNS) return false;
  let rows = 0;
  for (let i = run.from; i < run.to; i++) {
    const line = block[i] as string;
    if (hasOpenQuote(line, run.separator)) return false;
    if (!isRule(line)) rows++;
    else if (i === run.from) return false;
  }
  return rows > 1 && hasColumns(run, block);
}

/** Two of its columns have something in them: "a;", "b;", "c;" is a list. */
function hasColumns({ separator, from, to }: Run, block: string[]): boolean {
  let known: number | null = null;
  for (let i = from; i < to; i++) {
    const line = block[i] as string;
    if (isRule(line)) continue;
    for (const [column, part] of line.split(separator).entries()) {
      if (column === known || part.trim() === '') continue;
      if (known !== null) return true;
      known = column;
    }
  }
  return false;
}

/** A field in quotes that holds a separator or a line end: read as a CSV file the parts would be
 * others. */
function hasOpenQuote(line: string, separator: string): boolean {
  return (
    line.includes('"') &&
    line
      .split(separator)
      .some((part) => part.trimStart().startsWith('"') && countParts(part, '"') % 2 === 0)
  );
}

/** The line under a header in Markdown, `|---|:-:|`: it is a line, not a row. */
const isRule = (line: string): boolean =>
  line.includes('|') && line.includes('-') && /^[\s|:=+-]+$/.test(line);

/** A `|` at the same end of every line is the frame of the table, not a separator. */
function withoutFrame(run: Run, block: string[]): Table {
  const table = { ...run, first: 0, last: run.count };
  if (run.separator !== '|') return table;
  const lines = block.slice(run.from, run.to);
  if (lines.every((line) => line.trimStart().startsWith('|'))) table.first++;
  if (lines.every((line) => line.trimEnd().endsWith('|'))) table.last--;
  return table;
}

/** A comma in a line under the header that can be the one of a price: "Bulle 2,50", "Soffa 1234,50",
 * "Kaka kr3,-", and "2,50 Bulle" at the start. "2,50" alone can be two cells. */
const PRICE_COMMA =
  /(?:[\s£€$¥]|\bkr)\d+,(?:\d{1,3}(?!\d)|[-–—])|^\d+,(?:\d\d|[-–—])\s*[\p{L}£€$¥]/iu;

/** A comma also stands in sentences and in numbers, so all lines of the block have to agree, with
 * no space or line end after any comma and none that can belong to a price such as 2,50 or 2,-. */
function commaTable(block: string[]): Table | null {
  const count = countParts(block[0] as string, ',');
  if (count < 2) return null;
  for (const [i, line] of block.entries()) {
    if (countParts(line, ',') !== count || /,(?:\s|$)/.test(line)) return null;
    if ((i === 0 ? /\d,[\d–—-]/ : PRICE_COMMA).test(line)) return null;
  }
  const run = { separator: ',', from: 0, to: block.length, count };
  return isTable(run, block) ? withoutFrame(run, block) : null;
}
