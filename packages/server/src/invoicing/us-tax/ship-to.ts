// Where a provider invoice ships to: the invoice's own address, else the customer's (T15US04a).
// Pure. The five fields are one group, so that an address is never put together from two.
import { filled } from './plan.ts';

const FIELDS = ['country', 'line1', 'city', 'region', 'postalCode'] as const;
type Field = (typeof FIELDS)[number];

export type ShipToInput = Record<Field, string | null | undefined>;
export type ShipTo = Record<Field, string | null>;

export interface ShipToResult {
  from: 'invoice' | 'customer' | 'none';
  shipTo: ShipTo;
}

const hasAny = (source: ShipToInput) => FIELDS.some((field) => filled(source[field]) !== '');

export function shipToOf(invoice: ShipToInput, customer: ShipToInput | null): ShipToResult {
  const [from, source] = hasAny(invoice)
    ? (['invoice', invoice] as const)
    : customer && hasAny(customer)
      ? (['customer', customer] as const)
      : (['none', null] as const);
  const of = (field: Field) => filled(source?.[field]) || null;
  return {
    from,
    shipTo: {
      country: of('country'),
      line1: of('line1'),
      city: of('city'),
      region: of('region'),
      postalCode: of('postalCode'),
    },
  };
}
