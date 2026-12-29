// No cell of an export is a formula, whatever the spreadsheet splits the file at (finding F2 of
// chain F's review of files; docs/design/part-03.md 4.9), and an import reads an exported text back as
// it was. A spreadsheet whose list separator is `;` (most European settings) or a tab does not split
// at our commas: a cell of ours then starts in the middle of its line, where a quote is an ordinary
// character, so a `;`, a tab or a line break inside our cell starts a cell of the spreadsheet's.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { csvLine, neutralise } from '../../src/procedures/csv.ts';
import { parseCsv, restore } from '../../src/procedures/csv-import.ts';

const FORMULA = /^[=+\-@]/;
const ID = '0190f200-0000-7000-8000-000000000001';

/**
 * The cells a program that splits at `separator` makes of `text`: a cell is quoted only when it
 * begins with a quote (what follows its closing quote is added to it), else a quote is a character.
 */
function cellsOf(text: string, separator: string): string[] {
  const cells: string[] = [];
  let at = 0;
  for (;;) {
    let cell = '';
    if (text[at] === '"') {
      at += 1;
      while (at < text.length) {
        if (text[at] === '"' && text[at + 1] === '"') {
          cell += '"';
          at += 2;
        } else if (text[at] === '"') {
          at += 1;
          break;
        } else {
          cell += text[at];
          at += 1;
        }
      }
    }
    while (at < text.length && text[at] !== separator && !/[\r\n]/.test(text[at] as string)) {
      cell += text[at];
      at += 1;
    }
    cells.push(cell);
    if (at >= text.length) return cells;
    at += 1;
  }
}

const formulas = (texts: readonly string[], separator: string): string[] =>
  cellsOf(csvLine([ID, ...texts.map(neutralise)]), separator).filter((c) => FORMULA.test(c));

/** Texts made of what matters here, and of anything. */
const nasty = fc
  .array(fc.constantFrom('=', '+', '-', '@', ';', ',', '\t', '\r', '\n', "'", '"', ' ', 'a', '1'), {
    maxLength: 12,
  })
  .map((parts) => parts.join(''));
const texts = fc.oneof(nasty, fc.string({ maxLength: 30 }));

describe('a cell of an export', () => {
  it.each([
    ["Acme;=cmd|'/C calc'!A0;", ';'],
    ['Acme\t=1+1', '\t'],
    ['Acme;\t@SUM(1)', ';'],
    ['Acme\n=1+1;x', ';'],
    ['Acme\r\n-1+1\tx', '\t'],
    ['Acme;"=1+1;"', ';'],
  ])('%j starts no formula when the line is split at %j', (text, separator) => {
    expect(formulas([text], separator)).toEqual([]);
    expect(restore(neutralise(text))).toBe(text);
  });

  it('starts no formula at any separator, whatever the texts', async () => {
    await fc.assert(
      fc.property(fc.array(texts, { minLength: 1, maxLength: 3 }), (row) => {
        for (const separator of [',', ';', '\t']) expect(formulas(row, separator)).toEqual([]);
      }),
      { numRuns: 5_000 },
    );
  });

  it('is read back as it was: `restore` undoes `neutralise`, through a file too', async () => {
    await fc.assert(
      fc.property(fc.array(texts, { minLength: 1, maxLength: 3 }), (row) => {
        expect(row.map((text) => restore(neutralise(text)))).toEqual(row);
        const [line] = parseCsv(`${csvLine([ID, ...row.map(neutralise)])}\r\n`);
        expect(line?.slice(1).map(restore)).toEqual(row);
      }),
      { numRuns: 5_000 },
    );
  });

  it('keeps an apostrophe a person wrote, and leaves a harmless text alone', () => {
    for (const text of ["'=1+1", "a;'=1", "''-", "'", "it's; fine", 'a=b', 'x - y', 'a;b']) {
      expect(restore(neutralise(text)), text).toBe(text);
    }
    for (const text of ["it's; fine", 'a=b', 'x - y', 'a;b', 'one\ntwo']) {
      expect(neutralise(text)).toBe(text);
    }
    expect(neutralise('=1+1')).toBe("'=1+1");
    expect(neutralise('Acme;=1')).toBe("Acme;'=1");
  });

  it('takes a long run of quotes or apostrophes in one pass', () => {
    const started = performance.now();
    for (const run of ['"', "'", ';', ';"', ";'"]) {
      const text = `;${run.repeat(200_000)}=`;
      expect(restore(neutralise(text))).toBe(text);
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
