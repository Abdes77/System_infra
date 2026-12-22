// Cases of `wholeUnits` and `ecSalesList`. Expected values are written by hand. Amounts of
// `EC_CASES` are debit positive, so a sale is negative.
import type { EcInputRow, EcRow } from '../src/index.ts';

export const WHOLE_UNIT_CASES: (
  | { name: string; minor: number; digits: number; expected: number }
  | { name: string; minor: number; digits: number; throws: true }
)[] = [
  { name: 'positive remainder is dropped', minor: 12345, digits: 2, expected: 123 },
  { name: 'negative remainder is dropped toward zero', minor: -12345, digits: 2, expected: -123 },
  { name: 'exact multiple', minor: 50000, digits: 2, expected: 500 },
  { name: 'exact negative multiple', minor: -50000, digits: 2, expected: -500 },
  { name: 'zero', minor: 0, digits: 2, expected: 0 },
  { name: 'zero digits keeps the number', minor: 987, digits: 0, expected: 987 },
  { name: 'zero digits keeps a negative number', minor: -987, digits: 0, expected: -987 },
  { name: 'three digits', minor: 1999, digits: 3, expected: 1 },
  { name: 'three digits, negative', minor: -1999, digits: 3, expected: -1 },
  { name: 'a negative amount below one unit is 0, not -0', minor: -99, digits: 2, expected: 0 },
  { name: 'a positive amount below one unit is 0', minor: 99, digits: 2, expected: 0 },
  {
    name: 'the largest safe integer, two digits',
    minor: 9007199254740991,
    digits: 2,
    expected: 90071992547409,
  },
  {
    name: 'the smallest safe integer, two digits',
    minor: -9007199254740991,
    digits: 2,
    expected: -90071992547409,
  },
  {
    name: 'the largest safe integer, zero digits',
    minor: 9007199254740991,
    digits: 0,
    expected: 9007199254740991,
  },
  {
    name: 'the largest safe integer, three digits',
    minor: 9007199254740991,
    digits: 3,
    expected: 9007199254740,
  },
  { name: 'six digits', minor: 123456789, digits: 6, expected: 123 },
  { name: 'a fraction throws', minor: 1.5, digits: 2, throws: true },
  { name: 'NaN throws', minor: Number.NaN, digits: 2, throws: true },
  { name: 'Infinity throws', minor: Number.POSITIVE_INFINITY, digits: 2, throws: true },
  { name: '2 ** 53 throws', minor: 2 ** 53, digits: 2, throws: true },
  { name: 'negative digits throw', minor: 100, digits: -1, throws: true },
  { name: 'seven digits throw', minor: 100, digits: 7, throws: true },
  { name: 'fractional digits throw', minor: 100, digits: 1.5, throws: true },
  { name: 'NaN digits throw', minor: 100, digits: Number.NaN, throws: true },
];

const row = (vatNumber: string | null, category: string, amount: number): EcInputRow => ({
  vatNumber,
  category,
  amount,
});

