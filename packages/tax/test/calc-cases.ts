// The fixed cases for `calculateDocument` (design part 15, D14 and section 9, KT1). Every expected
// value is derived by hand; `calc-table.test.ts` checks each one against the decimal-string
// reference of `calc-reference.ts`, whose header comment states the rules. `digits` is the
// currency's number of minor-unit digits the case is written for (0 as JPY, 2 as SEK or EUR,
// 3 as KWD): the calculation itself works on whole minor units and does not read it.

export type CalcCode = 'empty' | 'too_precise' | 'out_of_range';

export type CaseLine = {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  category: string;
  rate: string;
};

export type CaseRow = { category: string; rate: string; taxable: number; tax: number };

export type CaseExpected =
  | {
      lines: { net: number }[];
      breakdown: CaseRow[];
      netTotal: number;
      taxTotal: number;
      total: number;
    }
  | { error: CalcCode; line: number | null };

export type CalcCase = {
  why: string;
  digits: 0 | 2 | 3;
  lines: CaseLine[];
  expected: CaseExpected;
};

const MAX = Number.MAX_SAFE_INTEGER;

/** A line; the discount property is left out when no discount is given. */
function ln(
  quantity: number,
  unitPrice: number,
  category: string,
  rate: string,
  discountPercent?: number | null,
): CaseLine {
  return discountPercent === undefined
    ? { quantity, unitPrice, category, rate }
    : { quantity, unitPrice, discountPercent, category, rate };
}

/** An expected document: the nets in line order, the rows in breakdown order, the totals. */
function ok(
  nets: number[],
  rows: [category: string, rate: string, taxable: number, tax: number][],
  netTotal: number,
  taxTotal: number,
  total: number,
): CaseExpected {
  return {
    lines: nets.map((net) => ({ net })),
    breakdown: rows.map(([category, rate, taxable, tax]) => ({ category, rate, taxable, tax })),
    netTotal,
    taxTotal,
    total,
  };
}

function fail(error: CalcCode, line: number | null): CaseExpected {
  return { error, line };
}

/** One line whose rate is already written the normalized way: one row, the same as the line. */
function single(
  why: string,
  digits: 0 | 2 | 3,
  line: CaseLine,
  net: number,
  tax: number,
  total: number,
): CalcCase {
  return {
    why,
    digits,
    lines: [line],
    expected: ok([net], [[line.category, line.rate, net, tax]], net, tax, total),
  };
}

const basics: CalcCase[] = [
  single('one item at 25 %: 100 + 25', 2, ln(1, 100, 'S', '25'), 100, 25, 125),
  single('tax 1 × 0.25 = 0.25 rounds down to 0', 2, ln(1, 1, 'S', '25'), 1, 0, 1),
  single('tax 2 × 0.25 = 0.5 exactly rounds up to 1', 2, ln(1, 2, 'S', '25'), 2, 1, 3),
  single('tax -2 × 0.25 = -0.5 exactly rounds away to -1', 2, ln(1, -2, 'S', '25'), -2, -1, -3),
  single('tax 6 × 0.25 = 1.5 rounds up to 2', 2, ln(1, 6, 'S', '25'), 6, 2, 8),
  single('tax -6 × 0.25 = -1.5 rounds away to -2', 2, ln(1, -6, 'S', '25'), -6, -2, -8),
  single('tax 10 × 0.25 = 2.5 rounds up to 3', 2, ln(1, 10, 'S', '25'), 10, 3, 13),
  single('tax -10 × 0.25 = -2.5 rounds away to -3', 2, ln(1, -10, 'S', '25'), -10, -3, -13),
  single('tax 14 × 0.25 = 3.5 rounds up to 4', 2, ln(1, 14, 'S', '25'), 14, 4, 18),
  single('tax 3 × 0.25 = 0.75 rounds up to 1', 2, ln(1, 3, 'S', '25'), 3, 1, 4),
  single('tax 5 × 0.25 = 1.25 rounds down to 1', 2, ln(1, 5, 'S', '25'), 5, 1, 6),
  single('tax -5 × 0.25 = -1.25 rounds toward zero to -1', 2, ln(1, -5, 'S', '25'), -5, -1, -6),
  single('tax 7 × 0.25 = 1.75 rounds up to 2', 2, ln(1, 7, 'S', '25'), 7, 2, 9),
  single('tax -7 × 0.25 = -1.75 rounds away to -2', 2, ln(1, -7, 'S', '25'), -7, -2, -9),
  single('3 × 1999 = 5997, tax 1499.25 → 1499', 2, ln(3, 1999, 'S', '25'), 5997, 1499, 7496),
  single('a return: -3 × 1999 = -5997, tax -1499', 2, ln(-3, 1999, 'S', '25'), -5997, -1499, -7496),
  single(
    '-2 × -500 = 1000: two minus signs make a sale',
    2,
    ln(-2, -500, 'S', '25'),
    1000,
    250,
    1250,
  ),
];

