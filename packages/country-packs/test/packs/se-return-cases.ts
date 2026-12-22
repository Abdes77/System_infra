// The hand-computed cases of the Swedish VAT return `se-vat-return` (autobuild/SPEC.md Q14.73,
// form SKV 4700). Every expected amount was worked out by hand, not by running the code; the comment
// above each case writes the arithmetic out in kronor (kr). Figures are signed, debit positive, in
// öre: a sale or a self-assessed output VAT is a credit (negative figure) and a `credit` box answers
// it positive; a purchase base or input VAT is a debit and a `debit` box answers it as it is. Each
// sum box drops its öre toward zero (`whole_units_toward_zero`), and box 49 adds and subtracts the
// boxes already rounded. A box missing from `expected` is 0. Plain `node` loads this file by type
// stripping: erasable TypeScript, `.ts` extensions, no value import.
import type { PurchaseKind, TaxFigure } from '../../src/index.ts';

export interface SeReturnCase {
  name: string;
  figures: TaxFigure[];
  expected: Partial<Record<string, number>>;
}

type Code = Pick<TaxFigure, 'category' | 'rateClass' | 'purchaseKind'>;

const own = (category: Code['category'], rateClass: Code['rateClass']): Code => ({
  category,
  rateClass,
  purchaseKind: null,
});
const kindOf = (rateClass: Code['rateClass'], purchaseKind: PurchaseKind): Code => ({
  category: 'AE',
  rateClass,
  purchaseKind,
});

/** The 23 codes of `packs/se/tax.json`: category, rate class and purchase kind, as written there. */
const CODES: Record<string, Code> = {
  S25: own('S', 'standard'),
  S12: own('S', 'reduced'),
  S6: own('S', 'reduced2'),
  Z: own('Z', 'zero'),
  E: own('E', 'none'),
  AE: own('AE', 'none'),
  K: own('K', 'none'),
  G: own('G', 'none'),
  O: own('O', 'none'),
  PEG25: kindOf('standard', 'eu_goods'),
  PEG12: kindOf('reduced', 'eu_goods'),
  PEG6: kindOf('reduced2', 'eu_goods'),
  PES25: kindOf('standard', 'eu_services'),
  PES12: kindOf('reduced', 'eu_services'),
  PES6: kindOf('reduced2', 'eu_services'),
  PNS25: kindOf('standard', 'non_eu_services'),
  PNS12: kindOf('reduced', 'non_eu_services'),
  PNS6: kindOf('reduced2', 'non_eu_services'),
  PRG25: kindOf('standard', 'domestic_reverse_goods'),
  PRS25: kindOf('standard', 'domestic_reverse_services'),
  PIM25: kindOf('standard', 'import'),
  PIM12: kindOf('reduced', 'import'),
  PIM6: kindOf('reduced2', 'import'),
};

function figure(taxCode: string, role: TaxFigure['role'], amount: number): TaxFigure {
  const code = CODES[taxCode];
  if (code === undefined) throw new Error(`se has no code ${taxCode}`);
  return { taxCode, ...code, role, amount };
}

/** A sales base, as booked: negative for a sale, positive for a credit note. */
const sb = (code: string, amount: number): TaxFigure => figure(code, 'sales_base', amount);
/** Output VAT, own or self-assessed: negative for a sale or a purchase, positive for a credit. */
const st = (code: string, amount: number): TaxFigure => figure(code, 'sales_tax', amount);
/** A purchase base: positive for a purchase, negative for a supplier's credit note. */
const pb = (code: string, amount: number): TaxFigure => figure(code, 'purchase_base', amount);
/** Input VAT: positive for a purchase, negative for a supplier's credit note. */
const pt = (code: string, amount: number): TaxFigure => figure(code, 'purchase_tax', amount);

