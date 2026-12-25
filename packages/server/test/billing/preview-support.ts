// Previews in the shape of Stripe's pages (docs.stripe.com/api/invoices/create_preview and
// /api/invoice-line-item/object), for what the stand-in of tools/stripe-mock does not answer.
import type Stripe from 'stripe';

export const NOW = Math.floor(Date.now() / 1000);

interface LineOptions {
  proration?: boolean;
  end?: number;
  /** A discount and a tax beside the amount, as Stripe gives them. */
  discount?: number;
  tax?: number;
}

/** A line of the subscription that starts at `start` (seconds). */
export function line(amount: number, start: number, options: LineOptions = {}) {
  const { proration = false, end = start + 1000, discount, tax } = options;
  const discounts: { amount: number; discount: string }[] =
    discount === undefined ? [] : [{ amount: discount, discount: 'di_1' }];
  const taxes: { amount: number; tax_behavior: string }[] =
    tax === undefined ? [] : [{ amount: tax, tax_behavior: 'exclusive' }];
  return {
    object: 'line_item',
    amount,
    discount_amounts: discounts,
    taxes,
    parent: {
      type: proration ? 'invoice_item_details' : 'subscription_item_details',
      invoice_item_details: proration
        ? { invoice_item: 'ii_1', proration: true, subscription: 'sub_1' }
        : null,
      subscription_item_details: proration
        ? null
        : { proration: false, subscription: 'sub_1', subscription_item: 'si_1' },
    },
    period: { start, end },
  };
}

/** A preview of these lines. */
export function preview(lines: ReturnType<typeof line>[], fields: Record<string, unknown> = {}) {
  const sum = (parts: { amount: number }[]) => parts.reduce((all, part) => all + part.amount, 0);
  const total = lines.reduce(
    (all, l) => all + l.amount - sum(l.discount_amounts) + sum(l.taxes),
    0,
  );
  return {
    id: 'upcoming_in_1',
    currency: 'eur',
    total,
    amount_due: Math.max(0, total),
    period_end: NOW + 1000,
    lines: { object: 'list', data: lines, has_more: false },
    ...fields,
  };
}

/** A Stripe client that gives these previews, one after the other, and keeps what it was asked. */
export function answers(...previews: ReturnType<typeof preview>[]) {
  const asked: Stripe.InvoiceCreatePreviewParams[] = [];
  const stripe = {
    invoices: {
      createPreview: async (params: Stripe.InvoiceCreatePreviewParams) => {
        const next = previews[asked.length];
        if (!next) throw new Error('preview-support: no more previews');
        asked.push(params);
        return next;
      },
    },
    errors: {
      StripeError: class extends Error {},
      StripeInvalidRequestError: class extends Error {},
    },
  } as unknown as Stripe;
  return { stripe, asked };
}
