// The hand-computed cases of `evaluateTaxReport` (design part 14, P5). Every expected amount was
// worked out by hand, not by running the code; the comment above each case writes the arithmetic
// out. Figures are signed, debit positive, in minor units: a sale is a credit, so its base and tax
// figures are negative and a `credit` box answers them positive. `whole_units_toward_zero`
// truncates each sum box toward zero to a multiple of 10 ** digits (SEK and EUR 100, JPY 1,
// KWD 1000, CLF 10000), the amount staying in minor units. Plain `node` loads this file by type
// stripping: erasable TypeScript, `.ts` extensions, no value import from `vitest`.
import type { LanguageMap } from '@erp/tax';
import type { BoxDef, FigureSelector, ReportDef, TaxFigure, TaxReportLine } from '../src/index.ts';

export interface ReportCase {
  name: string;
  def: ReportDef;
  figures: TaxFigure[];
  currency: string;
  expected: TaxReportLine[];
}

const label = (box: string): LanguageMap => ({ en: `Box ${box}` });

type Sign = 'credit' | 'debit';

const sum = (box: string, sign: Sign, ...selectors: FigureSelector[]): BoxDef => ({
  box,
  label: label(box),
  sign,
  sum: selectors,
});

const formula = (box: string, add: string[], subtract: string[] = []): BoxDef => ({
  box,
  label: label(box),
  formula: { add, subtract },
});

const ret = (
  boxes: BoxDef[],
  rounding: 'whole_units_toward_zero' | 'minor_units' = 'whole_units_toward_zero',
): ReportDef => ({
  id: 'test-return',
  kind: 'tax_return',
  name: { en: 'Test return' },
  periods: ['month'],
  rounding,
  boxes,
});

/** A figure of a domestic standard-rated code unless `x` says otherwise. */
const fig = (role: TaxFigure['role'], amount: number, x: Partial<TaxFigure> = {}): TaxFigure => ({
  taxCode: 'S25',
  category: 'S',
  rateClass: 'standard',
  purchaseKind: null,
  role,
  amount,
  ...x,
});

const REDUCED: Partial<TaxFigure> = { taxCode: 'S12', rateClass: 'reduced' };
const REDUCED2: Partial<TaxFigure> = { taxCode: 'S6', rateClass: 'reduced2' };
const ZERO: Partial<TaxFigure> = { taxCode: 'Z0', category: 'Z', rateClass: 'zero' };
const EXEMPT: Partial<TaxFigure> = { taxCode: 'E0', category: 'E', rateClass: 'none' };
const IC: Partial<TaxFigure> = { taxCode: 'IC0', category: 'K', rateClass: 'zero' };
const EU_GOODS: Partial<TaxFigure> = { taxCode: 'EUG', purchaseKind: 'eu_goods' };
const EU_SERVICES: Partial<TaxFigure> = {
  taxCode: 'AE',
  category: 'AE',
  rateClass: 'none',
  purchaseKind: 'eu_services',
};
const IMPORT: Partial<TaxFigure> = { taxCode: 'IMP', purchaseKind: 'import' };

/** The expected lines of `def`: one per box in definition order, its label, the given amounts. */
function lines(def: ReportDef, amounts: number[]): TaxReportLine[] {
  if (def.kind !== 'tax_return') throw new TypeError('not a tax return');
  if (amounts.length !== def.boxes.length) throw new RangeError('one amount per box');
  return def.boxes.map((b, i) => ({
    box: b.box,
    label: { ...b.label },
    amount: amounts[i] as number,
  }));
}

function make(
  name: string,
  def: ReportDef,
  figures: TaxFigure[],
  currency: string,
  amounts: number[],
): ReportCase {
  return { name, def, figures, currency, expected: lines(def, amounts) };
}

