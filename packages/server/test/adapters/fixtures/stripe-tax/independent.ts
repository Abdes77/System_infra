// One Stripe Tax calculation written by another route than `calculations.ts` (T15PS06, the vendor
// shape check): field by field from the installed SDK's `Tax.Calculation` type (stripe 23.2.0,
// `stripe/esm/resources/Tax/Calculations.d.ts`, `CalculationLineItems.d.ts`, `shared.d.ts` and
// `lib.d.ts`, API version 2026-11-18.endive), without the helpers of `calculations.ts` and without
// its figures. Every field of the type is present, the optional ones included, and every nullable
// field is null where Stripe allows it for a calculation made from an address (`customer`,
// `address.line2`, `ip_address`, `ship_from_details`, `shipping_cost`, `metadata`,
// `performance_location`, `product`, the rate details of a line that carries no tax, and in the
// top-level breakdown `flat_amount`, `rate_type` and `tax_type` of the untaxed rate).
//
// Stripe's OpenAPI repository (`gh api repos/stripe/openapi/contents/openapi`) was not reachable from
// the build, so this is no recording of Stripe and nothing in it was copied; it was not checked
// against a live account. The address and the figures are invented.
//
// The request parameters the driver sends are written here too, typed with the SDK's parameter
// types, so the test can show that every form field the driver posts is a parameter of the SDK.
import type Stripe from 'stripe';

/** The id of the independent calculation. */
export const INDEPENDENT_ID = 'taxcalc_1IndepWritten00001';

/**
 * Stripe's answer to `POST /v1/tax/calculations` for two lines in an invented Californian town: a
 * taxable line in four jurisdictions and a line with the nontaxable code `txcd_00000000`, which
 * carries one entry with `taxability_reason: 'not_subject_to_tax'`, no rate details and no tax.
 */
export const INDEPENDENT_CALCULATION = {
  id: INDEPENDENT_ID,
  object: 'tax.calculation',
  amount_total: 30860,
  currency: 'usd',
  customer: null,
  customer_details: {
    address: {
      city: 'Invented Springs',
      country: 'US',
      line1: '12 Written Lane',
      line2: null,
      postal_code: '95814',
      state: 'CA',
    },
    address_source: 'shipping',
    ip_address: null,
    tax_ids: [],
    taxability_override: 'none',
  },
  expires_at: 1_805_544_000,
  line_items: {
    object: 'list',
    data: [
      {
        id: 'tax_li_IndepWritten00001',
        object: 'tax.calculation_line_item',
        amount: 24000,
        amount_tax: 1860,
        livemode: false,
        metadata: null,
        performance_location: null,
        product: null,
        quantity: 2,
        reference: 'ind-line-1',
        tax_behavior: 'exclusive',
        tax_breakdown: [
          {
            amount: 1440,
            jurisdiction: {
              country: 'US',
              display_name: 'California',
              level: 'state',
              state: 'CA',
            },
            sourcing: 'destination',
            tax_rate_details: {
              display_name: 'Sales and Use Tax',
              percentage_decimal: '6.0',
              tax_type: 'sales_tax',
            },
            taxability_reason: 'standard_rated',
            taxable_amount: 24000,
          },
          {
            amount: 60,
            jurisdiction: {
              country: 'US',
              display_name: 'Written County',
              level: 'county',
              state: 'CA',
            },
            sourcing: 'destination',
            tax_rate_details: {
              display_name: 'Sales and Use Tax',
              percentage_decimal: '0.25',
              tax_type: 'sales_tax',
            },
            taxability_reason: 'standard_rated',
            taxable_amount: 24000,
          },
          {
            amount: 240,
            jurisdiction: {
              country: 'US',
              display_name: 'Invented Springs',
              level: 'city',
              state: 'CA',
            },
            sourcing: 'destination',
            tax_rate_details: {
              display_name: 'Sales and Use Tax',
              percentage_decimal: '1.0',
              tax_type: 'sales_tax',
            },
            taxability_reason: 'standard_rated',
            taxable_amount: 24000,
          },
          {
            amount: 120,
            jurisdiction: {
              country: 'US',
              display_name: 'Written Transit District',
              level: 'district',
              state: 'CA',
            },
            sourcing: 'destination',
            tax_rate_details: {
              display_name: 'Sales and Use Tax',
              percentage_decimal: '0.5',
              tax_type: 'sales_tax',
            },
            taxability_reason: 'standard_rated',
            taxable_amount: 24000,
          },
        ],
        tax_code: 'txcd_99999999',
      },
      {
        id: 'tax_li_IndepWritten00002',
        object: 'tax.calculation_line_item',
        amount: 5000,
        amount_tax: 0,
        livemode: false,
        metadata: null,
        performance_location: null,
        product: null,
        quantity: 1,
        reference: 'ind-line-2',
        tax_behavior: 'exclusive',
        tax_breakdown: [
          {
            amount: 0,
            jurisdiction: {
              country: 'US',
              display_name: 'California',
              level: 'state',
              state: 'CA',
            },
            sourcing: 'destination',
            tax_rate_details: null,
            taxability_reason: 'not_subject_to_tax',
            taxable_amount: 0,
          },
        ],
        tax_code: 'txcd_00000000',
      },
    ],
    has_more: false,
    url: `/v1/tax/calculations/${INDEPENDENT_ID}/line_items`,
  },
  livemode: false,
  ship_from_details: null,
  shipping_cost: null,
  tax_amount_exclusive: 1860,
  tax_amount_inclusive: 0,
  tax_breakdown: [
    {
      amount: 1440,
      inclusive: false,
      tax_rate_details: {
        country: 'US',
        flat_amount: null,
        percentage_decimal: '6.0',
        rate_type: 'percentage',
        state: 'CA',
        tax_type: 'sales_tax',
      },
      taxability_reason: 'standard_rated',
      taxable_amount: 24000,
    },
    {
      amount: 420,
      inclusive: false,
      tax_rate_details: {
        country: 'US',
        flat_amount: null,
        percentage_decimal: '1.75',
        rate_type: 'percentage',
        state: 'CA',
        tax_type: 'sales_tax',
      },
      taxability_reason: 'standard_rated',
      taxable_amount: 24000,
    },
    {
      amount: 0,
      inclusive: false,
      tax_rate_details: {
        country: 'US',
        flat_amount: null,
        percentage_decimal: '0.0',
        rate_type: null,
        state: 'CA',
        tax_type: null,
      },
      taxability_reason: 'not_subject_to_tax',
      taxable_amount: 0,
    },
  ],
  tax_date: 1_797_768_000,
} satisfies Stripe.Tax.Calculation;

