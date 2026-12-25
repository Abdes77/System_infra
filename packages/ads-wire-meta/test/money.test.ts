import { describe, expect, it } from 'vitest';
import { fromDecimalText, fromMeta, toDecimalText, toMeta, toPlainDecimal } from '../src/money.ts';
import { currencyUnit, digitsOf } from '../src/tables.ts';
import currencies from '../src/vendor/currencies.json' with { type: 'json' };
import { seeded } from './broken.ts';

const MAX = Number.MAX_SAFE_INTEGER;
/** Meta's currencies that we know too. */
const LISTED = [...currencies.whole, ...currencies.hundredths].filter(
  (code) => digitsOf(code) !== null,
);

/** Our digits; TWD has two with us and none at Meta, JOD three with us and two at Meta. */
const DIGITS = { USD: 2, JPY: 0, HUF: 0, TWD: 2, JOD: 3 } as const;
type Code = keyof typeof DIGITS;

/** Worked out by hand from the offsets on Meta's page: our amount, Meta's, the cap as text. */
const WRITTEN: [Code, number, number, string][] = [
  ['USD', 1, 1, '0.01'],
  ['USD', 2350, 2350, '23.50'],
  ['USD', MAX, MAX, '90071992547409.91'],
  ['JPY', 1, 1, '1'],
  ['JPY', 8000, 8000, '8000'],
  ['JPY', MAX, MAX, '9007199254740991'],
  ['HUF', 1, 1, '1'],
  ['HUF', 4500, 4500, '4500'],
  ['HUF', MAX, MAX, '9007199254740991'],
  ['TWD', 100, 1, '1'],
  ['TWD', 199, 1, '1'],
  ['TWD', 60050, 600, '600'],
  ['TWD', MAX, 90071992547409, '90071992547409'],
  ['JOD', 10, 1, '0.01'],
  ['JOD', 19, 1, '0.01'],
  ['JOD', 12345, 1234, '12.34'],
  ['JOD', MAX, 900719925474099, '9007199254740.99'],
];

describe('writing an amount for Meta', () => {
  it.each(WRITTEN)('money-write: %s %i goes out as %i, as a cap "%s"', (code, minor, meta, cap) => {
    expect(toMeta(minor, code, DIGITS[code])).toBe(meta);
    expect(toDecimalText(minor, code, DIGITS[code])).toBe(cap);
  });

  it.each([
    ['USD', 0],
    ['USD', -0],
    ['JPY', 0],
    ['HUF', 0],
    ['TWD', 99],
    ['JOD', 9],
  ] as const)('money-write: a budget of %s %i would become 0 and throws', (code, minor) => {
    expect(() => toMeta(minor, code, DIGITS[code])).toThrow(TypeError);
  });

  it.each([
    ['USD', '0.00'],
    ['JPY', '0'],
    ['HUF', '0'],
    ['TWD', '0'],
    ['JOD', '0.00'],
  ] as const)(
    'money-write: a cap of 0 %s is the text %s, for the caller to judge',
    (code, text) => {
      expect(toDecimalText(0, code, DIGITS[code])).toBe(text);
      expect(toDecimalText(-0, code, DIGITS[code])).toBe(text);
    },
  );

  it.each([
    -1,
    -2000,
    0.5,
    19.99,
    MAX + 1,
    1e300,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '2000',
    2000n,
    null,
    undefined,
  ])('money-write: the amount %s throws', (amount) => {
    const minor = amount as number;
    expect(() => toMeta(minor, 'USD', 2)).toThrow(TypeError);
    expect(() => toDecimalText(minor, 'USD', 2)).toThrow(TypeError);
    expect(() => toPlainDecimal(minor, 2)).toThrow(TypeError);
  });

  it.each(['KWD', 'BGN', 'FBZ', 'XXX', 'usd', '', 'toString'])(
    'money-write: the currency "%s" is not in the table and throws',
    (code) => {
      expect(() => toMeta(2000, code, 2)).toThrow(TypeError);
      expect(() => toDecimalText(2000, code, 2)).toThrow(TypeError);
    },
  );

  it.each([-1, 1.5, 5, Number.NaN, null, undefined])(
    'money-write: %s is no count of digits and throws',
    (digits) => {
      expect(() => toMeta(2000, 'USD', digits as number)).toThrow(TypeError);
      expect(() => toDecimalText(2000, 'USD', digits as number)).toThrow(TypeError);
      expect(() => toPlainDecimal(2000, digits as number)).toThrow(TypeError);
    },
  );

  it('money-write: PKR has no digits with us and two at Meta; what gets too large throws', () => {
    expect(toMeta(500, 'PKR', 0)).toBe(50000);
    expect(toDecimalText(500, 'PKR', 0)).toBe('500.00');
    expect(() => toMeta(MAX, 'PKR', 0)).toThrow(TypeError);
  });

  it('money-write: over 10,000 seeded amounts the result is never above the input, and the next unit would be', () => {
    const below = seeded(410);
    let written = 0;
    for (let i = 0; i < 12_000; i += 1) {
      const code = LISTED[below(LISTED.length)] as string;
      const digits = digitsOf(code) as number;
      // Amounts of every length, from one digit to the largest that is safe.
      const size = 10 ** (1 + below(16));
      const minor = (below(2 ** 32) * 2 ** 21 + below(2 ** 21)) % Math.min(size, MAX);
      // Both sides in a unit so small that neither has a rest.
      const have = BigInt(minor) * 10n ** BigInt(4 - digits);
      const unit = currencyUnit(code) === 'whole' ? 10_000n : 100n;
      const cap = BigInt(toDecimalText(minor, code, digits).replace('.', '')) * unit;
      expect(cap <= have && have < cap + unit, `${code} ${minor}`).toBe(true);
      if (cap === 0n || cap / unit > BigInt(MAX)) {
        expect(() => toMeta(minor, code, digits), `${code} ${minor}`).toThrow(TypeError);
      } else {
        written += 1;
        const meta = toMeta(minor, code, digits);
        expect(BigInt(meta) * unit, `${code} ${minor}`).toBe(cap);
        const back = fromMeta(String(meta), code, digits) as number;
        expect(back <= minor, `${code} ${minor}`).toBe(true);
      }
    }
    expect(written).toBeGreaterThan(10_000);
  });
});

