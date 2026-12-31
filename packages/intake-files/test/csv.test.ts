// @vitest-environment node
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { parse } from 'csv-parse/sync';
import { describe, expect, it } from 'vitest';
import { cutText } from '../src/cells.ts';
import { piecesOf, readCsv, rowsOf } from '../src/csv.ts';
import { type ReadLimits, readSource } from '../src/index.ts';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { Notices } from '../src/notices.ts';
import { describeCases } from './cases/describe.ts';
import { lines, utf8 } from './make/bytes.ts';
import { random } from './random.ts';

describeCases('csv');

const read = async (text: string, limits: Partial<ReadLimits> = {}, fileName = 't.csv') => {
  const result = await readSource({ bytes: utf8(text), fileName, limits });
  if (!result.ok) return `${result.code} (${result.detail})`;
  const { columns, rows } = result.bundle.tables[0] ?? { columns: [], rows: [] };
  return { columns, rows, notices: result.notices.filter((n) => n.code !== 'encoding_guessed') };
};

/** The whole text put to `csv-parse` at once; an open quote, which it refuses, is closed. */
function parsedWhole(text: string): string[][] {
  const options = {
    delimiter: ',',
    record_delimiter: ['\r\n', '\n', '\r'],
    relax_quotes: true,
    relax_column_count: true,
  };
  try {
    return parse(text, options);
  } catch (error) {
    if ((error as { code?: string }).code !== 'CSV_QUOTE_NOT_CLOSED') throw error;
    return parse(`${text}"`, options);
  }
}
const withValue = (rows: Iterable<string[]>) => [...rows].filter((row) => row.some(Boolean));
const ENDLESS = Number.POSITIVE_INFINITY;

describe('the scan and the parser agree', () => {
  it.each([
    ['a quote inside a field', 'a"b,c\nd"\n'],
    ['text behind a closing quote', '"a"b,c\n"a" ,"b""c"d"\n'],
    ['a row end behind such text', '"a"b\nc"\n"d\ne"\n'],
    ['a separator behind such text', '"a"b,"c,d"e,f\n'],
    ['only quotes', '"","""","""""",""""""""\n'],
    ['a quote behind a space', ' "a,b"\n'],
    ['row ends in quotes', '"a\r\nb\rc\nd"\r"e"\r\nf\n'],
    ['an open quote', 'a,"b\nc,d'],
    ['an open quote behind a doubled one', 'a,"b""'],
    ['a quote as the last character', 'a,"'],
    ['a separator as the last character', 'a,"b",'],
    ['a byte order mark inside', 'a,\uFEFF"b,c"\n'],
  ])('on %s', (_what, text) => {
    for (const before of ['', 'x,y\n'.repeat(300), `${'z'.repeat(1_100)},`])
      expect(withValue(rowsOf(before + text, ',', ENDLESS))).toEqual(
        withValue(parsedWhole(before + text)),
      );
  });

  // 4,000 texts in two tests, so that neither is near the 5 s of vitest on a busy machine.
  it.each([11, 12])(
    'on 2,000 texts of quotes, separators and row ends, in fields and in the widest row (seed %i)',
    (seed) => {
      const { pick, upTo } = random(seed);
      const tokens = ['"', '""', ',', '\r', '\n', '\r\n', 'a', 'é', ' ', '"a"', ',,', '"x\ny"', ''];
      let inPieces = 0;
      for (let i = 0; i < 2_000; i++) {
        const long = 'x'.repeat(upTo(500));
        const text = Array.from({ length: upTo(100) }, () => pick([...tokens, long])).join('');
        const whole = parsedWhole(text);
        expect(withValue(rowsOf(text, ',', ENDLESS)), `text ${i}`).toEqual(withValue(whole));
        const widest = whole.reduce((most, row) => Math.max(most, row.length), 1);
        expect(() => [...piecesOf(text, ',', widest)], `text ${i}`).not.toThrow();
        if (widest > 1)
          expect(() => [...piecesOf(text, ',', widest - 1)], `text ${i}`).toThrow(
            'too_many_columns',
          );
        if ([...piecesOf(text, ',', ENDLESS)].length > 2) inPieces++;
      }
      expect(inPieces).toBeGreaterThan(500);
    },
  );

  it('and the parser never gets much more than one field at a time', () => {
    const row = `${'"a"b,'.repeat(400)}${'x'.repeat(5_000)},c\n`;
    const pieces = [...piecesOf(row.repeat(20), ',', ENDLESS)];
    expect(Math.max(...pieces.map(({ text }) => text.length))).toBeLessThan(7_000);
  });

  it('and a row too long is refused before it is parsed', () => {
    const pieces = piecesOf(`a,b\n${','.repeat(1_000_000)}`, ',', 500);
    expect(() => pieces.next()).toThrow('too_many_columns');
  });
});

