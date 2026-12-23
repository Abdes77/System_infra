// The check of what the model answers about a document (TIMPU2S03): every value word for word in
// the cited lines, the number rules, the row's piece, the names and the limits. Lines are made by
// hand; `sent` is what the request would show (`neutral`, control characters as spaces).
import { describe, expect, it } from 'vitest';
import {
  checkOpening,
  checkPiece,
  findValue,
  openingSchema,
  pieceSchema,
} from '../../../src/intake/documents/answer.ts';
import {
  type ExtractTable,
  LIMITS,
  type LinePiece,
  type ShownLine,
} from '../../../src/intake/documents/types.ts';
import { neutral } from '../../../src/knowledge/model.ts';

function line(n: number, text: string, own = true): ShownLine {
  return { line: n, page: 1, role: 'text', text, sent: neutral(text), own };
}
const doc = (...texts: string[]): ShownLine[] => texts.map((text, at) => line(at + 1, text));
const piece: LinePiece = { kind: 'lines', id: 'l1-20', page: 1, from: 1, to: 20 };
const table = (...columns: string[]): ExtractTable => ({ id: 't1', name: 'Items', columns });
const NONE = { others: [], taken: [] };

const find = (value: string, lines: ShownLine[], others: string[] = []): string | null =>
  findValue(value, lines, { others, taken: [] })?.text ?? null;
const number = (value: string, text: string, others: string[] = []): string | null =>
  find(value, doc(text), others);

interface Row {
  lines: number[];
  cells: (string | null)[];
}
function check(
  shown: ShownLine[],
  columns: string[],
  rows: Row[],
  tables: ExtractTable[] = [table(...columns)],
  to = 't1',
) {
  const result = checkPiece({
    piece,
    object: { tables: [{ table: to, columns, rows }] },
    shown,
    tables,
  });
  if (!result.ok) throw new Error('test: the answer did not fit the schema');
  return result;
}
const cells = (result: ReturnType<typeof check>) => result.rows.map((row) => row.cells);

const opening = (shown: ShownLine[], tables: { name: string; columns: string[] }[]) => {
  const result = checkOpening({ tables, layout: 'table', turn: 0 }, shown);
  if (!result.ok) throw new Error('test: the answer did not fit the schema');
  return result;
};

