// @vitest-environment node
// The closed lists of a pack (design part 14, P3; part 18 4.1; part 17 D16 and D24) equal the
// design text as written, in the design's order. The expected arrays are written out here and
// not imported from `src`.
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_KINDS,
  ACCOUNT_ROLE_KEYS,
  EINVOICE_FORMATS,
  ENGINES,
  EXPORT_FORMATS,
  FACT_KEYS,
  NUMBER_TOKENS,
  PACK_FORMAT,
  PROVIDERS,
  PURCHASE_KINDS,
  RATE_CLASSES,
  REGIMES,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
  TAX_REASONS,
  US_REGIONS,
  VAT_ROLES,
} from '../src/index.ts';

const BS = [
  'bs.assets.intangible',
  'bs.assets.tangible',
  'bs.assets.financial',
  'bs.assets.inventory',
  'bs.assets.receivables',
  'bs.assets.other_current',
  'bs.assets.cash',
  'bs.equity.capital',
  'bs.equity.retained',
  'bs.equity.result',
  'bs.untaxed',
  'bs.provisions',
  'bs.liabilities.long',
  'bs.liabilities.payables',
  'bs.vat.output',
  'bs.vat.input',
  'bs.vat.settlement',
  'bs.liabilities.tax',
  'bs.liabilities.other_current',
];
const PL = [
  'pl.revenue',
  'pl.other_income',
  'pl.goods',
  'pl.external',
  'pl.personnel',
  'pl.depreciation',
  'pl.other_operating',
  'pl.financial_income',
  'pl.financial_expense',
  'pl.appropriations',
  'pl.tax',
];

const LISTS: [string, readonly string[], string[]][] = [
  ['ACCOUNT_KINDS', ACCOUNT_KINDS, ['asset', 'liability', 'equity', 'income', 'expense']],
  ['REPORT_LINE_KEYS', REPORT_LINE_KEYS, [...BS, ...PL]],
  [
    'ACCOUNT_ROLE_KEYS',
    ACCOUNT_ROLE_KEYS,
    [
      'receivables',
      'bank',
      'card',
      'cash',
      'other_payment',
      'sales_goods',
      'sales_services',
      'sales_goods_eu',
      'sales_services_eu',
      'sales_export',
      'sales_exempt',
      'output_vat',
      'input_vat',
      'vat_settlement',
      'fx_gain',
      'fx_loss',
      'rounding',
      'retained_earnings',
      'year_result',
      'opening_balance',
      'inventory',
      'cogs',
      'stock_adjustment',
      'payables',
      'purchases_goods',
      'purchases_services',
      'grni',
      'purchase_variance',
    ],
  ],
  [
    'RATE_CLASSES',
    RATE_CLASSES,
    ['standard', 'reduced', 'reduced2', 'super_reduced', 'parking', 'zero', 'none'],
  ],
  ['VAT_ROLES', VAT_ROLES, ['sales_base', 'sales_tax', 'purchase_base', 'purchase_tax']],
  [
    'PURCHASE_KINDS',
    PURCHASE_KINDS,
    [
      'eu_goods',
      'eu_services',
      'non_eu_services',
      'domestic_reverse_goods',
      'domestic_reverse_services',
      'import',
    ],
  ],
  ['REGIMES', REGIMES, ['eu_vat', 'us_sales_tax']],
  ['ENGINES', ENGINES, ['pack', 'provider']],
  ['PROVIDERS', PROVIDERS, ['stripe_tax']],
  ['EINVOICE_FORMATS', EINVOICE_FORMATS, ['peppol-bis-billing-3']],
  ['EXPORT_FORMATS', EXPORT_FORMATS, ['sie4']],
  [
    'NUMBER_TOKENS',
    NUMBER_TOKENS,
    ['{ENTITY}', '{FY}', '{FYY}', '{YYYY}', '{YY}', '{MM}', '{seq:n}'],
  ],
  [
    'FACT_KEYS',
    FACT_KEYS,
    [
      'categories',
      'reasons',
      'kind',
      'sellerCountry',
      'buyerBusiness',
      'buyerEu',
      'foreignCurrency',
      'sellerFTax',
    ],
  ],
  [
    'TAX_REASONS',
    TAX_REASONS,
    ['chosen', 'domestic', 'intra_eu_goods', 'reverse_charge', 'oss', 'export', 'outside_scope'],
  ],
];

describe('vocabulary lists', () => {
  it('PACK_FORMAT is 1', () => {
    expect(PACK_FORMAT).toBe(1);
  });

  for (const [name, actual, expected] of LISTS) {
    describe(name, () => {
      it('equals the design text, in order', () => {
        expect([...actual]).toEqual(expected);
      });
      it('is frozen', () => {
        expect(Object.isFrozen(actual)).toBe(true);
      });
      it('has no duplicate', () => {
        expect(new Set(actual).size).toBe(actual.length);
      });
    });
  }

  it('US_REGIONS is frozen', () => {
    expect(Object.isFrozen(US_REGIONS)).toBe(true);
  });

  it('has the counts of the design', () => {
    expect(REPORT_LINE_KEYS).toHaveLength(30);
    expect(ACCOUNT_ROLE_KEYS).toHaveLength(28);
    expect(TAX_REASONS).toHaveLength(7);
    expect(PURCHASE_KINDS).toHaveLength(6);
  });
});

describe('REPORT_LINE_KINDS', () => {
  const want = (k: string): string[] =>
    k.startsWith('bs.assets.')
      ? ['asset']
      : k.startsWith('bs.equity.')
        ? ['equity']
        : k.startsWith('bs.vat.')
          ? ['asset', 'liability']
          : k === 'bs.untaxed'
            ? ['liability', 'equity']
            : k.startsWith('bs.')
              ? ['liability']
              : ['pl.revenue', 'pl.other_income', 'pl.financial_income'].includes(k)
                ? ['income']
                : k === 'pl.appropriations'
                  ? ['income', 'expense']
                  : ['expense'];

  it('has the report line keys, in order', () => {
    expect(Object.keys(REPORT_LINE_KINDS)).toEqual([...BS, ...PL]);
  });

  it('is frozen, and so is every value', () => {
    expect(Object.isFrozen(REPORT_LINE_KINDS)).toBe(true);
    for (const v of Object.values(REPORT_LINE_KINDS)) expect(Object.isFrozen(v)).toBe(true);
  });

  it('names the default kinds of track T14C', () => {
    const table: Record<string, readonly string[] | undefined> = REPORT_LINE_KINDS;
    for (const k of [...BS, ...PL]) expect([...(table[k] ?? [])]).toEqual(want(k));
  });

  it('holds a non-empty subset of ACCOUNT_KINDS for every line', () => {
    for (const v of Object.values(REPORT_LINE_KINDS)) {
      expect(v.length).toBeGreaterThan(0);
      for (const kind of v) expect(ACCOUNT_KINDS).toContain(kind);
    }
  });
});
