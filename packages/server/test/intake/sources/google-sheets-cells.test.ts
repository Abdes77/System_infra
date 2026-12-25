// The pure part of the source `google_sheets`, as tables. The expected values are written out by
// hand; nothing here is computed by the code under test.
import { describe, expect, it } from 'vitest';
import type { SheetCell } from '../../../src/connectors/types/google.ts';
import { joinFields } from '../../../src/intake/sources/cells.ts';
import {
  currencyOf,
  fullerRows,
  headerOf,
  headerText,
  readLink,
  sheetCell,
  sheetFields,
} from '../../../src/intake/sources/google-sheets-cells.ts';

const ID = '1AbC-dEf_GhIjKlMnOpQrStUvWxYz0123456789abcd';
const STOCKHOLM = 'Europe/Stockholm';

const text = (v: string): SheetCell => ({ v });
const num = (v: number, f?: string, t?: string, p?: string): SheetCell => ({
  v,
  ...(f !== undefined && { f }),
  ...(t !== undefined && { t }),
  ...(p !== undefined && { p }),
});
/** Values no caller should pass, for "none throws on any input". */
const ODD: unknown[] = [
  undefined,
  null,
  0,
  7n,
  {},
  [],
  [null],
  'x',
  Symbol('x'),
  [Symbol('x')],
  Object.create(null),
  { toString: null, valueOf: null },
];
/**
 * Milliseconds one call takes: the shortest of five runs, since a slow expression is slow each time
 * and a pause of the machine is not.
 */
const took = (run: () => unknown): number =>
  Math.min(
    ...Array.from({ length: 5 }, () => {
      const from = performance.now();
      run();
      return performance.now() - from;
    }),
  );

describe('links', () => {
  it.each([
    ['a bare id', ID],
    ['a bare id with spaces around', `  ${ID}\n`],
    ['https', `https://docs.google.com/spreadsheets/d/${ID}`],
    ['http', `http://docs.google.com/spreadsheets/d/${ID}/`],
    ['no scheme', `docs.google.com/spreadsheets/d/${ID}`],
    ['the edit page with a tab', `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=12`],
    ['a query', `https://docs.google.com/spreadsheets/d/${ID}?usp=sharing`],
    ['a fragment', `https://docs.google.com/spreadsheets/d/${ID}#gid=0`],
    ['a second account', `https://docs.google.com/spreadsheets/u/1/d/${ID}/edit`],
  ])('takes %s', (_name, link) => {
    expect(readLink(link)).toBe(ID);
  });

  it('takes an id of 20 and of 128 characters', () => {
    expect(readLink('a'.repeat(20))).toBe('a'.repeat(20));
    expect(readLink('a'.repeat(128))).toBe('a'.repeat(128));
  });

  it.each([
    ['nothing', ''],
    ['an id of 19 characters', 'a'.repeat(19)],
    ['an id of 129 characters', 'a'.repeat(129)],
    ['an id of 129 characters in a link', `docs.google.com/spreadsheets/d/${'a'.repeat(129)}`],
    ['a published sheet', `https://docs.google.com/spreadsheets/d/e/2PACX-${ID}/pubhtml`],
    ['a Drive link', `https://drive.google.com/file/d/${ID}/view`],
    ['a Drive open link', `https://drive.google.com/open?id=${ID}`],
    ['a document', `https://docs.google.com/document/d/${ID}`],
    ['another host', `https://example.com/spreadsheets/d/${ID}`],
    ['a user name in the address', `https://docs.google.com@evil.example/spreadsheets/d/${ID}`],
    ['a user name before the host', `https://me@docs.google.com/spreadsheets/d/${ID}`],
    ['a longer host', `https://docs.google.com.evil.example/spreadsheets/d/${ID}`],
    ['a look-alike host', `https://docs.g00gle.com/spreadsheets/d/${ID}`],
    ['a host that ends alike', `https://evildocs.google.com/spreadsheets/d/${ID}`],
    ['the link in another', `https://example.com/?u=https://docs.google.com/spreadsheets/d/${ID}`],
    ['another scheme', `ftp://docs.google.com/spreadsheets/d/${ID}`],
    ['text after the id', `docs.google.com/spreadsheets/d/${ID} and more`],
  ])('refuses %s', (_name, link) => {
    expect(readLink(link)).toBeNull();
  });

  it('never throws and is quick on long text', () => {
    for (const odd of ODD.filter((one) => one !== 'x')) {
      expect(readLink(odd as string)).toBeNull();
    }
    for (const long of [
      'a'.repeat(100_000),
      `docs.google.com/spreadsheets/u/${'1'.repeat(100_000)}`,
      `docs.google.com/spreadsheets/d/${ID}/${'\n'.repeat(100_000)}`,
    ]) {
      expect(took(() => readLink(long))).toBeLessThan(50);
    }
  });
});

