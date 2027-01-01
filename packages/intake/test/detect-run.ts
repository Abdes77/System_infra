// The rules R1 to R14 of `detectColumns`, one test per case, against the package entry.
// `detect.test.ts` (happy-dom) and `detect.node.test.ts` (node) both call this, so the two
// environments run the same cases; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { type ColumnProfile, detectColumns, type SourceTable } from '../src/index.ts';

type Cells = (string | null)[];
type Format = ColumnProfile['format'];
interface Case {
  title: string;
  cells: Cells;
  kind: ColumnProfile['kind'];
  format?: Format;
  confidence?: number;
}

const table = (...columns: Cells[]): SourceTable => ({
  name: 'table',
  columns: columns.map((_, c) => `column ${c}`),
  rows: Array.from({ length: Math.max(0, ...columns.map((cells) => cells.length)) }, (_, r) =>
    columns.map((cells) => cells[r] ?? null),
  ),
});
const profile = (cells: Cells, sampleRows?: number) =>
  detectColumns(table(cells), sampleRows === undefined ? {} : { sampleRows })[0] as ColumnProfile;
/** `count` times the cells, one after the other. */
const times = (count: number, ...cells: string[]): string[] =>
  Array.from({ length: count }, () => cells).flat();
const make = (count: number, cell: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => cell(i));
/** `reading` cells of 100 that read, the others words that are all different. */
const outOf100 = (reading: number, cell: string) => [
  ...times(reading, cell),
  ...make(100 - reading, (i) => `nothing ${'x'.repeat(i + 1)}`),
];

