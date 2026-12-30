// The one place that decides which lines of a document may be shown to the model (TIMPU2, design
// part 40, D8). A line that perhaps no person sees (`maybeHidden`) is left out whole, whatever its
// role: hidden text is where the author of a file speaks to the model. The person who reviews is told
// how much was left out and on which page, never what it says.
//
// Two ways to number a line. The document's own number is the one of `DocLine.line` as read, and
// everything that leaves this folder has it. The request's number is that number minus the count of
// the omitted lines with a smaller one, so a request is the same, byte for byte, as that of the file
// without them. The numbers that found tables take stay free in both: `markApart` of request.ts reads
// them. A number depends on every marked line before it, on asked pages or not, so the functions here
// are given all lines of the document, the same in every call.
//
// The picture of a page is judged here too, by one function (`heldBack`): it is sent only when its
// drawing is stated to show no text that a person may not see.
import type { DocNotice } from '@erp/intake-docs';
import type { DocLine, HiddenPage, HiddenText } from './types.ts';

const isMarked = (line: DocLine): boolean => Boolean(line.maybeHidden);

/** What was left out of a page: lines, and their characters without white space. */
interface LeftOut {
  lines: number;
  characters: number;
}

export interface VisibleLines {
  /** The lines a person sees, by the request's numbers. */
  lines: readonly DocLine[];
  /** By page, also pages that were not asked for. */
  leftOut: ReadonlyMap<number, LeftOut>;
  /** The document's own number of a request's number. */
  numberInDocument: (line: number) => number;
}

/** How many of `count` ascending things come before the first for which `past` holds. */
function countUntil(count: number, past: (index: number) => boolean): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (past(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** From the lines as read. Given the lines it made, it changes nothing. */
export function visibleLines(lines: readonly DocLine[]): VisibleLines {
  const marked = lines.filter(isMarked);
  if (marked.length === 0) return { lines, leftOut: new Map(), numberInDocument: (line) => line };

  const leftOut = new Map<number, LeftOut>();
  for (const { page, text } of marked) {
    const of = leftOut.get(page) ?? { lines: 0, characters: 0 };
    of.lines += 1;
    of.characters += text.replace(/\s+/g, '').length;
    leftOut.set(page, of);
  }
  const numbers = marked.map(({ line }) => line).sort((a, b) => a - b);
  const before = (line: number): number =>
    countUntil(numbers.length, (at) => (numbers[at] as number) >= line);
  return {
    lines: lines.flatMap((line) =>
      isMarked(line) ? [] : [{ ...line, line: line.line - before(line.line) }],
    ),
    leftOut,
    // The marked line at `at` has `at` marked ones before it: it stands before every visible line
    // whose request number is at least its own number minus `at`.
    numberInDocument: (line) =>
      line + countUntil(numbers.length, (at) => (numbers[at] as number) - at > line),
  };
}

/** How many lines of these pages were left out. */
export function countLeftOut({ leftOut }: VisibleLines, pages: readonly number[]): number {
  return [...new Set(pages)].reduce((sum, page) => sum + (leftOut.get(page)?.lines ?? 0), 0);
}

/**
 * Why a picture may not be sent, from the `hiddenText` of the very drawing it was cut from; null when
 * it may. Only `none` lets it go: a missing field, and whatever else a source says, is `unknown`.
 */
export function heldBack(stated: unknown): 'some' | 'unknown' | null {
  if (stated === 'none') return null;
  return stated === 'some' ? 'some' : 'unknown';
}

/** What the person is told: only the asked pages with an omitted line, a notice or a picture that was
 * held back, ascending. `held`: the pictures, by page. */
export function hiddenText(
  { leftOut }: VisibleLines,
  pages: readonly number[],
  notices: readonly DocNotice[],
  held: ReadonlyMap<number, 'some' | 'unknown'> = new Map(),
): HiddenText {
  const told = new Map<number, HiddenPage>();
  for (const page of [...new Set(pages)].sort((a, b) => a - b)) {
    const of = leftOut.get(page) ?? { lines: 0, characters: 0 };
    const unsure = notices.filter((n) => n.code === 'hidden_unsure' && n.page === page);
    const why = held.get(page);
    if (of.lines === 0 && unsure.length === 0 && why === undefined) continue;
    const detail = unsure.find((n) => n.detail !== undefined)?.detail;
    told.set(page, {
      page,
      ...of,
      unsure: unsure.reduce((sum, { count }) => sum + (count ?? 0), 0),
      ...(detail === undefined ? {} : { detail }),
      ...(why === undefined ? {} : { held: why }),
    });
  }
  return {
    pages: [...told.values()],
    ...(notices.some(({ code }) => code === 'bodies_differ')
      ? { bodiesDiffer: true as const }
      : {}),
  };
}

/** For what builds a request: throws at a marked line, and names its number, never its text. */
export function refuseMarked(lines: readonly DocLine[]): void {
  const marked = lines.find(isMarked);
  if (marked) throw new Error(`line ${marked.line} is perhaps hidden: it is never sent`);
}