describe('header', () => {
  const two = [text('Namn'), text('E-post')];

  it.each([
    ['the first row', [two, [text('a'), text('b')]], { index: 0, sure: true }],
    ['a row below a title', [[text('Kunder')], [], two], { index: 2, sure: true }],
    ['a row with an error and a value', [[{ e: 'N_A' }, num(0)]], { index: 0, sure: true }],
    ['false and 0', [[{ v: false }, num(0)]], { index: 0, sure: true }],
    ['the only column', [[null], [text('Namn')], [text('Anna')]], { index: 1, sure: false }],
    ['empty text is not filled', [[text(''), text('')], [text('a')]], { index: 1, sure: false }],
    ['no filled cell', [[], [null, text('')]], null],
    ['no rows', [], null],
  ])('finds %s', (_name, rows, expected) => {
    expect(headerOf(rows as (SheetCell | null)[][])).toEqual(expected);
  });

  it.each([
    [
      'a title of two cells',
      [two, [text('a'), text('b'), text('c')], [text('x'), num(1), num(2)]],
      2,
    ],
    ['rows as wide as the header', [two, two, [text('a')], []], 0],
    ['empty text beyond the header', [two, [...two, text(''), null]], 0],
    ['an error beyond the header', [two, [...two, { e: 'N_A' }]], 1],
    ['a header of one cell', [[text('Namn')], [text('Anna')], two], 1],
    ['no rows', [two], 0],
  ])('counts the rows below that are fuller: %s', (_name, rows, expected) => {
    const [header = [], ...below] = rows as (SheetCell | null)[][];
    expect(fullerRows(header, below)).toBe(expected);
  });

  it.each([
    ['the shown form', num(5, ' 5 kr '), '5 kr'],
    ['text without a shown form', text('  Namn '), 'Namn'],
    ['a number without a shown form', num(2026), '2026'],
    ['a boolean', { v: true }, 'true'],
    ['text to be cleaned', { v: 'x', f: 'Na\u0000mn' }, 'Namn'],
    ['an error', { e: 'REF' }, ''],
    ['nothing', null, ''],
  ])('reads %s', (_name, cell, expected) => {
    expect(headerText(cell as SheetCell | null)).toBe(expected);
  });

  it('never throws', () => {
    for (const odd of ODD) {
      expect(() => headerOf(odd as never)).not.toThrow();
      expect(() => headerText(odd as never)).not.toThrow();
      expect(() => fullerRows(odd as never, odd as never)).not.toThrow();
    }
  });
});

