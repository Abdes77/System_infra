// The readers of dates, times, numbers and amounts. Dates are checked in `src/shapes.ts` with
// whole numbers; here every shape is held against `date-fns`, which reads the same texts by the
// same patterns when a plan is applied.
import { utc } from '@date-fns/utc';
import { isCurrency } from '@erp/money';
import { isValid, parse } from 'date-fns';
import { describe, expect, it } from 'vitest';
import {
  canonicalMonths,
  currenciesOf,
  DATE_SHAPES,
  type DateReading,
  type DateTimeReading,
  dateReadings,
  dateTimeReadings,
  NUMBER_FORMATS,
  readDecimal,
  splitMark,
  TIME_JOINERS,
  TIME_SHAPES,
} from '../src/shapes.ts';

const REFERENCE = new Date(Date.UTC(2000, 0, 1));

/** What `date-fns` reads: year, month, day, hour, minute, second; null when it refuses. */
function byDateFns(text: string, pattern: string): number[] | null {
  const date = parse(canonicalMonths(text), pattern, REFERENCE, { in: utc });
  if (!isValid(date)) return null;
  const month = date.getUTCMonth() + 1;
  const time = [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()];
  return [date.getUTCFullYear(), month, date.getUTCDate(), ...time];
}
function byShapes(readings: (DateReading | DateTimeReading)[], pattern: string): number[] | null {
  const found = readings.filter((reading) => reading.pattern === pattern);
  expect(found.length).toBeLessThanOrEqual(1);
  if (found[0] === undefined) return null;
  const { year, month, day, ...time } = found[0];
  const { hour, minute, second } = { hour: 0, minute: 0, second: 0, ...time };
  return [year, month, day, hour, minute, second];
}

/** Year, month and day, the last ones on no calendar. */
const DAYS = [
  [2024, 1, 1],
  [2024, 2, 29],
  [2000, 2, 29],
  [2023, 12, 31],
  [1999, 4, 30],
  [1950, 5, 5],
  [2049, 6, 10],
  [1975, 7, 31],
  [2010, 8, 12],
  [2011, 9, 9],
  [2012, 10, 11],
  [2013, 11, 30],
  [2014, 3, 13],
  [2023, 2, 29],
  [2024, 2, 30],
  [2024, 4, 31],
  [2024, 11, 31],
  [2024, 1, 32],
  [2024, 5, 0],
] as const;
const NO_MONTHS = [
  [2024, 13, 13],
  [2024, 0, 5],
] as const;
/** One spelling per month in each list; the dot is written where a list has one. */
const NAMES = [
  'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec',
  'january february march april may june july august september october november december',
  'JANUARI FEBRUARI MARS APRIL MAJ JUNI JULI AUGUSTI SEPTEMBER OKTOBER NOVEMBER DECEMBER',
  'jan. feb. mar. apr. maj jun. jul. aug. sept. okt. nov. dec.',
].map((names) => names.split(' '));

const two = (part: number) => String(part).padStart(2, '0');
/** The day written in a pattern, with one and with two digits, and month words in four ways. */
function write(pattern: string, [year, month, day]: readonly [number, number, number]): string[] {
  const words = pattern.includes('MMM')
    ? NAMES.map((names) => names[month - 1] ?? 'Smarch')
    : [two(month), String(month)];
  // Only parts of two digits are read as year first.
  const digits = pattern === 'yy-MM-dd' ? [two] : [two, String];
  return words
    .filter((word) => pattern !== 'yy-MM-dd' || word.length === 2)
    .flatMap((word) =>
      digits.map((digit) =>
        pattern.replace(/yyyy|yy|MMM|MM|dd|d/g, (part) => {
          if (part === 'yyyy') return String(year);
          if (part === 'yy') return two(year % 100);
          return part.startsWith('M') ? word : digit(day);
        }),
      ),
    );
}
const textsOf = (pattern: string) => {
  const numeric = !pattern.includes('MMM');
  return [
    ...new Set([...DAYS, ...(numeric ? NO_MONTHS : [])].flatMap((day) => write(pattern, day))),
  ];
};
/** Every century of the year, and texts no pattern reads. */
const more = (pattern: string) =>
  [
    1000, 1066, 1582, 1700, 1899, 1900, 1949, 1951, 1968, 1987, 2001, 2050, 2051, 2096, 2099, 2100,
    2399, 9999,
  ]
    .flatMap((year) => write(pattern, [year, 3, 4]))
    .concat(
      '',
      '5',
      'word',
      '2024',
      '20240605',
      '05/06',
      '5  Jun 2024',
      '5/6-2024',
      '1/2/2024/',
      '05-06-24-',
      '-05-06-24',
    );