const rates: CalcCase[] = [
  single('12 %: 1000 → 120', 2, ln(1, 1000, 'S', '12'), 1000, 120, 1120),
  single('12 %: 4 → 0.48 → 0', 2, ln(1, 4, 'S', '12'), 4, 0, 4),
  single('12 %: 5 → 0.6 → 1', 2, ln(1, 5, 'S', '12'), 5, 1, 6),
  single('12 %: -5 → -0.6 → -1', 2, ln(1, -5, 'S', '12'), -5, -1, -6),
  single('12 %: 1237 → 148.44 → 148', 2, ln(1, 1237, 'S', '12'), 1237, 148, 1385),
  single('12 %: 1238 → 148.56 → 149', 2, ln(1, 1238, 'S', '12'), 1238, 149, 1387),
  single('6 %: 25 → 1.5 exactly → 2', 2, ln(1, 25, 'S', '6'), 25, 2, 27),
  single('6 %: -25 → -1.5 exactly → -2', 2, ln(1, -25, 'S', '6'), -25, -2, -27),
  single('6 %: 75 → 4.5 exactly → 5', 2, ln(1, 75, 'S', '6'), 75, 5, 80),
  single('6 %: 8 → 0.48 → 0', 2, ln(1, 8, 'S', '6'), 8, 0, 8),
  single('6 %: 9 → 0.54 → 1', 2, ln(1, 9, 'S', '6'), 9, 1, 10),
  single('25.5 %: 100 → 25.5 exactly → 26', 2, ln(1, 100, 'S', '25.5'), 100, 26, 126),
  single('25.5 %: -100 → -25.5 exactly → -26', 2, ln(1, -100, 'S', '25.5'), -100, -26, -126),
  single('25.5 %: 1 → 0.255 → 0', 2, ln(1, 1, 'S', '25.5'), 1, 0, 1),
  single('25.5 %: 2 → 0.51 → 1', 2, ln(1, 2, 'S', '25.5'), 2, 1, 3),
  single('25.5 %: 1000 → 255', 2, ln(1, 1000, 'S', '25.5'), 1000, 255, 1255),
  single('25.5 %: 3 × 333 = 999 → 254.745 → 255', 2, ln(3, 333, 'S', '25.5'), 999, 255, 1254),
  single('7.25 %: 100 → 7.25 → 7', 2, ln(1, 100, 'S', '7.25'), 100, 7, 107),
  single('7.25 %: 200 → 14.5 exactly → 15', 2, ln(1, 200, 'S', '7.25'), 200, 15, 215),
  single('7.25 %: -200 → -14.5 exactly → -15', 2, ln(1, -200, 'S', '7.25'), -200, -15, -215),
  single('7.25 %: 1000 → 72.5 exactly → 73', 2, ln(1, 1000, 'S', '7.25'), 1000, 73, 1073),
  single('7.25 %: 1 → 0.0725 → 0', 2, ln(1, 1, 'S', '7.25'), 1, 0, 1),
  single('7.25 %: 7 → 0.5075 → 1', 2, ln(1, 7, 'S', '7.25'), 7, 1, 8),
  single('7.25 %: 6 → 0.435 → 0', 2, ln(1, 6, 'S', '7.25'), 6, 0, 6),
  single('zero rate Z 0: no tax', 2, ln(1, 1000, 'Z', '0'), 1000, 0, 1000),
  single('exempt E 0: no tax', 2, ln(1, 5000, 'E', '0'), 5000, 0, 5000),
  single('reverse charge AE 0: 10 × 12345', 2, ln(10, 12345, 'AE', '0'), 123450, 0, 123450),
  single('intra-EU K 0 credited: -777', 2, ln(1, -777, 'K', '0'), -777, 0, -777),
  single('export G 0: 2 × 2500', 2, ln(2, 2500, 'G', '0'), 5000, 0, 5000),
  single('outside scope O 0: 99', 2, ln(1, 99, 'O', '0'), 99, 0, 99),
  single('Canary Islands L 7 %: 1000 → 70', 2, ln(1, 1000, 'L', '7'), 1000, 70, 1070),
  single('Canary Islands L 7 %: 50 → 3.5 exactly → 4', 2, ln(1, 50, 'L', '7'), 50, 4, 54),
  single('Ceuta M 10 %: 1005 → 100.5 exactly → 101', 2, ln(1, 1005, 'M', '10'), 1005, 101, 1106),
  single('Ceuta M 0.5 %: 1000 → 5', 2, ln(1, 1000, 'M', '0.5'), 1000, 5, 1005),
  single('Ceuta M 0.5 %: 100 → 0.5 exactly → 1', 2, ln(1, 100, 'M', '0.5'), 100, 1, 101),
  single(
    'rate 100 % on 4503599627370495: total 9007199254740990 still safe',
    0,
    ln(1, 4503599627370495, 'S', '100'),
    4503599627370495,
    4503599627370495,
    9007199254740990,
  ),
];