describe('fields', () => {
  const rowNumber = {
    key: 'row_number',
    column: 'row_number',
    label: 'row_number',
    custom: false,
    type: 'number',
  };
  const custom = (key: string, label: string, type: string) => ({
    key,
    column: label,
    label,
    custom: true,
    type,
  });

  it('gives one field per column, a currency after money and the row number last', () => {
    const header = [text('Namn'), text('Belopp'), null, text('Namn')];
    const below = [
      [text('Anna'), num(10, '10 kr', 'CURRENCY', '[$kr-41D]'), null, text('b'), text('x')],
    ];
    expect(sheetFields(header, below)).toEqual({
      fields: [
        custom('A', 'Namn', 'text'),
        custom('B', 'Belopp', 'money'),
        custom('B:currency', 'Belopp_currency', 'currency'),
        custom('C', 'column_3', 'text'),
        custom('D', 'Namn', 'text'),
        custom('E', 'column_5', 'text'),
        rowNumber,
      ],
      notices: [],
    });
  });

  it.each([
    ['booleans', [{ v: true }, { v: false }], 'boolean'],
    ['dates', [num(46_083, '', 'DATE'), num(-30, '', 'DATE')], 'date'],
    ['dates and times', [num(46_083.5, '', 'DATE_TIME')], 'dateTime'],
    ['money', [num(1, '', 'CURRENCY')], 'money'],
    ['numbers', [num(1), num(0.25, '25 %', 'PERCENT'), num(2.5, '', 'TIME')], 'number'],
    ['a date outside the years', [num(1e9, '', 'DATE')], 'number'],
    ['times of day', [num(0.375, '09:00', 'TIME')], 'text'],
    ['e-mail addresses', [text('a@example.com'), text('b.c@d.example.se')], 'email'],
    ['an e-mail address with a name', [text('Anna<a@example.com>')], 'text'],
    ['an e-mail address as a link', [text('mailto:a@example.com')], 'text'],
    ['two e-mail addresses', [text('a@example.com;b@example.com')], 'text'],
    ['addresses', [text('https://example.com/a'), text('HTTP://example.com')], 'url'],
    ['text of 255 characters', [text('a'.repeat(255))], 'text'],
    ['text of 256 characters', [text('a'.repeat(256))], 'longText'],
    ['a line break', [text('a\nb')], 'longText'],
    ['one long text among short ones', [text('a'), text('a\r\nb')], 'longText'],
    ['long text and a number', [text('a\nb'), num(1)], 'text'],
    ['phone numbers', [text('08-465 004 00')], 'text'],
    ['a number that keeps its shown form', [num(701_234_567, '0701234567')], 'text'],
    ['a shown form among numbers', [num(701_234_567, '0701234567'), num(5)], 'text'],
    ['a mix', [num(1), text('a')], 'text'],
    ['dates and numbers', [num(46_083, '', 'DATE'), num(1)], 'text'],
    ['errors among numbers', [{ e: 'N_A' }, num(1)], 'number'],
    ['errors only', [{ e: 'LOADING' }], 'text'],
    ['no cell', [null, text('')], 'text'],
  ])('types %s', (_name, cells, type) => {
    const { fields } = sheetFields(
      [text('K')],
      (cells as (SheetCell | null)[]).map((cell) => [cell]),
    );
    expect(fields[0]?.type).toBe(type);
  });

  it('leaves a repeated name to joinFields, which tells the two apart', () => {
    const header = [text('Belopp'), text('Belopp'), text('Belopp_currency'), text('row_number')];
    const page = sheetFields(header, [[num(1, '', 'CURRENCY')]]);
    const { fields } = joinFields([{ items: page.fields, cursor: null }]);
    expect(fields.map((one) => [one.key, one.column])).toEqual([
      ['A', 'Belopp'],
      ['A:currency', 'Belopp_currency'],
      ['B', 'Belopp_2'],
      ['C', 'Belopp_currency_2'],
      ['D', 'row_number'],
      ['row_number', 'row_number_2'],
    ]);
  });

  it('takes the width from the header and the rows, not from empty cells', () => {
    const { fields } = sheetFields([text('a'), null, text('')], [[null, null, null, text('')]]);
    expect(fields.map((one) => one.key)).toEqual(['A', 'row_number']);
  });

  it('gives only the row number for an empty tab', () => {
    expect(sheetFields([], [])).toEqual({ fields: [rowNumber], notices: [] });
  });

  it('keeps at most 500 fields and counts the columns left out', () => {
    const header = Array.from({ length: 502 }, (_, i) => text(`h${i}`));
    const { fields, notices } = sheetFields(header, []);
    expect(fields).toHaveLength(500);
    expect(fields[498]?.key).toBe('SE');
    expect(fields[499]?.key).toBe('row_number');
    expect(notices).toEqual([{ code: 'too_many_columns', count: 3 }]);
  });

  it('never parts a money column from its currency', () => {
    const header = Array.from({ length: 500 }, (_, i) => text(`h${i}`));
    const row: (SheetCell | null)[] = [];
    row[498] = num(1, '', 'CURRENCY');
    const { fields, notices } = sheetFields(header, [row]);
    expect(fields).toHaveLength(499);
    expect(fields[497]?.key).toBe('SD');
    expect(notices).toEqual([{ code: 'too_many_columns', count: 2 }]);
  });

  it('never throws and types long text quickly', () => {
    for (const odd of ODD) {
      expect(() => sheetFields(odd as never, odd as never)).not.toThrow();
      expect(() => sheetFields([odd as never], [[odd as never]])).not.toThrow();
      expect(() => sheetFields([{ v: odd as never }], [[{ v: odd as never }]])).not.toThrow();
    }
    for (const long of [
      `a@${'a.'.repeat(50_000)} `,
      `${'@'.repeat(100_000)}`,
      `https://${'a'.repeat(100_000)} b`,
      ' '.repeat(100_000),
    ]) {
      expect(took(() => sheetFields([text('K')], [[text(long)]]))).toBeLessThan(50);
    }
  });
});

