// A calculation whose line items come in two pages, and the pages read after it with
// `GET /v1/tax/calculations/<id>/line_items`. Written from the types of the installed SDK (stripe
// 23.2.0, `CalculationLineItems.d.ts`), not recorded live; invented figures, no tax data.
import type Stripe from 'stripe';
import { calculationFields, itemList, lineItem, taxed } from './calculations.ts';

export const PAGED_ID = 'taxcalc_1RecPaged00000001';

const entries = (amount: number, state: number, county: number, city: number) => [
  taxed('state', 'CA', 'California', '6.0', amount, state),
  taxed('county', 'CA', 'Bayside County', '1.25', amount, county),
  taxed('city', 'CA', 'Bayside Harbor', '1.0', amount, city),
];

const FIRST = lineItem(
  'tax_li_RecPaged00000001',
  'pg-line-1',
  10000,
  entries(10000, 600, 125, 100),
);
const SECOND = lineItem('tax_li_RecPaged00000002', 'pg-line-2', 2550, entries(2550, 153, 32, 26));

const fields = calculationFields(
  PAGED_ID,
  {
    line1: '100 Invented Way',
    city: 'Bayside Harbor',
    state: 'CA',
    postal_code: '94105',
    country: 'US',
  },
  [FIRST, SECOND],
);

/** The calculation: its totals cover both lines, its embedded list holds the first one only. */
export const PAGED_CALCULATION = {
  ...fields,
  line_items: itemList(PAGED_ID, [FIRST], true),
} satisfies Stripe.Tax.Calculation;

/** The second and last page. */
export const PAGED_REST = itemList(PAGED_ID, [
  SECOND,
]) satisfies Stripe.ApiList<Stripe.Tax.CalculationLineItem>;

/** A page that always says more follow: the driver stops after its page cap. */
export const PAGED_ENDLESS = itemList(
  PAGED_ID,
  [SECOND],
  true,
) satisfies Stripe.ApiList<Stripe.Tax.CalculationLineItem>;
