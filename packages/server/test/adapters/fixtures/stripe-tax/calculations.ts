// Stripe Tax calculations the tests serve through the file fake of the gate. Written from the types
// of the installed SDK (stripe 23.2.0, `stripe/esm/resources/Tax/Calculations.d.ts` and
// `CalculationLineItems.d.ts`, API version 2026-11-18.endive), not recorded live: the build never
// calls Stripe. The figures are the invented ones of the shared cases (`../../tax-provider-cases.ts`,
// from the fake's invented fixture), so both drivers give the same answers; no tax data.
import type Stripe from 'stripe';

type LineItem = Stripe.Tax.CalculationLineItem;
type Entry = Stripe.Tax.CalculationLineItem.TaxBreakdown;
type Level = 'country' | 'state' | 'county' | 'city' | 'district';

/** 12:00 UTC of 2026-12-20, the tax date of the shared cases. */
export const TAX_DATE_NOON = 1_797_768_000;
/** 90 days after the tax date: 2027-03-20T12:00:00.000Z. */
export const EXPIRES_AT = 1_805_544_000;

/** A taxed jurisdiction of a US line. */
export function taxed(
  level: Level,
  state: string,
  name: string,
  percent: string,
  taxable: number,
  amount: number,
): Entry {
  return {
    amount,
    jurisdiction: { country: 'US', display_name: name, level, state },
    sourcing: 'destination',
    tax_rate_details: {
      display_name: 'Sales Tax',
      percentage_decimal: percent,
      tax_type: 'sales_tax',
    },
    taxability_reason: 'standard_rated',
    taxable_amount: taxable,
  };
}

/** A jurisdiction that carries no tax, with its reason; `details` false sends no rate details. */
export function untaxed(
  level: Level,
  state: string | null,
  name: string,
  reason: Entry['taxability_reason'],
  details = true,
  country = 'US',
): Entry {
  return {
    amount: 0,
    jurisdiction: { country, display_name: name, level, state },
    sourcing: 'destination',
    tax_rate_details: details
      ? { display_name: 'Sales Tax', percentage_decimal: '0.0', tax_type: 'sales_tax' }
      : null,
    taxability_reason: reason,
    taxable_amount: 0,
  };
}

/** A calculation line item; its `amount_tax` is the sum of its entries, as Stripe answers it. */
export function lineItem(
  id: string,
  reference: string,
  amount: number,
  breakdown: Entry[],
  taxCode = 'txcd_99999999',
  quantity = 1,
): LineItem {
  return {
    id,
    object: 'tax.calculation_line_item',
    amount,
    amount_tax: breakdown.reduce((sum, e) => sum + e.amount, 0),
    livemode: false,
    metadata: null,
    performance_location: null,
    product: null,
    quantity,
    reference,
    tax_behavior: 'exclusive',
    tax_breakdown: breakdown,
    tax_code: taxCode,
  };
}

/** The embedded first page of a calculation's line items. */
export function itemList(
  calculationId: string,
  data: LineItem[],
  hasMore = false,
): Stripe.ApiList<LineItem> {
  return {
    object: 'list',
    data,
    has_more: hasMore,
    url: `/v1/tax/calculations/${calculationId}/line_items`,
  };
}

type Address = { line1: string; city: string; state: string; postal_code: string; country: string };

const sumOf = (items: LineItem[], pick: (i: LineItem) => number) =>
  items.reduce((sum, i) => sum + pick(i), 0);

/** The fields every calculation of these tests shares. */
export function calculationFields(
  id: string,
  address: Address,
  items: LineItem[],
  exempt = false,
  taxDate = TAX_DATE_NOON,
) {
  const tax = sumOf(items, (i) => i.amount_tax);
  return {
    id,
    object: 'tax.calculation' as const,
    amount_total: sumOf(items, (i) => i.amount) + tax,
    currency: 'usd',
    customer: null,
    customer_details: {
      address: { ...address, line2: null },
      address_source: 'shipping' as const,
      ip_address: null,
      tax_ids: [],
      taxability_override: exempt ? ('customer_exempt' as const) : ('none' as const),
    },
    expires_at: taxDate + 90 * 86_400,
    line_items: itemList(id, items),
    livemode: false,
    ship_from_details: null,
    shipping_cost: null,
    tax_amount_exclusive: tax,
    tax_amount_inclusive: 0,
    tax_breakdown: [],
    tax_date: taxDate,
  };
}