/**
 * The parameters of the request of `INDEPENDENT_CALCULATION` for an exempt buyer (so that
 * `taxability_override` is sent too), as the SDK types them: what `encodeTaxCalculation` must post,
 * parameter for parameter.
 */
export const INDEPENDENT_CALCULATION_PARAMS = {
  currency: 'usd',
  line_items: [
    {
      amount: 24000,
      reference: 'ind-line-1',
      tax_code: 'txcd_99999999',
      tax_behavior: 'exclusive',
      quantity: 2,
    },
    {
      amount: 5000,
      reference: 'ind-line-2',
      tax_code: 'txcd_00000000',
      tax_behavior: 'exclusive',
      quantity: 1,
    },
  ],
  customer_details: {
    address: {
      line1: '12 Written Lane',
      city: 'Invented Springs',
      state: 'CA',
      postal_code: '95814',
      country: 'US',
    },
    address_source: 'shipping',
    taxability_override: 'customer_exempt',
  },
  tax_date: 1_797_768_000,
  expand: ['line_items.data.tax_breakdown'],
} satisfies Stripe.Tax.CalculationCreateParams;

/** The parameters `encodeTaxRecord` must post, as the SDK types them. */
export const INDEPENDENT_RECORD_PARAMS = {
  calculation: INDEPENDENT_ID,
  reference: 'inv-ind-1',
} satisfies Stripe.Tax.TransactionCreateFromCalculationParams;

/** The parameters of a partial reversal `encodeTaxReversal` must post, as the SDK types them. */
export const INDEPENDENT_REVERSAL_PARAMS = {
  mode: 'partial',
  original_transaction: 'tax_1IndepWritten00001',
  reference: 'cn-ind-1',
  line_items: [
    {
      amount: -12000,
      amount_tax: -930,
      original_line_item: 'tax_li_IndepTxLine00001',
      reference: 'ind-line-1',
    },
  ],
} satisfies Stripe.Tax.TransactionCreateReversalParams;

/** The same reversal in full: no lines. */
export const INDEPENDENT_FULL_REVERSAL_PARAMS = {
  mode: 'full',
  original_transaction: 'tax_1IndepWritten00001',
  reference: 'cn-ind-2',
} satisfies Stripe.Tax.TransactionCreateReversalParams;
