// Two resolved packs (layers merged, as `packFor` and `resolvePack` answer) for the tests of
// `lookups.ts` and of condition evaluation. `LOOKUP_SE` is a `pack`-engine country whose layer gave
// it `foreign` rates of two states in three rate classes, codes with rate changes on 1 January and
// on 1 July, a purchase code starting later and a legal mention on every fact. `LOOKUP_US` is a
// `provider`-engine country with three regions, nexus rules changing over time (regions
// interleaved) and two 1099-NEC thresholds. The rates and thresholds are test data, not law.
// Plain `node` loads this file by type stripping: erasable TypeScript, `.ts` extensions, no value
// import from `vitest`.
import type { CountryPack } from '../src/index.ts';

const en = (text: string) => ({ en: text });

export const LOOKUP_SE: CountryPack = {
  format: 1,
  id: 'se',
  kind: 'country',
  extends: ['eu'],
  countries: ['SE'],
  version: '2026-11-02.1',
  checkedOn: '2026-11-02',
  name: { en: 'Sweden', sv: 'Sverige' },
  sources: [{ topic: 'VAT rates', source: 'Test source', readOn: '2026-11-02' }],
  locale: {
    language: 'sv',
    numberLocale: 'sv-SE',
    dateFormat: 'YYYY-MM-DD',
    currency: 'SEK',
    timeZone: 'Europe/Stockholm',
    weekStart: 1,
  },
  fiscalYear: { defaultStartMonth: 7, allowedStartMonths: [1, 5, 7, 9] },
  tax: {
    regime: 'eu_vat',
    engine: 'pack',
    codes: [
      // [0] a purchase-only code of category S, standard: `find` must skip it
      {
        code: 'PS25',
        name: en('Purchases, standard'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'purchases',
        purchaseKind: 'import',
        rates: [{ validFrom: '1990-07-01', rate: '25' }],
      },
      // [1] standard rate, a change on 1 January 2027
      {
        code: 'S25',
        name: en('Standard rate'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'both',
        rates: [
          { validFrom: '1990-07-01', rate: '25' },
          { validFrom: '2027-01-01', rate: '24' },
        ],
      },
      // [2] reduced rate, a change on 1 July 2026
      {
        code: 'S12',
        name: en('Reduced rate'),
        category: 'S',
        rateClass: 'reduced',
        appliesTo: 'both',
        rates: [
          { validFrom: '1996-01-01', rate: '12' },
          { validFrom: '2026-07-01', rate: '6.5' },
        ],
      },
      // [3] second reduced rate, sales only
      {
        code: 'S6',
        name: en('Second reduced rate'),
        category: 'S',
        rateClass: 'reduced2',
        appliesTo: 'sales',
        rates: [{ validFrom: '1996-01-01', rate: '6' }],
      },
      // [4] intra-EU goods
      {
        code: 'K0',
        name: en('Intra-EU supply of goods'),
        category: 'K',
        rateClass: 'zero',
        appliesTo: 'sales',
        exemptionCode: 'VATEX-EU-IC',
        exemptionText: en('Intra-Community supply'),
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [5] reverse charge, services
      {
        code: 'AE0',
        name: en('Reverse charge'),
        category: 'AE',
        rateClass: 'zero',
        appliesTo: 'sales',
        exemptionCode: 'VATEX-EU-AE',
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [6] export
      {
        code: 'G0',
        name: en('Export'),
        category: 'G',
        rateClass: 'zero',
        appliesTo: 'sales',
        exemptionCode: 'VATEX-EU-G',
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [7] outside the scope
      {
        code: 'O0',
        name: en('Outside the scope'),
        category: 'O',
        rateClass: 'none',
        appliesTo: 'both',
        exemptionCode: 'VATEX-EU-O',
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [8] a purchase code that starts later, on 1 July 2027
      {
        code: 'RCP25',
        name: en('Reverse charge, services bought in the EU'),
        category: 'AE',
        rateClass: 'zero',
        appliesTo: 'purchases',
        exemptionCode: 'VATEX-EU-AE',
        purchaseKind: 'eu_services',
        rates: [{ validFrom: '2027-07-01', rate: '0' }],
      },
      // [9] a sales code of category E that starts in 2028, so it is not valid yet
      {
        code: 'E0',
        name: en('Exempt'),
        category: 'E',
        rateClass: 'zero',
        appliesTo: 'sales',
        exemptionCode: 'VATEX-EU-132',
        rates: [{ validFrom: '2028-01-01', rate: '0' }],
      },
    ],
    // from the layer `eu`: two other states, three rate classes
    foreign: [
      {
        country: 'DE',
        rateClass: 'standard',
        rates: [
          { validFrom: '2007-01-01', rate: '19' },
          { validFrom: '2027-01-01', rate: '20' },
        ],
      },
      { country: 'DE', rateClass: 'reduced', rates: [{ validFrom: '1983-07-01', rate: '7' }] },
      { country: 'FR', rateClass: 'standard', rates: [{ validFrom: '2014-01-01', rate: '20' }] },
      {
        country: 'FR',
        rateClass: 'reduced',
        rates: [
          { validFrom: '2012-01-01', rate: '5.5' },
          { validFrom: '2026-07-01', rate: '5' },
        ],
      },
      {
        country: 'FR',
        rateClass: 'super_reduced',
        rates: [{ validFrom: '2026-01-01', rate: '2.1' }],
      },
    ],
    registrationSchemes: ['vat', 'oss'],
    defaults: { sales: 'S25', purchases: 'PS25' },
  },
  reports: [
    {
      id: 'se-vat',
      kind: 'tax_return',
      name: en('VAT return'),
      periods: ['month', 'quarter', 'year'],
      rounding: 'whole_units_toward_zero',
      boxes: [
        {
          box: '05',
          label: en('Sales'),
          sign: 'credit',
          sum: [{ role: 'sales_base', categories: ['S'] }],
        },
      ],
    },
    { id: 'se-ecsl', kind: 'ec_sales_list', name: en('EC sales list') },
  ],
  invoice: {
    numbering: {
      gapFree: true,
      perEntity: true,
      perFiscalYear: false,
      suggestedPattern: '{YYYY}-{seq:5}',
      creditNotes: 'same_series',
    },
    // one mention on every fact, two combinators, and the empty `all` and `any`
    legalMentions: [
      { id: 'always', when: { all: [] }, text: en('Always printed') },
      {
        id: 'intra-eu',
        when: {
          all: [
            { fact: 'categories', has: 'K' },
            { fact: 'buyerEu', eq: true },
          ],
        },
        text: en('Intra-Community supply, article 138'),
      },
      {
        id: 'reverse-charge',
        when: { fact: 'reasons', has: 'reverse_charge' },
        text: en('Reverse charge'),
      },
      { id: 'credit-note', when: { fact: 'kind', eq: 'credit_note' }, text: en('Credit note') },
      { id: 'seller-se', when: { fact: 'sellerCountry', eq: 'SE' }, text: en('Seller in Sweden') },
      {
        id: 'consumer',
        when: { not: { fact: 'buyerBusiness', eq: true } },
        text: en('Sold to a consumer'),
      },
      {
        id: 'currency',
        when: { fact: 'foreignCurrency', eq: true },
        text: en('VAT amount in SEK'),
      },
      {
        id: 'f-tax',
        when: { fact: 'sellerFTax', eq: true },
        text: { en: 'F-tax', sv: 'Godkänd för F-skatt' },
      },
      { id: 'never', when: { any: [] }, text: en('Never printed') },
    ],
    requiredSellerFields: ['vatNumber', 'legalName', 'address'],
    requiredBuyerFields: [{ when: { fact: 'buyerBusiness', eq: true }, fields: ['vatNumber'] }],
  },
};

export const LOOKUP_US: CountryPack = {
  format: 1,
  id: 'us',
  kind: 'country',
  countries: ['US'],
  version: '2026-10-15',
  checkedOn: '2026-10-15',
  name: en('United States'),
  sources: [{ topic: 'Economic nexus', source: 'Test source', readOn: '2026-10-15' }],
  locale: {
    language: 'en',
    numberLocale: 'en-US',
    dateFormat: 'MM/DD/YYYY',
    currency: 'USD',
    timeZone: 'America/New_York',
    weekStart: 7,
  },
  tax: {
    regime: 'us_sales_tax',
    engine: 'provider',
    provider: 'stripe_tax',
    codes: [
      {
        code: 'US_ST',
        name: en('Sales tax'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'sales',
      },
      {
        code: 'US_EX',
        name: en('Exempt sale'),
        category: 'E',
        rateClass: 'zero',
        appliesTo: 'sales',
        exemptionCode: 'RESALE',
        exemptionText: en('Sale for resale'),
      },
      {
        code: 'US_UT',
        name: en('Use tax'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'purchases',
      },
    ],
    registrationSchemes: ['us_sales_tax'],
    defaults: { sales: 'US_ST' },
    regions: [
      { code: 'CA', name: 'California', salesTax: true },
      { code: 'NY', name: 'New York', salesTax: true },
      { code: 'TX', name: 'Texas', salesTax: true },
    ],
    // regions interleaved (each region's rules in increasing `validFrom`, as the validator wants)
    nexus: [
      {
        region: 'CA',
        validFrom: '2019-04-01',
        salesThreshold: 50000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'current_or_previous_calendar_year',
        measure: 'gross',
      },
      {
        region: 'NY',
        validFrom: '2019-06-21',
        salesThreshold: 50000000,
        transactionThreshold: 100,
        combine: 'and',
        period: 'previous_four_quarters',
        measure: 'gross',
      },
      {
        region: 'NY',
        validFrom: '2026-07-01',
        salesThreshold: 50000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'previous_four_quarters',
        measure: 'gross',
      },
      {
        region: 'TX',
        validFrom: '2019-10-01',
        salesThreshold: 50000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'previous_calendar_year',
        measure: 'gross',
      },
      {
        region: 'CA',
        validFrom: '2027-01-01',
        salesThreshold: 60000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'rolling_12_months',
        measure: 'taxable',
      },
    ],
  },
  reports: [
    {
      id: 'us-sales',
      kind: 'jurisdiction_summary',
      name: en('Sales tax by jurisdiction'),
      periods: ['month', 'quarter'],
    },
    {
      id: 'us-1099-nec',
      kind: 'vendor_1099',
      name: en('Form 1099-NEC'),
      form: 'nec',
      thresholds: [
        { validFrom: '2020-01-01', amount: 60000 },
        { validFrom: '2026-01-01', amount: 200000 },
      ],
      excludeMethods: ['card', 'other'],
    },
  ],
};

/** A deep copy, for a test that changes a pack. */
export function copyOf(pack: CountryPack): CountryPack {
  return JSON.parse(JSON.stringify(pack)) as CountryPack;
}

/** Freezes `value` and everything under it, so a lookup that changes its input throws. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}
