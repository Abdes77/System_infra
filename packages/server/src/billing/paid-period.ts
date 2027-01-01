// Which period an invoice paid (autobuild/SPEC.md D16): the subscription it was for and the last day of the
// period it was for, as the invoice itself says it. Never our row and never "the latest".
import type Stripe from 'stripe';
import { asking, EVENT_STRIPE_MS, everyLine, subscriptionOfInvoice } from './revenue.ts';
import { isPeriodLine, net } from './stripe.ts';

type Line = Stripe.InvoiceLineItem;

/**
 * Whether the invoice names what is asked here: all its lines, each with what it is for and its period. An
 * event of an older API version does not, nor does an invoice with more lines than an event carries.
 */
const saysAll = (invoice: Stripe.Invoice): boolean => {
  const lines = invoice.lines as Partial<Stripe.Invoice['lines']> | undefined;
  return (
    !!lines?.data?.length &&
    lines.has_more === false &&
    lines.data.every(({ parent, period }) => parent !== undefined && Number.isFinite(period?.end))
  );
};

/**
 * Whether a line pays a period of the subscription: its price, and neither a proration (which changes a period
 * that is paid already) nor something else that was put on the invoice, nor a line of nothing.
 */
const paysPeriod = (line: Line, subscriptionId: string): boolean =>
  isPeriodLine(line) &&
  (line.parent?.subscription_item_details?.subscription ?? subscriptionId) === subscriptionId &&
  net(line) > 0;

/**
 * What an invoice that was paid says of its period.
 *   `until`    the last day of the period it paid; null when it paid none, or that is not known;
 *   `lacking`  why it is not known, else null: Stripe gave no answer (`error`; the next delivery may get
 *              one), or it has no more to say of this invoice.
 */
export type PaidPeriod =
  | { until: Date | null; lacking: null }
  | { until: null; lacking: 'answer'; error: unknown }
  | { until: null; lacking: 'facts' };

/** Read from the invoice of the event; only when that does not say it, from the invoice at Stripe. */
export async function paidPeriod(
  stripe: () => Stripe,
  told: Stripe.Invoice,
  subscriptionId: string,
): Promise<PaidPeriod> {
  if (told.total <= 0) return { until: null, lacking: null };
  let lines = saysAll(told) ? told.lines.data : null;
  if (!lines && told.id) {
    try {
      const ask = asking(EVENT_STRIPE_MS);
      const { id } = told;
      const invoice = await ask((o) => stripe().invoices.retrieve(id, {}, o));
      if (invoice.lines && subscriptionOfInvoice(invoice) === subscriptionId) {
        const data = await everyLine(stripe(), ask, { ...invoice, id });
        if (saysAll({ ...invoice, lines: { ...invoice.lines, data, has_more: false } }))
          lines = data;
      }
    } catch (error) {
      // An invoice Stripe does not have is an answer: asking again would not bring it.
      if ((error as { code?: unknown } | null)?.code !== 'resource_missing') {
        return { until: null, lacking: 'answer', error };
      }
    }
  }
  if (!lines) return { until: null, lacking: 'facts' };
  const ends = lines.filter((l) => paysPeriod(l, subscriptionId)).map((l) => l.period.end);
  return { until: ends.length > 0 ? new Date(Math.max(...ends) * 1000) : null, lacking: null };
}
