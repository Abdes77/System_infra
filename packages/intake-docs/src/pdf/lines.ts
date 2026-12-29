// The lines of a PDF's page (design 10.1, "PDF lines"): which runs each has, its text, its place and
// its role. They have no numbers yet: a table is taken out of a page's runs before this is called.
import type { Box, DocLine } from '../types.ts';
import {
  LINE_RULES,
  LIST_MARK,
  readingOrder,
  runsRightToLeft,
  TURNED_MARK,
  usualHeight,
} from './columns.ts';
import type { PageRead, TextRun } from './runs.ts';

export { LINE_RULES };

export interface PageLine {
  /** In the order they are read. */
  runs: TextRun[];
  /** The texts of the runs, with one space between them. */
  text: string;
  /** Around the runs, in fractions of the upright page. */
  box: Box;
  role: DocLine['role'];
  /** It cannot be told of a part of it whether a person sees it. */
  maybeHidden?: true;
}

const LETTER = /\p{L}/u;

/** Runs that stand from left to right, in the order of a line of the direction given. Neighbours of
 * the other direction that are one text keep the order of their own, with numbers between them. */
function inOrder(runs: readonly TextRun[], rtl: boolean): TextRun[] {
  const own = rtl ? 'rtl' : 'ltr';
  const isOther = ({ dir, text }: TextRun) => dir !== own && LETTER.test(text);
  const parts: TextRun[][] = [];
  for (let from = 0; from < runs.length; ) {
    const first = runs[from] as TextRun;
    let to = from + 1;
    if (isOther(first)) {
      for (let next = to; next < runs.length; next++) {
        const [before, run] = [runs[next - 1] as TextRun, runs[next] as TextRun];
        const near = LINE_RULES.sameText * Math.min(before.height, run.height);
        if (run.box.x0 - before.box.x1 >= near) break;
        if (isOther(run)) to = next + 1;
        else if (LETTER.test(run.text)) break;
      }
    }
    parts.push(runs.slice(from, to));
    from = to;
  }
  return rtl ? parts.reverse().flat() : parts.flatMap((part) => part.reverse());
}

/** The number of a list before a text from right to left stands on the page as `.1` or `(1`. */
function withItsMark(runs: TextRun[]): TextRun[] {
  const [first, ...rest] = runs;
  const [, sign, digits] = TURNED_MARK.exec(first?.text ?? '') ?? [];
  if (!first || rest.length === 0 || !sign) return runs;
  return [{ ...first, text: `${digits}${sign === '.' ? '.' : ')'}` }, ...rest];
}

/** One of them is perhaps hidden. */
export const isMarked = (runs: readonly TextRun[]): boolean =>
  runs.some(({ maybeHidden }) => maybeHidden);

/** Around the runs, in fractions of the upright page. */
export function boxOf(runs: readonly TextRun[], page: Pick<PageRead, 'width' | 'height'>): Box {
  const around = { ...(runs[0] as TextRun).box };
  for (const { box } of runs) {
    around.x0 = Math.min(around.x0, box.x0);
    around.y0 = Math.min(around.y0, box.y0);
    around.x1 = Math.max(around.x1, box.x1);
    around.y1 = Math.max(around.y1, box.y1);
  }
  const part = (at: number, of: number) => (of > 0 ? Math.min(1, Math.max(0, at / of)) : 0);
  return {
    x0: part(around.x0, page.width),
    y0: part(around.y0, page.height),
    x1: part(around.x1, page.width),
    y1: part(around.y1, page.height),
  };
}

/** What the role and the order of a line hang on, from all runs of its page. */
export interface PageText {
  width: number;
  height: number;
  /** The height most of its text has. */
  usual: number;
  rtl: boolean;
}

export const textOfPage = ({
  width,
  height,
  runs,
}: Pick<PageRead, 'width' | 'height' | 'runs'>) => ({
  width,
  height,
  usual: usualHeight(runs),
  rtl: runsRightToLeft(runs),
});

/** Text that is turned on the page is not level. */
export const isLevel = ({ box, height }: TextRun): boolean =>
  box.y1 - box.y0 <= LINE_RULES.level * height;

/** A line of runs that stand from left to right. */
export function lineOf(row: readonly TextRun[], page: PageText): PageLine {
  // On a page from right to left so are its lines without such letters: rows of numbers, names.
  const right = page.rtl || runsRightToLeft(row);
  const ordered = inOrder(row, right);
  const own = right ? withItsMark(ordered) : ordered;
  const text = own.map((run) => run.text).join(' ');
  // Sizes are sums of what the page says, so an exact one can come a little short.
  const isHeading = usualHeight(row) >= LINE_RULES.heading * page.usual - 0.01;
  const role = isHeading ? 'heading' : LIST_MARK.test(text) ? 'item' : 'text';
  const mark = isMarked(row) && { maybeHidden: true as const };
  return { runs: own, text, box: boxOf(row, page), role, ...mark };
}

/** A part of the page that was looked at as a table. */
export interface Block {
  /** Its first and last baseline. */
  from: number;
  to: number;
  /** Its rows, when they are to be lines as they stand; none for a table. */
  rows: readonly (readonly TextRun[])[];
}

/** The lines of a page. `blocks`, from top to bottom, are taken out of it: their runs are none of
 * the lines, or lines of their own. */
export function pageLines(
  page: Pick<PageRead, 'width' | 'height' | 'runs'>,
  blocks: readonly Block[] = [],
  taken: ReadonlySet<TextRun> = new Set(),
): PageLine[] {
  const text = textOfPage(page);
  const runs = page.runs.filter((run) => !taken.has(run));
  // Text that is turned on the page stands beside the rest: each run is a line, after the others.
  const turned = runs.filter((run) => !isLevel(run)).map((run) => [run]);
  let level = runs.filter(isLevel);
  const rows: (readonly TextRun[])[] = [];
  /** Rows with other text beside them stand after that text. */
  let waiting: (readonly TextRun[])[] = [];
  for (const block of blocks) {
    const isBeside = level.some(({ baseline }) => baseline >= block.from && baseline <= block.to);
    if (!isBeside) {
      const isAbove = ({ baseline }: TextRun) => baseline < block.from;
      rows.push(...readingOrder(level.filter(isAbove), text.rtl), ...waiting);
      level = level.filter((run) => !isAbove(run));
      waiting = [];
      rows.push(...block.rows);
    } else waiting.push(...block.rows);
  }
  return [...rows, ...readingOrder(level, text.rtl), ...waiting, ...turned].map((row) =>
    lineOf(row, text),
  );
}