const CA_BAYSIDE: Address = {
  line1: '100 Invented Way',
  city: 'Bayside Harbor',
  state: 'CA',
  postal_code: '94105',
  country: 'US',
};
const CA_SOUTHFIELD: Address = {
  line1: '200 Sample Street',
  city: 'Southfield',
  state: 'CA',
  postal_code: '90012',
  country: 'US',
};
const NY_METRO: Address = {
  line1: '300 Example Avenue',
  city: 'Fake Metro',
  state: 'NY',
  postal_code: '10001',
  country: 'US',
};
const WA_RAINPORT: Address = {
  line1: '400 Placeholder Road',
  city: 'Rainport',
  state: 'WA',
  postal_code: '98101',
  country: 'US',
};
const TX_CAPITOL: Address = {
  line1: '500 Fixture Lane',
  city: 'Capitol Fake City',
  state: 'TX',
  postal_code: '78701',
  country: 'US',
};
const FL_PALMTOWN: Address = {
  line1: '600 Nowhere Boulevard',
  city: 'Palmtown',
  state: 'FL',
  postal_code: '33101',
  country: 'US',
};
const ON_ELSEWHERE: Address = {
  line1: '700 Abroad Street',
  city: 'Elsewhere',
  state: 'ON',
  postal_code: 'K1A 0B1',
  country: 'CA',
};

const caEntries = (amount: number, state: number, county: number, city: number) => [
  taxed('state', 'CA', 'California', '6.0', amount, state),
  taxed('county', 'CA', 'Bayside County', '1.25', amount, county),
  taxed('city', 'CA', 'Bayside Harbor', '1.0', amount, city),
];

/** `state-ca`: two lines in Bayside Harbor, CA. */
export const STATE_CA = calculationFields('taxcalc_1RecStateCa000001', CA_BAYSIDE, [
  lineItem('tax_li_RecStateCa000001', 'ca-line-1', 10000, caEntries(10000, 600, 125, 100)),
  lineItem(
    'tax_li_RecStateCa000002',
    'ca-line-2',
    2550,
    caEntries(2550, 153, 32, 26),
    undefined,
    3,
  ),
]) satisfies Stripe.Tax.Calculation;

/** `unavailable-recovery`, after the 503: one line in Bayside Harbor, CA. */
export const CA_ONE_LINE = calculationFields('taxcalc_1RecCaOneLine0001', CA_BAYSIDE, [
  lineItem('tax_li_RecCaOneLine0001', 'ca-line-1', 10000, caEntries(10000, 600, 125, 100)),
]) satisfies Stripe.Tax.Calculation;

/** The same request calculated again (`record-repeat`, its second calculation): a new id. */
export const CA_ONE_LINE_AGAIN = calculationFields('taxcalc_1RecCaOneLine0002', CA_BAYSIDE, [
  lineItem('tax_li_RecCaOneLine0002', 'ca-line-1', 10000, caEntries(10000, 600, 125, 100)),
]) satisfies Stripe.Tax.Calculation;

/** `reverse-partial`: two lines in Bayside Harbor, CA, recorded and then reversed in parts. */
export const REVERSE_PARTIAL = calculationFields('taxcalc_1RecRevPartial001', CA_BAYSIDE, [
  lineItem('tax_li_RecRevPartial001', 'rp-line-1', 10000, caEntries(10000, 600, 125, 100)),
  lineItem('tax_li_RecRevPartial002', 'rp-line-2', 2550, caEntries(2550, 153, 32, 26)),
]) satisfies Stripe.Tax.Calculation;

/** The buyer's address of the Bayside Harbor calculations, as a transaction repeats it. */
export const BAYSIDE_ADDRESS = CA_BAYSIDE;

