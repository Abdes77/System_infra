// The fixtures of the agreement between `schema/country-pack.schema.json` and `validatePack`
// (design part 14, P3): `agreementCases()` lists every case on which both must say "valid" or both
// "invalid". `validatePack` stays the authority: a schema cannot say real calendar days, the order
// of rates, rate versus category, cross references, cycles, time zones or what depends on the
// engine, so a case whose verdict rests on such a rule is not an agreement fixture (the exclusions
// below, each with its reason). Plain `node` loads this file by type stripping: erasable
// TypeScript, `.ts` extensions, no value import from `vitest`.
import { VALIDATE_CASES } from './validate-cases.ts';

export interface SchemaCase {
  name: string;
  data: unknown;
}

type Doc = Record<string, unknown>;

/** The base packs of T14CS03: the `pack`-engine country pack, the provider pack, the layer. */
const SE = VALIDATE_CASES[0]?.data as Doc;
const US = VALIDATE_CASES[1]?.data as Doc;
const EU = VALIDATE_CASES[2]?.data as Doc;

/** `tax.codes[0].rates` -> ['tax', 'codes', 0, 'rates'] */
function segments(path: string): (string | number)[] {
  return path
    .split(/[.[\]]/)
    .filter((s) => s !== '')
    .map((s) => (/^[0-9]+$/.test(s) ? Number(s) : s));
}

/**
 * A copy of `base` with each path set to its value; a value `undefined` removes the member (the
 * last segment of the path names a member of an object).
 */
function variant(base: Doc, changes: Record<string, unknown>): Doc {
  const copy = structuredClone(base);
  for (const [path, value] of Object.entries(changes)) {
    const parts = segments(path);
    const last = parts.pop();
    let node: unknown = copy;
    for (const part of parts) node = (node as Record<string | number, unknown>)[part];
    const holder = node as Record<string | number, unknown>;
    if (last === undefined) continue;
    if (value === undefined) delete holder[last];
    else holder[last] = value;
  }
  return copy;
}

const SE_ACCOUNT_COUNT = ((SE.chart as Doc).accounts as unknown[]).length;

const en = (text: string): Doc => ({ en: text });

/** Only what a country pack must hold. */
const MINIMAL: Doc = {
  format: 1,
  id: 'no',
  kind: 'country',
  countries: ['NO'],
  version: '2026-01-01',
  checkedOn: '2026-01-01',
  name: en('Norway'),
  sources: [{ topic: 'All', source: 'Skatteetaten', readOn: '2026-01-01' }],
};

/** A report of each kind, on a pack with nothing else. */
const ALL_REPORTS: unknown[] = [
  {
    id: 'vat',
    kind: 'tax_return',
    name: en('Return'),
    periods: ['quarter'],
    rounding: 'minor_units',
    boxes: [
      { box: 'A', label: en('Base'), sign: 'credit', sum: [{ role: 'sales_base' }] },
      {
        box: 'B',
        label: en('Tax'),
        sign: 'debit',
        sum: [
          {
            role: 'purchase_tax',
            categories: ['S', 'L'],
            rateClasses: ['standard', 'none'],
            purchaseKinds: ['import', 'none'],
          },
        ],
      },
      { box: 'C', label: en('Net'), formula: { add: ['A'], subtract: [] } },
      { box: 'D', label: en('Other'), formula: { add: [], subtract: ['B'] } },
    ],
  },
  { id: 'ec', kind: 'ec_sales_list', name: en('EC list') },
  { id: 'summary', kind: 'jurisdiction_summary', name: en('Summary'), periods: ['month', 'year'] },
  {
    id: 'form-1099',
    kind: 'vendor_1099',
    name: en('1099'),
    form: 'nec',
    thresholds: [{ validFrom: '2020-01-01', amount: 60000 }],
    excludeMethods: [],
  },
];

