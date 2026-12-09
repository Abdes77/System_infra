// The country-pack format (design part 14, P3), as types. Types only describe: no runtime check
// lives here (the validator is `validate.ts`). Imports are `import type` only.
import type { LanguageMap, RateClass, TaxCategory } from '@erp/tax';
import type { AccountKind, Engine, PurchaseKind, Regime, VatRole } from './vocabulary.ts';

/** The format number every pack carries in `format`. */
export const PACK_FORMAT = 1;

/** A country pack or a layer (`kind: 'layer'`, only what a layer may hold: see `LayerPack`). */
export interface CountryPack {
  format: 1;
  /** `^[a-z]{2}$` for a country (its ISO code in lower case), `eu` for the layer */
  id: string;
  kind: 'country' | 'layer';
  /** layer ids, merged in order; the pack's own values win */
  extends?: string[];
  /** ISO 3166-1 alpha-2; exactly one for a country pack */
  countries: string[];
  /** `^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$`, raised at every data change */
  version: string;
  /** the day the facts were last checked */
  checkedOn: string;
  name: LanguageMap;
  sources: { topic: string; source: string; url?: string; readOn: string; note?: string }[];
  locale?: {
    language: string;
    numberLocale: string;
    dateFormat: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD.MM.YYYY';
    currency: string;
    timeZone: string;
    weekStart: 1 | 7;
  };
  fiscalYear?: { defaultStartMonth: number; allowedStartMonths: number[] };
  tax?: TaxSection;
  chart?: ChartSection;
  reports?: ReportDef[];
  invoice?: InvoiceSection;
  /** formats are from `EINVOICE_FORMATS` */
  einvoice?: { formats: string[]; default: string | null };
  /** from `EXPORT_FORMATS` */
  exports?: string[];
}

/** The other states of one rate class, for OSS; only a layer holds them (P3: `foreign` only from layers). */
export interface ForeignRates {
  country: string;
  rateClass: RateClass;
  rates: DatedRate[];
}

export interface TaxSection {
  regime: Regime;
  engine: Engine;
  provider?: 'stripe_tax';
  codes: PackTaxCode[];
  /** layer: other states, for OSS */
  foreign?: ForeignRates[];
  registrationSchemes: ('vat' | 'oss' | 'us_sales_tax')[];
  exemptions?: {
    id: string;
    exemptionCode: string;
    text: LanguageMap;
    categories: TaxCategory[];
  }[];
  taxClasses?: {
    id: string;
    label: LanguageMap;
    supply: 'goods' | 'services';
    providerTaxCode?: string;
  }[];
  defaults: {
    sales: string;
    purchases?: string;
    taxClassGoods?: string;
    taxClassServices?: string;
  };
  regions?: { code: string; name: string; salesTax: boolean }[];
  nexus?: NexusRule[];
}

/**
 * What a layer's tax section holds: only what merges into a country pack (layers merge codes by
 * `code`; a layer's codes are rated like a `pack`-engine pack's).
 */
export interface LayerTaxSection {
  regime: Regime;
  foreign: ForeignRates[];
  codes?: PackTaxCode[];
  exemptions?: TaxSection['exemptions'];
  taxClasses?: TaxSection['taxClasses'];
}

/**
 * A layer (`kind: 'layer'`, such as `eu`): carries only what it can merge into a country pack. A
 * resolved country pack is always a `CountryPack` with `kind: 'country'`.
 */
export type LayerPack = Pick<
  CountryPack,
  | 'format'
  | 'id'
  | 'extends'
  | 'countries'
  | 'version'
  | 'checkedOn'
  | 'name'
  | 'sources'
  | 'reports'
> & {
  kind: 'layer';
  tax?: LayerTaxSection;
  invoice?: Pick<InvoiceSection, 'legalMentions'>;
};

/** `rates` is absent for a provider engine (P3: no rates for a provider engine). */
export interface PackTaxCode {
  code: string;
  name: LanguageMap;
  category: TaxCategory;
  rateClass: RateClass;
  appliesTo: 'sales' | 'purchases' | 'both';
  exemptionCode?: string;
  exemptionText?: LanguageMap;
  purchaseKind?: PurchaseKind;
  /** no rates for a provider engine */
  rates?: DatedRate[];
}

