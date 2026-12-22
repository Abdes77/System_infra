// What the reader of a PDF keeps from page to page, so that a new process or a new call goes on as
// if there had been none. It travels as `Next.rest`. The next page, the number of pages, the cells
// so far and the pages that ended a process stand beside it in the parent's `ReadState`, which has
// 16 kB for all of it (process/protocol.ts).
import type { Numbers } from '../collect.ts';

export interface PdfRest {
  /** Of the next line and table, and the characters so far. */
  numbers: Numbers;
  /** The page where the document was cut: what is left out in a later call counts there too. */
  cutPage?: number;
}

const isWhole = (value: unknown, least: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** What came back, made anew from the members this reader knows; null when one of them is wrong. */
export function restOf(value: unknown): PdfRest | null {
  if (!isObject(value) || !isObject(value.numbers)) return null;
  const { cutPage } = value;
  const { line, table, chars, cut } = value.numbers;
  if (!isWhole(line, 1) || !isWhole(table, 1) || !isWhole(chars, 0)) return null;
  if (cut !== undefined && cut !== true) return null;
  if (cutPage !== undefined && (!isWhole(cutPage, 1) || !cut)) return null;
  return {
    numbers: { line, table, chars, ...(cut && { cut }) },
    ...(cutPage !== undefined && { cutPage }),
  };
}