const CASES: Case[] = [
  // ---- R2: the first kind that holds
  { title: 'R2: no filled cell is empty', cells: [null, '', '  '], kind: 'empty' },
  {
    title: 'R2: dates that are all different are dates, not identifiers',
    cells: ['2024-06-05', '2024-06-06'],
    kind: 'date',
    format: { date: 'yyyy-MM-dd' },
  },
  {
    title: 'R2: few numbers, often repeated, are numbers, not a choice',
    cells: times(10, '10', '20'),
    kind: 'number',
    format: { decimal: '.' },
  },
  {
    title: 'R2: yes and no go before a choice',
    cells: times(10, 'yes', 'no'),
    kind: 'boolean',
    format: { trueValues: ['yes'], falseValues: ['no'] },
  },
  {
    title: 'R2: 95 of 100 cells are enough',
    cells: outOf100(95, 'a@example.com'),
    kind: 'email',
    confidence: 0.95,
  },
  { title: 'R2: 94 of 100 cells are not', cells: outOf100(94, 'a@example.com'), kind: 'choice' },

  // ---- R4: length first
  {
    title: 'R4: an email address of 254 characters reads',
    cells: [`${'a'.repeat(242)}@example.com`],
    kind: 'email',
  },
  {
    title: 'R4: one of 255 does not',
    cells: [`${'a'.repeat(243)}@example.com`],
    kind: 'text',
  },
  {
    title: 'R4: a number of 64 characters reads',
    cells: times(2, `1.${'0'.repeat(62)}`),
    kind: 'number',
    format: { decimal: '.' },
  },
  { title: 'R4: one of 65 does not', cells: times(2, `1.${'0'.repeat(63)}`), kind: 'text' },
  {
    title: 'R4: an identifier of 64 characters reads',
    cells: [`A1${'b'.repeat(62)}`, 'A2'],
    kind: 'identifier',
  },
  { title: 'R4: one of 65 does not', cells: [`A1${'b'.repeat(63)}`, 'A2'], kind: 'text' },
  {
    title: 'R4: a web address of more than 2,000 characters does not read',
    cells: [`https://example.com/${'a'.repeat(1981)}`],
    kind: 'longText',
  },

  // ---- R5: boolean
  ...(
    [
      ['true', 'false'],
      ['yes', 'no'],
      ['y', 'n'],
      ['ja', 'nej'],
      ['j', 'n'],
      ['sant', 'falskt'],
    ] as const
  ).map(
    ([yes, no]): Case => ({
      title: `R5: ${yes}/${no}, in any case`,
      cells: [yes.toUpperCase(), no, yes, no.toUpperCase()],
      kind: 'boolean',
      format: { trueValues: [yes], falseValues: [no] },
    }),
  ),
  { title: 'R5: only n is no answer', cells: times(4, 'n'), kind: 'text' },
  {
    title: 'R5: only no is one',
    cells: times(4, 'no'),
    kind: 'boolean',
    format: { trueValues: ['yes'], falseValues: ['no'] },
  },
  {
    title: 'R5: n is not read next to yes',
    cells: times(4, 'yes', 'n'),
    kind: 'text',
  },
  {
    title: 'R5: two pairs in one column give both, in the order of the pairs',
    cells: ['ja', 'no', 'nej', 'yes'],
    kind: 'boolean',
    format: { trueValues: ['yes', 'ja'], falseValues: ['no', 'nej'] },
  },
  {
    title: 'R5: 1 and 0 are numbers',
    cells: times(5, '1', '0'),
    kind: 'number',
    format: { decimal: '.' },
  },

  // ---- R6: email and url
  {
    title: 'R6: email addresses',
    cells: ['anna.berg@example.com', 'A+b@sub.example.co.uk', 'å@example.se'],
    kind: 'email',
  },
  ...['a@b', '@b.se', 'a@.se', 'a@b.', 'a b@c.se', 'a@b@c.se'].map(
    (cell): Case => ({ title: `R6: ${cell} is no email address`, cells: [cell], kind: 'text' }),
  ),
  {
    title: 'R6: web addresses with a scheme or www.',
    cells: ['http://example.test', 'HTTPS://example.com/a?b=c#d', 'www.example.museum'],
    kind: 'url',
  },
  {
    title: 'R6: bare hosts, with or without a path',
    cells: ['example.com', 'my-shop.example.se/start', 'Example.NU'],
    kind: 'url',
  },
  { title: 'R6: anna.berg is no web address', cells: ['anna.berg', 'bo.ek'], kind: 'text' },
  { title: 'R6: a scheme alone is none', cells: ['https://', 'www.'], kind: 'text' },
  { title: 'R6: nor one with a space', cells: ['www.example.com now'], kind: 'text' },

  // ---- R7: dates
  ...(
    [
      ['2024-06-25', 'yyyy-MM-dd'],
      ['2024/6/5', 'yyyy/MM/dd'],
      ['2024.12.31', 'yyyy.MM.dd'],
      ['25/06/2024', 'dd/MM/yyyy'],
      ['25.6.2024', 'dd.MM.yyyy'],
      ['06-25-2024', 'MM-dd-yyyy'],
      ['25/06/24', 'dd/MM/yy'],
      ['6/25/24', 'MM/dd/yy'],
      ['99-06-25', 'yy-MM-dd'],
      ['5 June 2024', 'd MMM yyyy'],
      ['5 maj 2024', 'd MMM yyyy'],
      ['05-OKT.-2024', 'd-MMM-yyyy'],
      ['5 sept. 24', 'd MMM yy'],
      ['5-Dec-24', 'd-MMM-yy'],
      ['August 5, 2024', 'MMM d, yyyy'],
      ['Mars 5 2024', 'MMM d yyyy'],
    ] as const
  ).map(
    ([cell, date]): Case => ({
      title: `R7: ${cell} is ${date}`,
      cells: [cell, cell],
      kind: 'date',
      format: { date },
    }),
  ),
  ...['2023-02-29', '31.04.2024', '2024-13-01', '2024-00-10', '5 foo 2024', '1.2-2024'].map(
    (cell): Case => ({ title: `R7: ${cell} is no date`, cells: [cell, cell], kind: 'text' }),
  ),
  {
    title: 'R7: eight digits in a row are a number',
    cells: times(2, '20240605'),
    kind: 'number',
    format: { decimal: '.' },
  },

  // ---- R8: which order
  {
    title: 'R8: one day above 12 settles day first',
    cells: ['05/06/2024', '07/08/2024', '13/01/2024'],
    kind: 'date',
    format: { date: 'dd/MM/yyyy' },
  },
  {
    title: 'R8: one day above 12 settles month first',
    cells: ['05/06/2024', '07/08/2024', '01/13/2024'],
    kind: 'date',
    format: { date: 'MM/dd/yyyy' },
  },
  ...['/', '.', '-'].map((sign): Case => {
    const both = [`dd${sign}MM${sign}yyyy`, `MM${sign}dd${sign}yyyy`];
    return {
      title: `R8: with ${sign} nothing above 12 leaves both orders`,
      cells: [`05${sign}06${sign}2024`, `07${sign}08${sign}2024`],
      kind: 'date',
      format: { date: both[0] as string, dateAlternatives: both },
    };
  }),
  {
    title: 'R8: three parts of two digits with - leave three orders',
    cells: ['05-06-07', '01-02-03'],
    kind: 'date',
    format: { date: 'dd-MM-yy', dateAlternatives: ['dd-MM-yy', 'MM-dd-yy', 'yy-MM-dd'] },
  },
  {
    title: 'R8: two of the three when one is ruled out',
    cells: ['05-13-07', '10-12-08'],
    kind: 'date',
    format: { date: 'MM-dd-yy' },
  },
  {
    title: 'R8: day first and year first can stay open together',
    cells: ['24-06-05', '23-07-08'],
    kind: 'date',
    format: { date: 'dd-MM-yy', dateAlternatives: ['dd-MM-yy', 'yy-MM-dd'] },
  },
  {
    title: 'R8: year first leaves nothing open',
    cells: ['2024-06-05', '2024-07-08'],
    kind: 'date',
    format: { date: 'yyyy-MM-dd' },
  },
  {
    title: 'R8: a column in two shapes has no pattern that reads it',
    cells: times(3, '2024-06-05', '5 Jun 2024'),
    kind: 'text',
  },

  // ---- R9: dateTime
  ...(
    [
      ['2024-06-25 14:03', 'yyyy-MM-dd HH:mm'],
      ['2024-06-25T14:03:59', "yyyy-MM-dd'T'HH:mm:ss"],
      ['25/06/2024, 14:03', 'dd/MM/yyyy, HH:mm'],
      ['6/25/2024 2:03 PM', 'MM/dd/yyyy h:mm a'],
      ['Jun 25, 2024, 12:03:59 am', 'MMM d, yyyy, h:mm:ss a'],
      ['25 juni 2024 09:00', 'd MMM yyyy HH:mm'],
      ['2024-06-25T14:03:59.123Z', "yyyy-MM-dd'T'HH:mm:ss"],
      ['2024-06-25 14:03:59+01:00', 'yyyy-MM-dd HH:mm:ss'],
      ['2024-06-25T14:03+0100', "yyyy-MM-dd'T'HH:mm"],
      ['2024-06-25T14:03-05', "yyyy-MM-dd'T'HH:mm"],
    ] as const
  ).map(
    ([cell, date]): Case => ({
      title: `R9: ${cell} is ${date}`,
      cells: [cell, cell],
      kind: 'dateTime',
      format: { date },
    }),
  ),
  {
    title: 'R9: an open order lists both, with the time',
    cells: ['05/06/2024 10:00', '07/08/2024 11:00'],
    kind: 'dateTime',
    format: {
      date: 'dd/MM/yyyy HH:mm',
      dateAlternatives: ['dd/MM/yyyy HH:mm', 'MM/dd/yyyy HH:mm'],
    },
  },
  ...['2024-06-25 24:00', '2024-06-25 10:60', '2024-06-25 13:00 PM', '2024-02-30 10:00'].map(
    (cell): Case => ({ title: `R9: ${cell} is none`, cells: [cell, cell], kind: 'text' }),
  ),
  {
    title: 'R9: dates with and without a time are neither',
    cells: times(3, '2024-06-05', '2024-06-05 10:00'),
    kind: 'text',
  },

  // ---- R10: numbers
  ...(
    [
      ['1234.5', { decimal: '.' }],
      ['1234,5', { decimal: ',' }],
      ['1.2', { decimal: '.' }],
      ['1 234,50', { decimal: ',', thousands: ' ' }],
      ['1\u00a0234\u202f567', { decimal: ',', thousands: ' ' }],
      ['1 234.50', { decimal: '.', thousands: ' ' }],
      ['1,234.50', { decimal: '.', thousands: ',' }],
      ['1,234,567', { decimal: '.', thousands: ',' }],
      ['1.234,50', { decimal: ',', thousands: '.' }],
      ['1.234.567', { decimal: ',', thousands: '.' }],
      ["1'234.50", { decimal: '.', thousands: "'" }],
      ['1\u2019234,50', { decimal: ',', thousands: "'" }],
      ['1234', { decimal: '.' }],
      ['-0.5', { decimal: '.' }],
      ['\u221212,5', { decimal: ',' }],
      ['+12.5', { decimal: '.' }],
      ['(1,234.50)', { decimal: '.', thousands: ',' }],
    ] as const
  ).map(
    ([cell, format]): Case => ({
      title: `R10: ${cell} is a number with ${JSON.stringify(format)}`,
      cells: [cell, cell],
      kind: 'number',
      format,
    }),
  ),
  { title: 'R10: 1,234 alone leaves the signs open', cells: ['1,234', '5,678'], kind: 'number' },
  { title: 'R10: 1.234 alone too', cells: ['1.234', '12', '5.678'], kind: 'number' },
  {
    title: 'R10: one cell that settles it is enough',
    cells: ['1,234', '5,678', '1,234,567'],
    kind: 'number',
    format: { decimal: '.', thousands: ',' },
  },
  {
    title: 'R10: numbers with and without grouping are one format',
    cells: ['950', '1 250', '12000'],
    kind: 'number',
    format: { decimal: ',', thousands: ' ' },
  },
  ...['0123', '0 123', '1 23', '1234 567', '1e5', '50 %', '.5', '5.', '(-5)', '--5', '1,2.3'].map(
    (cell): Case => ({ title: `R10: ${cell} is no number`, cells: [cell, cell], kind: 'text' }),
  ),

  // ---- R11: money
  ...(
    [
      ['€1,234.50', { decimal: '.', thousands: ',', currency: 'EUR' }],
      ['£ 12.50', { decimal: '.', currency: 'GBP' }],
      ['1 250,50 SEK', { decimal: ',', thousands: ' ', currency: 'SEK' }],
      ['USD 100', { decimal: '.', currency: 'USD' }],
      ['$99.95', { decimal: '.', currency: '$' }],
      ['¥5000', { decimal: '.', currency: '¥' }],
      ['125 000 kr', { decimal: ',', thousands: ' ', currency: 'kr' }],
      ['kr. 99,50', { decimal: ',', currency: 'kr' }],
      ['500:-', { decimal: '.', currency: 'kr' }],
      ['($5.50)', { decimal: '.', currency: '$' }],
      ['-£5.50', { decimal: '.', currency: 'GBP' }],
      ['£-5.50', { decimal: '.', currency: 'GBP' }],
    ] as const
  ).map(
    ([cell, format]): Case => ({
      title: `R11: ${cell} is an amount in ${format.currency}`,
      cells: [cell, cell],
      kind: 'money',
      format,
    }),
  ),
  {
    title: 'R11: a sign and its ISO code are that one currency',
    cells: ['€5.50', '6.50 EUR'],
    kind: 'money',
    format: { decimal: '.', currency: 'EUR' },
  },
  {
    title: 'R11: kr next to NOK is NOK',
    cells: ['5,50 kr', '6,50 NOK'],
    kind: 'money',
    format: { decimal: ',', currency: 'NOK' },
  },
  {
    title: 'R11: kr, kr. and :- are one sign',
    cells: ['500:-', '600 kr', '700 kr.'],
    kind: 'money',
    format: { decimal: '.', currency: 'kr' },
  },
  {
    title: 'R11: a mix of currencies names none',
    cells: ['5.50 EUR', '6.50 USD', '£7.50'],
    kind: 'money',
    format: { decimal: '.' },
  },
  {
    title: 'R11: an open decimal sign keeps the currency',
    cells: ['£1,250', '£3,500'],
    kind: 'money',
    format: { currency: 'GBP' },
  },
  {
    title: 'R11: half of the cells with a mark are enough',
    cells: ['5.50 EUR', '6.50'],
    kind: 'money',
    format: { decimal: '.', currency: 'EUR' },
  },
  {
    title: 'R11: less than half are not',
    cells: ['5.50 EUR', '6.50', '7.50'],
    kind: 'text',
  },
  {
    title: 'R11: three capitals that are no currency are no mark',
    cells: ['100 ABC', '200 ABC'],
    kind: 'text',
  },

  {
    title: 'R11: codes whose letters happen to be a currency are no amounts',
    cells: ['TOP-1041', 'CUP-1042', 'CUP-1043'],
    kind: 'identifier',
  },
  {
    title: 'R11: nor when they are repeated',
    cells: times(5, 'CUP-1041', 'CUP-1042'),
    kind: 'choice',
  },
  {
    title: 'R11: a minus after the ISO code of an amount stays one',
    cells: ['USD-5.00', 'USD 7.50', 'USD-6'],
    kind: 'money',
    format: { decimal: '.', currency: 'USD' },
  },

  // ---- R12: telephone numbers
  ...[
    '+46 70 174 06 05',
    '+44 7700 900692',
    '0046 8 465 004 00',
    '0113 496 0167',
    '08-465 004 00',
    '(0113) 496 0167',
    '(212) 555-0142',
    '212-555-0142',
    '212.555.0142',
  ].map((cell): Case => ({ title: `R12: ${cell} reads`, cells: [cell, cell], kind: 'phone' })),
  {
    title: 'R12: 556677-8899 is a code',
    cells: ['556677-8899', '556677-8900'],
    kind: 'identifier',
  },
  {
    title: 'R12: ten digits without a zero in front are a number',
    cells: times(2, '5566778899'),
    kind: 'number',
    format: { decimal: '.' },
  },
  {
    title: 'R12: 0.9134567 is a decimal number',
    cells: ['0.9134567', '0.8123456'],
    kind: 'number',
    format: { decimal: '.' },
  },
  {
    title: 'R12: nor is one with a minus or in brackets a telephone number',
    cells: ['-0.1277583', '-0.1419072', '(0.1277583)'],
    kind: 'number',
    format: { decimal: '.' },
  },
  {
    title: 'R12: dates in two shapes are no telephone numbers',
    cells: times(3, '05/06/2024', '05-06-2024'),
    kind: 'text',
  },
  {
    title: 'R12: nor are dates no calendar has',
    cells: ['0999-01-01', '0999-01-01'],
    kind: 'text',
  },
  ...['+46 1', '+999 123 456 78', '0000000000', '0123 456', '012345678901'].map(
    (cell): Case => ({ title: `R12: ${cell} does not`, cells: [cell, cell], kind: 'text' }),
  ),

  // ---- R13: identifiers
  {
    title: 'R13: whole numbers, all different, keep the way to a number field',
    cells: ['1001', '1002', '1003'],
    kind: 'identifier',
    format: { decimal: '.' },
  },
  {
    title: 'R13: codes, all different',
    cells: ['C-1041', 'åäö_7', '2024/17', '#5', 'a.1:b'],
    kind: 'identifier',
  },
  {
    title: 'R13: digits with a leading zero are codes',
    cells: ['00123', '00124'],
    kind: 'identifier',
  },
  { title: 'R13: 1.2.3 is a code', cells: ['1.2.3', '1.2.4'], kind: 'identifier' },
  { title: 'R13: one cell is not enough', cells: ['C-1041'], kind: 'text' },
  { title: 'R13: a repeated code is none', cells: ['C-1', 'C-2', 'C-2'], kind: 'text' },
  { title: 'R13: a code has a digit', cells: ['ABC', 'C-1'], kind: 'text' },
  { title: 'R13: and no space', cells: ['C 1', 'C 2'], kind: 'text' },
  ...(
    [
      ['1234.50 and 99.95', ['1234.50', '99.95'], { decimal: '.' }],
      ['1234,50 and 99,95', ['1234,50', '99,95'], { decimal: ',' }],
      ['-5.00 among whole numbers', ['-5.00', '7', '8'], { decimal: '.' }],
      ['-5 among whole numbers', ['-5', '7', '8'], { decimal: '.' }],
      ['1,234.50 and 7', ['1,234.50', '7'], { decimal: '.', thousands: ',' }],
      ['1.234,50 and 7', ['1.234,50', '7'], { decimal: ',', thousands: '.' }],
      ['1.2 and 1.3', ['1.2', '1.3'], { decimal: '.' }],
      ['(5) and 6', ['(5)', '6'], { decimal: '.' }],
      ['1.234 and 1.235, although they stay open,', ['1.234', '1.235'], undefined],
    ] as const
  ).map(
    ([what, cells, format]): Case => ({
      title: `R13: ${what} are amounts, not identifiers`,
      cells: [...cells],
      kind: 'number',
      ...(format === undefined ? {} : { format }),
    }),
  ),

  // ---- R14: texts
  { title: 'R14: 255 characters are a text', cells: ['x'.repeat(255)], kind: 'text' },
  { title: 'R14: 256 are a long one', cells: ['x'.repeat(256), 'short'], kind: 'longText' },
  { title: 'R14: a line break makes a long one', cells: ['a', 'b\nc'], kind: 'longText' },
  {
    title: 'R14: 20 values five times each are a choice',
    cells: times(5, ...make(20, (i) => `value ${'x'.repeat(i)}`)),
    kind: 'choice',
  },
  {
    title: 'R14: 21 values are not',
    cells: times(5, ...make(21, (i) => `value ${'x'.repeat(i)}`)),
    kind: 'text',
  },
  {
    title: 'R14: nor values used fewer than five times',
    cells: times(5, 'open', 'closed').slice(1),
    kind: 'text',
  },
  {
    title: 'R14: a value of 60 characters may be one',
    cells: times(5, 'x'.repeat(60)),
    kind: 'choice',
  },
  { title: 'R14: one of 61 may not', cells: times(5, 'x'.repeat(61)), kind: 'text' },
  ...[';', '|', ','].map(
    (separator): Case => ({
      title: `R14: lists with ${separator}`,
      cells: times(5, `red${separator} blue`, 'red', `blue${separator}green${separator}`),
      kind: 'multiChoice',
      format: { separator },
    }),
  ),
  {
    title: 'R14: ; goes before ,',
    cells: times(5, 'red, dark;blue', 'blue'),
    kind: 'multiChoice',
    format: { separator: ';' },
  },
  {
    title: 'R14: Stockholm, Sweden is one value',
    cells: times(5, 'Stockholm, Sweden', 'Oslo, Norway'),
    kind: 'choice',
  },
];

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerDetectTests(windowType: 'object' | 'undefined'): void {
  const inEnvironment = (): void => {
    expect(typeof window).toBe(windowType);
  };

  describe('detectColumns, one column at a time', () => {
    it.each(CASES)('$title', ({ cells, kind, format, confidence = 1 }) => {
      inEnvironment();
      const found = profile(cells);
      expect({ kind: found.kind, format: found.format }).toEqual({ kind, format });
      expect(found.confidence).toBe(confidence);
      expect('format' in found).toBe(format !== undefined);
    });
  });

  describe('detectColumns, the profile', () => {
    it('R1: one profile per column, with its index and name', () => {
      inEnvironment();
      const profiles = detectColumns(table(['a'], [null], ['1']));
      expect(profiles.map(({ index, name }) => [index, name])).toEqual([
        [0, 'column 0'],
        [1, 'column 1'],
        [2, 'column 2'],
      ]);
      expect(profiles[1]).toEqual({
        index: 1,
        name: 'column 1',
        filled: 0,
        distinct: 0,
        kind: 'empty',
        confidence: 1,
        examples: [],
      });
      expect(detectColumns(table())).toEqual([]);
    });

    it('R1: cells are trimmed, blank ones are empty', () => {
      inEnvironment();
      const found = profile([' a ', 'a', '\t', '', null, 'b\n']);
      expect(found).toMatchObject({ filled: 3, distinct: 2, kind: 'text', examples: ['a', 'b'] });
    });

    it('R1: the sample is spread over the filled cells', () => {
      inEnvironment();
      const cells = make(10, (i) => `cell ${'x'.repeat(i)}`).flatMap((cell) => [null, cell]);
      const found = profile(cells, 4);
      // floor(i · 10 / 4): 0, 2, 5, 7.
      expect(found.examples).toEqual(['cell', 'cell xx', 'cell xxxxx', 'cell xxxxxxx']);
      expect(found).toMatchObject({ filled: 10, distinct: 4 });
      expect(profile(cells, 10).distinct).toBe(10);
    });

    it('R1: 1,000 cells are looked at unless a whole number above 0 is given', () => {
      inEnvironment();
      // Every other cell reads: in a sample of 1,000 of the 2,000 only those are looked at.
      const cells = make(2000, (i) => (i % 2 === 0 ? '2024-06-25' : 'word'));
      for (const size of [undefined, 1000, 0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(profile(cells, size)).toMatchObject({ filled: 2000, distinct: 1, kind: 'date' });
      }
      expect(profile(cells, 2000)).toMatchObject({ distinct: 2, kind: 'choice' });
    });

    it('R1: distinct stops at 1,000, what is all different is still seen', () => {
      inEnvironment();
      const cells = make(1500, (i) => `C-${i}`);
      expect(profile(cells, 1500)).toMatchObject({ distinct: 1000, kind: 'identifier' });
      expect(profile([...cells.slice(1), 'C-1'], 1500).kind).toBe('text');
    });

    it('R1: at most five different examples, cut to 80 without splitting a pair', () => {
      inEnvironment();
      const long = `${'x'.repeat(79)}\u{1f600}tail`;
      const even = `${'y'.repeat(78)}\u{1f600}tail`;
      const found = profile([long, long, even, 'z'.repeat(81), 'a', 'b', 'c']);
      expect(found.examples).toEqual([
        'x'.repeat(79),
        `${'y'.repeat(78)}\u{1f600}`,
        'z'.repeat(80),
        'a',
        'b',
      ]);
    });

    it('R1: short rows, holes and foreign values are empty cells, nothing throws', () => {
      inEnvironment();
      const broken = {
        name: 'broken',
        columns: ['', 'a', 'a'],
        rows: [['x'], undefined, ['y', 7, 'z'], new Array(3), null],
      } as unknown as SourceTable;
      expect(detectColumns(broken).map(({ filled, kind }) => [filled, kind])).toEqual([
        [2, 'text'],
        [0, 'empty'],
        [1, 'text'],
      ]);
    });

    it('R3: the confidence has four decimals', () => {
      inEnvironment();
      const cells = [...times(29, 'a@example.com'), 'none'];
      expect(profile(cells)).toMatchObject({ kind: 'email', confidence: 0.9667 });
    });

    it('R3: kinds without a share have the confidence 1 and no format', () => {
      inEnvironment();
      for (const cells of [['Anna', 'Bo'], times(5, 'open'), ['C-1', 'C-2'], ['a\nb']]) {
        const found = profile(cells);
        expect(found.confidence).toBe(1);
        expect(Object.keys(found)).not.toContain('format');
      }
    });

    it('R4: hostile cells are read in linear time', () => {
      inEnvironment();
      const n = 200_000;
      const cells = [
        '1'.repeat(n),
        '1 111'.repeat(n / 5),
        `a@${'.'.repeat(n)}`,
        'a.'.repeat(n / 2),
      ];
      cells.push('('.repeat(n), `www.${'a'.repeat(n)} `, '1-'.repeat(n / 2), 'kr'.repeat(n / 2));
      const from = performance.now();
      for (const cell of cells) expect(profile([`${cell}x`]).kind).toBe('longText');
      expect(performance.now() - from).toBeLessThan(2000);
    });

    it('the same table twice gives equal profiles and stays as it was', () => {
      inEnvironment();
      const columns = CASES.map(({ cells }) => cells);
      const source = table(...columns);
      const before = structuredClone(source);
      const first = detectColumns(source);
      expect(detectColumns(source)).toEqual(first);
      expect(source).toEqual(before);
    });
  });
}