// The shape of a Swedish return (design part 18, "VAT boxes"; the real return is T14S's): 05 the
// taxable sales bases, 10 to 12 the output VAT per rate class of sales, 20 the bases of goods
// bought in another EU state, 30 the output VAT the buyer accounts for on reverse-charge purchases
// at the standard rate (a `sales_tax` figure that carries its purchase kind), 48 all input VAT,
// 49 = 10 + 11 + 12 + 30 - 48.
const REVERSE_KINDS: FigureSelector['purchaseKinds'] = [
  'eu_goods',
  'eu_services',
  'non_eu_services',
  'domestic_reverse_goods',
  'domestic_reverse_services',
];
const SWEDISH: ReportDef = {
  id: 'se-vat-return',
  kind: 'tax_return',
  name: { en: 'VAT return', sv: 'Momsdeklaration' },
  periods: ['month', 'quarter', 'year'],
  rounding: 'whole_units_toward_zero',
  boxes: [
    {
      box: '05',
      label: { en: 'Taxable sales', sv: 'Momspliktig försäljning' },
      sign: 'credit',
      sum: [{ role: 'sales_base', categories: ['S'], purchaseKinds: ['none'] }],
    },
    {
      box: '10',
      label: { en: 'Output VAT 25 %', sv: 'Utgående moms 25 %' },
      sign: 'credit',
      sum: [{ role: 'sales_tax', rateClasses: ['standard'], purchaseKinds: ['none'] }],
    },
    {
      box: '11',
      label: { en: 'Output VAT 12 %', sv: 'Utgående moms 12 %' },
      sign: 'credit',
      sum: [{ role: 'sales_tax', rateClasses: ['reduced'], purchaseKinds: ['none'] }],
    },
    {
      box: '12',
      label: { en: 'Output VAT 6 %', sv: 'Utgående moms 6 %' },
      sign: 'credit',
      sum: [{ role: 'sales_tax', rateClasses: ['reduced2'], purchaseKinds: ['none'] }],
    },
    {
      box: '20',
      label: {
        en: 'Purchases of goods from another EU state',
        sv: 'Inköp av varor från annat EU-land',
      },
      sign: 'debit',
      sum: [{ role: 'purchase_base', purchaseKinds: ['eu_goods'] }],
    },
    {
      box: '30',
      label: { en: 'Output VAT 25 % on purchases', sv: 'Utgående moms 25 % på inköp' },
      sign: 'credit',
      sum: [{ role: 'sales_tax', rateClasses: ['standard'], purchaseKinds: REVERSE_KINDS }],
    },
    {
      box: '48',
      label: { en: 'Input VAT to deduct', sv: 'Ingående moms att dra av' },
      sign: 'debit',
      sum: [{ role: 'purchase_tax' }],
    },
    {
      box: '49',
      label: { en: 'VAT to pay or to get back', sv: 'Moms att betala eller få tillbaka' },
      formula: { add: ['10', '11', '12', '30'], subtract: ['48'] },
    },
  ],
};

// Defs reused by several cases.
const ONE_CREDIT_SALES = ret([sum('A', 'credit', { role: 'sales_base' })]);
const ONE_DEBIT_INPUT = ret([sum('A', 'debit', { role: 'purchase_tax' })]);
const ONE_CREDIT_TAX = ret([sum('A', 'credit', { role: 'sales_tax' })]);
const TAX_MINUS_INPUT = ret([
  sum('A', 'credit', { role: 'sales_tax' }),
  sum('B', 'debit', { role: 'purchase_tax' }),
  formula('C', ['A'], ['B']),
]);
const TAX_MINUS_INPUT_MINOR = ret(
  [
    sum('A', 'credit', { role: 'sales_tax' }),
    sum('B', 'debit', { role: 'purchase_tax' }),
    formula('C', ['A'], ['B']),
  ],
  'minor_units',
);
const PURCHASE_FIGURES = [
  fig('purchase_tax', 1000),
  fig('purchase_tax', 2000, EU_GOODS),
  fig('purchase_tax', 3000, IMPORT),
];
const SALES_BY_CATEGORY = [
  fig('sales_base', -10000),
  fig('sales_base', -20000, ZERO),
  fig('sales_base', -30000, EXEMPT),
];
const TAX_BY_RATE = [
  fig('sales_tax', -2500),
  fig('sales_tax', -1200, REDUCED),
  fig('sales_tax', -600, REDUCED2),
];

