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

function boxOf(runs: readonly TextRun[], page: Pick<PageRead, 'width' | 'height'>): Box {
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

/** The lines of a page's runs, or of those that are left of them. */
export function pageLines(page: Pick<PageRead, 'width' | 'height' | 'runs'>): PageLine[] {
  const { runs } = page;
  const rtl = runsRightToLeft(runs);
  const usual = usualHeight(runs);
  const lineOf = (row: readonly TextRun[]): PageLine => {
    // On a page from right to left so are its lines without such letters: rows of numbers, names.
    const right = rtl || runsRightToLeft(row);
    const ordered = inOrder(row, right);
    const own = right ? withItsMark(ordered) : ordered;
    const text = own.map((run) => run.text).join(' ');
    // Sizes are sums of what the page says, so an exact one can come a little short.
    const isHeading = usualHeight(row) >= LINE_RULES.heading * usual - 0.01;
    const role = isHeading ? 'heading' : LIST_MARK.test(text) ? 'item' : 'text';
    return { runs: own, text, box: boxOf(row, page), role };
  };
  const isLevel = ({ box, height }: TextRun) => box.y1 - box.y0 <= LINE_RULES.level * height;
  // Text that is turned on the page stands beside the rest: each run is a line, after the others.
  const turned = runs.filter((run) => !isLevel(run)).map((run) => [run]);
  return [...readingOrder(runs.filter(isLevel), rtl), ...turned].map(lineOf);
}