describe('the lookup of a value', () => {
  it('answer: gives the characters of the document and their place', () => {
    const shown = doc('Coffee  big\u00a0 cup 12,50 kr');
    expect(findValue('big cup', shown, NONE)).toEqual({
      text: 'big\u00a0 cup',
      place: { page: 1, line: 1, from: 8, to: 16 },
    });
    expect(find('12,50 kr', shown)).toBe('12,50 kr');
  });

  it('answer: refuses an invented or changed value', () => {
    const shown = doc('Coffee 12,50 kr');
    expect(find('Tea', shown)).toBeNull();
    expect(find('coffee', shown)).toBeNull();
    expect(find('12.50 kr', shown)).toBeNull();
    expect(find('12,50 SEK', shown)).toBeNull();
  });

  it('answer: an empty value or one of spaces is nothing, without a notice', () => {
    const shown = doc('Coffee 12');
    expect(find('', shown)).toBeNull();
    expect(find('  \n ', shown)).toBeNull();
    const result = check(shown, ['Name', 'Note'], [{ lines: [1], cells: ['Coffee', '   '] }]);
    expect(cells(result)).toEqual([{ Name: 'Coffee' }]);
    expect(result.notices).toEqual({});
  });

  it('answer: gives `<5 kg` back as written, though the model saw another sign', () => {
    const shown = doc('Weight <5 kg >2');
    expect(find('‹5 kg', shown)).toBe('<5 kg');
    expect(find('<5 kg ›2', shown)).toBe('<5 kg >2');
  });

  it('answer: is not found inside a longer word', () => {
    expect(find('car', doc('carpet'))).toBeNull();
    expect(find('pet', doc('carpet'))).toBeNull();
    expect(find('cafe', doc('cafe\u0301 au lait'))).toBeNull();
    expect(find('car', doc('carpet, car'))).toBe('car');
  });

  it('answer: may stand with a digit beside a letter', () => {
    expect(find('35', doc('Price 35kr'))).toBe('35');
    expect(find('kr', doc('Price 35kr'))).toBe('kr');
  });

  it('answer: scripts written without spaces are free of the word rule', () => {
    expect(find('咖啡', doc('热咖啡很好'))).toBe('咖啡');
    expect(find('コーヒ', doc('アイスコーヒー'))).toBe('コーヒ');
    expect(find('กาแฟ', doc('ร้อนกาแฟเย็น'))).toBe('กาแฟ');
    expect(find('iPhone', doc('iPhone价格'))).toBe('iPhone');
  });

  it('answer: finds Arabic text and keeps the word rule for it', () => {
    expect(find('قهوة', doc('فنجان قهوة كبير'))).toBe('قهوة');
    expect(find('قهو', doc('فنجان قهوة كبير'))).toBeNull();
  });

  it('answer: keeps surrogate pairs whole at the edges', () => {
    expect(find('Menu 😀', doc('Menu 😀 today'))).toBe('Menu 😀');
    expect(find('😀 today', doc('x😀 today'))).toBe('😀 today');
    // A letter outside the basic plane beside the value is a letter.
    expect(find('ab', doc('ab𝐀'))).toBeNull();
    expect(find('ab', doc('𝐀ab'))).toBeNull();
  });

  it('answer: runs over a line end with one space', () => {
    const shown = doc('Deep tissue', 'massage 60 min');
    const found = findValue('Deep tissue massage', shown, NONE);
    expect(found).toEqual({
      text: 'Deep tissue massage',
      place: { page: 1, line: 1, from: 0, to: 11 },
    });
    expect(find('tissue massage 60', shown)).toBe('tissue massage 60');
    expect(find('tissuemassage', shown)).toBeNull();
  });

  it('answer: joins a hyphen at a line end with or without it, as the value has it', () => {
    const shown = doc('Visit Stock-', 'holm today');
    expect(find('Stock-holm', shown)).toBe('Stock-holm');
    expect(find('Stockholm', shown)).toBe('Stockholm');
    expect(find('Stock- holm', shown)).toBe('Stock- holm');
    expect(find('Stockholm today', shown)).toBe('Stockholm today');
    expect(findValue('Stockholm', shown, NONE)?.place).toMatchObject({ line: 1, from: 6 });
  });

  it('answer: runs over three lines with two hyphens', () => {
    const shown = doc('Nord-', 'väst-', 'svensk mat');
    expect(find('Nord-västsvensk mat', shown)).toBe('Nord-västsvensk mat');
    expect(find('Nordväst-svensk', shown)).toBe('Nordväst-svensk');
  });

  it('answer: joins a hyphen after a letter with its accent as a sign of its own', () => {
    const shown = doc('re\u0301-', 'sume\u0301');
    expect(find('re\u0301sume\u0301', shown)).toBe('re\u0301sume\u0301');
    expect(find('re\u0301-sume\u0301', shown)).toBe('re\u0301-sume\u0301');
  });

  it('answer: does not join lines that do not follow each other in the lines shown', () => {
    const shown = doc('Deep tissue', 'other', 'massage');
    const result = check(shown, ['Name'], [{ lines: [1, 3], cells: ['Deep tissue massage'] }]);
    expect(result.rows).toEqual([]);
    expect(result.notices.value_not_in_document).toBe(1);
  });

  it('answer: joins lines that follow each other in shown though their numbers jump', () => {
    const shown = [line(4, 'Deep tissue'), line(9, 'massage')];
    const result = check(shown, ['Name'], [{ lines: [4, 9], cells: ['Deep tissue massage'] }]);
    expect(cells(result)).toEqual([{ Name: 'Deep tissue massage' }]);
  });

  it('answer: takes the first place no other cell of the row holds, else the first', () => {
    const shown = doc('5 pcs 5 kr');
    const result = check(shown, ['Qty', 'Price'], [{ lines: [1], cells: ['5', '5'] }]);
    expect(result.rows[0]?.places.Qty?.place.from).toBe(0);
    expect(result.rows[0]?.places.Price?.place.from).toBe(6);
    const one = check(doc('5 pcs'), ['Qty', 'Price'], [{ lines: [1], cells: ['5', '5'] }]);
    expect(one.rows[0]?.places.Price?.place.from).toBe(0);
  });

  it('answer: a value from a line not cited or not shown is not taken', () => {
    const shown = doc('Coffee', '12 kr', 'Tea');
    const result = check(
      shown,
      ['Name', 'Price'],
      [{ lines: [1, 99], cells: ['Coffee', '12 kr'] }],
    );
    expect(cells(result)).toEqual([{ Name: 'Coffee' }]);
    expect(result.notices.value_not_in_document).toBe(1);
  });

  it('answer: a value only in a context line that is cited is taken', () => {
    const shown = [line(1, 'Drinks', false), line(2, 'Coffee 12 kr')];
    const result = check(
      shown,
      ['Section', 'Name'],
      [{ lines: [1, 2], cells: ['Drinks', 'Coffee'] }],
    );
    expect(cells(result)).toEqual([{ Section: 'Drinks', Name: 'Coffee' }]);
    const without = check(
      shown,
      ['Section', 'Name'],
      [{ lines: [2], cells: ['Drinks', 'Coffee'] }],
    );
    expect(cells(without)).toEqual([{ Name: 'Coffee' }]);
  });

  it('answer: a row over a border is answered by both pieces and kept once', () => {
    const texts = ['Anna Berg', 'Street 1', 'anna@example.com'];
    const row = { lines: [1, 2, 3], cells: ['Anna Berg', 'anna@example.com'] };
    const first = texts.map((text, at) => line(at + 1, text, at < 2));
    const second = texts.map((text, at) => line(at + 1, text, at >= 2));
    const before = check(first, ['Name', 'Mail'], [row]);
    const after = check(second, ['Name', 'Mail'], [row]);
    expect(before.rows).toEqual([]);
    expect(before.notices).toEqual({});
    expect(before.unused).toEqual([]);
    expect(cells(after)).toEqual([{ Name: 'Anna Berg', Mail: 'anna@example.com' }]);
    expect(after.unused).toEqual([]);
  });

  it('answer: drops a row of the wrong shape, without a shown line or over too many lines', () => {
    const shown = doc(...Array.from({ length: 10 }, (_, at) => `item ${at}`));
    const result = check(
      shown,
      ['Name'],
      [
        { lines: [1], cells: ['item 0', 'x'] },
        { lines: [], cells: ['item 0'] },
        { lines: [99, -1, 1.5], cells: ['item 0'] },
        { lines: [1, 2, 3, 4, 5, 6, 7, 8, 9], cells: ['item 0'] },
      ],
    );
    expect(result.rows).toEqual([]);
    expect(result.notices.row_shape).toBe(4);
  });

  it('answer: ignores line numbers that were not shown, broken and negative ones', () => {
    const result = check(
      doc('Coffee'),
      ['Name'],
      [{ lines: [-3, 0.5, 1, 1, 2 ** 60], cells: ['Coffee'] }],
    );
    expect(cells(result)).toEqual([{ Name: 'Coffee' }]);
  });

  it('answer: refuses an answer that does not fit, `Infinity` too, without an exception', () => {
    const shown = doc('Coffee');
    const misfits = [
      undefined,
      null,
      'text',
      {},
      { tables: 1 },
      {
        tables: [
          {
            table: 't1',
            columns: ['a'],
            rows: [{ lines: [Number.POSITIVE_INFINITY], cells: ['a'] }],
          },
        ],
      },
      { tables: [{ table: 't1', columns: ['a'], rows: [{ lines: [Number.NaN], cells: ['a'] }] }] },
      { tables: [{ table: 't1', columns: ['a'], rows: [{ lines: [1], cells: [7] }] }] },
    ];
    for (const object of misfits) {
      expect(checkPiece({ piece, object, shown, tables: [] })).toEqual({ ok: false });
    }
    expect(checkOpening({ tables: [], layout: 'grid', turn: 0 }, shown)).toEqual({ ok: false });
    expect(checkOpening({ tables: [], layout: 'none', turn: 45 }, shown)).toEqual({ ok: false });
  });

  it('answer: drops a row whose values all stand where those of an earlier row do', () => {
    const shown = doc('Coffee 12', 'Coffee 12');
    const row = { lines: [1], cells: ['Coffee', '12'] };
    const same = check(shown, ['Name', 'Price'], [row, row]);
    expect(same.rows).toHaveLength(1);
    expect(same.notices.row_shape).toBe(1);
    const two = check(shown, ['Name', 'Price'], [row, { ...row, lines: [2] }]);
    expect(two.rows.map((r) => r.id)).toEqual(['l1-20.1', 'l1-20.2']);
  });

  it('answer: drops a row with no value left and counts what was lost', () => {
    const result = check(doc('Coffee'), ['Name', 'Price'], [{ lines: [1], cells: ['Tea', '9'] }]);
    expect(result.rows).toEqual([]);
    expect(result.notices).toEqual({ value_not_in_document: 2 });
  });

  it('answer: lists the own lines no row cites', () => {
    const shown = [
      line(1, 'Context', false),
      ...[line(2, 'Coffee'), line(3, '  '), line(4, 'Tea')],
    ];
    const result = check(shown, ['Name'], [{ lines: [2], cells: ['Coffee'] }]);
    expect(result.unused).toEqual([4]);
    expect(result.notices).toEqual({ lines_unused: 1 });
  });

  it('answer: takes columns and tables with prototype names like any other', () => {
    const shown = doc('__proto__ constructor toString', 'a b c');
    const columns = ['__proto__', 'constructor', 'toString'];
    const result = check(
      shown,
      columns,
      [{ lines: [2], cells: ['a', 'b', 'c'] }],
      [],
      'hasOwnProperty',
    );
    const row = result.rows[0];
    expect(Object.keys(row?.cells ?? {})).toEqual(columns);
    expect(Object.hasOwn(row?.cells ?? {}, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(row?.places ?? {}, '__proto__')?.value.place.line).toBe(
      2,
    );
    expect(result.tables[0]?.columns).toEqual(columns);
  });

  it('answer: resolves a table by id or name and a new one gets the next id', () => {
    const shown = doc('Menu of Desserts', 'Cake 40', 'Pie 30');
    const tables = [{ id: 't3', name: 'Drinks <cold>', columns: ['Name'] }];
    const byName = check(
      shown,
      ['name'],
      [{ lines: [2], cells: ['Cake'] }],
      tables,
      'drinks ‹cold›',
    );
    expect(byName.rows[0]?.table).toBe('t3');
    expect(byName.tables).toEqual(tables);
    const added = check(shown, ['Name'], [{ lines: [2], cells: ['Cake'] }], tables, 'desserts');
    expect(added.tables[1]).toEqual({ id: 't4', name: 'Desserts', columns: ['Name'] });
    const unknown = check(shown, ['Name'], [{ lines: [3], cells: ['Pie'] }], tables, 'Sweets');
    expect(unknown.tables[1]).toEqual({ id: 't4', name: 'Table 4', columns: ['Name'] });
  });

  it('answer: knows a table again by a name longer than what is kept of it', () => {
    const long = `Prices of ${'n'.repeat(90)}`;
    const shown = doc(long, 'Cake 40', 'Pie 30');
    const first = check(shown, ['Name'], [{ lines: [2], cells: ['Cake'] }], [], long);
    expect(first.tables).toHaveLength(1);
    const second = check(shown, ['Name'], [{ lines: [3], cells: ['Pie'] }], first.tables, long);
    expect(second.tables).toEqual(first.tables);
    expect(second.rows[0]?.table).toBe('t1');
  });

  it('answer: takes a name where it stands in the same letter case before any other', () => {
    const shown = doc('Ask by telephone about the price list.', 'Price list', 'Telephone: 0123');
    const { tables, notices } = opening(shown, [
      { name: 'Price list', columns: ['Telephone', 'ASK', 'PRICE LIST'] },
    ]);
    expect(tables).toEqual([
      { id: 't1', name: 'Price list', columns: ['Telephone', 'Ask', 'price list'] },
    ]);
    expect(notices).toEqual({});
    const result = check(shown, ['Telephone'], [{ lines: [3], cells: ['0123'] }], []);
    expect(result.tables[0]?.columns).toEqual(['Telephone']);
  });

  it('answer: takes a column name from the document, else the model word with a notice', () => {
    const shown = doc('PRICE list', 'Cake 40 big');
    const result = check(
      shown,
      ['price', 'Size', ''],
      [{ lines: [2], cells: ['40', 'big', 'Cake'] }],
      [table()],
    );
    expect(result.tables[0]?.columns).toEqual(['PRICE', 'Size', 'column_3']);
    expect(cells(result)).toEqual([{ PRICE: '40', Size: 'big', column_3: 'Cake' }]);
    expect(result.notices.column_named_by_ai).toBe(1);
  });

  it('answer: adds no column that no row fills and no table without one', () => {
    const shown = doc('Cake 40');
    const result = check(shown, ['Name', 'Note'], [{ lines: [1], cells: ['Cake', null] }], []);
    expect(result.tables[0]?.columns).toEqual(['Name']);
    const nothing = check(shown, ['Name'], [{ lines: [1], cells: ['Pie'] }], [], 'Things');
    expect(nothing.tables).toEqual([]);
  });

  it('answer: never changes what it was given', () => {
    const tables = [table('Name')];
    const shown = doc('Cake 40');
    const before = JSON.stringify({ tables, shown });
    const result = check(shown, ['Name', 'Price'], [{ lines: [1], cells: ['Cake', '40'] }], tables);
    expect(JSON.stringify({ tables, shown })).toBe(before);
    expect(result.tables[0]?.columns).toEqual(['Name', 'Price']);
  });

  it('answer: reads the opening, merging the same column and table and leaving out empty ones', () => {
    const shown = doc('Our Drinks', 'Name  Price', 'Tea 20');
    const result = opening(shown, [
      { name: 'drinks', columns: ['name', 'Name', 'price', 'Volume'] },
      { name: 'Nothing', columns: [] },
      { name: 'Drinks', columns: ['PRICE', ''] },
      { name: '', columns: ['Name'] },
    ]);
    expect(result.tables).toEqual([
      { id: 't1', name: 'Drinks', columns: ['Name', 'Price', 'Volume', 'column_2'] },
      { id: 't2', name: 'Table 2', columns: ['Name'] },
    ]);
    expect(result.notices).toEqual({ column_named_by_ai: 1 });
    expect(result.layout).toBe('table');
    expect(opening(shown, []).tables).toEqual([]);
  });

  it('answer: the schemas require every field', () => {
    expect(openingSchema.safeParse({ tables: [], layout: 'none' }).success).toBe(false);
    expect(
      pieceSchema.safeParse({ tables: [{ table: 't1', columns: [], rows: [{ lines: [] }] }] })
        .success,
    ).toBe(false);
  });

  it('answer: reads 10,000 rows', () => {
    const shown = doc(...Array.from({ length: 20 }, (_, at) => `item${at} ${at},50`));
    const rows = Array.from({ length: 10_000 }, (_, at) => ({
      lines: [(at % 20) + 1],
      cells: [`item${at % 20}`, `${at % 20},50`],
    }));
    const result = check(shown, ['Name', 'Price'], rows);
    expect(result.rows).toHaveLength(20);
    expect(result.notices).toEqual({ row_shape: 9_980 });
  });

  it('answer: looks up 100 rows in 20 lines of 10,000 characters in under a second', () => {
    const shown = doc(
      ...Array.from({ length: 20 }, (_, at) => `${'ab 1 000  cd '.repeat(770)} end${at}`),
    );
    expect(shown[0]?.sent.length).toBeGreaterThan(10_000);
    const started = performance.now();
    for (let row = 0; row < 100; row++) {
      expect(findValue('end19', shown, NONE)?.place.line).toBe(20);
      expect(findValue(`missing ${row}`, shown, NONE)).toBeNull();
      expect(findValue('000', shown, NONE)).toBeNull();
    }
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe('the number rules', () => {
  it('number: a digit directly beside refuses the match, on both edges', () => {
    expect(number('25', '250 kr')).toBeNull();
    expect(number('50', '250 kr')).toBeNull();
    expect(number('250', '250 kr')).toBe('250');
  });

  it('number: `1` and `50` are no values of `1,50`', () => {
    expect(number('1', '1,50')).toBeNull();
    expect(number('50', '1,50')).toBeNull();
    expect(number('1,50', '1,50.')).toBe('1,50');
  });

  it("number: `250` and `1` are no values of `1.250`, nor `250,00` of `1'250,00`", () => {
    expect(number('250', '1.250')).toBeNull();
    expect(number('1', '1.250')).toBeNull();
    expect(number('250,00', "1'250,00")).toBeNull();
    expect(number('250,00', '1’250,00')).toBeNull();
  });

  it('number: `5` is no value of `-5`, whichever the sign', () => {
    for (const sign of ['-', '−', '–', '+']) {
      expect(number('5', `${sign}5`)).toBeNull();
      expect(number('5', `at ${sign}5`)).toBeNull();
    }
    expect(number('-5', 'at -5')).toBe('-5');
  });

  it('number: `17` of `9-17` and `201` of `F-201` are fine', () => {
    expect(number('17', '9-17')).toBe('17');
    expect(number('9', '9-17')).toBe('9');
    expect(number('201', 'F-201')).toBe('201');
  });

  it('number: brackets around exactly a number with decimals are a minus', () => {
    expect(number('250,00', '(250,00)')).toBeNull();
    expect(number('(250,00)', '(250,00)')).toBe('(250,00)');
    expect(number('2024', '(2024)')).toBe('2024');
    expect(number('250,00', '(250,00 kr)')).toBe('250,00');
  });

  it('number: `250,00` and `1` are no values of `1 250,00 kr`, with every grouping space', () => {
    for (const space of [' ', '\u00a0', '\u202f', '\u2009']) {
      const text = `1${space}250,00 kr`;
      expect(number('250,00', text)).toBeNull();
      expect(number('1', text)).toBeNull();
      expect(number('1 250,00', text)).toBe(`1${space}250,00`);
      expect(number('250,00 kr', text)).toBeNull();
    }
  });

  it('number: `2 500 kr` is quantity 2 and price `500 kr`', () => {
    expect(number('2', '2 500 kr', ['500 kr'])).toBe('2');
    expect(number('500 kr', '2 500 kr', ['2'])).toBe('500 kr');
    expect(number('500,00', '2 500,00', ['2'])).toBe('500,00');
    expect(number('2', '2 500,00', ['500,00'])).toBe('2');
  });

  it('number: `500 kr` is refused with nothing holding the 2', () => {
    expect(number('500 kr', '2 500 kr')).toBeNull();
    expect(number('500 kr', '2 500 kr', ['Sofa', '12'])).toBeNull();
    expect(number('2', '2 500 kr')).toBeNull();
  });

  it('number: a rest of the group only inside another number does not count', () => {
    expect(number('250,00', '1 250,00 kr', ['1 250,00 kr'])).toBeNull();
    expect(number('250', '1 000 250', ['1'])).toBeNull();
    expect(number('250', '1 000 250', ['1', '000'])).toBe('250');
    expect(number('7', '7 000 000 000', ['000'])).toBeNull();
  });

  it('number: two spaces or four digits are no grouped number', () => {
    expect(number('500', '2  500')).toBe('500');
    expect(number('2024', 'May 12 2024')).toBe('2024');
    expect(number('200', 'Art 12.5 200')).toBe('200');
  });

  it('number: Arabic digits keep the same rules', () => {
    expect(number('٢٥٠', 'السعر ٢٥٠ ريال')).toBe('٢٥٠');
    expect(number('٢٥', 'السعر ٢٥٠ ريال')).toBeNull();
    expect(number('٥٠', '١,٥٠')).toBeNull();
    expect(number('٢٥٠', '١ ٢٥٠')).toBeNull();
  });

  it('number: the Arabic decimal and thousands separators are separators too', () => {
    expect(number('٥٠', '١٫٥٠')).toBeNull();
    expect(number('١', '١٫٥٠')).toBeNull();
    expect(number('٢٥٠', '١٬٢٥٠')).toBeNull();
    expect(number('١٬٢٥٠٫٥٠', 'السعر ١٬٢٥٠٫٥٠ ريال')).toBe('١٬٢٥٠٫٥٠');
    expect(number('٢٥٠٫٠٠', '(٢٥٠٫٠٠)')).toBeNull();
  });

  it('number: a hyphen between digits at a line end is never left out', () => {
    const range = doc('Age 5-', '10 years');
    expect(find('510', range)).toBeNull();
    expect(find('5-10', range)).toBe('5-10');
    const date = doc('Date 2025-', '03-', '12');
    expect(find('2025-03-12', date)).toBe('2025-03-12');
    expect(find('202503-12', date)).toBeNull();
    expect(find('2025-0312', date)).toBeNull();
    expect(find('510', doc('5\u00ad', '10'))).toBe('510');
    expect(find('A4format', doc('A4-', 'format'))).toBe('A4format');
  });

  it('number: `+46` and a phone number', () => {
    const text = 'Tel +46 70 123 45 67';
    expect(number('+46 70 123 45 67', text)).toBe('+46 70 123 45 67');
    expect(number('46 70 123 45 67', text)).toBeNull();
    expect(number('+46', text)).toBe('+46');
    expect(number('070-123 45 67', 'Ring 070-123 45 67.')).toBe('070-123 45 67');
  });

  it('number: a date is taken whole and no part of it', () => {
    expect(number('12.03.2025', 'Date 12.03.2025.')).toBe('12.03.2025');
    expect(number('2025-03-12', 'Date 2025-03-12')).toBe('2025-03-12');
    expect(number('12', 'Date 12.03.2025')).toBeNull();
    expect(number('2025', 'Date 12.03.2025')).toBeNull();
  });

  it('number: the next place is tried after a refused one', () => {
    expect(findValue('5', doc('-5 and 15', 'or 5'), NONE)?.place).toMatchObject({
      line: 2,
      from: 3,
    });
    const result = check(doc('1,50'), ['Price'], [{ lines: [1], cells: ['50'] }]);
    expect(result.notices.value_not_in_document).toBe(1);
  });
});

describe('the limits', () => {
  const names = (count: number, length = 3) =>
    Array.from({ length: count }, (_, at) => `c${at}`.padEnd(length, 'x'));

  it('limit: 50 columns a table, one below, at and above', () => {
    for (const count of [49, 50, 51]) {
      const result = opening(doc('x'), [{ name: 'T', columns: names(count) }]);
      expect(result.tables[0]?.columns).toHaveLength(Math.min(count, 50));
      expect(result.notices.columns_over_limit ?? 0).toBe(Math.max(0, count - 50));
    }
    const shown = doc(names(51).join(' | '));
    const row = { lines: [1], cells: names(51) };
    const result = check(shown, names(51), [row], [table()]);
    expect(Object.keys(result.rows[0]?.cells ?? {})).toHaveLength(50);
    expect(result.notices.columns_over_limit).toBe(1);
  });

  it('limit: 50 tables, one below, at and above', () => {
    for (const count of [49, 50, 51]) {
      const answered = names(count).map((name) => ({ name, columns: ['a'] }));
      const result = opening(doc('x'), answered);
      expect(result.tables).toHaveLength(Math.min(count, 50));
      expect(result.notices.columns_over_limit ?? 0).toBe(Math.max(0, count - 50));
    }
    const fifty = names(50).map((name, at) => ({ id: `t${at + 1}`, name, columns: ['a'] }));
    const result = check(doc('v'), ['a'], [{ lines: [1], cells: ['v'] }], fifty, 'more');
    expect(result.tables).toHaveLength(50);
    expect(result.rows).toEqual([]);
    expect(result.notices.columns_over_limit).toBe(1);
  });

  it('limit: 8,000 characters of all names, one below, at and above', () => {
    // 98 column names and one table name of 80 characters and `Table 1` make 7,927 characters.
    const full = [
      { id: 't1', name: 'Table 1', columns: names(49, 80) },
      { id: 't2', name: 'n'.repeat(80), columns: names(49, 80) },
    ];
    const used = 7 + 80 + 98 * 80;
    for (const over of [-1, 0, 1]) {
      const column = 'z'.repeat(LIMITS.namesCharsInAll - used + over);
      const result = check(doc('v'), [column], [{ lines: [1], cells: ['v'] }], full, 't2');
      expect(result.rows).toHaveLength(over > 0 ? 0 : 1);
      expect(result.notices.columns_over_limit ?? 0).toBe(over > 0 ? 1 : 0);
    }
  });

  it('limit: 80 characters of a name, one below, at and above', () => {
    for (const length of [79, 80, 81]) {
      const word = 'n'.repeat(length);
      const fromModel = opening(doc('x'), [{ name: word, columns: [word] }]);
      expect(fromModel.tables[0]?.columns[0]).toHaveLength(Math.min(length, 80));
      const written = opening(doc(word), [{ name: word, columns: [word] }]);
      expect(written.tables[0]?.name).toHaveLength(Math.min(length, 80));
      expect(written.tables[0]?.columns[0]).toHaveLength(Math.min(length, 80));
      expect(written.notices).toEqual({});
    }
  });

  it('limit: 8 lines a row, one below, at and above', () => {
    const shown = doc(...names(9));
    for (const count of [7, 8, 9]) {
      const lines = Array.from({ length: count }, (_, at) => at + 1);
      const result = check(shown, ['a'], [{ lines, cells: ['c0x'] }]);
      expect(result.rows).toHaveLength(count > 8 ? 0 : 1);
      expect(result.notices.row_shape ?? 0).toBe(count > 8 ? 1 : 0);
    }
  });
});