const discounts: CalcCase[] = [
  single('discount 10 %: 999 → 899.1 → 899', 2, ln(1, 999, 'S', '25', 10), 899, 225, 1124),
  single('discount 10 %: 15 → 13.5 exactly → 14', 2, ln(1, 15, 'S', '25', 10), 14, 4, 18),
  single('discount 10 %: -15 → -13.5 exactly → -14', 2, ln(1, -15, 'S', '25', 10), -14, -4, -18),
  single('discount 10 %: 25 → 22.5 → 23, tax 5.75 → 6', 2, ln(1, 25, 'S', '25', 10), 23, 6, 29),
  single('discount 100 %: net 0', 2, ln(1, 12345, 'S', '25', 100), 0, 0, 0),
  single(
    'discount 100 % on a negative price: 0, never -0',
    2,
    ln(1, -12345, 'S', '25', 100),
    0,
    0,
    0,
  ),
  single('discount 0 given explicitly', 2, ln(1, 1000, 'S', '25', 0), 1000, 250, 1250),
  single('discount null counts as 0', 2, ln(1, 1000, 'S', '25', null), 1000, 250, 1250),
  single('discount 12.5 %: 875, tax 218.75 → 219', 2, ln(1, 1000, 'S', '25', 12.5), 875, 219, 1094),
  single(
    'discount 33.33 % (2 decimals): 10000 → 6667, tax 1666.75 → 1667',
    2,
    ln(1, 10000, 'S', '25', 33.33),
    6667,
    1667,
    8334,
  ),
  single(
    'discount 33.333 % (3 decimals): 100000 → 66667, tax 16666.75 → 16667',
    2,
    ln(1, 100000, 'S', '25', 33.333),
    66667,
    16667,
    83334,
  ),
  single(
    'discount 12.3456 % (4 decimals): 1000000 → 876544, tax 219136',
    2,
    ln(1, 1000000, 'S', '25', 12.3456),
    876544,
    219136,
    1095680,
  ),
  single('discount 50 % of 1: 0.5 exactly → 1', 2, ln(1, 1, 'S', '25', 50), 1, 0, 1),
  single('discount 50 % of -1: -0.5 exactly → -1', 2, ln(1, -1, 'S', '25', 50), -1, 0, -1),
  single(
    'discount 0.0005 %: 100000 → 99999.5 exactly → 100000',
    2,
    ln(1, 100000, 'S', '25', 0.0005),
    100000,
    25000,
    125000,
  ),
  single(
    'discount 0.0005 %: -100000 → -99999.5 exactly → -100000',
    2,
    ln(1, -100000, 'S', '25', 0.0005),
    -100000,
    -25000,
    -125000,
  ),
  single(
    'discount 0.0006 %: 100000 → 99999.4 → 99999, tax 24999.75 → 25000',
    2,
    ln(1, 100000, 'S', '25', 0.0006),
    99999,
    25000,
    124999,
  ),
  single(
    'discount 0.0006 %: -100000 → -99999.4 → -99999',
    2,
    ln(1, -100000, 'S', '25', 0.0006),
    -99999,
    -25000,
    -124999,
  ),
  single(
    'discount 0.0001 %: 10000 → 9999.99 → 10000',
    2,
    ln(1, 10000, 'S', '25', 0.0001),
    10000,
    2500,
    12500,
  ),
  single('discount 99.9999 %: 999 → 0.000999 → 0', 2, ln(1, 999, 'S', '25', 99.9999), 0, 0, 0),
  single(
    'discount 99.9999 %: 500000 → 0.5 exactly → 1',
    2,
    ln(1, 500000, 'S', '25', 99.9999),
    1,
    0,
    1,
  ),
  single(
    'discount 99.9999 %: -500000 → -0.5 exactly → -1',
    2,
    ln(1, -500000, 'S', '25', 99.9999),
    -1,
    0,
    -1,
  ),
  single(
    'discount 1.1 % (1 decimal): 4999 → 4944.011 → 4944',
    2,
    ln(1, 4999, 'S', '25', 1.1),
    4944,
    1236,
    6180,
  ),
  single('discount 7.5 %: 200 → 185, tax 46.25 → 46', 2, ln(1, 200, 'S', '25', 7.5), 185, 46, 231),
  single(
    'discount 2.25 %: 200 → 195.5 exactly → 196',
    2,
    ln(1, 200, 'S', '25', 2.25),
    196,
    49,
    245,
  ),
  single(
    'discount 2.25 %: -200 → -195.5 exactly → -196',
    2,
    ln(1, -200, 'S', '25', 2.25),
    -196,
    -49,
    -245,
  ),
];