describe('the separator', () => {
  it.each([
    ['a decimal comma in every row', 'Item;Price\nPen;1,50\nInk;2,50\n', ['Item', 'Price']],
    ['a short row among pairs', 'mail,name\na@x,Ada\nb@x\nc@x,Cy\n', ['mail', 'name']],
    ['a header alone', 'a|b', ['a', 'b']],
    ['separators in quotes', '"a,b,c";d\n"1,2,3";4\n', ['a,b,c', 'd']],
    ['a long cell of commas', `a;b\n1;${'x,'.repeat(40_000)}\n`, ['a', 'b']],
    ['a first line in capitals', 'SEP=|\na,1|b\n', ['a,1', 'b']],
    ['another one in the first line', 'sep=^\r\na^b\r\n', ['a', 'b']],
  ])('is found with %s', async (_what, text, columns) => {
    expect(await read(text)).toMatchObject({ columns });
  });

  it('is not found in one column with commas, which are kept', async () => {
    const rows = [['Lovelace, Ada'], ['Turing, Alan']];
    expect(await read('Name\nLovelace, Ada\nTuring, Alan\n')).toEqual({
      columns: ['Name'],
      rows,
      notices: [],
    });
  });

  it('is found in rows that end in different ways', async () => {
    expect(await read('a;b\r1;2\n3;4\r\n5;6')).toMatchObject({ rows: { length: 3 } });
  });
});

describe('the table', () => {
  it('leaves a row out whose values all lie behind the last column, and counts it', async () => {
    expect(await read('a,b\n1,2\n,,x\n')).toEqual({
      columns: ['a', 'b'],
      rows: [['1', '2']],
      notices: [{ table: 't', code: 'ragged_rows', count: 1 }],
    });
  });

  it('counts such a row against the limit, since it is parsed like any other', async () => {
    const text = 'a,b\n1,2\n,,x\n,,,x\n';
    expect(await read(text, { maxRows: 3 })).toMatchObject({ rows: [['1', '2']] });
    expect(await read(text, { maxRows: 2 })).toBe('too_many_rows (maxRows)');
  });

  it('gives a column that gets its first value late to all rows', async () => {
    expect(await read('a,,\n1,,\n2,x,\n')).toMatchObject({
      columns: ['a', 'column_2'],
      rows: [
        ['1', null],
        ['2', 'x'],
      ],
    });
  });

  it('counts cells by the columns that are kept, also for the rows before', async () => {
    const text = 'a,,\n1,,\n2,,\n3,x,\n';
    expect(await read(text, { maxCells: 6 })).toMatchObject({ rows: { length: 3 } });
    expect(await read(text, { maxCells: 5 })).toBe('too_many_cells (maxCells)');
    expect(await read('a,,\n1,,\n2,,\n', { maxCells: 2 })).toMatchObject({ rows: { length: 2 } });
  });

  it('reads up to 10,000,000 fields behind the header in all files of a read together', async () => {
    const readAfter = async (taken: number) => {
      const budget = new Budget(effectiveLimits({ maxCells: 4 }));
      budget.takeSurplusFields(taken);
      // One and two; the empty field below the header is none.
      for (const text of ['a,b\n1,2,x\n', 'a,b\n1,,"",y\n'])
        await readCsv({ text, encoding: 'utf-8', guessed: false }, 't', budget, new Notices());
      return budget.left.surplusFields;
    };
    expect(await readAfter(10_000_000 - 3)).toBe(0);
    await expect(readAfter(10_000_000 - 2)).rejects.toThrow(
      expect.objectContaining({ code: 'too_many_cells', detail: 'fields' }),
    );
  });

  it('does not count empty rows', async () => {
    const text = lines('a,b', ...Array(5_000).fill(',,'), '1,2', '', '"",""');
    expect(await read(text, { maxRows: 1 })).toEqual({
      columns: ['a', 'b'],
      rows: [['1', '2']],
      notices: [],
    });
  });

  it('counts the fields of an empty row and of one before the header', async () => {
    expect(await read(`${','.repeat(500)}\na\n`)).toBe('too_many_columns (maxColumns)');
    expect(await read('a,b\n"","",""\n', { maxColumns: 2 })).toBe('too_many_columns (maxColumns)');
  });

  it.each([
    ['C:\\exports\\clients.csv', 'clients'],
    ['a.b/clients', 'clients'],
    ['.csv', 'table'],
    ['exports/', 'table'],
    ['', 'table'],
  ])('is named after the file %j', async (fileName, name) => {
    const result = await readSource({ bytes: utf8('a\n'), fileName });
    expect(result).toMatchObject({ bundle: { tables: [{ name }] } });
  });
});

it('a cut text does not keep the long one in memory', () => {
  setFlagsFromString('--expose_gc');
  const collect = runInNewContext('gc') as () => void;
  // Off again: the flag is the process's, and threads that later files start would have a global `gc`.
  setFlagsFromString('--no-expose_gc');
  const used = () => {
    collect();
    const { heapUsed, external } = process.memoryUsage();
    return (heapUsed + external) / 1e6;
  };
  const before = used();
  // Not made from buffers: those are freed on another thread, some of them after `collect` returns.
  const cuts = Array.from({ length: 20 }, () => cutText('x'.repeat(5_000_000), 1_000));
  // 100 MB when each cut held its text.
  expect(used() - before).toBeLessThan(30);
  expect(cuts.every((cut) => cut.length === 1_000)).toBe(true);
});