export const SE_RETURN_CASES: SeReturnCase[] = [
  // No figure: every box 0.
  { name: 'empty period', figures: [], expected: {} },
  // 10 000 kr at 25 % = 2 500 kr; 49 = 2 500.
  {
    name: 'sale at 25 %',
    figures: [sb('S25', -1000000), st('S25', -250000)],
    expected: { '05': 1000000, '10': 250000, '49': 250000 },
  },
  // 8 000 kr at 12 % = 960 kr; 49 = 960.
  {
    name: 'sale at 12 %',
    figures: [sb('S12', -800000), st('S12', -96000)],
    expected: { '05': 800000, '11': 96000, '49': 96000 },
  },
  // 5 000 kr at 6 % = 300 kr; 49 = 300.
  {
    name: 'sale at 6 %',
    figures: [sb('S6', -500000), st('S6', -30000)],
    expected: { '05': 500000, '12': 30000, '49': 30000 },
  },
  // 05 = 4 000 + 2 500 + 1 500 = 8 000; 10 = 1 000, 11 = 300, 12 = 90; 49 = 1 390.
  {
    name: 'mixed sales at 25, 12 and 6 %',
    figures: [
      sb('S25', -400000),
      st('S25', -100000),
      sb('S12', -250000),
      st('S12', -30000),
      sb('S6', -150000),
      st('S6', -9000),
    ],
    expected: { '05': 800000, '10': 100000, '11': 30000, '12': 9000, '49': 139000 },
  },
  // 05 = 1 200 + 800 = 2 000; 10 = 300 + 200 = 500; 49 = 500.
  {
    name: 'two sales at 25 % add up',
    figures: [sb('S25', -120000), st('S25', -30000), sb('S25', -80000), st('S25', -20000)],
    expected: { '05': 200000, '10': 50000, '49': 50000 },
  },
  // Services to a business in another EU country: 39 = 30 000; no VAT, 49 = 0.
  {
    name: 'reverse charge to the EU (39)',
    figures: [sb('AE', -3000000)],
    expected: { '39': 3000000 },
  },
  // Goods to a business in another EU country: 35 = 45 500.
  { name: 'intra-EU goods (35)', figures: [sb('K', -4550000)], expected: { '35': 4550000 } },
  // Goods exported outside the EU: 36 = 12 750.
  { name: 'export of goods (36)', figures: [sb('G', -1275000)], expected: { '36': 1275000 } },
  // Services supplied outside Sweden: 40 = 6 200.
  {
    name: 'services outside Sweden (40)',
    figures: [sb('O', -620000)],
    expected: { '40': 620000 },
  },
  // An exempt sale: 42 = 1 500.
  { name: 'exempt sale (42)', figures: [sb('E', -150000)], expected: { '42': 150000 } },
  // A zero-rated sale: 42 = 900.
  { name: 'zero-rated sale (42)', figures: [sb('Z', -90000)], expected: { '42': 90000 } },
  // 42 = 1 500 exempt + 900 zero-rated = 2 400.
  {
    name: 'exempt and zero-rated together (42)',
    figures: [sb('E', -150000), sb('Z', -90000)],
    expected: { '42': 240000 },
  },
  // Bases 3 000 at 12 % and 1 000 at 6 % are in no box; 48 = 360 + 60 = 420; 49 = -420.
  {
    name: 'input VAT alone (49 below zero)',
    figures: [pb('S12', 300000), pt('S12', 36000), pb('S6', 100000), pt('S6', 6000)],
    expected: { '48': 42000, '49': -42000 },
  },
  // An exempt purchase (insurance) of 5 000: its base is in no box, no VAT; every box 0.
  {
    name: 'domestic purchase base alone',
    figures: [pb('E', 500000)],
    expected: {},
  },
  // 20 = 20 000; 25 % = 5 000 in 30 and in 48; 49 = 5 000 - 5 000 = 0.
  {
    name: 'EU goods at 25 % (20, 30)',
    figures: [pb('PEG25', 2000000), st('PEG25', -500000), pt('PEG25', 500000)],
    expected: { '20': 2000000, '30': 500000, '48': 500000 },
  },
  // 20 = 10 000; 12 % = 1 200 in 31 and in 48; 49 = 0.
  {
    name: 'EU goods at 12 % (20, 31)',
    figures: [pb('PEG12', 1000000), st('PEG12', -120000), pt('PEG12', 120000)],
    expected: { '20': 1000000, '31': 120000, '48': 120000 },
  },
  // 20 = 5 000; 6 % = 300 in 32 and in 48; 49 = 0.
  {
    name: 'EU goods at 6 % (20, 32)',
    figures: [pb('PEG6', 500000), st('PEG6', -30000), pt('PEG6', 30000)],
    expected: { '20': 500000, '32': 30000, '48': 30000 },
  },
  // 21 = 8 000; 25 % = 2 000 in 30 and in 48; 49 = 0.
  {
    name: 'EU services at 25 % (21, 30)',
    figures: [pb('PES25', 800000), st('PES25', -200000), pt('PES25', 200000)],
    expected: { '21': 800000, '30': 200000, '48': 200000 },
  },
  // 21 = 2 500; 12 % = 300 in 31 and in 48; 49 = 0.
  {
    name: 'EU services at 12 % (21, 31)',
    figures: [pb('PES12', 250000), st('PES12', -30000), pt('PES12', 30000)],
    expected: { '21': 250000, '31': 30000, '48': 30000 },
  },
  // 21 = 10 000; 6 % = 600 in 32 and in 48; 49 = 0.
  {
    name: 'EU services at 6 % (21, 32)',
    figures: [pb('PES6', 1000000), st('PES6', -60000), pt('PES6', 60000)],
    expected: { '21': 1000000, '32': 60000, '48': 60000 },
  },
  // 22 = 12 000; 25 % = 3 000 in 30 and in 48; 49 = 0.
  {
    name: 'non-EU services at 25 % (22, 30)',
    figures: [pb('PNS25', 1200000), st('PNS25', -300000), pt('PNS25', 300000)],
    expected: { '22': 1200000, '30': 300000, '48': 300000 },
  },
  // 22 = 5 000; 12 % = 600 in 31 and in 48; 49 = 0.
  {
    name: 'non-EU services at 12 % (22, 31)',
    figures: [pb('PNS12', 500000), st('PNS12', -60000), pt('PNS12', 60000)],
    expected: { '22': 500000, '31': 60000, '48': 60000 },
  },
  // 22 = 2 000; 6 % = 120 in 32 and in 48; 49 = 0.
  {
    name: 'non-EU services at 6 % (22, 32)',
    figures: [pb('PNS6', 200000), st('PNS6', -12000), pt('PNS6', 12000)],
    expected: { '22': 200000, '32': 12000, '48': 12000 },
  },
  // 23 = 40 000 (scrap metal bought in Sweden); 25 % = 10 000 in 30 and in 48; 49 = 0.
  {
    name: 'domestic reverse goods (23, 30)',
    figures: [pb('PRG25', 4000000), st('PRG25', -1000000), pt('PRG25', 1000000)],
    expected: { '23': 4000000, '30': 1000000, '48': 1000000 },
  },
  // 24 = 60 000 (construction services); 25 % = 15 000 in 30 and in 48; 49 = 0.
  {
    name: 'domestic reverse services (24, 30)',
    figures: [pb('PRS25', 6000000), st('PRS25', -1500000), pt('PRS25', 1500000)],
    expected: { '24': 6000000, '30': 1500000, '48': 1500000 },
  },
  // 50 = 30 000; 25 % = 7 500 in 60 and in 48; 49 = 0.
  {
    name: 'import at 25 % (50, 60)',
    figures: [pb('PIM25', 3000000), st('PIM25', -750000), pt('PIM25', 750000)],
    expected: { '50': 3000000, '60': 750000, '48': 750000 },
  },
  // 50 = 15 000; 12 % = 1 800 in 61 and in 48; 49 = 0.
  {
    name: 'import at 12 % (50, 61)',
    figures: [pb('PIM12', 1500000), st('PIM12', -180000), pt('PIM12', 180000)],
    expected: { '50': 1500000, '61': 180000, '48': 180000 },
  },
  // 50 = 7 000; 6 % = 420 in 62 and in 48; 49 = 0.
  {
    name: 'import at 6 % (50, 62)',
    figures: [pb('PIM6', 700000), st('PIM6', -42000), pt('PIM6', 42000)],
    expected: { '50': 700000, '62': 42000, '48': 42000 },
  },
  // 21 = 10 000; 30 = 2 500 self-assessed, 48 = 1 500 deductible (partly exempt business); 49 = 2 500 - 1 500 = 1 000.
  {
    name: 'self-assessed VAT partly deductible',
    figures: [pb('PES25', 1000000), st('PES25', -250000), pt('PES25', 150000)],
    expected: { '21': 1000000, '30': 250000, '48': 150000, '49': 100000 },
  },
  // Sale 10 000 + 2 500 VAT, credit note 2 000 + 500: 05 = 8 000, 10 = 2 000; 49 = 2 000.
  {
    name: 'credit note lowers 05 and 10',
    figures: [sb('S25', -1000000), st('S25', -250000), sb('S25', 200000), st('S25', 50000)],
    expected: { '05': 800000, '10': 200000, '49': 200000 },
  },
  // Goods 20 000 to the EU, credit note 5 000: 35 = 15 000.
  {
    name: 'credit note lowers 35',
    figures: [sb('K', -2000000), sb('K', 500000)],
    expected: { '35': 1500000 },
  },
  // Services 10 000 to the EU, credit note 2 500: 39 = 7 500.
  {
    name: 'credit note lowers 39',
    figures: [sb('AE', -1000000), sb('AE', 250000)],
    expected: { '39': 750000 },
  },
  // Sale 1 000 + 250, credit note 3 000 + 750 (of an earlier period): 05 = -2 000, 10 = -500; 49 = -500.
  {
    name: 'credit notes above the sales',
    figures: [sb('S25', -100000), st('S25', -25000), sb('S25', 300000), st('S25', 75000)],
    expected: { '05': -200000, '10': -50000, '49': -50000 },
  },
  // EU goods 20 000 + 5 000 VAT, supplier's credit 4 000 + 1 000: 20 = 16 000, 30 = 4 000, 48 = 4 000; 49 = 0.
  {
    name: 'purchase credit lowers 20, 30, 48',
    figures: [
      pb('PEG25', 2000000),
      st('PEG25', -500000),
      pt('PEG25', 500000),
      pb('PEG25', -400000),
      st('PEG25', 100000),
      pt('PEG25', -100000),
    ],
    expected: { '20': 1600000, '30': 400000, '48': 400000 },
  },
  // Import 10 000 + 2 500 VAT, credit 2 000 + 500: 50 = 8 000, 60 = 2 000, 48 = 2 000; 49 = 0.
  {
    name: 'purchase credit lowers 50 and 60',
    figures: [
      pb('PIM25', 1000000),
      st('PIM25', -250000),
      pt('PIM25', 250000),
      pb('PIM25', -200000),
      st('PIM25', 50000),
      pt('PIM25', -50000),
    ],
    expected: { '50': 800000, '60': 200000, '48': 200000 },
  },
  // 05 = 1 000.99 -> 1 000; 10 = 250.24 -> 250; 49 = 250.
  {
    name: 'öre dropped from sales',
    figures: [sb('S25', -100099), st('S25', -25024)],
    expected: { '05': 100000, '10': 25000, '49': 25000 },
  },
  // Credit note alone: 05 = -400.75 -> -400, 10 = -100.18 -> -100 (toward zero); 49 = -100.
  {
    name: 'öre dropped toward zero, negative',
    figures: [sb('S25', 40075), st('S25', 10018)],
    expected: { '05': -40000, '10': -10000, '49': -10000 },
  },
  // Base 493.80 in no box; 48 = 123.45 -> 123; 49 = -123.
  {
    name: 'öre dropped from input VAT',
    figures: [pb('S25', 49380), pt('S25', 12345)],
    expected: { '48': 12300, '49': -12300 },
  },
  // 05 = 400.50 + 300.50 = 701; 10 = 100.50 -> 100, 11 = 36.50 -> 36; 49 = 100 + 36 = 136 (not 137).
  {
    name: 'box 49 adds the rounded boxes',
    figures: [sb('S25', -40050), st('S25', -10050), sb('S12', -30050), st('S12', -3650)],
    expected: { '05': 70100, '10': 10000, '11': 3600, '49': 13600 },
  },
  // 21 = 1 000.50 -> 1 000; 30 = 250.12 -> 250, 48 = 250.12 -> 250; 49 = 0.
  {
    name: 'öre dropped from EU services',
    figures: [pb('PES25', 100050), st('PES25', -25012), pt('PES25', 25012)],
    expected: { '21': 100000, '30': 25000, '48': 25000 },
  },
  // 39 = 1 234.56 -> 1 234; 35 = 987.65 -> 987.
  {
    name: 'öre dropped from 35 and 39',
    figures: [sb('AE', -123456), sb('K', -98765)],
    expected: { '35': 98700, '39': 123400 },
  },
  // 50 = 833.50 -> 833; 61 = 100.02 -> 100, 48 = 100.02 -> 100; 49 = 0.
  {
    name: 'öre dropped from an import at 12 %',
    figures: [pb('PIM12', 83350), st('PIM12', -10002), pt('PIM12', 10002)],
    expected: { '50': 83300, '61': 10000, '48': 10000 },
  },
  // Sale 20 000 + 5 000, purchase 8 000 + 2 000: 05 = 20 000, 10 = 5 000, 48 = 2 000; 49 = 3 000.
  {
    name: '49 positive: VAT to pay',
    figures: [sb('S25', -2000000), st('S25', -500000), pb('S25', 800000), pt('S25', 200000)],
    expected: { '05': 2000000, '10': 500000, '48': 200000, '49': 300000 },
  },
  // Sale 1 000 + 250, purchase 4 000 + 1 000: 10 = 250, 48 = 1 000; 49 = 250 - 1 000 = -750.
  {
    name: '49 negative: VAT to get back',
    figures: [sb('S25', -100000), st('S25', -25000), pb('S25', 400000), pt('S25', 100000)],
    expected: { '05': 100000, '10': 25000, '48': 100000, '49': -75000 },
  },
  // Sale 10 000 at 12 % = 1 200, purchase 4 800 at 25 % = 1 200: 11 = 1 200, 48 = 1 200; 49 = 0.
  {
    name: '49 zero: output equals input',
    figures: [sb('S12', -1000000), st('S12', -120000), pb('S25', 480000), pt('S25', 120000)],
    expected: { '05': 1000000, '11': 120000, '48': 120000 },
  },
  // 05 = 2 000, 10 = 500; 35 = 1 000, 36 = 3 000, 39 = 4 000, 40 = 500, 42 = 200 + 100 = 300; 49 = 500.
  {
    name: 'every sales kind in one period',
    figures: [
      sb('S25', -200000),
      st('S25', -50000),
      sb('K', -100000),
      sb('G', -300000),
      sb('AE', -400000),
      sb('O', -50000),
      sb('E', -20000),
      sb('Z', -10000),
    ],
    expected: {
      '05': 200000,
      '10': 50000,
      '35': 100000,
      '36': 300000,
      '39': 400000,
      '40': 50000,
      '42': 30000,
      '49': 50000,
    },
  },
  // Sales: 05 = 50 000 - 4 000 (credit note) + 10 000 + 5 000 = 61 000; 10 = 12 500 - 1 000 = 11 500,
  // 11 = 1 200, 12 = 300; 35 = 20 000, 36 = 15 000, 39 = 8 000, 40 = 3 000, 42 = 1 000 + 500 = 1 500.
  // Purchases: 20 = 10 000, 21 = 5 000, 22 = 3 000, 23 = 2 000, 24 = 4 000; 30 = 2 500 + 500 + 1 000
  // = 4 000, 31 = 600, 32 = 180; 50 = 6 000 + 2 500 + 1 000 = 9 500; 60 = 1 500, 61 = 300, 62 = 60.
  // 48 = 4 000 domestic + 2 500 + 600 + 180 + 500 + 1 000 + 1 500 + 300 + 60 = 10 640.
  // 49 = 11 500 + 1 200 + 300 + 4 000 + 600 + 180 + 1 500 + 300 + 60 - 10 640 = 19 640 - 10 640 = 9 000.
  {
    name: 'a full month with every kind',
    figures: [
      sb('S25', -5000000),
      st('S25', -1250000),
      sb('S12', -1000000),
      st('S12', -120000),
      sb('S6', -500000),
      st('S6', -30000),
      sb('K', -2000000),
      sb('G', -1500000),
      sb('AE', -800000),
      sb('O', -300000),
      sb('E', -100000),
      sb('Z', -50000),
      sb('S25', 400000),
      st('S25', 100000),
      pb('S25', 1600000),
      pt('S25', 400000),
      pb('PEG25', 1000000),
      st('PEG25', -250000),
      pt('PEG25', 250000),
      pb('PES12', 500000),
      st('PES12', -60000),
      pt('PES12', 60000),
      pb('PNS6', 300000),
      st('PNS6', -18000),
      pt('PNS6', 18000),
      pb('PRG25', 200000),
      st('PRG25', -50000),
      pt('PRG25', 50000),
      pb('PRS25', 400000),
      st('PRS25', -100000),
      pt('PRS25', 100000),
      pb('PIM25', 600000),
      st('PIM25', -150000),
      pt('PIM25', 150000),
      pb('PIM12', 250000),
      st('PIM12', -30000),
      pt('PIM12', 30000),
      pb('PIM6', 100000),
      st('PIM6', -6000),
      pt('PIM6', 6000),
    ],
    expected: {
      '05': 6100000,
      '10': 1150000,
      '11': 120000,
      '12': 30000,
      '20': 1000000,
      '21': 500000,
      '22': 300000,
      '23': 200000,
      '24': 400000,
      '30': 400000,
      '31': 60000,
      '32': 18000,
      '50': 950000,
      '60': 150000,
      '61': 30000,
      '62': 6000,
      '35': 2000000,
      '36': 1500000,
      '39': 800000,
      '40': 300000,
      '42': 150000,
      '48': 1064000,
      '49': 900000,
    },
  },
];