const quantities: CalcCase[] = [
  single('quantity 0.5 × 3 = 1.5 exactly → 2', 2, ln(0.5, 3, 'S', '25'), 2, 1, 3),
  single('quantity 0.5 × -3 = -1.5 exactly → -2', 2, ln(0.5, -3, 'S', '25'), -2, -1, -3),
  single('quantity -0.5 × 3 = -1.5 exactly → -2', 2, ln(-0.5, 3, 'S', '25'), -2, -1, -3),
  single('quantity 0.333333 × 300 = 99.9999 → 100', 2, ln(0.333333, 300, 'S', '25'), 100, 25, 125),
  single(
    'quantity 1.234567 (6 decimals) × 1000000 = 1234567',
    2,
    ln(1.234567, 1000000, 'S', '25'),
    1234567,
    308642,
    1543209,
  ),
  single(
    'quantity 0.000001 × 500000 = 0.5 exactly → 1',
    2,
    ln(0.000001, 500000, 'S', '25'),
    1,
    0,
    1,
  ),
  single('quantity 0.000001 × 499999 = 0.499999 → 0', 2, ln(0.000001, 499999, 'S', '25'), 0, 0, 0),
  single(
    'quantity -0.000001 × 500000 = -0.5 exactly → -1',
    2,
    ln(-0.000001, 500000, 'S', '25'),
    -1,
    0,
    -1,
  ),
  single('quantity -0.000001 × 1 rounds to 0, never -0', 2, ln(-0.000001, 1, 'S', '25'), 0, 0, 0),
  single('quantity 2.5 × 3 = 7.5 exactly → 8', 2, ln(2.5, 3, 'S', '25'), 8, 2, 10),
  single('quantity 1.5 × 199 = 298.5 exactly → 299', 2, ln(1.5, 199, 'S', '25'), 299, 75, 374),
  single('quantity 0 gives 0', 2, ln(0, 1000, 'S', '25'), 0, 0, 0),
  single('price 0 gives 0', 2, ln(3, 0, 'S', '25'), 0, 0, 0),
  single(
    'quantity 2.5 × 199 with 10 % off = 447.75 → 448',
    2,
    ln(2.5, 199, 'S', '25', 10),
    448,
    112,
    560,
  ),
  single(
    'quantity 0.75 × 1333 with 2.5 % off = 974.75625 → 975',
    2,
    ln(0.75, 1333, 'S', '25', 2.5),
    975,
    244,
    1219,
  ),
  single(
    'quantity 12.345678 × 100 = 1234.5678 → 1235',
    2,
    ln(12.345678, 100, 'S', '25'),
    1235,
    309,
    1544,
  ),
  single(
    'quantity 0.1 × 5 = 0.5 exactly → 1 (0.1 is the text "0.1")',
    2,
    ln(0.1, 5, 'S', '25'),
    1,
    0,
    1,
  ),
  single('quantity 0.3 × 5 = 1.5 exactly → 2', 2, ln(0.3, 5, 'S', '25'), 2, 1, 3),
  single('quantity 1e21 (no decimals) × price 0 = 0', 2, ln(1e21, 0, 'S', '25'), 0, 0, 0),
  single(
    'quantity 1.000001 × 1000000000000 = 1000001000000',
    2,
    ln(1.000001, 1000000000000, 'Z', '0'),
    1000001000000,
    0,
    1000001000000,
  ),
];

const yen: CalcCase[] = [
  single('JPY: 3 × 1000 at 10 %', 0, ln(3, 1000, 'S', '10'), 3000, 300, 3300),
  single('JPY: 105 at 10 % → 10.5 exactly → 11', 0, ln(1, 105, 'S', '10'), 105, 11, 116),
  single('JPY: -105 at 10 % → -10.5 exactly → -11', 0, ln(1, -105, 'S', '10'), -105, -11, -116),
  single('JPY: 98 at 8 % → 7.84 → 8', 0, ln(1, 98, 'S', '8'), 98, 8, 106),
  single(
    'JPY: 7 × 333 with 15 % off = 1981.35 → 1981, tax 198.1 → 198',
    0,
    ln(7, 333, 'S', '10', 15),
    1981,
    198,
    2179,
  ),
  single(
    'JPY: 90071992547409 at 10 % → 9007199254740.9 → 9007199254741',
    0,
    ln(1, 90071992547409, 'S', '10'),
    90071992547409,
    9007199254741,
    99079191802150,
  ),
  single('JPY: 1 at 10 % → 0.1 → 0', 0, ln(1, 1, 'S', '10'), 1, 0, 1),
  single('JPY: 5 at 10 % → 0.5 exactly → 1', 0, ln(1, 5, 'S', '10'), 5, 1, 6),
  single('JPY: -5 at 10 % → -0.5 exactly → -1', 0, ln(1, -5, 'S', '10'), -5, -1, -6),
  single('JPY: 1.5 × 333 = 499.5 exactly → 500', 0, ln(1.5, 333, 'S', '8'), 500, 40, 540),
];

const dinar: CalcCase[] = [
  single('KWD: 1.500 at 25 %', 3, ln(1, 1500, 'S', '25'), 1500, 375, 1875),
  single('KWD: 2 × 1.234', 3, ln(2, 1234, 'S', '25'), 2468, 617, 3085),
  single('KWD: 1.001 at 25 % → 250.25 → 250', 3, ln(1, 1001, 'S', '25'), 1001, 250, 1251),
  single('KWD: 1.002 at 25 % → 250.5 exactly → 251', 3, ln(1, 1002, 'S', '25'), 1002, 251, 1253),
  single(
    'KWD: -1.002 at 25 % → -250.5 exactly → -251',
    3,
    ln(1, -1002, 'S', '25'),
    -1002,
    -251,
    -1253,
  ),
  single('KWD: 0.125 × 1.000 = 125, tax 31.25 → 31', 3, ln(0.125, 1000, 'S', '25'), 125, 31, 156),
  single('KWD: 1.250 at 12 %', 3, ln(1, 1250, 'S', '12'), 1250, 150, 1400),
  single('KWD: 0.001 × 500 = 0.5 exactly → 1', 3, ln(0.001, 500, 'S', '25'), 1, 0, 1),
  single('KWD: -1.250 at 7.25 % → -90.625 → -91', 3, ln(1, -1250, 'S', '7.25'), -1250, -91, -1341),
  single(
    'KWD: 2.75 × 3333 with 5 % off = 8707.4625 → 8707',
    3,
    ln(2.75, 3333, 'S', '25', 5),
    8707,
    2177,
    10884,
  ),
  single(
    'KWD: 0.001 × 9007199254740991 = 9007199254740.991 → 9007199254741',
    3,
    ln(0.001, MAX, 'S', '25'),
    9007199254741,
    2251799813685,
    11258999068426,
  ),
  single(
    'KWD credit: -0.001 × 9007199254740991 → -9007199254741',
    3,
    ln(-0.001, MAX, 'S', '25'),
    -9007199254741,
    -2251799813685,
    -11258999068426,
  ),
];

