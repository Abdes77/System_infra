// CSV text to rows, for the file of leads. The entry `csv-parse/browser/esm/sync` is used and not
// `csv-parse/sync`: the latter needs the global `Buffer` of Node ("Buffer is not defined" without
// it); the browser build carries its own and reads the same text everywhere.
//
// That build is slow in two places, and a long file would hold up the server for seconds: turning
// a text into its own `Buffer`, and looking for the line break anew at every character until it
// finds one. So it gets the bytes, and the line break, from here.
import { parse } from 'csv-parse/browser/esm/sync';

/** The first line break outside quotes; the file has no other. */
function lineBreakOf(text: string): string {
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '\n') return '\n';
    else if (!quoted && char === '\r') return text[i + 1] === '\n' ? '\r\n' : '\r';
  }
  return '\n';
}

/**
 * The rows of `text` as lists of cells; the header is the first row. A byte order mark and empty
 * lines are dropped. Throws when the text is not CSV (a quote left open, rows of unequal length).
 */
export function readCsv(text: string): string[][] {
  const bytes = new TextEncoder().encode(text.replace(/^\uFEFF/, ''));
  return parse(bytes, { record_delimiter: lineBreakOf(text), skip_empty_lines: true });
}