export const REPORT_CASES: ReportCase[] = [
  // -(-100050) = 100050 (SEK 1,000.50); 100050 - 100050 % 100 = 100050 - 50 = 100000
  make(
    'SEK: a credit box truncated to whole kronor',
    ONE_CREDIT_SALES,
    [fig('sales_base', -100050)],
    'SEK',
    [100000],
  ),
  // 1299 (SEK 12.99); 1299 - 99 = 1200
  make(
    'SEK: a debit box truncated to whole kronor',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 1299)],
    'SEK',
    [1200],
  ),
  // credit: -(+150) = -150; toward zero: -150 - (-50) = -100
  make(
    'SEK: a credit box whose figures net to a debit is negative',
    ONE_CREDIT_TAX,
    [fig('sales_tax', 150)],
    'SEK',
    [-100],
  ),
  // debit: -2599; toward zero: -2599 - (-99) = -2500
  make(
    'SEK: a negative debit box truncated toward zero',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', -2599)],
    'SEK',
    [-2500],
  ),
  // 250000 % 100 = 0, so 250000 stays
  make(
    'SEK: an amount of whole kronor is unchanged',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 250000)],
    'SEK',
    [250000],
  ),
  // 99 - 99 = 0
  make(
    'SEK: under one krona positive truncates to 0',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 99)],
    'SEK',
    [0],
  ),
  // -99 - (-99) = -0, answered as 0
  make(
    'SEK: under one krona negative truncates to 0, never -0',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', -99)],
    'SEK',
    [0],
  ),
  // the box sums first: 4999 + 4999 + 2 = 10000, then 10000 stays (per figure it would be 4900 + 4900 + 0 = 9800)
  make(
    'SEK: a box adds its figures before it truncates',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 4999), fig('purchase_tax', 4999), fig('purchase_tax', 2)],
    'SEK',
    [10000],
  ),
  // -50000 + 12345 - 999 = -38654; credit: 38654; 38654 - 54 = 38600
  make(
    'SEK: a credit box with a credit note among its figures',
    ONE_CREDIT_SALES,
    [fig('sales_base', -50000), fig('sales_base', 12345), fig('sales_base', -999)],
    'SEK',
    [38600],
  ),
  // only S: -10000; credit: 10000 (Z -20000 and E -30000 left out)
  make(
    'categories: one category selects its figures only',
    ret([sum('A', 'credit', { role: 'sales_base', categories: ['S'] })]),
    SALES_BY_CATEGORY,
    'SEK',
    [10000],
  ),
  // E and Z: -30000 + -20000 = -50000; credit: 50000
  make(
    'categories: two categories',
    ret([sum('A', 'credit', { role: 'sales_base', categories: ['E', 'Z'] })]),
    SALES_BY_CATEGORY,
    'SEK',
    [50000],
  ),
  // reduced only: -1200; credit: 1200
  make(
    'rate classes: one rate class',
    ret([sum('A', 'credit', { role: 'sales_tax', rateClasses: ['reduced'] })]),
    TAX_BY_RATE,
    'SEK',
    [1200],
  ),
  // reduced and reduced2: -1200 + -600 = -1800; credit: 1800
  make(
    'rate classes: two rate classes',
    ret([sum('A', 'credit', { role: 'sales_tax', rateClasses: ['reduced', 'reduced2'] })]),
    TAX_BY_RATE,
    'SEK',
    [1800],
  ),
  // purchaseKind null counts as none: 1000 (eu_goods 2000 and import 3000 left out)
  make(
    'purchase kinds: none selects the figures without a purchase kind',
    ret([sum('A', 'debit', { role: 'purchase_tax', purchaseKinds: ['none'] })]),
    PURCHASE_FIGURES,
    'SEK',
    [1000],
  ),
  // eu_goods 2000 + eu_services 4000 = 6000 (none 1000 and import 3000 left out)
  make(
    'purchase kinds: two named kinds',
    ret([sum('A', 'debit', { role: 'purchase_tax', purchaseKinds: ['eu_goods', 'eu_services'] })]),
    [...PURCHASE_FIGURES, fig('purchase_tax', 4000, EU_SERVICES)],
    'SEK',
    [6000],
  ),
  // none 1000 + import 3000 = 4000 (eu_goods 2000 left out)
  make(
    'purchase kinds: none beside a named kind',
    ret([sum('A', 'debit', { role: 'purchase_tax', purchaseKinds: ['none', 'import'] })]),
    PURCHASE_FIGURES,
    'SEK',
    [4000],
  ),
  // only (S, standard, import) 40000 matches all three lists; (S, reduced, import) 10000, (S, standard, none) 7000, (AE, none, eu_services) 9000 fail one each
  make(
    'a selector with all three lists needs each of them',
    ret([
      sum('A', 'debit', {
        role: 'purchase_base',
        categories: ['S'],
        rateClasses: ['standard'],
        purchaseKinds: ['import'],
      }),
    ]),
    [
      fig('purchase_base', 40000, IMPORT),
      fig('purchase_base', 10000, { ...IMPORT, rateClass: 'reduced' }),
      fig('purchase_base', 7000),
      fig('purchase_base', 9000, EU_SERVICES),
    ],
    'SEK',
    [40000],
  ),
  // role sales_base only: -10000; credit: 10000 (sales_tax -2500 and purchase_base 3000 left out)
  make(
    'the role must be equal',
    ONE_CREDIT_SALES,
    [fig('sales_tax', -2500), fig('sales_base', -10000), fig('purchase_base', 3000)],
    'SEK',
    [10000],
  ),
  // 1299 matches both selectors, counted once; 500 matches the second: 1299 + 500 = 1799; 1799 - 99 = 1700
  make(
    'a figure matching two selectors of one box counts once',
    ret([
      sum(
        'A',
        'debit',
        { role: 'purchase_tax', purchaseKinds: ['none'] },
        { role: 'purchase_tax' },
      ),
    ]),
    [fig('purchase_tax', 1299), fig('purchase_tax', 500, EU_GOODS)],
    'SEK',
    [1700],
  ),
  // S -10000 by the first selector, K -5000 by the second: -15000; credit: 15000 (E -3000 left out)
  make(
    'two selectors of one box each match their own figures',
    ret([
      sum(
        'A',
        'credit',
        { role: 'sales_base', categories: ['S'] },
        { role: 'sales_base', categories: ['K'] },
      ),
    ]),
    [fig('sales_base', -10000), fig('sales_base', -5000, IC), fig('sales_base', -3000, EXEMPT)],
    'SEK',
    [15000],
  ),
  // A: -2500 + -1200 = -3700, credit 3700; B (standard only): -2500, credit 2500
  make(
    'a figure matching two boxes counts in both',
    ret([
      sum('A', 'credit', { role: 'sales_tax' }),
      sum('B', 'credit', { role: 'sales_tax', rateClasses: ['standard'] }),
    ]),
    [fig('sales_tax', -2500), fig('sales_tax', -1200, REDUCED)],
    'SEK',
    [3700, 2500],
  ),
  // A: 2550 -> 2500; B: 1260 -> 1200; C = 2500 + 1200 = 3700 (not trunc(3810) = 3800: a formula adds the rounded boxes)
  make(
    'formula: add of rounded boxes',
    ret([
      sum('A', 'credit', { role: 'sales_tax', rateClasses: ['standard'] }),
      sum('B', 'credit', { role: 'sales_tax', rateClasses: ['reduced'] }),
      formula('C', ['A', 'B']),
    ]),
    [fig('sales_tax', -2550), fig('sales_tax', -1260, REDUCED)],
    'SEK',
    [2500, 1200, 3700],
  ),
  // A: 25013 -> 25000; B: 1299 -> 1200; C = 25000 - 1200 = 23800
  make(
    'formula: subtract',
    TAX_MINUS_INPUT,
    [fig('sales_tax', -25013), fig('purchase_tax', 1299)],
    'SEK',
    [25000, 1200, 23800],
  ),
  // A: 1000; B: 5099 -> 5000; C = 1000 - 5000 = -4000
  make(
    'formula: a negative result (VAT to get back)',
    TAX_MINUS_INPUT,
    [fig('sales_tax', -1000), fig('purchase_tax', 5099)],
    'SEK',
    [1000, 5000, -4000],
  ),
  // A: 30000; B: 10050 -> 10000; C (defined first) = 30000 - 10000 = 20000; lines in definition order C, A, B
  make(
    'formula: naming boxes defined after it',
    ret([
      formula('C', ['A'], ['B']),
      sum('A', 'credit', { role: 'sales_tax' }),
      sum('B', 'debit', { role: 'purchase_tax' }),
    ]),
    [fig('sales_tax', -30000), fig('purchase_tax', 10050)],
    'SEK',
    [20000, 30000, 10000],
  ),
  // A: 50099 -> 50000; B: 12099 -> 12000; C = 50000 + 12000 = 62000; D: 20001 -> 20000; E = 62000 - 20000 = 42000
  make(
    'formula: chained',
    ret([
      sum('A', 'credit', { role: 'sales_tax', rateClasses: ['standard'] }),
      sum('B', 'credit', { role: 'sales_tax', rateClasses: ['reduced'] }),
      formula('C', ['A', 'B']),
      sum('D', 'debit', { role: 'purchase_tax' }),
      formula('E', ['C'], ['D']),
    ]),
    [fig('sales_tax', -50099), fig('sales_tax', -12099, REDUCED), fig('purchase_tax', 20001)],
    'SEK',
    [50000, 12000, 62000, 20000, 42000],
  ),
  // E = C - D = 10000 - 4000 = 6000; C = A + B = 7000 + 3000 = 10000; lines E, C, A, B, D
  make(
    'formula: chained and defined in reverse order',
    ret([
      formula('E', ['C'], ['D']),
      formula('C', ['A', 'B']),
      sum('A', 'credit', { role: 'sales_tax', rateClasses: ['standard'] }),
      sum('B', 'credit', { role: 'sales_tax', rateClasses: ['reduced'] }),
      sum('D', 'debit', { role: 'purchase_tax' }),
    ]),
    [fig('sales_tax', -7000), fig('sales_tax', -3000, REDUCED), fig('purchase_tax', 4000)],
    'SEK',
    [6000, 10000, 7000, 3000, 4000],
  ),
  // A 10000, B 2000, C 3000, D 500; E = 10000 + 2000 - 3000 - 500 = 8500
  make(
    'formula: two added and two subtracted',
    ret([
      sum('A', 'credit', { role: 'sales_tax', rateClasses: ['standard'] }),
      sum('B', 'credit', { role: 'sales_tax', rateClasses: ['reduced'] }),
      sum('C', 'debit', { role: 'purchase_tax', purchaseKinds: ['none'] }),
      sum('D', 'debit', { role: 'purchase_tax', purchaseKinds: ['eu_goods'] }),
      formula('E', ['A', 'B'], ['C', 'D']),
    ]),
    [
      fig('sales_tax', -10000),
      fig('sales_tax', -2000, REDUCED),
      fig('purchase_tax', 3000),
      fig('purchase_tax', 500, EU_GOODS),
    ],
    'SEK',
    [10000, 2000, 3000, 500, 8500],
  ),
  // A: 10000; X = 0 - 10000 = -10000
  make(
    'formula: subtract only',
    ret([sum('A', 'credit', { role: 'sales_base' }), formula('X', [], ['A'])]),
    [fig('sales_base', -10000)],
    'SEK',
    [10000, -10000],
  ),
  // A: no figure, credit -0 -> 0; X = 0 - 0 = 0, never -0
  make(
    'formula: subtracting a zero box answers 0',
    ret([sum('A', 'credit', { role: 'sales_base' }), formula('X', [], ['A'])]),
    [],
    'SEK',
    [0, 0],
  ),
  // no figure: every sum box 0 (a credit box too), C = 0 - 0 = 0
  make('no figures: every box is 0', TAX_MINUS_INPUT, [], 'SEK', [0, 0, 0]),
  // the only figures are purchase bases, the box takes sales bases: 0
  make(
    'figures matching no box',
    ONE_CREDIT_SALES,
    [fig('purchase_base', 40000), fig('purchase_base', 12345)],
    'SEK',
    [0],
  ),
  // JPY has 0 digits: the unit is 1, so -(-100050) = 100050 stays
  make(
    'JPY: a credit box is not truncated (0 digits)',
    ONE_CREDIT_SALES,
    [fig('sales_base', -100050)],
    'JPY',
    [100050],
  ),
  // credit: -(777) = -777, unit 1
  make('JPY: a negative credit box', ONE_CREDIT_TAX, [fig('sales_tax', 777)], 'JPY', [-777]),
  // A: 8001; B: 3333; C = 8001 - 3333 = 4668
  make(
    'JPY: formula',
    TAX_MINUS_INPUT,
    [fig('sales_tax', -8001), fig('purchase_tax', 3333)],
    'JPY',
    [8001, 3333, 4668],
  ),
  // JPY: no figures, 0
  make('JPY: no figures', ONE_CREDIT_SALES, [], 'JPY', [0]),
  // KWD has 3 digits: 12345 (KWD 12.345); 12345 - 345 = 12000
  make(
    'KWD: a debit box truncated to whole dinars (3 digits)',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 12345)],
    'KWD',
    [12000],
  ),
  // credit: -12999; toward zero: -12999 - (-999) = -12000
  make('KWD: a negative credit box', ONE_CREDIT_TAX, [fig('sales_tax', 12999)], 'KWD', [-12000]),
  // A: 5100 -> 5000; B: 1900 -> 1000; C = 5000 - 1000 = 4000 (truncating 5100 - 1900 = 3200 would give 3000)
  make(
    'KWD: formula of truncated boxes',
    TAX_MINUS_INPUT,
    [fig('sales_tax', -5100), fig('purchase_tax', 1900)],
    'KWD',
    [5000, 1000, 4000],
  ),
  // CLF has 4 digits: 123456 - 3456 = 120000
  make(
    'CLF: a debit box truncated with 4 digits',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 123456)],
    'CLF',
    [120000],
  ),
  // EUR has 2 digits: 2099 - 99 = 2000
  make(
    'EUR: a debit box truncated to whole euros',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 2099)],
    'EUR',
    [2000],
  ),
  // minor_units: A 25013, B 1299, C = 25013 - 1299 = 23714, nothing truncated
  make(
    'minor_units: SEK is not rounded',
    TAX_MINUS_INPUT_MINOR,
    [fig('sales_tax', -25013), fig('purchase_tax', 1299)],
    'SEK',
    [25013, 1299, 23714],
  ),
  // minor_units: A credit -(150) = -150; B 0; C = -150 - 0 = -150
  make(
    'minor_units: a negative box',
    TAX_MINUS_INPUT_MINOR,
    [fig('sales_tax', 150)],
    'SEK',
    [-150, 0, -150],
  ),
  // minor_units: A 12345, B 999, C = 12345 - 999 = 11346
  make(
    'minor_units: KWD is not rounded',
    TAX_MINUS_INPUT_MINOR,
    [fig('sales_tax', -12345), fig('purchase_tax', 999)],
    'KWD',
    [12345, 999, 11346],
  ),
  // 9007199254740 + 99 = 9007199254839; 9007199254839 - 39 = 9007199254800
  make(
    'SEK: a large amount stays exact',
    ONE_DEBIT_INPUT,
    [fig('purchase_tax', 9007199254740), fig('purchase_tax', 99)],
    'SEK',
    [9007199254800],
  ),
  // 05: 1000050 + 200000 = 1200050 -> 1200000 (Z -50000 left out); 10: 250012 -> 250000 (the reverse -100018 has a purchase kind); 11: 24000;
  // 12: 0; 20: 400075 -> 400000; 30: 100018 -> 100000; 48: 100018 + 60099 = 160117 -> 160100;
  // 49 = 250000 + 24000 + 0 + 100000 - 160100 = 213900
  make(
    'a Swedish-shaped return with an EU purchase of goods',
    SWEDISH,
    [
      fig('sales_base', -1000050),
      fig('sales_tax', -250012),
      fig('sales_base', -200000, REDUCED),
      fig('sales_tax', -24000, REDUCED),
      fig('sales_base', -50000, ZERO),
      fig('purchase_base', 400075, EU_GOODS),
      fig('sales_tax', -100018, EU_GOODS),
      fig('purchase_tax', 100018, EU_GOODS),
      fig('purchase_tax', 60099),
    ],
    'SEK',
    [1200000, 250000, 24000, 0, 400000, 100000, 160100, 213900],
  ),
  // 05: 40000; 10: 10000; 11: 0; 12: 2400; 20, 30: 0; 48: 50050 + 2499 = 52549 -> 52500; 49 = 10000 + 0 + 2400 + 0 - 52500 = -40100
  make(
    'a Swedish-shaped return with VAT to get back',
    SWEDISH,
    [
      fig('sales_base', -40000),
      fig('sales_tax', -10000),
      fig('sales_tax', -2400, REDUCED2),
      fig('purchase_tax', 50050),
      fig('purchase_tax', 2499, IMPORT),
    ],
    'SEK',
    [40000, 10000, 0, 2400, 0, 0, 52500, -40100],
  ),
  // 05, 10, 11, 12: 0; 20: the eu_goods base 300000 (the eu_services base 80000 is not goods); 30: 75000 + 20000 = 95000;
  // 48: 75000 + 20000 = 95000; 49 = 0 + 0 + 0 + 95000 - 95000 = 0
  make(
    'a Swedish-shaped return with reverse charge only nets to 0',
    SWEDISH,
    [
      fig('purchase_base', 300000, EU_GOODS),
      fig('purchase_base', 80000, { ...EU_SERVICES, category: 'S', rateClass: 'standard' }),
      fig('sales_tax', -75000, EU_GOODS),
      fig('sales_tax', -20000, { ...EU_SERVICES, category: 'S', rateClass: 'standard' }),
      fig('purchase_tax', 75000, EU_GOODS),
      fig('purchase_tax', 20000, { ...EU_SERVICES, category: 'S', rateClass: 'standard' }),
    ],
    'SEK',
    [0, 0, 0, 0, 300000, 95000, 95000, 0],
  ),
];