describe('cells', () => {
  it.each<[string, SheetCell | null, object]>([
    ['text', text(' Anna '), { text: ' Anna ' }],
    ['empty text', text(''), { text: null }],
    ['no cell', null, { text: null }],
    ['true', { v: true, f: 'SANT' }, { text: 'true' }],
    ['false', { v: false, f: 'FALSKT' }, { text: 'false' }],
    ['an error', { e: 'N_A' }, { text: null, notice: 'error_cells' }],
    ['a cell still loading', { e: 'LOADING' }, { text: null, notice: 'loading_cells' }],
    [
      'money',
      num(1250.5, '1 250,50 kr', 'CURRENCY', '#,##0.00 [$kr-41D]'),
      { text: '1250.5', currency: 'SEK' },
    ],
    [
      'money of no clear currency',
      num(1023, '1 023,00 kr', 'CURRENCY', '#,##0.00 "kr"'),
      { text: '1023', currency: null, notice: 'currency_not_read' },
    ],
    ['25 %', num(0.25, '25 %', 'PERCENT', '0%'), { text: '0.25', notice: 'percent_as_fraction' }],
    ['0 %', num(0, '0 %', 'PERCENT', '0%'), { text: '0' }],
    ['text in a percent column', { v: 'n/a', t: 'PERCENT' }, { text: 'n/a' }],
    ['a number', num(1250, '1.250', 'NUMBER', '#,##0'), { text: '1250' }],
    ['a small number', num(1e-7), { text: '0.0000001' }],
    ['a time of day', num(0.375, '09:00', 'TIME'), { text: '09:00:00' }],
    ['midnight', num(0, '00:00', 'TIME'), { text: '00:00:00' }],
    ['23:59:59.7 as a time of day', num(0.999996528, '23:59:59', 'TIME'), { text: '23:59:59' }],
    ['36 hours', num(1.5, '36:00', 'TIME'), { text: '1.5', notice: 'time_as_number' }],
    ['24 hours', num(1, '24:00', 'TIME'), { text: '1', notice: 'time_as_number' }],
    ['a negative time', num(-0.25, '-6:00', 'TIME'), { text: '-0.25', notice: 'time_as_number' }],
    ['text in a currency column', { v: 'n/a', t: 'CURRENCY' }, { text: 'n/a' }],
  ])('writes %s', (_name, cell, expected) => {
    expect(sheetCell(cell, STOCKHOLM)).toEqual(expected);
  });

  it('never throws', () => {
    for (const odd of ODD) {
      expect(() => sheetCell(odd as never, odd as never)).not.toThrow();
      expect(() => sheetCell({ v: 1.5, t: 'DATE_TIME' }, odd as never)).not.toThrow();
      expect(() => sheetCell({ v: odd as never }, STOCKHOLM)).not.toThrow();
    }
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 1e300, -1e300]) {
      for (const t of ['DATE', 'DATE_TIME', 'TIME']) {
        expect(() => sheetCell({ v, t }, STOCKHOLM)).not.toThrow();
      }
    }
  });
});

