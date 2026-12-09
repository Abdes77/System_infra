import type { DetermineResult, RateClass } from '@erp/tax';
import usRegions from '../data/us-regions.json' with { type: 'json' };

/** A US state or territory by USPS code, with its English name. */
export interface UsRegion {
  code: string;
  name: string;
}

/** The 50 states, DC and PR, sorted by code. Frozen at load. */
export const US_REGIONS: readonly Readonly<UsRegion>[] = Object.freeze(
  (usRegions as UsRegion[]).map((r) => Object.freeze({ code: r.code, name: r.name })),
);

/** Compile-time equality of two types; used by the assertions below. */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

// Closed lists a pack may use (design part 14, P3; part 18 4.1; part 17 D16 and D24). Each is
// frozen at load and typed `as const`; the validator, the schema and the packs are checked
// against these lists only. @erp/ledger is not imported (design L1): the ledger track proves
// that its own lists carry the same keys.

/** The kinds of a ledger account (part 18 4.1). */
export const ACCOUNT_KINDS = Object.freeze([
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
] as const);
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

/** The report lines of part 18 4.1 "Report lines", in the design's order: 19 balance sheet, 11 income statement. */
export const REPORT_LINE_KEYS = Object.freeze([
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
] as const);
export type ReportLineKey = (typeof REPORT_LINE_KEYS)[number];

const A = Object.freeze(['asset'] as const);
const L = Object.freeze(['liability'] as const);
const E = Object.freeze(['equity'] as const);
const AL = Object.freeze(['asset', 'liability'] as const);
const LE = Object.freeze(['liability', 'equity'] as const);
const I = Object.freeze(['income'] as const);
const X = Object.freeze(['expense'] as const);
const IX = Object.freeze(['income', 'expense'] as const);

/**
 * The account kinds a report line accepts. Part 18 line 347 states only "bs.* asset, liability or
 * equity; pl.* income or expense"; this narrower table is a default of track T14C (DECISIONS.md,
 * T14CS02); the ledger track compares keys only.
 */
export const REPORT_LINE_KINDS: Readonly<Record<ReportLineKey, readonly AccountKind[]>> =
  Object.freeze({
    'bs.assets.intangible': A,
    'bs.assets.tangible': A,
    'bs.assets.financial': A,
    'bs.assets.inventory': A,
    'bs.assets.receivables': A,
    'bs.assets.other_current': A,
    'bs.assets.cash': A,
    'bs.equity.capital': E,
    'bs.equity.retained': E,
    'bs.equity.result': E,
    'bs.untaxed': LE,
    'bs.provisions': L,
    'bs.liabilities.long': L,
    'bs.liabilities.payables': L,
    'bs.vat.output': AL,
    'bs.vat.input': AL,
    'bs.vat.settlement': AL,
    'bs.liabilities.tax': L,
    'bs.liabilities.other_current': L,
    'pl.revenue': I,
    'pl.other_income': I,
    'pl.goods': X,
    'pl.external': X,
    'pl.personnel': X,
    'pl.depreciation': X,
    'pl.other_operating': X,
    'pl.financial_income': I,
    'pl.financial_expense': X,
    'pl.appropriations': IX,
    'pl.tax': X,
  });

/** The runtime list of `RateClass` of @erp/tax (which has the type only), the `tax_codes.rate_class` values. */
export const RATE_CLASSES = Object.freeze([
  'standard',
  'reduced',
  'reduced2',
  'super_reduced',
  'parking',
  'zero',
  'none',
] as const);
/** Proves `RATE_CLASSES` and `RateClass` of @erp/tax equal each other. */
export type RateClassesMatchTax = Assert<Equal<(typeof RATE_CLASSES)[number], RateClass>>;

/** The role keys of part 18 4.1 "Account roles", in the design's order: 20 ledger, 3 of part 16, 5 of part 17. */
export const ACCOUNT_ROLE_KEYS = Object.freeze([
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
] as const);
export type AccountRoleKey = (typeof ACCOUNT_ROLE_KEYS)[number];

/** The roles of a `VatFigure` (part 18 4.1). */
export const VAT_ROLES = Object.freeze([
  'sales_base',
  'sales_tax',
  'purchase_base',
  'purchase_tax',
] as const);
export type VatRole = (typeof VAT_ROLES)[number];

/** The six purchase kinds of part 17 D16 and D24, in the order of part 17 line 738. */
export const PURCHASE_KINDS = Object.freeze([
  'eu_goods',
  'eu_services',
  'non_eu_services',
  'domestic_reverse_goods',
  'domestic_reverse_services',
  'import',
] as const);
export type PurchaseKind = (typeof PURCHASE_KINDS)[number];

export const REGIMES = Object.freeze(['eu_vat', 'us_sales_tax'] as const);
export type Regime = (typeof REGIMES)[number];

export const ENGINES = Object.freeze(['pack', 'provider'] as const);
export type Engine = (typeof ENGINES)[number];

export const PROVIDERS = Object.freeze(['stripe_tax'] as const);
export type Provider = (typeof PROVIDERS)[number];

export const EINVOICE_FORMATS = Object.freeze(['peppol-bis-billing-3'] as const);
export type EinvoiceFormat = (typeof EINVOICE_FORMATS)[number];

export const EXPORT_FORMATS = Object.freeze(['sie4'] as const);
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/**
 * The tokens of an invoice number pattern. `{seq:n}` stands for `{seq}` and `{seq:1}` to
 * `{seq:12}` (T07D's grammar, design part 7 4.6).
 */
export const NUMBER_TOKENS = Object.freeze([
  '{ENTITY}',
  '{FY}',
  '{FYY}',
  '{YYYY}',
  '{YY}',
  '{MM}',
  '{seq:n}',
] as const);
export type NumberToken = (typeof NUMBER_TOKENS)[number];

/** The keys of `PackFacts` in P3's order: the facts a `Condition` may name. */
export const FACT_KEYS = Object.freeze([
  'categories',
  'reasons',
  'kind',
  'sellerCountry',
  'buyerBusiness',
  'buyerEu',
  'foreignCurrency',
  'sellerFTax',
] as const);
export type FactKey = (typeof FACT_KEYS)[number];

/**
 * The reasons of `DetermineResult` in @erp/tax: the values a `{ fact: 'reasons', has }` condition
 * may name (T14CS02 adds the list so that a typo in a condition is caught).
 */
export const TAX_REASONS = Object.freeze([
  'chosen',
  'domestic',
  'intra_eu_goods',
  'reverse_charge',
  'oss',
  'export',
  'outside_scope',
] as const);
export type TaxReason = (typeof TAX_REASONS)[number];
/** Proves `TaxReason` equals the reasons of `DetermineResult` in @erp/tax. */
export type TaxReasonsMatchTax = Assert<
  Equal<TaxReason, Extract<DetermineResult, { ok: true }>['reason']>
>;
