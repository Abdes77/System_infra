// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compareReadings,
  judgeReading,
  measureUnitFits,
  normaliseReading,
  type Reading,
} from '../src/readings.ts';
import { UnitRefusal } from '../src/refusal.ts';

const EARLY = '2026-01-01T10:00:00.000Z';
const NOON = '2026-06-01T12:00:00.000Z';
const LATE = '2026-06-01T12:00:00.001Z';

const reading = (value: string, at: string): Reading => ({ value, at });

function refusal(run: () => unknown): string {
  try {
    run();
    return 'accepted';
  } catch (error) {
    return error instanceof UnitRefusal ? error.code : 'another error';
  }
}

describe('judgeReading', () => {
  const last = reading('100.5', NOON);

  it.each<[string, Reading, boolean, string, 'next' | 'last']>([
    ['higher', reading('101', LATE), false, '101', 'next'],
    ['equal', reading('100.5', LATE), false, '100.5', 'next'],
    ['equal with other zeros', reading('000100.500', LATE), false, '100.5', 'next'],
    ['equal at the same time', reading('100.5', NOON), false, '100.5', 'next'],
    ['lower', reading('99', LATE), true, '99', 'last'],
    ['lower by the sixth decimal', reading('100.499999', LATE), true, '100.499999', 'last'],
    ['higher but earlier', reading('200', EARLY), false, '200', 'last'],
    ['lower and earlier', reading('1', EARLY), true, '1', 'last'],
  ])('%s', (_name, next, lowerThanLast, value, kept) => {
    expect(judgeReading(last, next)).toEqual({
      accepted: true,
      lowerThanLast,
      value,
      last: kept === 'last' ? last : { value, at: next.at },
    });
  });

  it('takes the first reading', () => {
    expect(judgeReading(null, reading(' 007.0 ', NOON))).toEqual({
      accepted: true,
      lowerThanLast: false,
      value: '7',
      last: reading('7', NOON),
    });
  });

  it('tells values past 2^53 apart', () => {
    // 12 digits and 6 decimals are more than a floating-point number holds.
    const high = reading('999999999999.000002', NOON);
    const judged = judgeReading(high, reading('999999999999.000001', LATE));
    expect([judged.lowerThanLast, judged.value, judged.last]).toEqual([
      true,
      '999999999999.000001',
      high,
    ]);
    expect(compareReadings('999999999999.000002', '999999999999.000001')).toBe(1);
  });

  it.each([
    '2026-06-01T12:00:00.000+02:00',
    '2026-06-01T12:00:00Z',
    '2026-06-01 12:00:00.000Z',
    '2026-06-01',
    '',
  ])('refuses the time %j, of either reading', (at) => {
    expect(refusal(() => judgeReading(null, reading('1', at)))).toBe('reading_invalid');
    expect(refusal(() => judgeReading(reading('1', at), reading('2', NOON)))).toBe(
      'reading_invalid',
    );
  });
});

describe('the form of a value', () => {
  it.each([
    '',
    ' ',
    '-1',
    '+1',
    '1,5',
    '1e3',
    '.5',
    '5.',
    '1 000',
    '1_000',
    'NaN',
    'Infinity',
    '0x10',
    '\u0663',
    '1234567890123',
    '1.1234567',
  ])('refuses %j', (value) => {
    expect(refusal(() => normaliseReading(value))).toBe('reading_invalid');
    expect(refusal(() => compareReadings('1', value))).toBe('reading_invalid');
    expect(refusal(() => judgeReading(null, reading(value, NOON)))).toBe('reading_invalid');
  });

  it.each([
    ['0012.50', '12.5'],
    ['7.0', '7'],
    ['000', '0'],
    ['0.0', '0'],
    ['0.000001', '0.000001'],
    ['000123456789012.1234560000', '123456789012.123456'],
    ['  42\t', '42'],
  ])('normalises %j to %j', (value, plain) => {
    expect(normaliseReading(value)).toBe(plain);
  });

  it.each<[string, string, -1 | 0 | 1]>([
    ['9', '10', -1],
    ['10', '9', 1],
    ['1.5', '1.50', 0],
    ['1.05', '1.5', -1],
    ['1.5', '1.49', 1],
    ['2', '1.999999', 1],
    ['0', '0.000001', -1],
    ['9007199254.740993', '9007199254.740992', 1],
  ])('compares %s with %s as %i', (a, b, order) => {
    expect(compareReadings(a, b)).toBe(order);
  });

  it('a higher reading at the same time becomes the last one', () => {
    const got = judgeReading(reading('10', NOON), reading('11', NOON));
    expect(got.last).toEqual(reading('11', NOON));
    expect(got.lowerThanLast).toBe(false);
  });

  it.each([
    '2026-13-01T12:00:00.000Z',
    '2026-00-01T12:00:00.000Z',
    '2026-01-45T12:00:00.000Z',
    '2026-01-32T12:00:00.000Z',
    '2026-01-00T12:00:00.000Z',
    '2026-01-01T24:00:00.000Z',
    '2026-01-01T12:60:00.000Z',
    '2026-01-01T12:00:60.000Z',
  ])('refuses the time %s, which cannot be', (at) => {
    expect(refusal(() => judgeReading(null, reading('1', at)))).toBe('reading_invalid');
    expect(refusal(() => judgeReading(reading('1', at), reading('2', NOON)))).toBe(
      'reading_invalid',
    );
  });

  it.each(['2026-12-31T23:59:59.999Z', '2026-01-01T00:00:00.000Z'])('takes the time %s', (at) => {
    expect(judgeReading(null, reading('1', at)).accepted).toBe(true);
  });

  it('is never read as a floating-point number', () => {
    const file = join(dirname(fileURLToPath(import.meta.url)), '../src/readings.ts');
    const source = readFileSync(file, 'utf8');
    for (const forbidden of ['Number(', 'parseFloat', 'parseInt', 'toFixed']) {
      expect(source.includes(forbidden), forbidden).toBe(false);
    }
  });
});

describe('measureUnitFits', () => {
  it('knows the words of each measure', () => {
    const fits = [
      measureUnitFits(null, null),
      measureUnitFits('distance', 'km'),
      measureUnitFits('distance', 'mi'),
      measureUnitFits('hours', 'h'),
      measureUnitFits('count', null),
    ];
    const not = [
      measureUnitFits(null, 'km'),
      measureUnitFits('distance', null),
      measureUnitFits('distance', 'h'),
      measureUnitFits('hours', null),
      measureUnitFits('hours', 'km'),
      measureUnitFits('count', 'h'),
      measureUnitFits('count', ''),
    ];
    expect(fits).toEqual(fits.map(() => true));
    expect(not).toEqual(not.map(() => false));
  });
});