export const SCHEMA_CASES: SchemaCase[] = [
  // Valid variants.
  { name: 'schema valid: a pack with no optional section', data: structuredClone(MINIMAL) },
  {
    name: 'schema valid: a minimal pack with a report of each kind',
    data: variant(MINIMAL, { reports: ALL_REPORTS }),
  },
  {
    name: 'schema valid: a minimal layer',
    data: {
      format: 1,
      id: 'eu',
      kind: 'layer',
      countries: ['AT', 'BE'],
      version: '2026-02-01.2',
      checkedOn: '2026-02-01',
      name: en('European Union'),
      sources: [{ topic: 'Rates', source: 'EU', url: 'https://europa.eu/', readOn: '2026-02-01' }],
      tax: {
        regime: 'eu_vat',
        foreign: [
          {
            country: 'AT',
            rateClass: 'standard',
            rates: [{ validFrom: '1984-01-01', rate: '20' }],
          },
        ],
      },
    },
  },
  {
    name: 'schema valid: a layer with a report, a mention and a tax class',
    data: variant(EU, {
      'tax.taxClasses': [{ id: 'eu-goods', label: en('Goods'), supply: 'goods' }],
      'invoice.legalMentions[0].when': { not: { any: [{ fact: 'kind', eq: 'invoice' }] } },
    }),
  },
  {
    name: 'schema valid: a provider pack with no regions, no nexus and no 1099 report',
    data: variant(US, { reports: undefined, 'tax.regions': undefined, 'tax.nexus': undefined }),
  },
  {
    name: 'schema valid: the provider pack with an exemption code outside the VATEX list',
    data: variant(US, {
      'tax.exemptions': [
        { id: 'resale', exemptionCode: 'RESALE-CERT', text: en('Resale'), categories: ['E'] },
      ],
    }),
  },
  {
    name: 'schema valid: e-invoice formats empty and default null',
    data: variant(SE, { einvoice: { formats: [], default: null } }),
  },
  {
    name: 'schema valid: nexus thresholds null and a transaction count',
    data: variant(US, {
      'tax.nexus[0].salesThreshold': null,
      'tax.nexus[0].transactionThreshold': 200,
      'tax.nexus[0].combine': 'and',
      'tax.nexus[0].measure': 'taxable',
      'tax.nexus[0].period': 'previous_four_quarters',
    }),
  },
  {
    name: 'schema valid: every fact of a condition',
    data: variant(SE, {
      'invoice.legalMentions': [
        {
          id: 'all-facts',
          when: {
            all: [
              { fact: 'categories', has: 'AE' },
              { fact: 'reasons', has: 'oss' },
              { fact: 'kind', eq: 'invoice' },
              { fact: 'sellerCountry', eq: 'DE' },
              { fact: 'buyerBusiness', eq: false },
              { fact: 'buyerEu', eq: false },
              { fact: 'foreignCurrency', eq: true },
              { fact: 'sellerFTax', eq: false },
            ],
          },
          text: en('Facts'),
        },
      ],
    }),
  },
  {
    name: 'schema valid: a free-form tax code of 12 characters and the longest account number',
    data: variant(SE, {
      'tax.codes[6].code': 'ABCDEFGHIJ_9',
      'tax.defaults.purchases': 'ABCDEFGHIJ_9',
      [`chart.accounts[${SE_ACCOUNT_COUNT}]`]: {
        number: '1.234-5678901234567',
        name: en('Longest number'),
        kind: 'asset',
        reportLine: 'bs.assets.cash',
      },
    }),
  },

  // Invalid shape fixtures: each breaks one rule of the shape.
  { name: 'schema invalid: the empty object', data: {} },
  { name: 'schema invalid: format as the text 1', data: variant(SE, { format: '1' }) },
  { name: 'schema invalid: kind missing', data: variant(SE, { kind: undefined }) },
  { name: 'schema invalid: countries as a text', data: variant(SE, { countries: 'SE' }) },
  { name: 'schema invalid: name as a text', data: variant(SE, { name: 'Sweden' }) },
  { name: 'schema invalid: checkedOn as a number', data: variant(SE, { checkedOn: 20261102 }) },
  { name: 'schema invalid: version null', data: variant(SE, { version: null }) },
  {
    name: 'schema invalid: a fiscalYear with an extra member',
    data: variant(SE, { 'fiscalYear.endMonth': 12 }),
  },
  { name: 'schema invalid: weekStart 2', data: variant(SE, { 'locale.weekStart': 2 }) },
  { name: 'schema invalid: an empty time zone', data: variant(SE, { 'locale.timeZone': '' }) },
  {
    name: 'schema invalid: a source url with http',
    data: variant(SE, { 'sources[0].url': 'http://example.org/' }),
  },
  { name: 'schema invalid: exports as a text', data: variant(SE, { exports: 'sie4' }) },
  {
    name: 'schema invalid: e-invoice without a default',
    data: variant(SE, { 'einvoice.default': undefined }),
  },
  {
    name: 'schema invalid: a rate written with a comma',
    data: variant(SE, { 'tax.codes[0].rates[0].rate': '1,5' }),
  },
  {
    name: 'schema invalid: tax.defaults without sales',
    data: variant(SE, { 'tax.defaults.sales': undefined }),
  },
  {
    name: 'schema invalid: an unknown member of tax.defaults',
    data: variant(SE, { 'tax.defaults.services': 'S25' }),
  },
  {
    name: 'schema invalid: a nexus threshold as a text',
    data: variant(US, { 'tax.nexus[0].salesThreshold': '100' }),
  },
  {
    name: 'schema invalid: a region without salesTax',
    data: variant(US, { 'tax.regions[0].salesTax': undefined }),
  },
  {
    name: 'schema invalid: a role mapped to a number',
    data: variant(SE, { 'chart.roles.bank': 1930 }),
  },
  {
    name: 'schema invalid: a tax account entry as a text',
    data: variant(SE, { 'chart.taxAccounts.S25': '2611' }),
  },
  {
    name: 'schema invalid: a reportLabels entry without en',
    data: variant(SE, { 'chart.reportLabels': { 'pl.revenue': { sv: 'x' } } }),
  },
  {
    name: 'schema invalid: an account without a name',
    data: variant(SE, { 'chart.accounts[0].name': undefined }),
  },
  {
    name: 'schema invalid: a tax return without boxes',
    data: variant(SE, { 'reports[0].boxes': undefined }),
  },
  {
    name: 'schema invalid: a box with both sum and formula',
    data: variant(SE, {
      'reports[0].boxes[5].sum': [{ role: 'sales_base' }],
      'reports[0].boxes[5].sign': 'credit',
    }),
  },
  {
    name: 'schema invalid: a selector with an unknown member',
    data: variant(SE, { 'reports[0].boxes[0].sum[0].scope': 'all' }),
  },
  {
    name: 'schema invalid: a condition fact eq a text for a boolean fact',
    data: variant(SE, { 'invoice.legalMentions[1].when': { fact: 'buyerEu', eq: 'yes' } }),
  },
  {
    name: 'schema invalid: a numbering member missing',
    data: variant(SE, { 'invoice.numbering.gapFree': undefined }),
  },
  {
    name: 'schema invalid: a layer with a country in lower case',
    data: variant(EU, { countries: ['at'] }),
  },
  {
    name: 'schema invalid: a layer report of unknown kind',
    data: variant(EU, { reports: [{ id: 'x', kind: 'balance', name: en('X') }] }),
  },
  {
    name: 'schema invalid: a layer tax class without supply',
    data: variant(EU, { 'tax.taxClasses': [{ id: 'a', label: en('A') }] }),
  },
];

