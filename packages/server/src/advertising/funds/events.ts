/**
 * Stripe's events about advertising invoices (track TADY, Q41.513). An event is only a hint which
 * invoice to read again: `syncInvoice` believes Stripe's answer, so an event that is repeated,
 * late, out of order or lost does no harm. Nothing notes the id of the event, and an error is
 * thrown on: Stripe is answered 500 (503 while the tenant is being moved) and sends it again.
 */
import type Stripe from 'stripe';
import { EVENT_STRIPE_MS } from '../../billing/revenue.ts';
import { stripeClient } from '../../billing/stripe.ts';
import type { BillingDeps } from '../../billing/types.ts';
import { wrongRegionRefusal } from '../../middleware/hosting.ts';
import { INVOICE_KIND, invoiceAt } from './invoice.ts';
import { syncInvoice } from './sync.ts';

type Ref = string | { id: string } | null;
const idOf = (ref: Ref): string | null => (typeof ref === 'string' ? ref : (ref?.id ?? null));

const isOurs = (invoice: Pick<Stripe.Invoice, 'metadata'> | null): boolean =>
  invoice?.metadata?.kind === INVOICE_KIND;

/** The invoices a payment intent pays: a refund or a dispute names only the payment. */
async function invoicesPaidBy(stripe: Stripe, intent: string | null): Promise<string[]> {
  if (intent === null) return [];
  const ids = new Set<string>();
  for await (const { invoice } of stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: intent },
    limit: 100,
  })) {
    const id = idOf(invoice);
    if (id !== null) ids.add(id);
  }
  return [...ids];
}

/** The advertising invoices an event is about; none when it is not ours. */
async function invoicesOf(event: Stripe.Event, deps: BillingDeps): Promise<string[]> {
  const stripe = () => deps.stripe ?? stripeClient();
  let named: string[];
  switch (event.type) {
    // The signed payload says whose it is, so an invoice of a subscription costs no call.
    case 'invoice.paid':
    case 'invoice.payment_failed':
    case 'invoice.payment_action_required':
    case 'invoice.voided':
    case 'invoice.marked_uncollectible':
      return isOurs(event.data.object) ? [event.data.object.id] : [];
    case 'credit_note.created': {
      const id = idOf(event.data.object.invoice);
      named = id === null ? [] : [id];
      break;
    }
    // Next to our `refund.*` it tells nothing new, but it is ours alone: no other part reads it.
    case 'charge.refunded':
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed':
    case 'charge.dispute.created':
    case 'charge.dispute.funds_withdrawn':
    case 'charge.dispute.funds_reinstated':
    case 'charge.dispute.closed':
      named = await invoicesPaidBy(stripe(), idOf(event.data.object.payment_intent));
      break;
    default:
      return [];
  }
  const ours: string[] = [];
  for (const id of named) if (isOurs(await invoiceAt(stripe(), id))) ours.push(id);
  return ours;
}

/**
 * The same within the time the calls to Stripe of one event have together; what is left of it is for
 * the billing of the platform. Whose a refund or a dispute is may not be guessed, so without an answer
 * the event fails and is sent again. Only `charge.refunded` goes on then: its `refund.*` comes beside it,
 * and nothing that this part books hangs on it.
 */
async function invoicesInTime(event: Stripe.Event, deps: BillingDeps): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('advertising funds: Stripe did not say in time whose an event is')),
      EVENT_STRIPE_MS,
    );
  });
  try {
    return await Promise.race([invoicesOf(event, deps), late]);
  } catch (error) {
    if (event.type === 'charge.refunded') return [];
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Applies a verified event about an advertising invoice, also for a tenant without the feature key.
 * Null: the event is not ours, and nothing was done.
 */
export async function onFundsEvent(
  event: Stripe.Event,
  deps: BillingDeps,
): Promise<boolean | null> {
  const ids = await invoicesInTime(event, deps);
  if (ids.length === 0) return null;
  for (const id of ids) {
    try {
      await syncInvoice(id, deps);
    } catch (error) {
      // Stripe has one address for every region, so the tenant may be another one's: its database was
      // not opened, and nothing of it was read or written. To be sent again would never help. The jobs
      // of its own region read only the invoices of its charges, a paid one for 150 days: what
      // happens to an older one, or to one that no charge holds, is lost (finding TS6B-F26). So each
      // dropped event has its own line; `region.misrouted` comes once a minute at most.
      if (!wrongRegionRefusal(error)) throw error;
      console.warn('advertising.funds.event_dropped', { invoiceId: id, eventType: event.type });
    }
  }
  return true;
}
