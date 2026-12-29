// The reading of CSV for the assistant (TAS9 design D13): rows, separators, files that are cut or
// not sound.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readContent } from '../../src/assistant/files/readers.ts';
import { MAX_CUT_QUOTE_CHARS, readTable } from '../../src/assistant/files/table.ts';

afterEach(() => vi.restoreAllMocks());

const read = (text: string, complete = true) => {
  const content = readTable(Buffer.from(text), complete);
  if (content.kind !== 'table') throw new Error(content.kind);
  return { texts: content.lines.map((line) => line.text), notices: content.notices };
};

describe('rows', () => {
  it('are numbered lines with cells joined, the header first', () => {
    const content = readTable(Buffer.from('name,city\r\n"Ann","A, B"\rBo,"two\r\nlines"\n'), true);
    expect(content).toEqual({
      kind: 'table',
      pages: 1,
      lines: [
        { n: 1, page: 1, text: 'name | city' },
        { n: 2, page: 1, text: 'Ann | A, B' },
        { n: 3, page: 1, text: 'Bo | two lines' },
      ],
      notices: [],
    });
  });

  it.each([
    ['a,b,c\n1,2,3', 'a | b | c'],
    ['a;b;c\n1,5;2;3', 'a | b | c'],
    ['a\tb\tc\n1\t2\t3', 'a | b | c'],
    ['"x,y,z";b;c\n', 'x,y,z | b | c'],
    ['5" pipe;b;c\n', '5" pipe | b | c'],
    ['only one\n', 'only one'],
  ])('finds the separator of %j', (text, first) => {
    expect(read(text).texts[0]).toBe(first);
  });

  it('keeps short and long rows and an inch mark', () => {
    expect(read('a,b,c\n1\n1,2,3,4\n5" pipe,2\n\nlast').texts).toEqual([
      'a | b | c',
      '1',
      '1 | 2 | 3 | 4',
      '5" pipe | 2',
      '',
      'last',
    ]);
  });

  it('refuses a NUL character', () => {
    expect(readTable(Buffer.from('a,\0'), true)).toEqual({ kind: 'other', code: 'damaged' });
  });
});

describe('a quote that is never closed', () => {
  it('drops the last row when the file was only cut', () => {
    expect(read('a,b\n1,2\n3,"cut in\nthe mid', false)).toEqual({
      texts: ['a | b', '1 | 2'],
      notices: ['text_cut'],
    });
  });

  it('gives plain lines when the whole file is there', () => {
    expect(read('a,b\n1,"open')).toEqual({
      texts: ['a,b', '1,"open'],
      notices: ['table_damaged'],
    });
    expect(read('"a;b\n1;2\n')).toEqual({ texts: ['"a;b', '1;2'], notices: ['table_damaged'] });
  });

  it('gives plain lines when the open part is over 10,000 characters', () => {
    const row = (length: number) => `a,b\n"${'x'.repeat(length - 1)}`;
    expect(read(row(MAX_CUT_QUOTE_CHARS), false)).toEqual({
      texts: ['a | b'],
      notices: ['text_cut'],
    });
    const over = read(row(MAX_CUT_QUOTE_CHARS + 1), false);
    expect(over.notices).toEqual(['text_cut', 'table_damaged']);
    expect(over.texts).toHaveLength(2);
  });

  it('counts from the open quote, not from the start of a wide row', () => {
    const cells = '"a ""b"",";5" pipe;'.repeat(1_000);
    const wide = (length: number) => `a;b\n1;2\n${cells}"${'x'.repeat(length - 1)}`;
    expect(read(wide(MAX_CUT_QUOTE_CHARS), false)).toEqual({
      texts: ['a | b', '1 | 2'],
      notices: ['text_cut'],
    });
    expect(read(wide(MAX_CUT_QUOTE_CHARS + 1), false).notices).toEqual([
      'text_cut',
      'table_damaged',
    ]);
  });

  it('counts the open part in characters, not bytes', () => {
    const text = `å,b\nä,ö\n"${'å'.repeat(MAX_CUT_QUOTE_CHARS - 1)}`;
    expect(read(text, false).texts).toEqual(['å | b', 'ä | ö']);
  });

  it('says text_cut for a cut file that parses', () => {
    expect(read('a,b\n1,', false)).toEqual({ texts: ['a | b', '1 | '], notices: ['text_cut'] });
  });
});

describe('a large table', () => {
  const content = async (text: string) => {
    const read = await readContent(Buffer.from(text), 'text/csv', 'a.csv');
    if (read.kind !== 'table') throw new Error(read.kind);
    return read;
  };

  it('is cut after parsing, at a whole row', async () => {
    const read = await content(`${'abcdefghi,"j\nk"\n'.repeat(20_000)}`);
    expect(read.notices).toEqual(['text_cut']);
    expect(read.lines.every((line) => line.text === 'abcdefghi | j k')).toBe(true);
  });

  it('says when rows over 50,000 are left out, and only then', async () => {
    const whole = await content('a\n'.repeat(50_000));
    expect(whole.lines).toHaveLength(50_000);
    expect(whole.notices).toEqual([]);
    for (const rows of [50_001, 60_000]) {
      const over = await content('a\n'.repeat(rows));
      expect(over.lines).toHaveLength(50_000);
      expect(over.notices).toEqual(['text_cut']);
    }
  });
});

describe('rows that are not as long as the first', () => {
  /** Reads a table and gives how many errors the parser made, and the stack lines it took for them. */
  const errorsOf = (text: string) => {
    const taken: number[] = [];
    const capture = Error.captureStackTrace;
    vi.spyOn(Error, 'captureStackTrace').mockImplementation((...args) => {
      taken.push(Error.stackTraceLimit);
      capture(...args);
    });
    const content = read(text);
    vi.restoreAllMocks();
    return { content, made: taken.length, lines: taken.reduce((sum, n) => sum + n, 0) };
  };

  it('cost no stack each, and errors after them have theirs again', () => {
    const limit = Error.stackTraceLimit;
    expect(limit).toBeGreaterThan(0);
    const short = errorsOf(`a,b,c,d\n${'1\n'.repeat(1000)}`);
    expect(short.content.texts).toHaveLength(1001);
    // The parser makes an error for each, but none may take a stack: at 50,000 rows they were four
    // fifths of the time.
    expect(short).toMatchObject({ made: 1000, lines: 0 });
    expect(Error.stackTraceLimit).toBe(limit);
    // Also when the parser refuses the table.
    const damaged = errorsOf('a,b\n1\n2,"open');
    expect(damaged.content.notices).toEqual(['table_damaged']);
    expect(damaged.lines).toBe(0);
    expect(Error.stackTraceLimit).toBe(limit);
  });
});
