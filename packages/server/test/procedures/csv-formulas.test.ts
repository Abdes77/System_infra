// No cell of an export is a formula, whatever the spreadsheet splits the file at (finding F2 of
// chain F's review of files; docs/design/part-03.md 4.9), and an import reads an exported text back as
// it was. A spreadsheet whose list separator is `;` (most European settings) or a tab does not split
// at our commas: a cell of ours then starts in the middle of its line, where a quote is an ordinary
// character, so a `;`, a tab or a line break inside our cell starts a cell of the spreadsheet's.
import type { FieldDef } from '@erp/records';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cellText, importCells } from '../../src/import-schedules/map.ts';
import { csvLine, neutralise } from '../../src/procedures/csv.ts';
import { isBlankRow, parseCsv, readRow, restore } from '../../src/procedures/csv-import.ts';

const SEED = 20_270_101;
const SIGNS = ['=', '+', '-', '@', '\uff1d', '\uff0b', '\uff0d', '\uff20'];
/** Every blank by its number, so that none of them is invisible here. */
const BLANKS = [
  ...[0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680],
  ...Array.from({ length: 11 }, (_, i) => 0x2000 + i),
  ...[0x2028, 0x2029, 0x202f, 0x205f, 0x3000],
  ...[0x200b, 0x200c, 0x200d, 0x2060, 0xfeff],
].map((code) => String.fromCharCode(code));
/** Whether the first sign of a cell behind its blanks is one a formula begins with. */
const FORMULA = {
  test(cell: string): boolean {
    const first = [...cell].find((sign) => !BLANKS.includes(sign));
    return first !== undefined && SIGNS.includes(first);
  },
};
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
/** The same with every blank and every sign, quotes, numbers and the empty cell. */
const blank = fc
  .array(
    fc.oneof(
      fc.constantFrom(...BLANKS),
      fc.constantFrom(...SIGNS),
      fc.constantFrom("'", "''", '"', ';', ',', 'a', '1', '-5', '1.5', ''),
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join(''));
const texts = fc.oneof(nasty, blank, fc.string({ maxLength: 30 }));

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
      { numRuns: 5_000, seed: SEED },
    );
  });

  it('is read back as it was: `restore` undoes `neutralise`, through a file too', async () => {
    await fc.assert(
      fc.property(fc.array(texts, { minLength: 1, maxLength: 3 }), (row) => {
        expect(row.map((text) => restore(neutralise(text)))).toEqual(row);
        const [line] = parseCsv(`${csvLine([ID, ...row.map(neutralise)])}\r\n`);
        expect(line?.slice(1).map(restore)).toEqual(row);
      }),
      { numRuns: 5_000, seed: SEED },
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
    for (const run of ['"', "'", ';', ';"', ";'", ' ', '\u200b', '\t', '\t"', ' =', " '="]) {
      const text = `;${run.repeat(200_000)}=`;
      expect(restore(neutralise(text))).toBe(text);
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe('CSV: cells that look like formulas behind a blank', () => {
  const each = BLANKS.flatMap((space) => SIGNS.map((sign) => [space, sign] as const));

  it('every sign behind every blank is made harmless and read back as it was', () => {
    for (const [space, sign] of each) {
      for (const text of [`${sign}1`, `${space}${sign}1`, `${space} ${space}${sign}1`]) {
        const name = JSON.stringify(text);
        expect(FORMULA.test(text), name).toBe(true);
        expect(FORMULA.test(neutralise(text)), name).toBe(false);
        expect(restore(neutralise(text)), name).toBe(text);
        for (const before of ['Acme;', 'Acme\t', 'Acme\n', 'Acme;"']) {
          const inside = before + text;
          for (const separator of [';', '\t']) {
            expect(formulas([inside], separator), JSON.stringify(inside)).toEqual([]);
          }
          expect(restore(neutralise(inside)), JSON.stringify(inside)).toBe(inside);
        }
      }
    }
  });

  it('a text with a quote of its own, before or behind the blank, keeps it', () => {
    for (const [space, sign] of each) {
      for (const quotes of ["'", "''"]) {
        for (const text of [
          `${quotes}${sign}1`,
          `${quotes}${space}${sign}1`,
          `${space}${quotes}${sign}1`,
          `'${space}${quotes}${sign}1`,
        ]) {
          expect(FORMULA.test(neutralise(text)), JSON.stringify(text)).toBe(false);
          expect(restore(neutralise(text)), JSON.stringify(text)).toBe(text);
        }
      }
    }
  });

  it('no two texts are written alike', async () => {
    const written = new Map<string, string>();
    await fc.assert(
      fc.property(texts, (text) => {
        const cell = neutralise(text);
        expect(written.get(cell) ?? text).toBe(text);
        written.set(cell, text);
      }),
      { numRuns: 20_000, seed: SEED },
    );
  });

  it('a blank alone, a text and an empty cell stay as they are', () => {
    for (const text of [
      '',
      ' ',
      '  a',
      '\u00a0x = 1',
      '\u200b',
      ' 5',
      "  'a",
      'a =1',
      'a\u00a0-1',
    ]) {
      expect(neutralise(text)).toBe(text);
      expect(restore(text)).toBe(text);
    }
  });
});

describe('CSV: a file exported before', () => {
  // The rule as it was.
  const START = /(?<!')(?='*[=+\-@])(?<=^|[;\t\r\n]"*)|^(?='*[\t\r])/g;
  const before = (text: string) => text.replace(START, "'");

  it('comes back as it was', async () => {
    await fc.assert(
      fc.property(texts, (text) => {
        // All texts but those with a quote of their own in front of a sign: the next two tests.
        if (/'[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text)) return;
        expect(restore(before(text))).toBe(text);
      }),
      { numRuns: 20_000, seed: SEED },
    );
  });

  it('comes back as it was with a quote of its own where the earlier rule looked', () => {
    for (const text of [
      ...["'=1", "''-", "a;'=1", 'a;"\'+1', "a\t'@x", "\t'=1", "'\t=1", "a\r\n'-1"],
      ...["'  =1", "'\u00a0=1", "''\u200b-1", "'=1;'=2", "a;' =1"],
    ]) {
      expect(restore(before(text)), JSON.stringify(text)).toBe(text);
    }
  });

  it('what the earlier rule caught is written as it was', () => {
    for (const text of ['=1+1', '\tx', '\t=1', '\r=1', 'a;=1', 'a;"=1', 'a\n-1', "''=1", '-5']) {
      expect(neutralise(text), JSON.stringify(text)).toBe(before(text));
    }
  });

  it('loses one quote of its own only where a new file writes another text the same way', () => {
    for (const [own, other] of [
      ["  '=1", '  =1'],
      ["'\uff1d1", '\uff1d1'],
      ["a; '-1", 'a; -1'],
    ] as const) {
      expect(before(own)).toBe(own);
      expect(neutralise(other)).toBe(own);
      expect(restore(own)).toBe(other);
    }
  });
});

describe('CSV: the rows of an outside system', () => {
  const field = { id: 'f', key: 'note', type: 'longText' } as FieldDef;
  it('keep the quotes that are theirs', async () => {
    await fc.assert(
      fc.property(texts, (text) => {
        const [cells = []] = importCells([[text]], [field]);
        const columns = [{ header: 'note', field, part: 'value' as const }];
        const { values } = readRow(columns, cells, new Map());
        expect(values.f).toBe(cellText(text, field) || null);
      }),
      { numRuns: 5_000, seed: SEED },
    );
  });

  it('a row of blanks alone is still no row, and blanks beside a text stay', () => {
    for (const space of BLANKS) {
      const row = [space, `${space}\t`];
      const [cells = []] = importCells([row], [field, field]);
      expect(isBlankRow(cells), JSON.stringify(space)).toBe(isBlankRow(row));
      expect(cells.map(restore), JSON.stringify(space)).toEqual(row);
    }
  });
});
