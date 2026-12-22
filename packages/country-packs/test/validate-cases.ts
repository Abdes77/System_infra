// The fixed cases of `validatePack` (design part 14, P3 "Validation"): its specification for every
// later step. Three valid base packs are written here (a `pack`-engine country pack `se` with a chart
// mapping every role, a VAT return and an invoice section; a `provider`-engine pack `us` with regions
// and nexus; the layer `eu`); each case changes one thing and names the issues it must answer.
// Plain `node` loads this file by type stripping: erasable TypeScript, `.ts` extensions, no value
// import from `vitest`.
import type { PackIssue, PackIssueCode } from '../src/index.ts';
import { ACCOUNT_ROLE_KEYS } from '../src/index.ts';

export interface ValidateCase {
  name: string;
  data: unknown;
  issues: PackIssue[];
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Container = Record<string, unknown>;
/** A member path: `tax.codes[0].rates`, or the segments when a key holds a dot. */
type PathSpec = string | (string | number)[];
type Op = (doc: Container) => void;

const en = (text: string): Json => ({ en: text });
const sv = (english: string, swedish: string): Json => ({ en: english, sv: swedish });

// ---------------------------------------------------------------------------------------------
// The base packs

const SE_ACCOUNTS: [string, string, string, string, string?][] = [
  ['1460', 'Inventory', 'asset', 'bs.assets.inventory'],
  ['1510', 'Trade receivables', 'asset', 'bs.assets.receivables'],
  ['1580', 'Card receivables', 'asset', 'bs.assets.receivables'],
  ['1910', 'Cash', 'asset', 'bs.assets.cash'],
  ['1930', 'Bank', 'asset', 'bs.assets.cash'],
  ['1990', 'Other means of payment', 'asset', 'bs.assets.cash'],
  ['2091', 'Retained earnings', 'equity', 'bs.equity.retained'],
  ['2097', 'Opening balance', 'equity', 'bs.equity.retained'],
  ['2099', 'Result of the year', 'equity', 'bs.equity.result'],
  ['2440', 'Trade payables', 'liability', 'bs.liabilities.payables'],
  ['2611', 'Output VAT 25 %', 'liability', 'bs.vat.output'],
  ['2614', 'Output VAT, reverse charge', 'liability', 'bs.vat.output'],
  ['2621', 'Output VAT 12 %', 'liability', 'bs.vat.output'],
  ['2641', 'Input VAT', 'asset', 'bs.vat.input'],
  ['2645', 'Input VAT, reverse charge', 'asset', 'bs.vat.input'],
  ['2650', 'VAT settlement', 'liability', 'bs.vat.settlement'],
  ['2990', 'Goods received not invoiced', 'liability', 'bs.liabilities.other_current'],
  ['3001', 'Sales of goods 25 %', 'income', 'pl.revenue', 'S25'],
  ['3004', 'Exempt sales', 'income', 'pl.revenue', 'E0'],
  ['3041', 'Sales of services', 'income', 'pl.revenue'],
  ['3105', 'Export sales', 'income', 'pl.revenue'],
  ['3108', 'Sales of goods, EU', 'income', 'pl.revenue'],
  ['3308', 'Sales of services, EU', 'income', 'pl.revenue'],
  ['3740', 'Rounding', 'income', 'pl.other_income'],
  ['3960', 'Exchange gains', 'income', 'pl.financial_income'],
  ['4000', 'Purchases of goods', 'expense', 'pl.goods'],
  ['4010', 'Cost of goods sold', 'expense', 'pl.goods'],
  ['4960', 'Purchase price variance', 'expense', 'pl.goods'],
  ['4990', 'Stock adjustment', 'expense', 'pl.goods'],
  ['6550', 'Consulting services', 'expense', 'pl.external'],
  ['7960', 'Exchange losses', 'expense', 'pl.financial_expense'],
  ['8999', 'Income tax', 'expense', 'pl.tax'],
];

const SE_ROLES: Record<string, string> = {
  receivables: '1510',
  bank: '1930',
  card: '1580',
  cash: '1910',
  other_payment: '1990',
  sales_goods: '3001',
  sales_services: '3041',
  sales_goods_eu: '3108',
  sales_services_eu: '3308',
  sales_export: '3105',
  sales_exempt: '3004',
  output_vat: '2611',
  input_vat: '2641',
  vat_settlement: '2650',
  fx_gain: '3960',
  fx_loss: '7960',
  rounding: '3740',
  retained_earnings: '2091',
  year_result: '2099',
  opening_balance: '2097',
  inventory: '1460',
  cogs: '4010',
  stock_adjustment: '4990',
  payables: '2440',
  purchases_goods: '4000',
  purchases_services: '6550',
  grni: '2990',
  purchase_variance: '4960',
};

const SOURCES: Json = [
  {
    topic: 'VAT rates',
    source: 'Skatteverket',
    url: 'https://www.skatteverket.se/',
    readOn: '2026-11-02',
  },
  { topic: 'Chart of accounts', source: 'BAS 2025', readOn: '2026-11-02', note: 'Main accounts' },
];

/** The `pack`-engine country pack (indexes the cases rely on are in the comments). */
const SE: Json = {
  format: 1,
  id: 'se',
  kind: 'country',
  extends: ['eu'],
  countries: ['SE'],
  version: '2026-11-02.1',
  checkedOn: '2026-11-02',
  name: sv('Sweden', 'Sverige'),
  sources: SOURCES,
  locale: {
    language: 'sv',
    numberLocale: 'sv-SE',
    dateFormat: 'YYYY-MM-DD',
    currency: 'SEK',
    timeZone: 'Europe/Stockholm',
    weekStart: 1,
  },
  fiscalYear: { defaultStartMonth: 1, allowedStartMonths: [1, 5, 7, 9] },
  tax: {
    regime: 'eu_vat',
    engine: 'pack',
    codes: [
      // [0] S25
      {
        code: 'S25',
        name: sv('Standard rate', 'Normalskattesats'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'both',
        rates: [{ validFrom: '1990-07-01', rate: '25' }],
      },
      // [1] S12, a rate change
      {
        code: 'S12',
        name: en('Reduced rate'),
        category: 'S',
        rateClass: 'reduced',
        appliesTo: 'both',
        rates: [
          { validFrom: '1996-01-01', rate: '12' },
          { validFrom: '2026-04-01', rate: '6' },
        ],
      },
      // [2] S6, referenced by nothing
      {
        code: 'S6',
        name: en('Second reduced rate'),
        category: 'S',
        rateClass: 'reduced2',
        appliesTo: 'both',
        rates: [{ validFrom: '1996-01-01', rate: '6' }],
      },
      // [3] Z0
      {
        code: 'Z0',
        name: en('Zero rated'),
        category: 'Z',
        rateClass: 'zero',
        appliesTo: 'sales',
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [4] E0
      {
        code: 'E0',
        name: en('Exempt'),
        category: 'E',
        rateClass: 'none',
        appliesTo: 'sales',
        exemptionCode: 'VATEX-EU-132-1B',
        exemptionText: sv('Exempt from VAT', 'Undantag från skatteplikt'),
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [5] AE, a reverse-charge purchase
      {
        code: 'AE',
        name: en('Reverse charge, EU services'),
        category: 'AE',
        rateClass: 'none',
        appliesTo: 'purchases',
        exemptionCode: 'VATEX-EU-AE',
        purchaseKind: 'eu_services',
        rates: [{ validFrom: '1995-01-01', rate: '0' }],
      },
      // [6] IMP
      {
        code: 'IMP',
        name: en('Import'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'purchases',
        purchaseKind: 'import',
        rates: [{ validFrom: '1995-01-01', rate: '25.0' }],
      },
    ],
    registrationSchemes: ['vat', 'oss'],
    exemptions: [
      {
        id: 'healthcare',
        exemptionCode: 'VATEX-EU-132-1B',
        text: en('Exempt: medical care'),
        categories: ['E'],
      },
    ],
    taxClasses: [
      { id: 'goods-standard', label: en('Goods'), supply: 'goods' },
      { id: 'services-standard', label: en('Services'), supply: 'services' },
    ],
    defaults: {
      sales: 'S25',
      purchases: 'IMP',
      taxClassGoods: 'goods-standard',
      taxClassServices: 'services-standard',
    },
  },
  chart: {
    id: 'bas-2025',
    name: en('BAS 2025'),
    accounts: SE_ACCOUNTS.map(([number, name, kind, reportLine, taxCode]) => {
      const account: Record<string, Json> = { number, name: en(name), kind, reportLine };
      if (taxCode !== undefined) account.taxCode = taxCode;
      if (number === '3001') account.sruCode = '7410';
      return account;
    }),
    roles: SE_ROLES,
    taxAccounts: {
      S25: { output: '2611', input: '2641' },
      S12: { output: '2621', input: '2641' },
      AE: { reverseOutput: '2614', reverseInput: '2645' },
    },
    reportLabels: { 'pl.revenue': sv('Net sales', 'Nettoomsättning') },
    statementLayout: 'by_nature',
    classReportLines: [{ prefix: '19', kind: 'asset', reportLine: 'bs.assets.cash' }],
  },
  reports: [
    {
      id: 'se-vat-return',
      kind: 'tax_return',
      name: sv('VAT return', 'Momsdeklaration'),
      periods: ['month', 'quarter', 'year'],
      rounding: 'whole_units_toward_zero',
      boxes: [
        // [0] .. [4] sum boxes, [5] the formula box 49
        {
          box: '05',
          label: en('Sales'),
          sign: 'credit',
          sum: [{ role: 'sales_base', categories: ['S'] }],
        },
        {
          box: '10',
          label: en('Output VAT 25 %'),
          sign: 'credit',
          sum: [{ role: 'sales_tax', rateClasses: ['standard'] }],
        },
        {
          box: '11',
          label: en('Output VAT 12 % and 6 %'),
          sign: 'credit',
          sum: [{ role: 'sales_tax', rateClasses: ['reduced', 'reduced2'] }],
        },
        {
          box: '20',
          label: en('EU purchases'),
          sign: 'debit',
          sum: [{ role: 'purchase_base', purchaseKinds: ['eu_goods', 'eu_services'] }],
        },
        {
          box: '48',
          label: en('Input VAT'),
          sign: 'debit',
          sum: [{ role: 'purchase_tax', purchaseKinds: ['none'] }],
        },
        { box: '49', label: en('VAT to pay'), formula: { add: ['10', '11'], subtract: ['48'] } },
      ],
    },
  ],
  invoice: {
    numbering: {
      gapFree: true,
      perEntity: true,
      perFiscalYear: false,
      suggestedPattern: 'INV-{YYYY}-{seq:5}',
      creditNotes: 'same_series',
    },
    legalMentions: [
      {
        id: 'reverse-charge',
        when: {
          all: [
            { fact: 'reasons', has: 'reverse_charge' },
            { fact: 'buyerBusiness', eq: true },
          ],
        },
        text: sv('Reverse charge', 'Omvänd betalningsskyldighet'),
      },
      {
        id: 'f-skatt',
        when: { fact: 'sellerFTax', eq: true },
        text: sv('Approved for F-tax', 'Godkänd för F-skatt'),
      },
      {
        id: 'exempt',
        when: {
          all: [
            { fact: 'categories', has: 'E' },
            { not: { fact: 'kind', eq: 'credit_note' } },
            { fact: 'sellerCountry', eq: 'SE' },
          ],
        },
        text: en('Exempt from VAT'),
      },
    ],
    requiredSellerFields: ['vatNumber', 'legalName', 'address'],
    requiredBuyerFields: [
      {
        when: {
          any: [
            { fact: 'buyerEu', eq: true },
            { fact: 'foreignCurrency', eq: true },
          ],
        },
        fields: ['vatNumber', 'address'],
      },
    ],
  },
  einvoice: { formats: ['peppol-bis-billing-3'], default: 'peppol-bis-billing-3' },
  exports: ['sie4'],
};

/** The `provider`-engine pack with regions and nexus. */
const US: Json = {
  format: 1,
  id: 'us',
  kind: 'country',
  countries: ['US'],
  version: '2026-10-15',
  checkedOn: '2026-10-15',
  name: en('United States'),
  sources: [
    { topic: 'Economic nexus', source: 'State revenue departments', readOn: '2026-10-15' },
    {
      topic: 'Form 1099-NEC',
      source: 'IRS',
      url: 'https://www.irs.gov/forms-pubs/about-form-1099-nec',
      readOn: '2026-10-15',
    },
  ],
  locale: {
    language: 'en',
    numberLocale: 'en-US',
    dateFormat: 'MM/DD/YYYY',
    currency: 'USD',
    timeZone: 'America/New_York',
    weekStart: 7,
  },
  fiscalYear: { defaultStartMonth: 1, allowedStartMonths: [1, 4, 7, 10] },
  tax: {
    regime: 'us_sales_tax',
    engine: 'provider',
    provider: 'stripe_tax',
    codes: [
      {
        code: 'TAXABLE',
        name: en('Taxable'),
        category: 'S',
        rateClass: 'standard',
        appliesTo: 'sales',
      },
      // [1] category E without an exemption code: valid under us_sales_tax
      { code: 'EXEMPT', name: en('Exempt'), category: 'E', rateClass: 'none', appliesTo: 'sales' },
    ],
    registrationSchemes: ['us_sales_tax'],
    taxClasses: [
      {
        id: 'general-goods',
        label: en('General goods'),
        supply: 'goods',
        providerTaxCode: 'txcd_99999999',
      },
      {
        id: 'general-services',
        label: en('General services'),
        supply: 'services',
        providerTaxCode: 'txcd_20030000',
      },
    ],
    defaults: {
      sales: 'TAXABLE',
      taxClassGoods: 'general-goods',
      taxClassServices: 'general-services',
    },
    regions: [
      { code: 'CA', name: 'California', salesTax: true },
      { code: 'NY', name: 'New York', salesTax: true },
      { code: 'OR', name: 'Oregon', salesTax: false },
      { code: 'TX', name: 'Texas', salesTax: true },
    ],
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
        region: 'TX',
        validFrom: '2019-10-01',
        salesThreshold: 50000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'previous_calendar_year',
        measure: 'gross',
      },
      // [3] a later rule of CA
      {
        region: 'CA',
        validFrom: '2023-01-01',
        salesThreshold: 50000000,
        transactionThreshold: null,
        combine: 'or',
        period: 'rolling_12_months',
        measure: 'taxable',
      },
    ],
  },
  reports: [
    {
      id: 'us-sales-tax',
      kind: 'jurisdiction_summary',
      name: en('Sales tax by state'),
      periods: ['month', 'quarter', 'year'],
    },
    {
      id: '1099-nec',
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
  invoice: {
    numbering: {
      gapFree: false,
      perEntity: true,
      perFiscalYear: true,
      suggestedPattern: '{ENTITY}-{FY}-{seq:6}',
      creditNotes: 'own_series',
    },
    legalMentions: [
      { id: 'exempt-sale', when: { fact: 'categories', has: 'E' }, text: en('Exempt sale') },
    ],
    requiredSellerFields: ['legalName', 'address'],
    requiredBuyerFields: [
      { when: { fact: 'buyerBusiness', eq: false }, fields: ['region', 'postalCode'] },
    ],
  },
};

/** The layer `eu`. */
const EU: Json = {
  format: 1,
  id: 'eu',
  kind: 'layer',
  countries: ['AT', 'DE', 'FR', 'SE'],
  version: '2026-09-01.12',
  checkedOn: '2026-09-01',
  name: sv('European Union', 'Europeiska unionen'),
  sources: [
    { topic: 'VAT rates in the EU', source: 'European Commission, TEDB', readOn: '2026-09-01' },
  ],
  tax: {
    regime: 'eu_vat',
    foreign: [
      {
        country: 'DE',
        rateClass: 'standard',
        rates: [
          { validFrom: '2007-01-01', rate: '19' },
          { validFrom: '2020-07-01', rate: '16' },
          { validFrom: '2021-01-01', rate: '19' },
        ],
      },
      { country: 'DE', rateClass: 'reduced', rates: [{ validFrom: '2007-01-01', rate: '7' }] },
      { country: 'FR', rateClass: 'standard', rates: [{ validFrom: '2014-01-01', rate: '20' }] },
      { country: 'AT', rateClass: 'standard', rates: [{ validFrom: '1984-01-01', rate: '20' }] },
    ],
    exemptions: [
      {
        id: 'intra-eu-supply',
        exemptionCode: 'VATEX-EU-IC',
        text: en('Intra-Community supply'),
        categories: ['K'],
      },
    ],
  },
  reports: [{ id: 'ec-sales-list', kind: 'ec_sales_list', name: en('EC sales list') }],
  invoice: {
    legalMentions: [
      {
        id: 'reverse-charge',
        when: { fact: 'reasons', has: 'reverse_charge' },
        text: en('Reverse charge'),
      },
    ],
  },
};

const LAYER_CODE = (): Json => ({
  code: 'IC0',
  name: en('Intra-Community supply of goods'),
  category: 'K',
  rateClass: 'zero',
  appliesTo: 'sales',
  exemptionCode: 'VATEX-EU-IC',
  rates: [{ validFrom: '1993-01-01', rate: '0' }],
});

// ---------------------------------------------------------------------------------------------
// Building variants

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function segments(path: PathSpec): (string | number)[] {
  if (Array.isArray(path)) return path;
  const out: (string | number)[] = [];
  for (const part of path.split('.')) {
    const m = /^([^[]*)((?:\[\d+\])*)$/.exec(part);
    if (m === null) throw new Error(`bad path ${path}`);
    if (m[1]) out.push(m[1]);
    for (const index of (m[2] ?? '').matchAll(/\[(\d+)\]/g)) out.push(Number(index[1]));
  }
  return out;
}

function parentOf(doc: Container, path: PathSpec): [Container, string] {
  const parts = segments(path);
  let node: unknown = doc;
  for (const part of parts.slice(0, -1)) node = (node as Container)[String(part)];
  return [node as Container, String(parts[parts.length - 1])];
}

function read(doc: Container, path: PathSpec): unknown {
  const [parent, key] = parentOf(doc, path);
  return parent[key];
}

const set =
  (path: PathSpec, value: unknown): Op =>
  (doc) => {
    const [parent, key] = parentOf(doc, path);
    parent[key] = value;
  };

const del =
  (path: PathSpec): Op =>
  (doc) => {
    const [parent, key] = parentOf(doc, path);
    delete parent[key];
  };

const push =
  (path: PathSpec, value: unknown): Op =>
  (doc) => {
    (read(doc, path) as unknown[]).push(value);
  };

/** A copy of `base` with each change applied in order. */
function variant(base: Json, ...ops: Op[]): Container {
  const doc = clone(base) as Container;
  for (const op of ops) op(doc);
  return doc;
}

const issue = (path: string, code: PackIssueCode): PackIssue => ({ path, code });

/** A condition `levels` deep: `not` around `not` ... around a fact. */
function nested(levels: number): Json {
  let cond: Json = { fact: 'buyerEu', eq: true };
  for (let i = 1; i < levels; i++) cond = { not: cond };
  return cond;
}

const RATE0 = 'tax.codes[0].rates[0].rate';
const PATTERN = 'invoice.numbering.suggestedPattern';
const WHEN = 'invoice.legalMentions[1].when';
const BOXES = 'reports[0].boxes';

function rateCase(rate: string): ValidateCase {
  return {
    name: `rate: ${JSON.stringify(rate)}`,
    data: variant(SE, set(RATE0, rate)),
    issues: [issue(RATE0, 'rate')],
  };
}

function patternCase(name: string, pattern: string): ValidateCase {
  return {
    name: `pattern: ${name}`,
    data: variant(SE, set(PATTERN, pattern)),
    issues: [issue(PATTERN, 'pattern')],
  };
}

function whenCase(name: string, when: Json, issues: PackIssue[]): ValidateCase {
  return { name, data: variant(SE, set(WHEN, when)), issues };
}

const minimal: Json = {
  format: 1,
  id: 'no',
  kind: 'country',
  countries: ['NO'],
  version: '2026-01-01',
  checkedOn: '2026-01-01',
  name: en('Norway'),
  sources: [{ topic: 'All', source: 'Skatteetaten', readOn: '2026-01-01' }],
};

function withGetter(): Container {
  const doc = variant(SE);
  Object.defineProperty(doc, 'version', {
    enumerable: true,
    configurable: true,
    get() {
      throw new Error('a getter that throws');
    },
  });
  return doc;
}

function sparse(): unknown[] {
  const countries: unknown[] = ['SE'];
  countries.length = 2;
  return countries;
}

const sumBox = (box: string): Json => ({
  box,
  label: en(`Box ${box}`),
  sign: 'credit',
  sum: [{ role: 'sales_base' }],
});
const formulaBox = (box: string, add: string[], subtract: string[] = []): Json => ({
  box,
  label: en(`Box ${box}`),
  formula: { add, subtract },
});

// ---------------------------------------------------------------------------------------------
// The cases

export const VALIDATE_CASES: ValidateCase[] = [
  // Valid
  { name: 'valid: country pack, pack engine, eu_vat', data: variant(SE), issues: [] },
  { name: 'valid: provider pack with regions and nexus', data: variant(US), issues: [] },
  { name: 'valid: layer', data: variant(EU), issues: [] },
  {
    name: 'valid: layer with its own codes',
    data: variant(EU, set('tax.codes', [LAYER_CODE()])),
    issues: [],
  },
  {
    name: 'valid: us_sales_tax pack engine, category E without exemption code',
    data: variant(
      US,
      set('tax.engine', 'pack'),
      del('tax.provider'),
      set('tax.codes[0].rates', [{ validFrom: '2020-01-01', rate: '7.25' }]),
      set('tax.codes[1].rates', [{ validFrom: '2020-01-01', rate: '0' }]),
    ),
    issues: [],
  },
  {
    name: 'valid: us_sales_tax exemption code outside the VATEX list',
    data: variant(US, set('tax.codes[1].exemptionCode', 'CA-RESALE')),
    issues: [],
  },
  { name: 'valid: rate 100.0000', data: variant(SE, set(RATE0, '100.0000')), issues: [] },
  {
    name: 'valid: rates 12.5 and 0.5',
    data: variant(
      SE,
      set('tax.codes[1].rates[1].rate', '12.5'),
      set('tax.codes[2].rates[0].rate', '0.5'),
    ),
    issues: [],
  },
  {
    name: 'valid: zero written 0.0000 on category Z',
    data: variant(SE, set('tax.codes[3].rates[0].rate', '0.0000')),
    issues: [],
  },
  {
    name: 'valid: validFrom 2024-02-29 (leap day)',
    data: variant(SE, set('tax.codes[1].rates[1].validFrom', '2024-02-29')),
    issues: [],
  },
  {
    name: 'valid: version 2000-02-29.123',
    data: variant(SE, set('version', '2000-02-29.123')),
    issues: [],
  },
  {
    name: 'valid: pattern of 60 characters',
    data: variant(SE, set(PATTERN, `${'A'.repeat(42)}INV-{YYYY}-{seq:5}`)),
    issues: [],
  },
  {
    name: 'valid: pattern {ENTITY}/{FYY}/{seq:12}',
    data: variant(SE, set(PATTERN, '{ENTITY}/{FYY}/{seq:12}')),
    issues: [],
  },
  {
    name: 'valid: e-invoice default null',
    data: variant(SE, set('einvoice.default', null)),
    issues: [],
  },
  {
    name: 'valid: resolved country pack holding foreign rates of other states',
    data: variant(
      SE,
      set('tax.foreign', [
        { country: 'DE', rateClass: 'standard', rates: [{ validFrom: '2007-01-01', rate: '19' }] },
      ]),
    ),
    issues: [],
  },
  { name: 'valid: condition nested 10 deep', data: variant(SE, set(WHEN, nested(10))), issues: [] },
  {
    name: 'valid: language map with en-US and sv',
    data: variant(SE, set('name', { en: 'Sweden', 'en-US': 'Sweden', sv: 'Sverige' })),
    issues: [],
  },
  { name: 'valid: a pack with only the required members', data: variant(minimal), issues: [] },
  {
    name: 'valid: a chain of two formulas',
    data: variant(SE, push(BOXES, formulaBox('50', ['49'], ['05']))),
    issues: [],
  },
  {
    name: 'valid: nexus rules of different regions in any order',
    data: variant(US, set('tax.nexus[1].validFrom', '2018-01-01')),
    issues: [],
  },
  {
    name: 'valid: an empty all and a selector with empty lists',
    data: variant(SE, set(WHEN, { all: [] }), set(`${BOXES}[0].sum[0].categories`, [])),
    issues: [],
  },

  // not_plain_data
  {
    name: 'not_plain_data: a function as a rate',
    data: variant(
      SE,
      set(RATE0, () => '25'),
    ),
    issues: [issue(RATE0, 'not_plain_data')],
  },
  {
    name: 'not_plain_data: an undefined member',
    data: variant(SE, set('locale.currency', undefined)),
    issues: [issue('locale.currency', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a Date',
    data: variant(SE, set('checkedOn', new Date(0))),
    issues: [issue('checkedOn', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a Map',
    data: variant(SE, set('chart.roles', new Map())),
    issues: [issue('chart.roles', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a cycle, and nothing else is answered',
    data: variant(SE, (doc) => {
      const tax = doc.tax as Container;
      tax.self = tax;
    }),
    issues: [issue('tax.self', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: NaN as a threshold',
    data: variant(US, set('tax.nexus[0].salesThreshold', Number.NaN)),
    issues: [issue('tax.nexus[0].salesThreshold', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: Infinity as a threshold',
    data: variant(US, set('tax.nexus[0].transactionThreshold', Number.POSITIVE_INFINITY)),
    issues: [issue('tax.nexus[0].transactionThreshold', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a bigint',
    data: variant(US, set('reports[1].thresholds[0].amount', BigInt(60000))),
    issues: [issue('reports[1].thresholds[0].amount', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a symbol',
    data: variant(SE, set('name.en', Symbol('Sweden'))),
    issues: [issue('name.en', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: an object with an inherited prototype',
    data: variant(SE, set('sources[0]', Object.create({ topic: 'VAT rates' }))),
    issues: [issue('sources[0]', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a function as the whole pack',
    data: () => SE,
    issues: [issue('', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: undefined as the whole pack',
    data: undefined,
    issues: [issue('', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a sparse array',
    data: variant(SE, set('countries', sparse())),
    issues: [issue('countries[1]', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: a getter that throws',
    data: withGetter(),
    issues: [issue('version', 'not_plain_data')],
  },
  {
    name: 'not_plain_data: only these issues are answered',
    data: variant(SE, set('format', 2), set('checkedOn', undefined)),
    issues: [issue('checkedOn', 'not_plain_data')],
  },

  // format
  { name: 'format: root is an array', data: [variant(SE)], issues: [issue('', 'format')] },
  { name: 'format: root is null', data: null, issues: [issue('', 'format')] },
  { name: 'format: root is a string', data: 'se', issues: [issue('', 'format')] },
  {
    name: 'format: format is 2',
    data: variant(SE, set('format', 2)),
    issues: [issue('format', 'format')],
  },
  {
    name: 'format: a required member is missing',
    data: variant(SE, del('checkedOn')),
    issues: [issue('checkedOn', 'format')],
  },
  {
    name: 'format: an unknown member',
    data: variant(SE, set('notes', 'x')),
    issues: [issue('notes', 'format')],
  },
  {
    name: 'format: an unknown member in a tax code',
    data: variant(SE, set('tax.codes[0].vatRate', '25')),
    issues: [issue('tax.codes[0].vatRate', 'format')],
  },
  {
    name: 'format: an empty codes list',
    data: variant(EU, set('tax.codes', [])),
    issues: [issue('tax.codes', 'format')],
  },
  {
    name: 'format: an empty sources list',
    data: variant(SE, set('sources', [])),
    issues: [issue('sources', 'format')],
  },
  {
    name: 'format: an empty countries list',
    data: variant(SE, set('countries', [])),
    issues: [issue('countries', 'format')],
  },
  {
    name: 'format: an empty boxes list',
    data: variant(SE, set(BOXES, [])),
    issues: [issue(BOXES, 'format')],
  },
  {
    name: 'format: an empty sum list',
    data: variant(SE, set(`${BOXES}[0].sum`, [])),
    issues: [issue(`${BOXES}[0].sum`, 'format')],
  },
  {
    name: 'format: empty periods and thresholds',
    data: variant(US, set('reports[0].periods', []), set('reports[1].thresholds', [])),
    issues: [issue('reports[0].periods', 'format'), issue('reports[1].thresholds', 'format')],
  },
  {
    name: 'format: appliesTo outside its list',
    data: variant(SE, set('tax.codes[2].appliesTo', 'everything')),
    issues: [issue('tax.codes[2].appliesTo', 'format')],
  },
  {
    name: 'format: a member of the wrong JSON type is not walked further',
    data: variant(SE, set('tax.codes[0].rates', 'twenty-five')),
    issues: [issue('tax.codes[0].rates', 'format')],
  },
  {
    name: 'format: a rate as a number',
    data: variant(SE, set(RATE0, 25)),
    issues: [issue(RATE0, 'format')],
  },
  {
    name: 'format: a language map without en',
    data: variant(SE, set('name', { sv: 'Sverige' })),
    issues: [issue('name', 'format')],
  },
  {
    name: 'format: a language map with an empty text',
    data: variant(SE, set('name', { en: '' })),
    issues: [issue('name', 'format')],
  },
  {
    name: 'format: a language map key of the wrong shape',
    data: variant(SE, set('name', { en: 'Sweden', EN: 'Sweden' })),
    issues: [issue('name', 'format')],
  },
  {
    name: 'format: locale language of the wrong shape',
    data: variant(SE, set('locale.language', 'Swedish')),
    issues: [issue('locale.language', 'format')],
  },
  {
    name: 'format: provider missing on a provider engine',
    data: variant(US, del('tax.provider')),
    issues: [issue('tax.provider', 'format')],
  },
  {
    name: 'format: provider present on a pack engine',
    data: variant(SE, set('tax.provider', 'stripe_tax')),
    issues: [issue('tax.provider', 'format')],
  },
  {
    name: 'format: version 2026-1-01',
    data: variant(SE, set('version', '2026-1-01')),
    issues: [issue('version', 'format')],
  },
  {
    name: 'format: version with four suffix digits',
    data: variant(SE, set('version', '2026-01-01.1000')),
    issues: [issue('version', 'format')],
  },
  {
    name: 'format: a layer holding locale',
    data: variant(EU, set('locale', clone((SE as Container).locale as Json))),
    issues: [issue('locale', 'format')],
  },
  {
    name: 'format: a layer holding chart, fiscalYear and exports',
    data: variant(
      EU,
      set('chart', clone((SE as Container).chart as Json)),
      set('fiscalYear', { defaultStartMonth: 1, allowedStartMonths: [1] }),
      set('exports', ['sie4']),
    ),
    issues: [issue('chart', 'format'), issue('fiscalYear', 'format'), issue('exports', 'format')],
  },
  {
    name: 'format: a layer tax section beyond LayerTaxSection',
    data: variant(EU, set('tax.engine', 'pack'), set('tax.defaults', { sales: 'IC0' })),
    issues: [issue('tax.engine', 'format'), issue('tax.defaults', 'format')],
  },
  {
    name: 'format: a layer invoice section beyond legalMentions',
    data: variant(EU, set('invoice.requiredSellerFields', ['vatNumber'])),
    issues: [issue('invoice.requiredSellerFields', 'format')],
  },
  {
    name: 'format: a layer without foreign',
    data: variant(EU, del('tax.foreign')),
    issues: [issue('tax.foreign', 'format')],
  },
  {
    name: 'format: a layer with an empty foreign',
    data: variant(EU, set('tax.foreign', [])),
    issues: [issue('tax.foreign', 'format')],
  },
  {
    name: 'format: a formula with no box named',
    data: variant(SE, set(`${BOXES}[5].formula`, { add: [], subtract: [] })),
    issues: [issue(`${BOXES}[5].formula`, 'format')],
  },
  {
    name: 'format: a condition nested 11 deep',
    data: variant(SE, set(WHEN, nested(11))),
    issues: [issue(`${WHEN}${'.not'.repeat(10)}`, 'format')],
  },
  {
    name: 'format: a condition that is a string',
    data: variant(SE, set(WHEN, 'sellerFTax')),
    issues: [issue(WHEN, 'format')],
  },
  {
    name: 'format: a negative nexus threshold',
    data: variant(US, set('tax.nexus[0].salesThreshold', -1)),
    issues: [issue('tax.nexus[0].salesThreshold', 'format')],
  },
  {
    name: 'format: a threshold beyond a safe integer',
    data: variant(US, set('tax.nexus[1].transactionThreshold', 2 ** 53)),
    issues: [issue('tax.nexus[1].transactionThreshold', 'format')],
  },
  {
    name: 'format: a fractional 1099 amount',
    data: variant(US, set('reports[1].thresholds[0].amount', 600.5)),
    issues: [issue('reports[1].thresholds[0].amount', 'format')],
  },
  {
    name: 'format: a source url that is not https',
    data: variant(SE, set('sources[0].url', 'http://www.skatteverket.se/')),
    issues: [issue('sources[0].url', 'format')],
  },
  {
    name: 'format: dateFormat and weekStart outside their lists',
    data: variant(SE, set('locale.dateFormat', 'D/M/YYYY'), set('locale.weekStart', 2)),
    issues: [issue('locale.dateFormat', 'format'), issue('locale.weekStart', 'format')],
  },
  {
    name: 'format: report period, excludeMethods and form outside their lists',
    data: variant(
      US,
      set('reports[0].periods[1]', 'week'),
      set('reports[1].excludeMethods', ['crypto']),
      set('reports[1].form', 'misc'),
    ),
    issues: [
      issue('reports[0].periods[1]', 'format'),
      issue('reports[1].excludeMethods[0]', 'format'),
      issue('reports[1].form', 'format'),
    ],
  },
  {
    name: 'format: scheme, seller field and buyer field outside their lists',
    data: variant(
      SE,
      set('tax.registrationSchemes', ['vat', 'gst']),
      push('invoice.requiredSellerFields', 'phone'),
      push('invoice.requiredBuyerFields[0].fields', 'email'),
    ),
    issues: [
      issue('tax.registrationSchemes[1]', 'format'),
      issue('invoice.requiredSellerFields[3]', 'format'),
      issue('invoice.requiredBuyerFields[0].fields[2]', 'format'),
    ],
  },
  {
    name: 'format: supply outside its list, the default naming the class answers nothing more',
    data: variant(SE, set('tax.taxClasses[1].supply', 'digital')),
    issues: [issue('tax.taxClasses[1].supply', 'format')],
  },
  {
    name: 'format: sign, rounding, statementLayout and creditNotes outside their lists',
    data: variant(
      SE,
      set(`${BOXES}[0].sign`, 'plus'),
      set('reports[0].rounding', 'up'),
      set('chart.statementLayout', 'by_size'),
      set('invoice.numbering.creditNotes', 'mixed'),
    ),
    issues: [
      issue(`${BOXES}[0].sign`, 'format'),
      issue('reports[0].rounding', 'format'),
      issue('chart.statementLayout', 'format'),
      issue('invoice.numbering.creditNotes', 'format'),
    ],
  },
  {
    name: 'format: combine, period and measure outside their lists',
    data: variant(
      US,
      set('tax.nexus[0].combine', 'xor'),
      set('tax.nexus[0].period', 'forever'),
      set('tax.nexus[0].measure', 'net'),
    ),
    issues: [
      issue('tax.nexus[0].combine', 'format'),
      issue('tax.nexus[0].period', 'format'),
      issue('tax.nexus[0].measure', 'format'),
    ],
  },
  {
    name: 'format: regime and engine outside their lists',
    data: variant(SE, set('tax.regime', 'gst'), set('tax.engine', 'manual')),
    issues: [issue('tax.regime', 'format'), issue('tax.engine', 'format')],
  },
  {
    name: 'format: chart of the wrong JSON type',
    data: variant(SE, set('chart', 'BAS')),
    issues: [issue('chart', 'format')],
  },
  {
    name: 'format: an unknown member of a tax account entry',
    data: variant(SE, set('chart.taxAccounts.S25.vat', '2611')),
    issues: [issue('chart.taxAccounts.S25.vat', 'format')],
  },

  // id_shape
  {
    name: 'id_shape: an upper-case pack id',
    data: variant(SE, set('id', 'SE')),
    issues: [issue('id', 'id_shape')],
  },
  {
    name: 'id_shape: a country pack id that is not its country',
    data: variant(SE, set('id', 'dk')),
    issues: [issue('id', 'id_shape')],
  },
  {
    name: 'id_shape: an extends entry',
    data: variant(SE, set('extends', ['EU'])),
    issues: [issue('extends[0]', 'id_shape')],
  },
  {
    name: 'id_shape: a tax code in lower case',
    data: variant(SE, set('tax.codes[2].code', 's6')),
    issues: [issue('tax.codes[2].code', 'id_shape')],
  },
  {
    name: 'id_shape: a tax code of 13 characters',
    data: variant(SE, set('tax.codes[2].code', 'ABCDEFGHIJKLM')),
    issues: [issue('tax.codes[2].code', 'id_shape')],
  },
  {
    name: 'id_shape: an account number',
    data: variant(SE, set('chart.accounts[31].number', '#8999')),
    issues: [issue('chart.accounts[31].number', 'id_shape')],
  },
  {
    name: 'id_shape: chart, report, mention, exemption and box ids',
    data: variant(
      SE,
      set('chart.id', 'BAS 2025'),
      set('reports[0].id', 'SE moms'),
      set('invoice.legalMentions[1].id', 'F_SKATT'),
      set('tax.exemptions[0].id', 'Health'),
      set(`${BOXES}[0].box`, 'B-05'),
    ),
    issues: [
      issue('chart.id', 'id_shape'),
      issue('reports[0].id', 'id_shape'),
      issue('invoice.legalMentions[1].id', 'id_shape'),
      issue('tax.exemptions[0].id', 'id_shape'),
      issue(`${BOXES}[0].box`, 'id_shape'),
    ],
  },
  {
    name: 'id_shape: a tax class id of 41 characters',
    data: variant(
      SE,
      push('tax.taxClasses', { id: `a${'b'.repeat(40)}`, label: en('Long'), supply: 'goods' }),
    ),
    issues: [issue('tax.taxClasses[2].id', 'id_shape')],
  },

  // country
  {
    name: 'country: a lower-case country',
    data: variant(SE, set('countries', ['se'])),
    issues: [issue('countries[0]', 'country')],
  },
  {
    name: 'country: a country pack with two countries',
    data: variant(SE, set('countries', ['SE', 'NO'])),
    issues: [issue('countries', 'country')],
  },
  {
    name: 'country: a layer foreign country not among its countries',
    data: variant(
      EU,
      push('tax.foreign', {
        country: 'NO',
        rateClass: 'standard',
        rates: [{ validFrom: '2005-01-01', rate: '25' }],
      }),
    ),
    issues: [issue('tax.foreign[4].country', 'country')],
  },
  {
    name: 'country: a country pack foreign equal to its own country',
    data: variant(
      SE,
      set('tax.foreign', [
        { country: 'SE', rateClass: 'standard', rates: [{ validFrom: '1990-07-01', rate: '25' }] },
      ]),
    ),
    issues: [issue('tax.foreign[0].country', 'country')],
  },
  {
    name: 'country: a foreign country in lower case',
    data: variant(EU, set('tax.foreign[0].country', 'de')),
    issues: [issue('tax.foreign[0].country', 'country')],
  },
  {
    name: 'country: sellerCountry in a condition',
    data: variant(SE, set('invoice.legalMentions[2].when.all[2].eq', 'Sweden')),
    issues: [issue('invoice.legalMentions[2].when.all[2].eq', 'country')],
  },

  // currency, time_zone
  {
    name: 'currency: SEKK',
    data: variant(SE, set('locale.currency', 'SEKK')),
    issues: [issue('locale.currency', 'currency')],
  },
  {
    name: 'currency: lower case',
    data: variant(SE, set('locale.currency', 'sek')),
    issues: [issue('locale.currency', 'currency')],
  },
  {
    name: 'time_zone: not a zone',
    data: variant(SE, set('locale.timeZone', 'Europe/Stockholmm')),
    issues: [issue('locale.timeZone', 'time_zone')],
  },

  // day
  {
    name: 'day: checkedOn 2025-02-29',
    data: variant(SE, set('checkedOn', '2025-02-29')),
    issues: [issue('checkedOn', 'day')],
  },
  {
    name: 'day: 1900-02-29 is not a leap day',
    data: variant(SE, set('checkedOn', '1900-02-29')),
    issues: [issue('checkedOn', 'day')],
  },
  {
    name: 'day: another notation',
    data: variant(SE, set('checkedOn', '2025/01/01')),
    issues: [issue('checkedOn', 'day')],
  },
  {
    name: 'day: the date part of version',
    data: variant(SE, set('version', '2026-02-30.1')),
    issues: [issue('version', 'day')],
  },
  {
    name: 'day: readOn in month 13',
    data: variant(SE, set('sources[1].readOn', '2025-13-01')),
    issues: [issue('sources[1].readOn', 'day')],
  },
  {
    name: 'day: validFrom 2025-02-29',
    data: variant(SE, set('tax.codes[1].rates[1].validFrom', '2025-02-29')),
    issues: [issue('tax.codes[1].rates[1].validFrom', 'day')],
  },

  // month
  {
    name: 'month: default 13',
    data: variant(SE, set('fiscalYear.defaultStartMonth', 13)),
    issues: [issue('fiscalYear.defaultStartMonth', 'month')],
  },
  {
    name: 'month: an allowed month 0',
    data: variant(SE, set('fiscalYear.allowedStartMonths', [1, 0, 7])),
    issues: [issue('fiscalYear.allowedStartMonths[1]', 'month')],
  },
  {
    name: 'month: a fractional allowed month',
    data: variant(SE, set('fiscalYear.allowedStartMonths', [1, 5.5])),
    issues: [issue('fiscalYear.allowedStartMonths[1]', 'month')],
  },
  {
    name: 'month: the default not among the allowed months',
    data: variant(SE, set('fiscalYear.defaultStartMonth', 2)),
    issues: [issue('fiscalYear.defaultStartMonth', 'month')],
  },

  // rate
  rateCase('-0'),
  rateCase('05'),
  rateCase('25.'),
  rateCase('.5'),
  rateCase('1e2'),
  rateCase('100.0001'),
  rateCase('100.00001'),
  rateCase('12.34567'),
  rateCase('+25'),
  rateCase('25,5'),
  rateCase(''),
  rateCase('101'),

  // rate_order
  {
    name: 'rate_order: validFrom decreasing',
    data: variant(SE, set('tax.codes[1].rates[1].validFrom', '1995-12-31')),
    issues: [issue('tax.codes[1].rates[1].validFrom', 'rate_order')],
  },
  {
    name: 'rate_order: validFrom repeated',
    data: variant(SE, set('tax.codes[1].rates[1].validFrom', '1996-01-01')),
    issues: [issue('tax.codes[1].rates[1].validFrom', 'rate_order')],
  },
  {
    name: 'rate_order: foreign rates of a layer',
    data: variant(EU, set('tax.foreign[0].rates[2].validFrom', '2020-06-30')),
    issues: [issue('tax.foreign[0].rates[2].validFrom', 'rate_order')],
  },
  {
    name: 'rate_order: 1099 thresholds',
    data: variant(US, set('reports[1].thresholds[1].validFrom', '2019-01-01')),
    issues: [issue('reports[1].thresholds[1].validFrom', 'rate_order')],
  },
  {
    name: 'rate_order: nexus rules of one region',
    data: variant(US, set('tax.nexus[3].validFrom', '2019-04-01')),
    issues: [issue('tax.nexus[3].validFrom', 'rate_order')],
  },

  // rate_category
  {
    name: 'rate_category: a non-zero rate on category Z',
    data: variant(SE, set('tax.codes[3].rates[0].rate', '5')),
    issues: [issue('tax.codes[3].rates[0].rate', 'rate_category')],
  },
  {
    name: 'rate_category: 0.0001 on category E',
    data: variant(SE, set('tax.codes[4].rates[0].rate', '0.0001')),
    issues: [issue('tax.codes[4].rates[0].rate', 'rate_category')],
  },

  // missing_rates, provider_rates
  {
    name: 'missing_rates: a pack-engine code without rates',
    data: variant(SE, del('tax.codes[2].rates')),
    issues: [issue('tax.codes[2].rates', 'missing_rates')],
  },
  {
    name: 'missing_rates: an empty rates list',
    data: variant(SE, set('tax.codes[2].rates', [])),
    issues: [issue('tax.codes[2].rates', 'missing_rates')],
  },
  {
    name: 'missing_rates: a layer code without rates',
    data: variant(EU, set('tax.codes', [LAYER_CODE()]), del('tax.codes[0].rates')),
    issues: [issue('tax.codes[0].rates', 'missing_rates')],
  },
  {
    name: 'missing_rates: a foreign entry without rates',
    data: variant(EU, set('tax.foreign[1].rates', [])),
    issues: [issue('tax.foreign[1].rates', 'missing_rates')],
  },
  {
    name: 'provider_rates: a provider-engine code with rates',
    data: variant(US, set('tax.codes[0].rates', [{ validFrom: '2020-01-01', rate: '7.25' }])),
    issues: [issue('tax.codes[0].rates', 'provider_rates')],
  },
  {
    name: 'provider_rates: an empty rates list on a provider engine',
    data: variant(US, set('tax.codes[1].rates', [])),
    issues: [issue('tax.codes[1].rates', 'provider_rates')],
  },

  // duplicate
  {
    name: 'duplicate: a tax code',
    data: variant(SE, (doc) => push('tax.codes', clone(read(doc, 'tax.codes[2]') as Json))(doc)),
    issues: [issue('tax.codes[7].code', 'duplicate')],
  },
  {
    name: 'duplicate: an account number',
    data: variant(
      SE,
      push('chart.accounts', {
        number: '8999',
        name: en('Tax'),
        kind: 'expense',
        reportLine: 'pl.tax',
      }),
    ),
    issues: [issue('chart.accounts[32].number', 'duplicate')],
  },
  {
    name: 'duplicate: a report id',
    data: variant(
      SE,
      push('reports', { id: 'se-vat-return', kind: 'ec_sales_list', name: en('EC sales list') }),
    ),
    issues: [issue('reports[1].id', 'duplicate')],
  },
  {
    name: 'duplicate: a box',
    data: variant(SE, push(BOXES, sumBox('05'))),
    issues: [issue(`${BOXES}[6].box`, 'duplicate')],
  },
  {
    name: 'duplicate: a mention id',
    data: variant(
      SE,
      push('invoice.legalMentions', {
        id: 'f-skatt',
        when: { fact: 'sellerFTax', eq: false },
        text: en('x'),
      }),
    ),
    issues: [issue('invoice.legalMentions[3].id', 'duplicate')],
  },
  {
    name: 'duplicate: an exemption id',
    data: variant(SE, (doc) =>
      push('tax.exemptions', clone(read(doc, 'tax.exemptions[0]') as Json))(doc),
    ),
    issues: [issue('tax.exemptions[1].id', 'duplicate')],
  },
  {
    name: 'duplicate: a tax class id',
    data: variant(
      SE,
      push('tax.taxClasses', { id: 'goods-standard', label: en('Goods'), supply: 'goods' }),
    ),
    issues: [issue('tax.taxClasses[2].id', 'duplicate')],
  },
  {
    name: 'duplicate: a region code',
    data: variant(US, push('tax.regions', { code: 'CA', name: 'California', salesTax: true })),
    issues: [issue('tax.regions[4].code', 'duplicate')],
  },
  {
    name: 'duplicate: a country',
    data: variant(EU, push('countries', 'DE')),
    issues: [issue('countries[4]', 'duplicate')],
  },
  {
    name: 'duplicate: a foreign country and rate class',
    data: variant(
      EU,
      push('tax.foreign', {
        country: 'DE',
        rateClass: 'standard',
        rates: [{ validFrom: '2007-01-01', rate: '19' }],
      }),
    ),
    issues: [issue('tax.foreign[4].country', 'duplicate')],
  },
  {
    name: 'duplicate: a scheme',
    data: variant(SE, push('tax.registrationSchemes', 'vat')),
    issues: [issue('tax.registrationSchemes[2]', 'duplicate')],
  },
  {
    name: 'duplicate: a month',
    data: variant(SE, push('fiscalYear.allowedStartMonths', 5)),
    issues: [issue('fiscalYear.allowedStartMonths[4]', 'duplicate')],
  },
  {
    name: 'duplicate: an e-invoice format',
    data: variant(SE, push('einvoice.formats', 'peppol-bis-billing-3')),
    issues: [issue('einvoice.formats[1]', 'duplicate')],
  },
  {
    name: 'duplicate: an export',
    data: variant(SE, push('exports', 'sie4')),
    issues: [issue('exports[1]', 'duplicate')],
  },
  {
    name: 'duplicate: a report period',
    data: variant(SE, push('reports[0].periods', 'month')),
    issues: [issue('reports[0].periods[3]', 'duplicate')],
  },
  {
    name: 'duplicate: a seller field',
    data: variant(SE, push('invoice.requiredSellerFields', 'legalName')),
    issues: [issue('invoice.requiredSellerFields[3]', 'duplicate')],
  },

  // unknown_category, unknown_rate_class
  {
    name: 'unknown_category: a code category',
    data: variant(SE, set('tax.codes[2].category', 'X')),
    issues: [issue('tax.codes[2].category', 'unknown_category')],
  },
  {
    name: 'unknown_category: a selector category',
    data: variant(SE, set(`${BOXES}[0].sum[0].categories`, ['Q'])),
    issues: [issue(`${BOXES}[0].sum[0].categories[0]`, 'unknown_category')],
  },
  {
    name: 'unknown_category: an exemption category',
    data: variant(SE, set('tax.exemptions[0].categories', ['E', 'EX'])),
    issues: [issue('tax.exemptions[0].categories[1]', 'unknown_category')],
  },
  {
    name: 'unknown_category: a categories condition',
    data: variant(SE, set('invoice.legalMentions[2].when.all[0].has', 'EX')),
    issues: [issue('invoice.legalMentions[2].when.all[0].has', 'unknown_category')],
  },
  {
    name: 'unknown_rate_class: a code rate class',
    data: variant(SE, set('tax.codes[2].rateClass', 'luxury')),
    issues: [issue('tax.codes[2].rateClass', 'unknown_rate_class')],
  },
  {
    name: 'unknown_rate_class: a foreign rate class',
    data: variant(EU, set('tax.foreign[1].rateClass', 'higher')),
    issues: [issue('tax.foreign[1].rateClass', 'unknown_rate_class')],
  },
  {
    name: 'unknown_rate_class: a selector rate class',
    data: variant(SE, set(`${BOXES}[1].sum[0].rateClasses`, ['standard', 'high'])),
    issues: [issue(`${BOXES}[1].sum[0].rateClasses[1]`, 'unknown_rate_class')],
  },

  // exemption_required, unknown_exemption
  {
    name: 'exemption_required: category E without exemption code under eu_vat',
    data: variant(SE, del('tax.codes[4].exemptionCode')),
    issues: [issue('tax.codes[4].exemptionCode', 'exemption_required')],
  },
  {
    name: 'exemption_required: category AE without exemption code',
    data: variant(SE, del('tax.codes[5].exemptionCode')),
    issues: [issue('tax.codes[5].exemptionCode', 'exemption_required')],
  },
  {
    name: 'exemption_required: a layer code of category K',
    data: variant(EU, set('tax.codes', [LAYER_CODE()]), del('tax.codes[0].exemptionCode')),
    issues: [issue('tax.codes[0].exemptionCode', 'exemption_required')],
  },
  {
    name: 'unknown_exemption: a code exemption code',
    data: variant(SE, set('tax.codes[4].exemptionCode', 'VATEX-EU-999')),
    issues: [issue('tax.codes[4].exemptionCode', 'unknown_exemption')],
  },
  {
    name: 'unknown_exemption: an exemption of tax.exemptions',
    data: variant(SE, set('tax.exemptions[0].exemptionCode', 'VATEX-XX')),
    issues: [issue('tax.exemptions[0].exemptionCode', 'unknown_exemption')],
  },
  {
    name: 'unknown_exemption: an exemption of a layer',
    data: variant(EU, set('tax.exemptions[0].exemptionCode', 'vatex-eu-ic')),
    issues: [issue('tax.exemptions[0].exemptionCode', 'unknown_exemption')],
  },

  // unknown_kind
  {
    name: 'unknown_kind: the pack kind',
    data: variant(SE, set('kind', 'region')),
    issues: [issue('kind', 'unknown_kind')],
  },
  {
    name: 'unknown_kind: an account kind',
    data: variant(SE, set('chart.accounts[17].kind', 'revenue')),
    issues: [issue('chart.accounts[17].kind', 'unknown_kind')],
  },
  {
    name: 'unknown_kind: a classReportLines kind',
    data: variant(SE, set('chart.classReportLines[0].kind', 'assets')),
    issues: [issue('chart.classReportLines[0].kind', 'unknown_kind')],
  },
  {
    name: 'unknown_kind: a report kind (the rest of the report is not walked)',
    data: variant(SE, set('reports[0].kind', 'vat_return')),
    issues: [issue('reports[0].kind', 'unknown_kind')],
  },
  {
    name: 'unknown_kind: a purchaseKind',
    data: variant(SE, set('tax.codes[5].purchaseKind', 'eu_stuff')),
    issues: [issue('tax.codes[5].purchaseKind', 'unknown_kind')],
  },
  {
    name: 'unknown_kind: a selector purchase kind',
    data: variant(SE, set(`${BOXES}[4].sum[0].purchaseKinds`, ['none', 'nothing'])),
    issues: [issue(`${BOXES}[4].sum[0].purchaseKinds[1]`, 'unknown_kind')],
  },

  // unknown_report_line, kind_report_line
  {
    name: 'unknown_report_line: an account report line',
    data: variant(SE, set('chart.accounts[19].reportLine', 'pl.sales')),
    issues: [issue('chart.accounts[19].reportLine', 'unknown_report_line')],
  },
  {
    name: 'unknown_report_line: a classReportLines line',
    data: variant(SE, set('chart.classReportLines[0].reportLine', 'bs.assets')),
    issues: [issue('chart.classReportLines[0].reportLine', 'unknown_report_line')],
  },
  {
    name: 'unknown_report_line: a reportLabels key',
    data: variant(SE, set(['chart', 'reportLabels', 'pl.sales'], en('Sales'))),
    issues: [issue('chart.reportLabels.pl.sales', 'unknown_report_line')],
  },
  {
    name: 'kind_report_line: an expense account on pl.revenue',
    data: variant(SE, set('chart.accounts[17].kind', 'expense')),
    issues: [issue('chart.accounts[17].kind', 'kind_report_line')],
  },
  {
    name: 'kind_report_line: a liability account on bs.equity.retained',
    data: variant(SE, set('chart.accounts[6].kind', 'liability')),
    issues: [issue('chart.accounts[6].kind', 'kind_report_line')],
  },
  {
    name: 'kind_report_line: a classReportLines kind',
    data: variant(SE, set('chart.classReportLines[0].kind', 'liability')),
    issues: [issue('chart.classReportLines[0].kind', 'kind_report_line')],
  },

  // unknown_role, role_unmapped
  {
    name: 'unknown_role: a roles key',
    data: variant(SE, set('chart.roles.petty_cash', '1910')),
    issues: [issue('chart.roles.petty_cash', 'unknown_role')],
  },
  {
    name: 'unknown_role: a selector role',
    data: variant(SE, set(`${BOXES}[0].sum[0].role`, 'vat_base')),
    issues: [issue(`${BOXES}[0].sum[0].role`, 'unknown_role')],
  },
  {
    name: 'role_unmapped: grni',
    data: variant(SE, del('chart.roles.grni')),
    issues: [issue('chart.roles.grni', 'role_unmapped')],
  },
  {
    name: 'role_unmapped: every role of an empty roles record',
    data: variant(SE, set('chart.roles', {})),
    issues: ACCOUNT_ROLE_KEYS.map((key) => issue(`chart.roles.${key}`, 'role_unmapped')),
  },

  // unknown_account
  {
    name: 'unknown_account: a role',
    data: variant(SE, set('chart.roles.bank', '1999')),
    issues: [issue('chart.roles.bank', 'unknown_account')],
  },
  {
    name: 'unknown_account: a tax account',
    data: variant(SE, set('chart.taxAccounts.S25.output', '2612')),
    issues: [issue('chart.taxAccounts.S25.output', 'unknown_account')],
  },

  // unknown_tax_code
  {
    name: 'unknown_tax_code: an account taxCode',
    data: variant(SE, set('chart.accounts[17].taxCode', 'S99')),
    issues: [issue('chart.accounts[17].taxCode', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: a taxAccounts key',
    data: variant(SE, set('chart.taxAccounts.S99', { output: '2611' })),
    issues: [issue('chart.taxAccounts.S99', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: defaults.sales',
    data: variant(SE, set('tax.defaults.sales', 'S99')),
    issues: [issue('tax.defaults.sales', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: defaults.sales naming a purchases-only code',
    data: variant(SE, set('tax.defaults.sales', 'AE')),
    issues: [issue('tax.defaults.sales', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: defaults.purchases naming a sales-only code',
    data: variant(SE, set('tax.defaults.purchases', 'Z0')),
    issues: [issue('tax.defaults.purchases', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: taxClassGoods naming a services class',
    data: variant(SE, set('tax.defaults.taxClassGoods', 'services-standard')),
    issues: [issue('tax.defaults.taxClassGoods', 'unknown_tax_code')],
  },
  {
    name: 'unknown_tax_code: taxClassServices naming no class',
    data: variant(US, set('tax.defaults.taxClassServices', 'consulting')),
    issues: [issue('tax.defaults.taxClassServices', 'unknown_tax_code')],
  },

  // unknown_box, box_cycle
  {
    name: 'unknown_box: a formula adding a box not in its report',
    data: variant(SE, set(`${BOXES}[5].formula.add`, ['10', '99'])),
    issues: [issue(`${BOXES}[5].formula.add[1]`, 'unknown_box')],
  },
  {
    name: 'unknown_box: a formula subtracting a box not in its report',
    data: variant(SE, set(`${BOXES}[5].formula.subtract`, ['48a'])),
    issues: [issue(`${BOXES}[5].formula.subtract[0]`, 'unknown_box')],
  },
  {
    name: 'box_cycle: a formula naming its own box',
    data: variant(SE, set(`${BOXES}[5].formula.add`, ['10', '11', '49'])),
    issues: [issue(`${BOXES}[5].formula`, 'box_cycle')],
  },
  {
    name: 'box_cycle: two boxes',
    data: variant(
      SE,
      set(`${BOXES}[5].formula.add`, ['10', '50']),
      push(BOXES, formulaBox('50', ['49'])),
    ),
    issues: [issue(`${BOXES}[5].formula`, 'box_cycle'), issue(`${BOXES}[6].formula`, 'box_cycle')],
  },
  {
    name: 'box_cycle: three boxes',
    data: variant(
      SE,
      push(BOXES, formulaBox('50', ['51'])),
      push(BOXES, formulaBox('51', [], ['52'])),
      push(BOXES, formulaBox('52', ['50', '49'])),
    ),
    issues: [
      issue(`${BOXES}[6].formula`, 'box_cycle'),
      issue(`${BOXES}[7].formula`, 'box_cycle'),
      issue(`${BOXES}[8].formula`, 'box_cycle'),
    ],
  },

  // unknown_fact
  whenCase('unknown_fact: a fact outside FACT_KEYS', { fact: 'buyerCountry', eq: 'SE' }, [
    issue(`${WHEN}.fact`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: has on a fact that is not a list', { fact: 'kind', has: 'invoice' }, [
    issue(`${WHEN}.has`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: eq on a list fact', { fact: 'categories', eq: 'E' }, [
    issue(`${WHEN}.eq`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: eq of the wrong type', { fact: 'buyerBusiness', eq: 'yes' }, [
    issue(`${WHEN}.eq`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: sellerCountry eq a number', { fact: 'sellerCountry', eq: 46 }, [
    issue(`${WHEN}.eq`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: kind quote', { fact: 'kind', eq: 'quote' }, [
    issue(`${WHEN}.eq`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: a reason outside TAX_REASONS', { fact: 'reasons', has: 'charity' }, [
    issue(`${WHEN}.has`, 'unknown_fact'),
  ]),
  whenCase('unknown_fact: an empty object', {}, [issue(WHEN, 'unknown_fact')]),
  whenCase('unknown_fact: two combinators in one object', { all: [], any: [] }, [
    issue(WHEN, 'unknown_fact'),
  ]),
  whenCase(
    'unknown_fact: a fact with an extra member',
    { fact: 'kind', eq: 'invoice', note: 'x' },
    [issue(WHEN, 'unknown_fact')],
  ),
  {
    name: 'unknown_fact: inside a buyer-fields rule',
    data: variant(
      SE,
      set('invoice.requiredBuyerFields[0].when.any[1]', { fact: 'currency', eq: 'EUR' }),
    ),
    issues: [issue('invoice.requiredBuyerFields[0].when.any[1].fact', 'unknown_fact')],
  },

  // unknown_format, unknown_export
  {
    name: 'unknown_format: a format outside EINVOICE_FORMATS',
    data: variant(SE, set('einvoice', { formats: ['xrechnung'], default: null })),
    issues: [issue('einvoice.formats[0]', 'unknown_format')],
  },
  {
    name: 'unknown_format: a default not in formats',
    data: variant(SE, set('einvoice.formats', [])),
    issues: [issue('einvoice.default', 'unknown_format')],
  },
  {
    name: 'unknown_format: a default outside EINVOICE_FORMATS',
    data: variant(SE, set('einvoice.default', 'ubl')),
    issues: [issue('einvoice.default', 'unknown_format')],
  },
  {
    name: 'unknown_export: datev',
    data: variant(SE, set('exports', ['datev'])),
    issues: [issue('exports[0]', 'unknown_export')],
  },

  // pattern
  patternCase('61 characters', `${'A'.repeat(43)}INV-{YYYY}-{seq:5}`),
  patternCase('no seq', 'INV-{YYYY}'),
  patternCase('two seq', '{seq}-{seq:3}'),
  patternCase('{FY} with {YYYY}', '{FY}-{YYYY}-{seq}'),
  patternCase('{FYY} with {MM}', '{FYY}{MM}{seq}'),
  patternCase('{seq:13}', 'INV-{seq:13}'),
  patternCase('{seq:0}', 'INV-{seq:0}'),
  patternCase('{seq:05}', 'INV-{seq:05}'),
  patternCase('a token outside NUMBER_TOKENS', '{DD}-{seq}'),
  patternCase('a literal #', 'INV#{seq}'),
  patternCase('an unclosed brace', 'INV-{seq'),
  patternCase('empty', ''),

  // unknown_region
  {
    name: 'unknown_region: a region outside US_REGIONS under us_sales_tax',
    data: variant(US, push('tax.regions', { code: 'ZZ', name: 'Nowhere', salesTax: false })),
    issues: [issue('tax.regions[4].code', 'unknown_region')],
  },
  {
    name: 'unknown_region: a nexus region not in tax.regions',
    data: variant(US, set('tax.nexus[2].region', 'WA')),
    issues: [issue('tax.nexus[2].region', 'unknown_region')],
  },
];