/** `validFrom` is a day; `rate` is a percent as decimal text with at most 4 decimals. */
export interface DatedRate {
  validFrom: string;
  rate: string;
}

export interface NexusRule {
  region: string;
  validFrom: string;
  /** USD minor units */
  salesThreshold: number | null;
  /** a count of transactions */
  transactionThreshold: number | null;
  combine: 'or' | 'and';
  period:
    | 'current_or_previous_calendar_year'
    | 'previous_calendar_year'
    | 'rolling_12_months'
    | 'previous_four_quarters';
  measure: 'gross' | 'retail' | 'taxable';
}

export interface ChartSection {
  id: string;
  name: LanguageMap;
  accounts: {
    number: string;
    name: LanguageMap;
    kind: AccountKind;
    reportLine: string;
    sruCode?: string;
    taxCode?: string;
  }[];
  /** role key -> account number */
  roles: Record<string, string>;
  taxAccounts: Record<
    string,
    { output?: string; input?: string; reverseOutput?: string; reverseInput?: string }
  >;
  reportLabels?: Record<string, LanguageMap>;
  statementLayout: 'by_nature' | 'by_function';
  classReportLines?: { prefix: string; kind: AccountKind; reportLine: string }[];
}

export type ReportDef =
  | {
      id: string;
      kind: 'tax_return';
      name: LanguageMap;
      periods: ('month' | 'quarter' | 'year')[];
      rounding: 'whole_units_toward_zero' | 'minor_units';
      boxes: BoxDef[];
    }
  | { id: string; kind: 'ec_sales_list'; name: LanguageMap }
  | {
      id: string;
      kind: 'jurisdiction_summary';
      name: LanguageMap;
      periods: ('month' | 'quarter' | 'year')[];
    }
  | {
      id: string;
      kind: 'vendor_1099';
      name: LanguageMap;
      form: 'nec';
      thresholds: { validFrom: string; amount: number }[];
      excludeMethods: string[];
    };

/** A sum box adds figures; a formula box adds and subtracts other boxes by id. */
export type BoxDef =
  | { box: string; label: LanguageMap; sign: 'credit' | 'debit'; sum: FigureSelector[] }
  | { box: string; label: LanguageMap; formula: { add: string[]; subtract: string[] } };

export interface FigureSelector {
  role: VatRole;
  categories?: TaxCategory[];
  rateClasses?: RateClass[];
  purchaseKinds?: (PurchaseKind | 'none')[];
}

export interface InvoiceSection {
  numbering: {
    gapFree: boolean;
    perEntity: boolean;
    perFiscalYear: boolean;
    suggestedPattern: string;
    creditNotes: 'same_series' | 'own_series';
  };
  /** layers merge mentions by `id`, the pack's own entry winning */
  legalMentions: { id: string; when: Condition; text: LanguageMap }[];
  requiredSellerFields: ('vatNumber' | 'registrationNumber' | 'legalName' | 'address')[];
  requiredBuyerFields: {
    when: Condition;
    fields: ('vatNumber' | 'address' | 'region' | 'postalCode')[];
  }[];
}

/** A condition on the facts of one invoice; filters and conditions are JSON, never code. */
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { fact: 'categories' | 'reasons'; has: string }
  | { fact: 'kind' | 'sellerCountry'; eq: string }
  | { fact: 'buyerBusiness' | 'buyerEu' | 'foreignCurrency' | 'sellerFTax'; eq: boolean };

/** The facts a `Condition` reads; the keys are `FACT_KEYS`. */
export interface PackFacts {
  categories: string[];
  reasons: string[];
  kind: 'invoice' | 'credit_note';
  sellerCountry: string;
  buyerBusiness: boolean;
  buyerEu: boolean;
  foreignCurrency: boolean;
  sellerFTax: boolean;
}