const large: CalcCase[] = [
  single('the largest safe price at 0 %', 2, ln(1, MAX, 'Z', '0'), MAX, 0, MAX),
  single('the largest safe credit at 0 %', 2, ln(1, -MAX, 'Z', '0'), -MAX, 0, -MAX),
  {
    why: 'the largest safe price at 25 %: the total 1.25 × 2^53 overflows',
    digits: 2,
    lines: [ln(1, MAX, 'S', '25')],
    expected: fail('out_of_range', null),
  },
  single(
    '7205759403792793 at 25 %: tax 1801439850948198.25 → …198, total exactly 2^53 − 1',
    2,
    ln(1, 7205759403792793, 'S', '25'),
    7205759403792793,
    1801439850948198,
    MAX,
  ),
  {
    why: '7205759403792794 at 25 %: tax …198.5 → …199, total 2^53 + 1 overflows',
    digits: 2,
    lines: [ln(1, 7205759403792794, 'S', '25')],
    expected: fail('out_of_range', null),
  },
  single(
    '2 × 4503599627370495 = 2^53 − 2',
    0,
    ln(2, 4503599627370495, 'Z', '0'),
    9007199254740990,
    0,
    9007199254740990,
  ),
  {
    why: '2 × 4503599627370496 = 2^53: the net overflows',
    digits: 0,
    lines: [ln(2, 4503599627370496, 'Z', '0')],
    expected: fail('out_of_range', 0),
  },
  {
    why: 'two safe nets of 2^52 make a row of 2^53 that overflows',
    digits: 0,
    lines: [ln(1, 4503599627370496, 'Z', '0'), ln(1, 4503599627370496, 'Z', '0')],
    expected: fail('out_of_range', null),
  },
  {
    why: 'the largest price and its credit cancel to 0',
    digits: 2,
    lines: [ln(1, MAX, 'S', '25'), ln(1, -MAX, 'S', '25')],
    expected: ok([MAX, -MAX], [['S', '25', 0, 0]], 0, 0, 0),
  },
  single(
    'half of 2^53 − 1 with 50 % off: …495.5 exactly → 4503599627370496',
    2,
    ln(1, MAX, 'Z', '0', 50),
    4503599627370496,
    0,
    4503599627370496,
  ),
  single(
    'half of -(2^53 − 1) with 50 % off: → -4503599627370496',
    2,
    ln(1, -MAX, 'Z', '0', 50),
    -4503599627370496,
    0,
    -4503599627370496,
  ),
  single(
    'quantity 0.5 × (2^53 − 1) → 2^52, tax 2^50',
    2,
    ln(0.5, MAX, 'S', '25'),
    4503599627370496,
    1125899906842624,
    5629499534213120,
  ),
  single(
    'quantity 1000000 × 9007199254 = 9007199254000000',
    2,
    ln(1000000, 9007199254, 'Z', '0'),
    9007199254000000,
    0,
    9007199254000000,
  ),
  {
    why: 'quantity 1000000 × 9007199255 overflows the net',
    digits: 2,
    lines: [ln(1000000, 9007199255, 'Z', '0')],
    expected: fail('out_of_range', 0),
  },
  {
    why: 'rate 100 % on 5e15: the total 1e16 overflows',
    digits: 2,
    lines: [ln(1, 5000000000000000, 'S', '100')],
    expected: fail('out_of_range', null),
  },
  {
    why: 'the tax total 5e15 + 4.95e15 overflows while rows and net total are safe',
    digits: 2,
    lines: [
      ln(1, 5000000000000000, 'S', '100'),
      ln(1, 5000000000000000, 'S', '99'),
      ln(1, -4500000000000000, 'Z', '0'),
      ln(1, -4500000000000000, 'Z', '0'),
    ],
    expected: fail('out_of_range', null),
  },
  {
    why: 'the net total 4.6e15 + 4.6e15 overflows while each row is safe',
    digits: 2,
    lines: [ln(1, 4600000000000000, 'S', '25'), ln(1, 4600000000000000, 'Z', '0')],
    expected: fail('out_of_range', null),
  },
  single(
    'quantity 0.000001 × (2^53 − 1) = 9007199254.740991 → 9007199255',
    2,
    ln(0.000001, MAX, 'S', '25'),
    9007199255,
    2251799814,
    11258999069,
  ),
  {
    why: '1.5 × 6004799503160661 = 9007199254740991.5 rounds up past the limit',
    digits: 0,
    lines: [ln(1.5, 6004799503160661, 'Z', '0')],
    expected: fail('out_of_range', 0),
  },
  single(
    '1.5 × 6004799503160660 = 9007199254740990 is safe',
    0,
    ln(1.5, 6004799503160660, 'Z', '0'),
    9007199254740990,
    0,
    9007199254740990,
  ),
  {
    why: '-2 × 2^52 = -2^53: a negative net overflows',
    digits: 0,
    lines: [ln(-2, 4503599627370496, 'Z', '0')],
    expected: fail('out_of_range', 0),
  },
  {
    why: 'two credit nets of -2^52 make a row of -2^53 that overflows',
    digits: 0,
    lines: [ln(1, -4503599627370496, 'Z', '0'), ln(-1, 4503599627370496, 'Z', '0')],
    expected: fail('out_of_range', null),
  },
];