export const EC_CASES: {
  name: string;
  rows: EcInputRow[];
  digits?: number;
  expected: EcRow[];
}[] = [
  { name: 'no rows', rows: [], expected: [] },
  {
    name: 'goods of one buyer',
    rows: [row('DE123456789', 'K', -100000)],
    expected: [
      { vatNumber: 'DE123456789', country: 'DE', goods: 1000, services: 0, triangular: 0 },
    ],
  },
  {
    name: 'goods and services of one buyer',
    rows: [row('DK12345678', 'K', -250000), row('DK12345678', 'AE', -75000)],
    expected: [
      { vatNumber: 'DK12345678', country: 'DK', goods: 2500, services: 750, triangular: 0 },
    ],
  },
  {
    name: 'white space and case give one buyer',
    rows: [row('de 123 456 789', 'K', -10000), row(' DE123456789\t', 'K', -5000)],
    expected: [{ vatNumber: 'DE123456789', country: 'DE', goods: 150, services: 0, triangular: 0 }],
  },
  {
    name: 'a credit that nets the group to 0 leaves it out',
    rows: [row('FI12345678', 'K', -100000), row('FI12345678', 'K', 100000)],
    expected: [],
  },
  {
    name: 'a credit that nets goods to 0 keeps the services',
    rows: [
      row('NL123456789B01', 'K', -100000),
      row('NL123456789B01', 'K', 100000),
      row('NL123456789B01', 'AE', -20000),
    ],
    expected: [
      { vatNumber: 'NL123456789B01', country: 'NL', goods: 0, services: 200, triangular: 0 },
    ],
  },
  {
    name: 'a negative sum (more credits than sales) stays negative',
    rows: [row('FR12345678901', 'K', -10000), row('FR12345678901', 'K', 30000)],
    expected: [
      { vatNumber: 'FR12345678901', country: 'FR', goods: -200, services: 0, triangular: 0 },
    ],
  },
  {
    name: 'other categories are ignored',
    rows: [
      row('DE123456789', 'S', -100000),
      row('DE123456789', 'E', -100000),
      row('DE123456789', 'Z', -100000),
      row('DE123456789', 'G', -100000),
      row('DE123456789', 'O', -100000),
      row('DE123456789', 'k', -100000),
    ],
    expected: [],
  },
  {
    name: 'a buyer with only other categories does not appear',
    rows: [row('DE123456789', 'S', -100000), row('BE0123456789', 'K', -10000)],
    expected: [
      { vatNumber: 'BE0123456789', country: 'BE', goods: 100, services: 0, triangular: 0 },
    ],
  },
  {
    name: 'a missing VAT number is the group of the empty key',
    rows: [row(null, 'K', -50000), row('', 'AE', -30000), row('  ', 'K', -10000)],
    expected: [{ vatNumber: '', country: '', goods: 600, services: 300, triangular: 0 }],
  },
  {
    name: 'the Greek prefix EL is a country',
    rows: [row('EL123456789', 'AE', -40000)],
    expected: [{ vatNumber: 'EL123456789', country: 'EL', goods: 0, services: 400, triangular: 0 }],
  },
  {
    name: 'the Northern Ireland prefix XI is a country',
    rows: [row('xi 123 4567 89', 'K', -60000)],
    expected: [{ vatNumber: 'XI123456789', country: 'XI', goods: 600, services: 0, triangular: 0 }],
  },
  {
    name: 'a number that starts with digits has no country',
    rows: [row('1234567890', 'K', -20000)],
    expected: [{ vatNumber: '1234567890', country: '', goods: 200, services: 0, triangular: 0 }],
  },
  {
    name: 'a number with one letter first has no country',
    rows: [row('E1234567890', 'K', -20000)],
    expected: [{ vatNumber: 'E1234567890', country: '', goods: 200, services: 0, triangular: 0 }],
  },
  {
    name: 'rows are sorted by VAT number, the empty key first',
    rows: [
      row('NL123456789B01', 'K', -10000),
      row('DE123456789', 'K', -10000),
      row(null, 'K', -10000),
      row('AT U12345678', 'K', -10000),
      row('DK12345678', 'K', -10000),
    ],
    expected: [
      { vatNumber: '', country: '', goods: 100, services: 0, triangular: 0 },
      { vatNumber: 'ATU12345678', country: 'AT', goods: 100, services: 0, triangular: 0 },
      { vatNumber: 'DE123456789', country: 'DE', goods: 100, services: 0, triangular: 0 },
      { vatNumber: 'DK12345678', country: 'DK', goods: 100, services: 0, triangular: 0 },
      { vatNumber: 'NL123456789B01', country: 'NL', goods: 100, services: 0, triangular: 0 },
    ],
  },
  {
    name: 'minor units add up across rows before truncation',
    rows: [
      row('DE123456789', 'K', -150),
      row('DE123456789', 'K', -150),
      row('DE123456789', 'K', -150),
      row('DE123456789', 'K', -150),
    ],
    expected: [{ vatNumber: 'DE123456789', country: 'DE', goods: 6, services: 0, triangular: 0 }],
  },
  {
    name: 'truncation of a negative sum goes toward zero',
    rows: [row('DE123456789', 'K', 150), row('DE123456789', 'K', 150), row('DE123456789', 'K', 99)],
    expected: [{ vatNumber: 'DE123456789', country: 'DE', goods: -3, services: 0, triangular: 0 }],
  },
  {
    name: 'a group under one unit stays in the list as 0 whole units',
    rows: [row('DE123456789', 'K', -99)],
    expected: [{ vatNumber: 'DE123456789', country: 'DE', goods: 0, services: 0, triangular: 0 }],
  },
  {
    name: 'goods and services of different buyers',
    rows: [row('DE123456789', 'K', -100000), row('SE556677889901', 'AE', -200000)],
    expected: [
      { vatNumber: 'DE123456789', country: 'DE', goods: 1000, services: 0, triangular: 0 },
      { vatNumber: 'SE556677889901', country: 'SE', goods: 0, services: 2000, triangular: 0 },
    ],
  },
  {
    name: 'digits 0 keeps the amounts as they are',
    rows: [row('DE123456789', 'K', -1234)],
    digits: 0,
    expected: [
      { vatNumber: 'DE123456789', country: 'DE', goods: 1234, services: 0, triangular: 0 },
    ],
  },
  {
    name: 'digits 3 for a currency with three decimals',
    rows: [row('DE123456789', 'K', -12345), row('DE123456789', 'AE', -9999)],
    digits: 3,
    expected: [{ vatNumber: 'DE123456789', country: 'DE', goods: 12, services: 9, triangular: 0 }],
  },
];