describe('dates and zones', () => {
  it.each([
    ['a date', 46_083, { text: '2026-03-02' }],
    ['day 0', 0, { text: '1899-12-30' }],
    ['day 1', 1, { text: '1899-12-31' }],
    ['day 60', 60, { text: '1900-02-28' }],
    ['a negative day', -30, { text: '1899-11-30' }],
    ['a hidden time', 46_083.25, { text: '2026-03-02', notice: 'time_cut' }],
    ['23:59:59.7', 46_083.999996528, { text: '2026-03-02', notice: 'time_cut' }],
    ['the first day', -693_593, { text: '0001-01-01' }],
    ['the last day', 2_958_465, { text: '9999-12-31' }],
    ['the day before year 1', -693_594, { text: '-693594', notice: 'date_as_number' }],
    ['the day after 9999', 2_958_466, { text: '2958466', notice: 'date_as_number' }],
  ])('reads %s', (_name, serial, expected) => {
    expect(sheetCell({ v: serial, t: 'DATE' }, STOCKHOLM)).toEqual(expected);
  });

  it.each([
    ['winter time', 46_083.5625, STOCKHOLM, '2026-03-02T12:30:00.000Z'],
    ['summer time', 46_204.5, STOCKHOLM, '2026-07-01T10:00:00.000Z'],
    ['seconds', 46_083.521354167, STOCKHOLM, '2026-03-02T11:30:45.000Z'],
    ['23:59:59.7', 46_083.999996528, STOCKHOLM, '2026-03-02T23:00:00.000Z'],
    ['a skipped hour', 46_110.104166667, STOCKHOLM, '2026-03-29T01:30:00.000Z'],
    ['an hour that comes twice', 46_320.104166667, STOCKHOLM, '2026-10-25T00:30:00.000Z'],
    ['a custom zone behind', 46_083.5625, 'GMT-07:00', '2026-03-02T20:30:00.000Z'],
    ['a custom zone ahead', 46_083.5625, 'GMT+05:30', '2026-03-02T08:00:00.000Z'],
    ['day 0', 0, 'UTC', '1899-12-30T00:00:00.000Z'],
    ['the first day', -693_592, 'UTC', '0001-01-02T00:00:00.000Z'],
    ['the last day', 2_958_464.5, 'UTC', '9999-12-30T12:00:00.000Z'],
  ])('reads a date and time in %s', (_name, serial, zone, expected) => {
    expect(sheetCell({ v: serial, t: 'DATE_TIME' }, zone)).toEqual({ text: expected });
  });

  it.each(['Mars/Olympus', '', 'GMT+99:00'])('says when the zone %j is not known', (zone) => {
    expect(sheetCell({ v: 46_083.5625, t: 'DATE_TIME' }, zone)).toEqual({
      text: '2026-03-02T13:30:00',
      notice: 'time_zone_unknown',
    });
  });

  it('keeps the seconds where the offset of a zone has seconds', () => {
    // New York was 4 h 56 min 2 s behind UTC until 1883: 12:00:45 on 1 January 1870.
    expect(sheetCell({ v: -10_954.499479167, t: 'DATE_TIME' }, 'America/New_York')).toEqual({
      text: '1870-01-01T16:56:47.000Z',
    });
  });

  it('is quick on a long zone', () => {
    const cell = { v: 46_083.5625, t: 'DATE_TIME' };
    for (const long of [`GMT+${'0'.repeat(100_000)}`, `GMT-07:00${' '.repeat(100_000)}`]) {
      expect(took(() => sheetCell(cell, long))).toBeLessThan(50);
    }
  });

  it.each([
    ['before 0001-01-02', -693_593, '-693593'],
    ['after 9999-12-30', 2_958_465, '2958465'],
    ['after rounding', 2_958_464.9999999, '2958464.9999999'],
    ['far outside', 1e12, '1000000000000'],
  ])('keeps the number of a date and time %s', (_name, serial, expected) => {
    for (const zone of [STOCKHOLM, 'GMT-07:00', 'Mars/Olympus']) {
      expect(sheetCell({ v: serial, t: 'DATE_TIME' }, zone)).toEqual({
        text: expected,
        notice: 'date_as_number',
      });
    }
  });
});