/** `state-ny` and the collecting account of `account-registrations`. */
export const STATE_NY = calculationFields('taxcalc_1RecStateNy000001', NY_METRO, [
  lineItem('tax_li_RecStateNy000001', 'ny-line-1', 12345, [
    taxed('state', 'NY', 'New York', '4.0', 12345, 494),
    taxed('county', 'NY', 'Hudson Fake County', '4.5', 12345, 556),
    taxed('city', 'NY', 'Fake Metro', '0.375', 12345, 46),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `state-wa`: Rainport, WA, with a district. */
export const STATE_WA = calculationFields('taxcalc_1RecStateWa000001', WA_RAINPORT, [
  lineItem('tax_li_RecStateWa000001', 'wa-line-1', 20000, [
    taxed('state', 'WA', 'Washington', '6.5', 20000, 1300),
    taxed('county', 'WA', 'Sound County', '0.3', 20000, 60),
    taxed('city', 'WA', 'Rainport', '2.9', 20000, 580),
    taxed('district', 'WA', 'Rainport Transit District', '1.4', 20000, 280),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `exempt-tax-code`: an invented exempt class next to a taxable line. */
export const EXEMPT_TAX_CODE = calculationFields('taxcalc_1RecExemptCode0001', CA_BAYSIDE, [
  lineItem(
    'tax_li_RecExemptCode0001',
    'ex-line-1',
    5000,
    [
      untaxed('state', 'CA', 'California', 'product_exempt'),
      untaxed('county', 'CA', 'Bayside County', 'product_exempt'),
      untaxed('city', 'CA', 'Bayside Harbor', 'product_exempt'),
    ],
    'txcd_90000001',
  ),
  lineItem('tax_li_RecExemptCode0002', 'ex-line-2', 1000, caEntries(1000, 60, 13, 10)),
]) satisfies Stripe.Tax.Calculation;

/** `nontaxable-code`: the nontaxable code next to a taxable line, in Southfield, CA. */
export const NONTAXABLE_CODE = calculationFields('taxcalc_1RecNontaxable0001', CA_SOUTHFIELD, [
  lineItem(
    'tax_li_RecNontaxable0001',
    'nt-line-1',
    4000,
    [
      untaxed('state', 'CA', 'California', 'not_subject_to_tax', false),
      untaxed('county', 'CA', 'Southfield County', 'not_subject_to_tax', false),
    ],
    'txcd_00000000',
  ),
  lineItem('tax_li_RecNontaxable0002', 'nt-line-2', 1000, [
    taxed('state', 'CA', 'California', '6.0', 1000, 60),
    taxed('county', 'CA', 'Southfield County', '2.0', 1000, 20),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `exempt-customer`: an exempt buyer in Rainport, WA. */
export const EXEMPT_CUSTOMER = calculationFields(
  'taxcalc_1RecExemptCust0001',
  WA_RAINPORT,
  [
    lineItem('tax_li_RecExemptCust0001', 'ec-line-1', 7000, [
      untaxed('state', 'WA', 'Washington', 'customer_exempt', false),
      untaxed('county', 'WA', 'Sound County', 'customer_exempt', false),
      untaxed('city', 'WA', 'Rainport', 'customer_exempt', false),
      untaxed('district', 'WA', 'Rainport Transit District', 'customer_exempt', false),
    ]),
  ],
  true,
) satisfies Stripe.Tax.Calculation;

/** `rounding-half-away`: Stripe's figures on an exact half and just below it. */
export const ROUNDING = calculationFields('taxcalc_1RecRounding000001', TX_CAPITOL, [
  lineItem('tax_li_RecRounding000001', 'rd-line-1', 10, [
    taxed('state', 'TX', 'Texas', '5.0', 10, 1),
    taxed('county', 'TX', 'Hill Fake County', '4.9999', 10, 0),
    taxed('city', 'TX', 'Capitol Fake City', '0.25', 10, 0),
  ]),
  lineItem('tax_li_RecRounding000002', 'rd-line-2', 30, [
    taxed('state', 'TX', 'Texas', '5.0', 30, 2),
    taxed('county', 'TX', 'Hill Fake County', '4.9999', 30, 1),
    taxed('city', 'TX', 'Capitol Fake City', '0.25', 30, 0),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `not-registered`: a US state the account does not collect in. */
export const NOT_COLLECTING_STATE = calculationFields('taxcalc_1RecNotCollect0001', FL_PALMTOWN, [
  lineItem('tax_li_RecNotCollect0001', 'nr-line-1', 10000, [
    untaxed('state', 'FL', 'Florida', 'not_collecting', false),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `not-registered`: a country other than the US. */
export const NOT_COLLECTING_ABROAD = calculationFields('taxcalc_1RecNotCollect0002', ON_ELSEWHERE, [
  lineItem('tax_li_RecNotCollect0002', 'nr-line-2', 10000, [
    untaxed('country', null, 'Canada', 'not_collecting', false, 'CA'),
  ]),
]) satisfies Stripe.Tax.Calculation;

/** `account-registrations`: the same New York address on an account that collects in NY not. */
export const NOT_COLLECTING_NY = calculationFields('taxcalc_1RecNotCollect0003', NY_METRO, [
  lineItem('tax_li_RecNotCollect0003', 'ny-line-1', 12345, [
    untaxed('state', 'NY', 'New York', 'not_collecting', false),
  ]),
]) satisfies Stripe.Tax.Calculation;