// The selection of the agreement set is one predicate: `schemaDecides`. A case is in when its
// verdict rests on shape and closed lists only. By code, these never are (each rests on a rule
// a schema cannot say):
const UNDECIDABLE_CODES: Record<string, string> = {
  not_plain_data:
    'functions, cycles and prototypes do not exist in JSON, which is what a schema reads',
  time_zone: 'whether a name is a time zone is isTimeZone of @erp/money',
  rate_order: 'order of dates in a list',
  rate_category: 'compares a rate with the category of its code',
  exemption_required: 'depends on the regime (eu_vat only) and the category',
  unknown_exemption: 'depends on the regime (eu_vat only); the schema leaves exemption codes free',
  kind_report_line: 'compares an account kind with the kinds its report line accepts',
  unknown_account: 'a cross reference to the accounts of the chart',
  unknown_tax_code: 'a cross reference to the codes and tax classes of the pack',
  unknown_box: 'a cross reference between boxes of one report',
  box_cycle: 'a cycle of formulas',
  unknown_region: 'US_REGIONS under us_sales_tax, and nexus regions against tax.regions',
  layer_unknown: 'raised by the registry',
  layer_cycle: 'raised by the registry',
};

// By case name, where one code mixes shape and a rule a schema cannot say:
const UNDECIDABLE_NAMES: Record<string, string> = {
  'format: provider missing on a provider engine': 'depends on the engine',
  'format: provider present on a pack engine': 'depends on the engine',
  'format: a condition nested 11 deep': 'depth of a recursive condition',
  'id_shape: a country pack id that is not its country': 'compares the id with the country',
  'country: a layer foreign country not among its countries': 'compares foreign with countries',
  'country: a country pack foreign equal to its own country': 'compares foreign with countries',
  'day: checkedOn 2025-02-29': 'a real calendar day (the shape is right)',
  'day: 1900-02-29 is not a leap day': 'a real calendar day (the shape is right)',
  'day: the date part of version': 'a real calendar day (the shape is right)',
  'day: validFrom 2025-02-29': 'a real calendar day (the shape is right)',
  'month: the default not among the allowed months': 'compares the default with the allowed months',
  'duplicate: a tax code': 'a keyed object, not a plain value',
  'duplicate: an account number': 'a keyed object, not a plain value',
  'duplicate: a report id': 'a keyed object, not a plain value',
  'duplicate: a box': 'a keyed object, not a plain value',
  'duplicate: a mention id': 'a keyed object, not a plain value',
  'duplicate: an exemption id': 'a keyed object, not a plain value',
  'duplicate: a tax class id': 'a keyed object, not a plain value',
  'duplicate: a region code': 'a keyed object, not a plain value',
  'duplicate: a foreign country and rate class': 'a keyed object, not a plain value',
  'missing_rates: a pack-engine code without rates':
    'depends on the engine (the schema does not branch on it)',
  'provider_rates: a provider-engine code with rates':
    'depends on the engine (the schema does not branch on it)',
  'unknown_format: a default not in formats': 'compares the default with formats',
};

/** The comment for each exclusion, by code or by name (the test lists them and checks they exist). */
export const EXCLUSIONS: { codes: Record<string, string>; names: Record<string, string> } = {
  codes: UNDECIDABLE_CODES,
  names: UNDECIDABLE_NAMES,
};

/** True when the verdict of `validatePack` on the case rests on shape and closed lists only. */
function schemaDecides(c: { name: string; issues: { code: string }[] }): boolean {
  if (UNDECIDABLE_NAMES[c.name] !== undefined) return false;
  return c.issues.every((i) => UNDECIDABLE_CODES[i.code] === undefined);
}

/**
 * Every valid case of `VALIDATE_CASES`, every invalid case whose verdict a schema can decide
 * (`schemaDecides`), and `SCHEMA_CASES`.
 */
export function agreementCases(): { name: string; data: unknown }[] {
  const out: { name: string; data: unknown }[] = [];
  for (const c of VALIDATE_CASES) if (schemaDecides(c)) out.push({ name: c.name, data: c.data });
  for (const c of SCHEMA_CASES) out.push({ name: c.name, data: c.data });
  return out;
}