describe('shown form', () => {
  it.each([
    ['a leading zero', 701_234_567, '0701234567', '0701234567'],
    ['a phone number', 701_234_567, '070-123 45 67', '070-123 45 67'],
    ['a postal code', 1234, '012 34', '012 34'],
    ['no-break spaces', 1234, '012\u00a034', '012\u00a034'],
    ['brackets, dots and slashes', 812_345, '(08) 12.34/5', '(08) 12.34/5'],
    ['a plus', 46_701_740_606, '+46 70 174 06 06', '+46 70 174 06 06'],
    ['a plus and 7 digits', 4_670_174, '+4670174', '+4670174'],
    ['a plus and 6 digits', 467_017, '+467017', '467017'],
    ['two pluses', 4_670_174, '++4670174', '4670174'],
    ['a postal code without a zero', 45_134, '451 34', '45134'],
    ['a thousands dot', 1250, '1.250', '1250'],
    ['zero with decimals', 0, '0.00', '0'],
    ['a decimal', 0.5, '0.50', '0.5'],
    ['a negative number', -7, '-007', '-007'],
    ['a negative number with the minus of Swedish', -7, '\u2212007', '\u2212007'],
    ['a decimal point', 7.5, '007.50', '007.50'],
    ['a negative decimal', -7.5, '-007.50', '-007.50'],
    ['three decimals', 1.234, '01.234', '01.234'],
    ['a thousands dot behind one zero', 123, '0.123', '123'],
    ['a phone number with one dot', 701_234_567, '070.1234567', '070.1234567'],
    ['zero in five digits', 0, '00000', '00000'],
    ['a negative number without a zero', -12, '-12', '-12'],
    ['a small negative number', -0.5, '-0.50', '-0.5'],
    ['a decimal comma', 0.5, '0,50', '0.5'],
    ['thousands with commas', 1_005, '1,005', '1005'],
    ['an exponent', 123_000, '1.23E+05', '123000'],
    ['a fraction', 0.5, '0 1/2', '0.5'],
    ['a zero the sheet does not show', 701_234_567, '701234567', '701234567'],
  ])('of %s', (_name, v, shown, expected) => {
    expect(sheetCell(num(v, shown, 'NUMBER'), STOCKHOLM)).toEqual({ text: expected });
    expect(sheetCell(num(v, shown), STOCKHOLM)).toEqual({ text: expected });
  });

  it.each([
    // It can be read as 1234 and as 1.234, so the number is given, and what it lost is said.
    ['a thousands comma', 1_234, '01,234', '1234'],
    // The same with a dot, which as text would be read as 1.234.
    ['a thousands dot', 1_234, '01.234', '1234'],
    ['a thousands dot and a minus', -7_500, '-007.500', '-7500'],
    ['a decimal comma', 7.5, '007,50', '7.5'],
    ['letters', 7, '007 kr', '7'],
    ['brackets for a minus', -12, '(012)', '-12'],
    ['a rounded number', 7.456, '007.5', '7.456'],
    ['another value', 5, '012', '5'],
  ])('is not kept with %s, and the zeros are said', (_name, v, shown, expected) => {
    expect(sheetCell(num(v, shown), STOCKHOLM)).toEqual({ text: expected, notice: 'zeros_cut' });
  });

  it('does not apply to a percentage or a duration', () => {
    expect(sheetCell(num(7, '007', 'PERCENT'), STOCKHOLM).text).toBe('7');
    expect(sheetCell(num(7, '007', 'TIME'), STOCKHOLM).text).toBe('7');
  });

  it('is quick on long text', () => {
    for (const long of [
      '0'.repeat(100_000),
      ' -('.repeat(33_334),
      `${'1 '.repeat(50_000)}x`,
      '+'.repeat(100_000),
    ]) {
      expect(took(() => sheetCell(num(5, long), STOCKHOLM))).toBeLessThan(50);
    }
  });
});

