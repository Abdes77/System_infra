// The provider request of a plan (T15US02). Pure. A plan without provider lines needs no call:
// the adapter refuses a request without lines.
import type { TaxCalcRequest } from '../../adapters/tax-provider.ts';
import { filled, type UsTaxBuyer, type UsTaxPlan } from './plan.ts';

export function taxRequestOf(
  plan: UsTaxPlan,
  { currency, taxDate, buyer }: { currency: string; taxDate: string; buyer: UsTaxBuyer },
): TaxCalcRequest {
  return {
    currency,
    taxDate,
    customer: {
      line1: filled(buyer.line1),
      city: filled(buyer.city),
      region: filled(buyer.region),
      postalCode: filled(buyer.postalCode),
      country: 'US',
      exempt: buyer.taxExempt,
    },
    lines: plan.provider.map((line) => ({
      reference: line.lineId,
      amount: line.amount,
      quantity: line.quantity,
      taxCode: line.taxCode,
    })),
  };
}