const breakdowns: CalcCase[] = [
  {
    why: 'BR-CO-17: three nets of 1 at 25 % are taxed 0.75 → 1 together (per line: 0)',
    digits: 2,
    lines: [ln(1, 1, 'S', '25'), ln(1, 1, 'S', '25'), ln(1, 1, 'S', '25')],
    expected: ok([1, 1, 1], [['S', '25', 3, 1]], 3, 1, 4),
  },
  {
    why: 'BR-CO-17: two nets of 10 at 25 % are taxed 5 together (per line: 3 + 3 = 6)',
    digits: 2,
    lines: [ln(1, 10, 'S', '25'), ln(1, 10, 'S', '25')],
    expected: ok([10, 10], [['S', '25', 20, 5]], 20, 5, 25),
  },
  {
    why: 'BR-CO-17: four nets of 2 at 25 % are taxed 2 together (per line: 4)',
    digits: 2,
    lines: [ln(1, 2, 'S', '25'), ln(1, 2, 'S', '25'), ln(1, 2, 'S', '25'), ln(1, 2, 'S', '25')],
    expected: ok([2, 2, 2, 2], [['S', '25', 8, 2]], 8, 2, 10),
  },
  {
    why: "'25', '25.00' and '25.0' are one row written '25'",
    digits: 2,
    lines: [ln(1, 100, 'S', '25'), ln(1, 100, 'S', '25.00'), ln(1, 100, 'S', '25.0')],
    expected: ok([100, 100, 100], [['S', '25', 300, 75]], 300, 75, 375),
  },
  {
    why: "'7.250' and '7.25' are one row: 200 → 14.5 exactly → 15",
    digits: 2,
    lines: [ln(1, 100, 'S', '7.250'), ln(1, 100, 'S', '7.25')],
    expected: ok([100, 100], [['S', '7.25', 200, 15]], 200, 15, 215),
  },
  {
    why: "'025' is written '25' and '0.0' is written '0'",
    digits: 2,
    lines: [ln(1, 100, 'S', '025'), ln(1, 50, 'Z', '0.0')],
    expected: ok(
      [100, 50],
      [
        ['S', '25', 100, 25],
        ['Z', '0', 50, 0],
      ],
      150,
      25,
      175,
    ),
  },
  {
    why: "'100.0000' is written '100'",
    digits: 2,
    lines: [ln(1, 10, 'S', '100.0000')],
    expected: ok([10], [['S', '100', 10, 10]], 10, 10, 20),
  },
  {
    why: "'12.34560' is written '12.3456': 10000 → 1234.56 → 1235",
    digits: 2,
    lines: [ln(1, 10000, 'S', '12.34560')],
    expected: ok([10000], [['S', '12.3456', 10000, 1235]], 10000, 1235, 11235),
  },
  {
    why: 'the Swedish set, nine rows ordered AE, E, G, K, O, S 6, S 12, S 25, Z',
    digits: 2,
    lines: [
      ln(1, 1000, 'S', '25'),
      ln(1, 1000, 'S', '12'),
      ln(1, 1000, 'S', '6'),
      ln(1, 1000, 'Z', '0'),
      ln(1, 1000, 'E', '0'),
      ln(1, 1000, 'AE', '0'),
      ln(1, 1000, 'K', '0'),
      ln(1, 1000, 'G', '0'),
      ln(1, 1000, 'O', '0'),
    ],
    expected: ok(
      [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
      [
        ['AE', '0', 1000, 0],
        ['E', '0', 1000, 0],
        ['G', '0', 1000, 0],
        ['K', '0', 1000, 0],
        ['O', '0', 1000, 0],
        ['S', '6', 1000, 60],
        ['S', '12', 1000, 120],
        ['S', '25', 1000, 250],
        ['Z', '0', 1000, 0],
      ],
      9000,
      430,
      9430,
    ),
  },
  {
    why: 'rates of one category ordered as numbers: 0, 6, 7.25, 25.5, 100 (not as text)',
    digits: 2,
    lines: [
      ln(1, 1000, 'S', '25.5'),
      ln(1, 1000, 'S', '7.25'),
      ln(1, 1000, 'S', '100'),
      ln(1, 1000, 'S', '6'),
      ln(1, 1000, 'S', '0'),
    ],
    expected: ok(
      [1000, 1000, 1000, 1000, 1000],
      [
        ['S', '0', 1000, 0],
        ['S', '6', 1000, 60],
        ['S', '7.25', 1000, 73],
        ['S', '25.5', 1000, 255],
        ['S', '100', 1000, 1000],
      ],
      5000,
      1388,
      6388,
    ),
  },
  {
    why: 'categories ordered as text: AE before L before M',
    digits: 2,
    lines: [ln(1, 100, 'M', '4'), ln(1, 100, 'L', '7'), ln(1, 100, 'AE', '0')],
    expected: ok(
      [100, 100, 100],
      [
        ['AE', '0', 100, 0],
        ['L', '7', 100, 7],
        ['M', '4', 100, 4],
      ],
      300,
      11,
      311,
    ),
  },
  {
    why: 'S 25 given before S 12 is listed after it',
    digits: 2,
    lines: [ln(1, 100, 'S', '25'), ln(1, 100, 'S', '12')],
    expected: ok(
      [100, 100],
      [
        ['S', '12', 100, 12],
        ['S', '25', 100, 25],
      ],
      200,
      37,
      237,
    ),
  },
  {
    why: 'a sale and a part return in one row: 100 − 40 = 60',
    digits: 2,
    lines: [ln(1, 100, 'S', '25'), ln(1, -40, 'S', '25')],
    expected: ok([100, -40], [['S', '25', 60, 15]], 60, 15, 75),
  },
  {
    why: 'a row of 10 − 12 = -2 is taxed -0.5 exactly → -1',
    digits: 2,
    lines: [ln(1, 10, 'S', '25'), ln(1, -12, 'S', '25')],
    expected: ok([10, -12], [['S', '25', -2, -1]], -2, -1, -3),
  },
  {
    why: 'a credit note over three rows',
    digits: 2,
    lines: [ln(-1, 1000, 'S', '25'), ln(-2, 500, 'S', '12'), ln(-1, 300, 'Z', '0')],
    expected: ok(
      [-1000, -1000, -300],
      [
        ['S', '12', -1000, -120],
        ['S', '25', -1000, -250],
        ['Z', '0', -300, 0],
      ],
      -2300,
      -370,
      -2670,
    ),
  },
  single(
    'a credit with 10 % off: -3 × 1999 = -5997 → -5397.3 → -5397',
    2,
    ln(-3, 1999, 'S', '25', 10),
    -5397,
    -1349,
    -6746,
  ),
  {
    why: 'a row that cancels to 0 stays in the breakdown',
    digits: 2,
    lines: [ln(1, 500, 'S', '25'), ln(-1, 500, 'S', '25'), ln(1, 200, 'S', '12')],
    expected: ok(
      [500, -500, 200],
      [
        ['S', '12', 200, 24],
        ['S', '25', 0, 0],
      ],
      200,
      24,
      224,
    ),
  },
  {
    why: '20 lines of 1 at 25 %: the row 20 is taxed 5 (per line: 0)',
    digits: 2,
    lines: Array.from({ length: 20 }, () => ln(1, 1, 'S', '25')),
    expected: ok(
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      [['S', '25', 20, 5]],
      20,
      5,
      25,
    ),
  },
  {
    why: '24 lines of 100 to 2400, odd ones at 25 % (14400 → 3600), even ones at 12 % (15600 → 1872)',
    digits: 2,
    lines: Array.from({ length: 24 }, (_, i) =>
      ln(1, 100 * (i + 1), 'S', i % 2 === 0 ? '25' : '12'),
    ),
    expected: ok(
      [
        100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700,
        1800, 1900, 2000, 2100, 2200, 2300, 2400,
      ],
      [
        ['S', '12', 15600, 1872],
        ['S', '25', 14400, 3600],
      ],
      30000,
      5472,
      35472,
    ),
  },
  {
    why: '22 lines of 0.5 × 1: each net rounds to 1, the row 22 is taxed 5.5 exactly → 6',
    digits: 2,
    lines: Array.from({ length: 22 }, () => ln(0.5, 1, 'S', '25')),
    expected: ok(
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      [['S', '25', 22, 6]],
      22,
      6,
      28,
    ),
  },
];

/** One line that fails on one field: the error at line 0. */
function bad(why: string, line: CaseLine, error: CalcCode): CalcCase {
  return { why, digits: 2, lines: [line], expected: fail(error, 0) };
}

const fine = ln(1, 100, 'S', '25');

const errors: CalcCase[] = [
  { why: 'no lines: empty', digits: 2, lines: [], expected: fail('empty', null) },
  bad('quantity NaN', ln(Number.NaN, 100, 'S', '25'), 'out_of_range'),
  bad('quantity Infinity', ln(Number.POSITIVE_INFINITY, 100, 'S', '25'), 'out_of_range'),
  bad('quantity -Infinity', ln(Number.NEGATIVE_INFINITY, 100, 'S', '25'), 'out_of_range'),
  bad('quantity 0.1234567 has 7 decimals', ln(0.1234567, 100, 'S', '25'), 'too_precise'),
  bad('quantity 1e-7 is 0.0000001 written out', ln(1e-7, 100, 'S', '25'), 'too_precise'),
  bad('quantity 0.1 + 0.2 is 0.30000000000000004', ln(0.1 + 0.2, 100, 'S', '25'), 'too_precise'),
  bad('quantity 0.0000015 has 7 decimals', ln(0.0000015, 100, 'S', '25'), 'too_precise'),
  bad('unit price 1.5 is not whole minor units', ln(1, 1.5, 'S', '25'), 'out_of_range'),
  bad('unit price NaN', ln(1, Number.NaN, 'S', '25'), 'out_of_range'),
  bad('unit price 2^53 is not a safe integer', ln(1, MAX + 1, 'S', '25'), 'out_of_range'),
  bad('unit price -Infinity', ln(1, Number.NEGATIVE_INFINITY, 'S', '25'), 'out_of_range'),
  bad('discount -1 %', ln(1, 100, 'S', '25', -1), 'out_of_range'),
  bad('discount 100.5 %', ln(1, 100, 'S', '25', 100.5), 'out_of_range'),
  bad('discount NaN', ln(1, 100, 'S', '25', Number.NaN), 'out_of_range'),
  bad('discount Infinity', ln(1, 100, 'S', '25', Number.POSITIVE_INFINITY), 'out_of_range'),
  bad('discount 12.34567 has 5 decimals', ln(1, 100, 'S', '25', 12.34567), 'too_precise'),
  bad('discount 0.00001 has 5 decimals', ln(1, 100, 'S', '25', 0.00001), 'too_precise'),
  bad(
    'discount 100.00001: out of range before too precise',
    ln(1, 100, 'S', '25', 100.00001),
    'out_of_range',
  ),
  bad("rate ''", ln(1, 100, 'S', ''), 'out_of_range'),
  bad("rate '-6'", ln(1, 100, 'S', '-6'), 'out_of_range'),
  bad("rate '6.' has a trailing point", ln(1, 100, 'S', '6.'), 'out_of_range'),
  bad("rate '.5' has no integer digit", ln(1, 100, 'S', '.5'), 'out_of_range'),
  bad("rate '1e1' is not a decimal text", ln(1, 100, 'S', '1e1'), 'out_of_range'),
  bad("rate ' 25' has a space", ln(1, 100, 'S', ' 25'), 'out_of_range'),
  bad("rate '25%' has a sign", ln(1, 100, 'S', '25%'), 'out_of_range'),
  bad("rate '25,5' uses a comma", ln(1, 100, 'S', '25,5'), 'out_of_range'),
  bad("rate '100.0001' is above 100", ln(1, 100, 'S', '100.0001'), 'out_of_range'),
  bad("rate '101' is above 100", ln(1, 100, 'S', '101'), 'out_of_range'),
  bad(
    "rate '100.00001': out of range before too precise",
    ln(1, 100, 'S', '100.00001'),
    'out_of_range',
  ),
  bad("rate '25.12345' has 5 decimals", ln(1, 100, 'S', '25.12345'), 'too_precise'),
  bad(
    "rate '25.123450' has 5 decimals once the zero is dropped",
    ln(1, 100, 'S', '25.123450'),
    'too_precise',
  ),
  bad("category 'X'", ln(1, 100, 'X', '25'), 'out_of_range'),
  bad("category 's' (lower case)", ln(1, 100, 's', '25'), 'out_of_range'),
  bad("category ''", ln(1, 100, '', '25'), 'out_of_range'),
  bad("category 'VAT'", ln(1, 100, 'VAT', '25'), 'out_of_range'),
  {
    why: 'the first failing line wins: line 1 too precise before line 2 out of range',
    digits: 2,
    lines: [fine, ln(0.1234567, 100, 'S', '25'), ln(1, 100, 'S', 'x')],
    expected: fail('too_precise', 1),
  },
  bad(
    'one line: quantity too precise before rate out of range',
    ln(0.1234567, 100, 'S', 'x'),
    'too_precise',
  ),
  bad(
    'one line: unit price out of range before discount too precise',
    ln(1, 1.5, 'S', '25', 12.34567),
    'out_of_range',
  ),
  bad(
    'one line: discount too precise before rate out of range',
    ln(1, 100, 'S', 'x', 0.00001),
    'too_precise',
  ),
  bad(
    'one line: discount out of range before rate too precise',
    ln(1, 100, 'S', '25.12345', 150),
    'out_of_range',
  ),
  bad(
    'one line: rate too precise before category out of range',
    ln(1, 100, 'X', '25.12345'),
    'too_precise',
  ),
  {
    why: "a later line's discount error beats an earlier line's net overflow",
    digits: 2,
    lines: [ln(2, MAX, 'S', '25'), ln(1, 100, 'S', '25', 150)],
    expected: fail('out_of_range', 1),
  },
  {
    why: "a later line's too precise quantity beats an earlier line's net overflow",
    digits: 2,
    lines: [ln(2, MAX, 'S', '25'), ln(0.1234567, 100, 'S', '25')],
    expected: fail('too_precise', 1),
  },
  {
    why: "a later line's category error beats an earlier line's net overflow",
    digits: 2,
    lines: [ln(2, MAX, 'S', '25'), ln(1, 100, 'X', '25')],
    expected: fail('out_of_range', 1),
  },
  {
    why: 'of two overflowing nets the first one is named',
    digits: 2,
    lines: [fine, ln(2, MAX, 'S', '25'), ln(3, MAX, 'S', '25')],
    expected: fail('out_of_range', 1),
  },
  {
    why: 'a net overflow on line 2 beats the row overflow of lines 0 and 1',
    digits: 2,
    lines: [
      ln(1, 4600000000000000, 'S', '25'),
      ln(1, 4600000000000000, 'S', '25'),
      ln(2, MAX, 'Z', '0'),
    ],
    expected: fail('out_of_range', 2),
  },
];

export const CALC_CASES: CalcCase[] = [
  ...basics,
  ...rates,
  ...discounts,
  ...quantities,
  ...yen,
  ...dinar,
  ...large,
  ...breakdowns,
  ...errors,
];