describe('reading an amount of Meta', () => {
  it.each([
    ['USD', '2000', 2000],
    ['JPY', '3000', 3000],
    ['HUF', '4500', 4500],
    ['TWD', '600', 60000],
    ['JOD', '1234', 12340],
    ['USD', '1', 1],
    ['TWD', '1', 100],
    ['JOD', '1', 10],
    ['USD', '9007199254740991', MAX],
    ['TWD', '90071992547409', 9007199254740900],
    ['JOD', '900719925474099', 9007199254740990],
    ['USD', '0', 0],
    ['USD', 2000, 2000],
  ] as const)('money-read: %s %s is %i with us', (code, amount, minor) => {
    expect(fromMeta(amount, code, DIGITS[code])).toBe(minor);
  });

  it.each([
    ...['', ' ', '20.00', '-1', '+1', '1e3', '0x10', '2,000', ' 2000', '2000\n', 'NaN', '٣'],
    ...['9007199254740992', '9'.repeat(400), -1, 1.5, MAX + 1, Number.NaN],
    ...[null, undefined, true, {}, ['2000']],
  ])('money-read: a budget of %j cannot be read and is null', (amount) => {
    expect(fromMeta(amount, 'USD', 2)).toBeNull();
  });

  it('money-read: an amount too large in our unit, an unknown currency and bad digits are null', () => {
    expect(fromMeta('90071992547410', 'TWD', 2)).toBeNull();
    expect(fromMeta('2000', 'FBZ', 2)).toBeNull();
    expect(fromMeta('2000', 'USD', Number.NaN)).toBeNull();
    expect(fromDecimalText('20', -1, 'exact')).toBeNull();
  });

  it.each([
    ['BGN', 2],
    ['QQQ', 0],
    ['QQQ', 2],
    ['USD', 0],
    ['USD', 3],
    ['JPY', 2],
  ])('money-read: %s with %i digits is never an amount', (code, digits) => {
    expect(fromMeta('2000', code, digits)).toBeNull();
    expect(fromMeta('2000', code, digits, 'up')).toBeNull();
    expect(() => toMeta(2000, code, digits)).toThrow(TypeError);
    expect(() => toDecimalText(2000, code, digits)).toThrow(TypeError);
  });

  it('money-read: PKR is read whole; a rest is null for a budget and rounds up for spending', () => {
    expect(fromMeta('50000', 'PKR', 0)).toBe(500);
    expect(fromMeta('50001', 'PKR', 0)).toBeNull();
    expect(fromMeta('50001', 'PKR', 0, 'up')).toBe(501);
    expect(fromMeta('50000', 'PKR', 0, 'up')).toBe(500);
  });

  it.each([
    ['USD', '5339.5', 533950],
    ['USD', '0.01', 1],
    ['USD', '100.500', 10050],
    ['USD', '007', 700],
    ['USD', '0', 0],
    ['JPY', '1234', 1234],
    ['JPY', '1234.00', 1234],
    ['HUF', '980', 980],
    ['TWD', '1500.5', 150050],
    ['JOD', '12.345', 12345],
    ['USD', '90071992547409.91', MAX],
  ] as const)('money-read: %s "%s" is %i, with both ways of rounding', (code, text, minor) => {
    expect(fromDecimalText(text, DIGITS[code], 'exact')).toBe(minor);
    expect(fromDecimalText(text, DIGITS[code], 'up')).toBe(minor);
  });

  it.each([
    ['USD', '12.341', 1235],
    ['USD', '0.000001', 1],
    ['USD', '0.999', 100],
    ['JPY', '980.4', 981],
    ['HUF', '0.1', 1],
    ['TWD', '1.001', 101],
    ['JOD', '12.3451', 12346],
  ] as const)('money-read: a rest of spending rounds up, %s "%s" is %i', (code, text, minor) => {
    expect(fromDecimalText(text, DIGITS[code], 'up')).toBe(minor);
    expect(fromDecimalText(text, DIGITS[code], 'exact')).toBeNull();
  });

  it.each([
    ...['', '.', '.5', '5.', '1.2.3', '-1', '-0.01', '+1', '1e3', '12,34', '1 000', ' 1', '1\n'],
    ...['NaN', '90071992547409.92', '9'.repeat(400), 12.34, null, undefined, {}, ['1']],
  ])('money-read: spending of %j cannot be read and is null', (text) => {
    expect(fromDecimalText(text, 2, 'up')).toBeNull();
    expect(fromDecimalText(text, 2, 'exact')).toBeNull();
  });

  it('money-read: spending that rounds up beyond what we can hold is null', () => {
    expect(fromDecimalText('90071992547409.911', 2, 'up')).toBeNull();
  });
});

describe('the value of a result', () => {
  it.each([
    [1250, 2, '12.50'],
    [1250, 0, '1250'],
    [12345, 3, '12.345'],
    [5, 3, '0.005'],
    [0, 2, '0.00'],
    [MAX, 2, '90071992547409.91'],
  ])('money-read: %i with %i digits is "%s", and reads back the same', (minor, digits, text) => {
    expect(toPlainDecimal(minor, digits)).toBe(text);
    expect(fromDecimalText(text, digits, 'exact')).toBe(minor);
  });
});