describe('dates against date-fns', () => {
  it.each(DATE_SHAPES)('shape: %s', (pattern) => {
    const texts = [...new Set([...textsOf(pattern), ...more(pattern)])];
    const found = texts.map((text) => [text, byShapes(dateReadings(text), pattern)]);
    expect(found).toEqual(texts.map((text) => [text, byDateFns(text, pattern)]));
    expect(texts.length).toBeGreaterThanOrEqual(40);
    // Both sides of the comparison are there.
    const read = found.filter(([, reading]) => reading !== null).length;
    expect(read).toBeGreaterThanOrEqual(15);
    expect(texts.length - read).toBeGreaterThanOrEqual(10);
  });

  it.each(TIME_JOINERS)('shape: a date, "%s" and a time', (joiner) => {
    const written = joiner === "'T'" ? 'T' : joiner;
    const times: Record<(typeof TIME_SHAPES)[number], string[]> = {
      'HH:mm': ['00:00', '09:05', '9:05', '12:00', '23:59', '24:00', '12:60'],
      'HH:mm:ss': ['00:00:00', '09:05:07', '9:05:07', '23:59:59', '24:00:00', '10:00:60'],
      'h:mm a': ['12:00 AM', '12:00 PM', '1:05 am', '01:05 pm', '11:59 PM', '13:00 PM', '0:30 AM'],
      'h:mm:ss a': ['12:00:00 AM', '1:05:07 pm', '11:59:59 PM', '13:00:00 AM', '0:00:01 PM'],
    };
    let count = 0;
    for (const shape of ['yyyy-MM-dd', 'dd/MM/yyyy', 'd MMM yy', 'MMM d, yyyy'] as const) {
      for (const time of TIME_SHAPES) {
        const pattern = `${shape}${joiner}${time}`;
        for (const day of [DAYS[1], DAYS[3], DAYS[14]] as const) {
          const [date] = write(shape, day as readonly [number, number, number]);
          for (const clock of Object.values(times).flat()) {
            const text = `${date}${written}${clock}`;
            const wanted = byDateFns(text, pattern);
            expect([text, byShapes(dateTimeReadings(text), pattern)]).toEqual([text, wanted]);
            count += wanted === null ? 0 : 1;
          }
        }
      }
    }
    expect(count).toBeGreaterThanOrEqual(40);
  });

  it('dates: narrower than date-fns where its answer would be another year or a guess', () => {
    expect(dateReadings('05/06/24').map(({ year }) => year)).toEqual([2024, 2024]);
    for (const text of ['05/06/924', '0999-06-05', '24-6-5', '24.06', '5 J 2024', '5 Ju 2024']) {
      expect([text, dateReadings(text)]).toEqual([text, []]);
    }
  });

  it('dates: a fraction and an own offset change nothing', () => {
    const plain = dateTimeReadings('2024-06-05T14:03:59');
    expect(plain).toHaveLength(1);
    for (const end of ['.1', '.123456Z', ',5+02', 'Z', '+01:00', '-0330', '+14:00']) {
      expect([end, dateTimeReadings(`2024-06-05T14:03:59${end}`)]).toEqual([end, plain]);
    }
    for (const end of ['.', '.1.2', 'z', '+1', '+15:00', '+01:60', ' UTC', '+01:00:00']) {
      expect([end, dateTimeReadings(`2024-06-05T14:03:59${end}`)]).toEqual([end, []]);
    }
    expect(dateTimeReadings('2024-06-05T14:03.5')).toEqual([]);
  });

  it('dates: month words of both languages become the English short form', () => {
    expect(canonicalMonths('5 MAJ 2024')).toBe('5 May 2024');
    expect(canonicalMonths('okt. 5, 2024, 3:05 PM')).toBe('Oct 5, 2024, 3:05 PM');
    expect(canonicalMonths('5-augusti-2024')).toBe('5-Aug-2024');
    expect(canonicalMonths('2024-06-05T10:00 Janet mayor.')).toBe('2024-06-05T10:00 Janet mayor.');
  });
});

