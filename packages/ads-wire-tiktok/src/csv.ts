// CSV text to rows, for the file of leads. The entry `csv-parse/browser/esm/sync` is used and not
// `csv-parse/sync`: the latter needs the global `Buffer` of Node ("Buffer is not defined" without
// it); the browser build carries its own and reads the same text everywhere.
import { parse } from 'csv-parse/browser/esm/sync';

/**
 * The rows of `text` as lists of cells; the header is the first row. A byte order mark and empty
 * lines are dropped. Throws when the text is not CSV (a quote left open, rows of unequal length).
 */
export function readCsv(text: string): string[][] {
  return parse(text, { bom: true, skip_empty_lines: true }) as string[][];
}