describe('currency', () => {
  it.each([
    ['a code in the brackets', '[$SEK] #,##0', '', 'SEK'],
    ['a code with a language', '#,##0 [$NOK-414]', '', 'NOK'],
    ['a code in quotes', '#,##0.00 "DKK"', '', 'DKK'],
    ['a code in the shown form', '#,##0', '1 250 CHF', 'CHF'],
    ['a code before a shared sign', '[$$-409]#,##0 "CAD"', '', 'CAD'],
    ['a euro', '#,##0 €', '', 'EUR'],
    ['a euro in the brackets', '[$€-x-euro2] #,##0', '', 'EUR'],
    ['a pound', '', '£5', 'GBP'],
    ['a zloty', '#,##0 "zł"', '', 'PLN'],
    ['a rupee', '[$₹-4009]#,##0', '', 'INR'],
    ['a lira', '', '5 ₺', 'TRY'],
    ['a hryvnia', '', '5 ₴', 'UAH'],
    ['a shekel', '', '₪5', 'ILS'],
    ['a won', '', '₩5', 'KRW'],
    ['Swedish kronor', '#,##0.00 [$kr-41D]', '5 kr', 'SEK'],
    ['Norwegian kroner', '[$kr-414] #,##0', '', 'NOK'],
    ['Danish kroner', '#,##0 [$kr.-406]', '', 'DKK'],
    ['Danish kroner without a dot', '#,##0 [$kr-406]', '', 'DKK'],
    ['Icelandic kronur', '#,##0 [$kr-40F]', '', 'ISK'],
    ['US dollars', '[$$-409]#,##0.00', '$5.00', 'USD'],
    ['yen', '[$¥-411]#,##0', '¥5', 'JPY'],
    ['yuan', '[$¥-804]#,##0', '¥5', 'CNY'],
    ['bare kronor', '#,##0 "kr"', '5 kr', null],
    ['a bare dollar', '"$"#,##0', '$5', null],
    ['a dollar of an unknown language', '[$$-FFFF]#,##0', '', null],
    ['another dollar', '[$R$-416] #,##0', '', null],
    ['a clear and an unclear shared sign', '[$kr-41D]0;[$$-FFFF]0', '', null],
    ['two shared signs', '[$kr-41D]0;[$kr-414]0', '', null],
    ['one shared sign twice', '[$kr-41D]0;-0 [$kr-41D]', '', 'SEK'],
    ['the pound of Egypt', '[$E£] #,##0', 'E£5', null],
    ['a sign inside a word', '0 "złom"', '', null],
    ['two codes', '"SEK" #,##0', '5 NOK', null],
    ['one code in every place', '[$SEK]0;[$SEK]-0 "SEK"', '5 SEK', 'SEK'],
    ['two signs', '€#,##0', '£5', null],
    ['no code that is known', '"ABC" #,##0', '', null],
    ['a code inside a word', '"SEKEL" #,##0', '', null],
    ['nothing', '', '', null],
  ])('reads %s', (_name, pattern, shown, expected) => {
    expect(currencyOf(pattern, shown)).toBe(expected);
  });

  it('never throws and is quick on long text', () => {
    for (const odd of ODD) {
      expect(() => currencyOf(odd as never, odd as never)).not.toThrow();
    }
    for (const long of [
      '[$'.repeat(50_000),
      '[$-'.repeat(33_334),
      `[$${'-'.repeat(100_000)}`,
      '"'.repeat(100_001),
      'SEK'.repeat(33_334),
      'SEK '.repeat(25_000),
      'zł'.repeat(50_000),
      '€'.repeat(100_000),
      'E£'.repeat(50_000),
    ]) {
      expect(took(() => currencyOf(long, long))).toBeLessThan(50);
    }
  });
});
