// Which date patterns a plan may name: every shape the columns are read by, and nothing that
// `date-fns` would throw for, warn about or read as another day.
import { utc } from '@date-fns/utc';
import { parse } from 'date-fns';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { isDateFormat } from '../src/date-format.ts';

// The shapes of TIMPKS03's rules R7 and R9, written out here.
const DATES = [
  'dd/MM/yyyy',
  'dd.MM.yyyy',
  'dd-MM-yyyy',
  'dd/MM/yy',
  'dd.MM.yy',
  'dd-MM-yy',
  'd MMM yyyy',
  'd-MMM-yyyy',
  'd MMM yy',
  'd-MMM-yy',
  'MM/dd/yyyy',
  'MM.dd.yyyy',
  'MM-dd-yyyy',
  'MM/dd/yy',
  'MM.dd.yy',
  'MM-dd-yy',
  'MMM d, yyyy',
  'MMM d yyyy',
  'yyyy/MM/dd',
  'yyyy.MM.dd',
  'yyyy-MM-dd',
  'yy-MM-dd',
];
const WITH_TIMES = [' ', "'T'", ', '].flatMap((joiner) =>
  ['HH:mm', 'HH:mm:ss', 'h:mm a', 'h:mm:ss a'].map((time) => `yyyy-MM-dd${joiner}${time}`),
);
/** Exactly 40 characters. */
const LONGEST = `yyyy-MM-dd'${'x'.repeat(28)}'`;

const BAD = [
  '',
  'YYYY-MM-dd',
  'yyyy-MM-DD',
  'D/M/yyyy',
  'dd/MM/YYYY',
  'yyyy-DDD',
  'RRRR-MM-dd',
  "yyyy-'W'ww-dd",
  'yyyy-ww-MM-dd',
  'yyyy-MM-dd e',
  'yyyy-MM-dd EEEE',
  'yyyy-MM-dd XXX',
  'yyyy-MM-dd xxx',
  'yyyy-MM-dd Z',
  'yyyy-MM-dd z',
  'do MMMM yyyy',
  'PP',
  'MM-dd',
  'yyyy-MM',
  'yyyy-dd',
  'yyyy-yy-MM-dd',
  'dd/dd/MM/yyyy',
  'dd MM MMM yyyy',
  'y-MM-dd',
  'yyy-MM-dd',
  'yyyyy-MM-dd',
  'yyyy-MMMMM-dd',
  'yyyy-MM-ddd',
  'yyyy-MM-dd h:mm',
  'yyyy-MM-dd h:mm HH a',
  'yyyy-MM-dd HH:mm a',
  'yyyy-MM-dd HHH:mm',
  'yyyy-MM-dd HH:mm:ss.SSS',
  'yyyy-MM-dd HH:mm HH',
  'yyyy_MM_dd',
  'yyyy-MM-dd\tHH:mm',
  'yyyy-MM-dd\nHH:mm',
  'yyyyMd',
  // Without a sign after it a number of one letter takes the next one's digit: 02:03 as 20:03.
  'yyyy-MM-dd Hmm',
  'yyyy-MM-dd hmm a',
  'yyyy-MM-dd HH:mss',
  'yyyy-MM Hdd',
  `${LONGEST} `,
  "yyyy-MM-dd'T",
  "yyyy-MM-dd'",
  "yyyy-MM-dd'ab''",
  "'yyyy-MM-dd'",
];

let written: MockInstance[] = [];
beforeEach(() => {
  written = (['log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});
afterEach(() => {
  for (const spy of written) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe('isDateFormat', () => {
  it.each([...DATES, ...WITH_TIMES])('accepts: %s', (pattern) => {
    expect(isDateFormat(pattern)).toBe(true);
  });

  it.each([
    'yyyyMMdd',
    'yyyyMMddHHmmss',
    'yyyy-MM-dd hhmm a',
    'd/M/yyyy H:m:s',
    'd/M/yyyy',
    'd MMMM yyyy',
    "dd/MM/yyyy 'kl.' HH:mm",
    "yyyy-MM-dd''",
    LONGEST,
  ])('accepts: %s, a shape beside them', (pattern) => {
    expect(isDateFormat(pattern)).toBe(true);
  });

  it.each(BAD)('refuses: %j', (pattern) => {
    expect(isDateFormat(pattern)).toBe(false);
  });

  it('accepts only what date-fns reads back, so two-digit years are of this century', () => {
    const reference = new Date(Date.UTC(2000, 0, 1));
    expect(parse('05.06.24', 'dd.MM.yy', reference, { in: utc }).getUTCFullYear()).toBe(2024);
    expect(LONGEST).toHaveLength(40);
  });
});