describe('numbers and amounts', () => {
  it('numbers: the value as a plain text, under each format', () => {
    const texts: Record<string, (string | null)[]> = {
      '1234': NUMBER_FORMATS.map(() => '1234'),
      '1,234': [null, '1.234', '1.234', null, '1234', '1.234', null, '1.234'],
      '-1.234': ['-1.234', null, null, '-1.234', '-1.234', '-1234', '-1.234', null],
      '(1 234,50)': [null, null, '-1234.50', null, null, null, null, null],
      '\u22121\u00a0234.5': [null, null, null, '-1234.5', null, null, null, null],
      '+1\u2019234\u2019567': [null, null, null, null, null, null, '1234567', '1234567'],
      '0': NUMBER_FORMATS.map(() => '0'),
      '01': NUMBER_FORMATS.map(() => null),
      '0,123': [null, '0.123', '0.123', null, null, '0.123', null, '0.123'],
    };
    for (const [text, values] of Object.entries(texts)) {
      expect([text, NUMBER_FORMATS.map((format) => readDecimal(text, format))]).toEqual([
        text,
        values,
      ]);
    }
  });

  it('numbers: what is none', () => {
    for (const text of ['', '-', '()', '(5', '5)', '(-5)', '1e5', '5%', '1.', '.1', '٣', '1.2.3']) {
      expect([text, readDecimal(text, { decimal: '.', thousands: ' ' })]).toEqual([text, null]);
    }
    expect(readDecimal('1'.repeat(64), { decimal: '.' })).toBe('1'.repeat(64));
    expect(readDecimal('1'.repeat(65), { decimal: '.' })).toBeNull();
    expect(readDecimal('1', { decimal: '.', thousands: 'x' })).toBeNull();
  });

  it('amounts: the mark before or after, with a space or without', () => {
    const texts: [string, string, string | null][] = [
      ['1 250 kr', '1 250', 'kr'],
      ['1\u00a0250\u00a0kr.', '1\u00a0250', 'kr.'],
      ['kr. 5', '5', 'kr.'],
      ['500:-', '500', ':-'],
      ['SEK 5', '5', 'SEK'],
      ['5SEK', '5', 'SEK'],
      ['-£5.00', '-5.00', '£'],
      ['(5.00 €)', '(5.00)', '€'],
      ['($5.00)', '(5.00)', '$'],
      ['¥-5', '-5', '¥'],
      ['5 ABC', '5 ABC', null],
      ['5 sek', '5 sek', null],
      ['5', '5', null],
      ['', '', null],
    ];
    for (const [text, amount, mark] of texts) {
      expect([text, splitMark(text)]).toEqual([text, { amount, mark }]);
    }
  });

  it('amounts: the currencies a mark can mean', () => {
    expect(currenciesOf('€')).toEqual(['EUR']);
    expect(currenciesOf('£')).toEqual(['GBP']);
    expect(currenciesOf('NOK')).toEqual(['NOK']);
    for (const mark of ['kr', 'kr.', ':-']) {
      expect(currenciesOf(mark)).toEqual(['SEK', 'NOK', 'DKK', 'ISK']);
    }
    expect(currenciesOf('¥')).toEqual(['JPY', 'CNY']);
    expect(currenciesOf('$')).toContain('USD');
    expect(currenciesOf('$').filter((code) => !isCurrency(code))).toEqual([]);
    for (const mark of ['ABC', 'nok', '', 'toString']) expect(currenciesOf(mark)).toEqual([]);
  });
});
