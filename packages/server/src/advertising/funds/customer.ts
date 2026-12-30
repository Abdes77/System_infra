/** Whom and which card this track charges (Q41.510, Q41.511). It reads only. */
import { currentSubscription } from '../../billing/change.ts';
import { customerOfTenant, tenantOfCustomer } from '../../billing/store.ts';
import { stripeClient } from '../../billing/stripe.ts';
import type { FundsDeps } from './deps.ts';

/**
 * The Stripe customer that may be charged for the tenant, or null. The customer must lead back to
 * this tenant alone: one that two organizations share, or that belongs to another, is never charged.
 */
export async function fundsCustomer(
  tenantId: string,
  deps: Pick<FundsDeps, 'db'> = {},
): Promise<string | null> {
  const customer = await customerOfTenant(tenantId, deps.db);
  if (!customer) return null;
  return (await tenantOfCustomer(customer, deps.db)) === tenantId ? customer : null;
}

const cardId = (card: string | { id: string } | null): string | null =>
  typeof card === 'string' ? card : (card?.id ?? null);

/**
 * The saved card to charge: the customer's default for invoices, else that of the tenant's current
 * subscription (Checkout in subscription mode saves the card there), else null.
 */
export async function cardOf(
  customerId: string,
  tenantId: string,
  deps: FundsDeps = {},
): Promise<string | null> {
  const customer = await (deps.stripe ?? stripeClient()).customers.retrieve(customerId);
  if (customer.deleted) return null;
  const own = cardId(customer.invoice_settings.default_payment_method);
  if (own) return own;
  const current = await currentSubscription(tenantId, deps);
  if (current?.customerId !== customerId) return null;
  return cardId(current.subscription.default_payment_method);
}
