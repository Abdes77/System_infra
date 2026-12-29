// Money that goes back, for the stand-in (TADYS05b, SPEC Q41.527): credit notes, refunds and
// disputes of the one-off invoices of `invoicing.mjs`; how events are delivered; the stand-in's own
// ledger. `invoicing.mjs` asks `api` and `control` first; `server.mjs` gives every event to `route`.
//
// Every route names the page it was written from and the date it was read. A parameter the stand-in
// does not act on is refused, never ignored.
//
// How it differs from Stripe, on purpose:
// - Credit notes are made on paid invoices only, of lines with their tax on top, by `amount`; no
//   `quantity`, no custom lines, no `out_of_band_amount`, no linking of existing refunds, no voiding.
// - No `charge.refunded`, `charge.refund.updated`, `charge.dispute.updated` or `credit_note.updated`.
// - Nothing happens by itself: a held refund does not fail after 45 days, nor when its payment is
//   disputed; a dispute waits for the control routes below, whatever its `due_by` says.
// - An undelivered event is not tried again.

/** The seven values of `failure_reason`, https://docs.stripe.com/refunds (read 2026-12-22). */
const FAILURE_REASONS = [
  'charge_for_pending_refund_disputed',
  'declined',
  'expired_or_canceled_card',
  'insufficient_funds',
  'lost_or_stolen_card',
  'merchant_request',
  'unknown',
];
/** https://docs.stripe.com/api/refunds/create, `reason`; `pending_reason` of the refund object. */
const REFUND_REASONS = ['duplicate', 'fraudulent', 'requested_by_customer'];
const PENDING_REASONS = ['charge_pending', 'insufficient_funds', 'processing'];
/** https://docs.stripe.com/api/disputes/object, `reason` (read 2026-12-22). */
const DISPUTE_REASONS = [
  'bank_cannot_process',
  'check_returned',
  'credit_not_processed',
  'customer_initiated',
  'debit_not_authorized',
  'duplicate',
  'fraudulent',
  'general',
  'incorrect_account_details',
  'insufficient_funds',
  'noncompliant',
  'product_not_received',
  'product_unacceptable',
  'subscription_canceled',
  'unrecognized',
];
/** https://docs.stripe.com/api/disputes/object, `evidence`: nobody hands any in here. */
const EVIDENCE = [
  'access_activity_log',
  'billing_address',
  'cancellation_policy',
  'cancellation_policy_disclosure',
  'cancellation_rebuttal',
  'customer_communication',
  'customer_email_address',
  'customer_name',
  'customer_purchase_ip',
  'customer_signature',
  'duplicate_charge_documentation',
  'duplicate_charge_explanation',
  'duplicate_charge_id',
  'product_description',
  'receipt',
  'refund_policy',
  'refund_policy_disclosure',
  'refund_refusal_explanation',
  'service_date',
  'service_documentation',
  'shipping_address',
  'shipping_carrier',
  'shipping_date',
  'shipping_documentation',
  'shipping_tracking_number',
  'uncategorized_file',
  'uncategorized_text',
];
/**
 * The stand-in's Stripe account settles in dollars. Money taken for a dispute is therefore in
 * dollars whatever the payment's currency was, at this made-up rate, less a made-up fee.
 */
const ACCOUNT_CURRENCY = 'usd';
const EXCHANGE_RATE = 1.1;
const DISPUTE_FEE = 1500;
const DAY = 24 * 60 * 60;
const MODES = ['deliver', 'hold', 'drop', 'repeat', 'reorder'];

const total = (items, amountOf) => items.reduce((sum, item) => sum + amountOf(item), 0);

/**
 * `core` is what `createInvoicing` was given, and from `invoicing.mjs`:
 * - `once`, `perform`, `deliver`: idempotency and events;
 * - `moveBalance`, `paymentsOf`, `invoiceOf`, `isMine`, `taxObject`, `halfUp`;
 * - `read`: the readers of parameters and `fail`, `noSuch`;
 * and from the server `dispatch(event, how?)`, which signs and delivers one event at once.
 */
export function createMoneyBack(core) {
  const { state, now, mockId, missing, customerOf, listPage, once, perform, deliver } = core;
  const { halfUp, paymentsOf } = core;
  const { fail, noSuch, only, required, integer, oneOf, merged } = core.read;
  Object.assign(state, {
    creditNotes: new Map(),
    /** What came back of a lost dispute, in the currency of the payment, by dispute id. */
    returnedOf: new Map(),
    /** What `next-refund` and `next-credit-note` asked for, by `<customer> <kind>`. */
    nextMoneyBack: new Map(),
    /** The mode of `POST /mock/events`. */
    delivery: 'deliver',
    /** Events not sent yet, oldest first: `{ event, how }`. */
    held: [],
  });

  // ---- What there is ----

  const notesOf = (invoiceId) =>
    [...state.creditNotes.values()].filter((note) => note.invoice === invoiceId);
  /** Money that went back, or is on its way: a failed or canceled refund returned to us. */
  const refundsOf = (intent) =>
    [...state.refunds.values()].filter(
      (refund) =>
        refund.payment_intent === intent && !['failed', 'canceled'].includes(refund.status),
    );
  const disputesOf = (intent) =>
    [...state.disputes.values()].filter((dispute) => dispute.payment_intent === intent);
  /** Whether the money is gone now: withdrawn, and not reinstated since. */
  const isWithdrawn = (dispute) => total(dispute.balance_transactions, (t) => t.amount) < 0;

  const intentOf = (payment) => payment.payment.payment_intent;
  /** The charge of the payment as the server keeps it; before it was charged, the id it will get. */
  const chargeOf = (payment) =>
    [...state.charges.values()].find((charge) => charge.payment_intent === intentOf(payment))?.id ??
    intentOf(payment).replace(/^pi_/, 'ch_');
  /** Money of the payment that went back, or came to us again: the charge says how much is gone. */
  function markCharge(refund, change) {
    const charge = state.charges.get(refund.charge);
    if (charge) core.markRefunded(charge, change);
  }
  const customerOfPayment = (payment) => state.invoices.get(payment.invoice).customer;
  const paidPaymentOf = (invoice) => paymentsOf(invoice.id).find((p) => p.status === 'paid');
  const unrefunded = (payment) =>
    payment.amount_paid - total(refundsOf(intentOf(payment)), (refund) => refund.amount);
  /** The disputed money that is gone, in the currency of the payment. */
  const withdrawn = (payment) => total(disputesOf(intentOf(payment)).filter(isWithdrawn), goneOf);
  /** What of a withdrawn dispute has not come back. */
  const goneOf = (dispute) => dispute.amount - (state.returnedOf.get(dispute.id) ?? 0);

  function positive(value, param) {
    const amount = integer(value, param);
    if (amount <= 0) throw fail(400, `${param} must be above 0; leave it out instead.`, { param });
    return amount;
  }

  // ---- What the control routes planned ----

  const planOf = (customerId, kind) => state.nextMoneyBack.get(`${customerId} ${kind}`);
  const forgetPlan = (customerId, kind) => state.nextMoneyBack.delete(`${customerId} ${kind}`);

  function refuseIfPlanned(customerId, kind) {
    const refuse = planOf(customerId, kind)?.refuse;
    if (!refuse) return;
    forgetPlan(customerId, kind);
    throw fail(refuse.status, refuse.message, refuse);
  }

  // ---- Refunds ----

  /**
   * https://docs.stripe.com/api/refunds/create: an error "when trying to refund more money than is
   * left on a charge"; https://docs.stripe.com/error-codes `charge_already_refunded`,
   * `charge_disputed`; https://docs.stripe.com/disputes/how-disputes-work, "Receive a dispute":
   * "While the dispute is open, you can't issue a separate refund for the payment" (read
   * 2026-12-22).
   */
  function refuseUnrefundable(payment, amount, param) {
    const charge = chargeOf(payment);
    if (withdrawn(payment) > 0) {
      throw fail(400, `Charge ${charge} has been charged back; cannot issue a refund.`, {
        code: 'charge_disputed',
      });
    }
    const left = unrefunded(payment);
    if (left <= 0) {
      throw fail(400, `Charge ${charge} has already been refunded.`, {
        code: 'charge_already_refunded',
      });
    }
    if (amount > left) {
      throw fail(
        400,
        `Refund amount (${amount}) is greater than unrefunded amount on charge (${left}).`,
        { param },
      );
    }
  }

  /**
   * https://docs.stripe.com/api/refunds/object, https://docs.stripe.com/refunds,
   * https://docs.stripe.com/testing "Refunds" (read 2026-12-22): a card refund is `succeeded` at
   * once, or `pending` with a `pending_reason` ("Stripe holds the refund as pending for card
   * transactions" while the balance is too low).
   */
  function makeRefund(payment, amount, { metadata = {}, reason = null } = {}) {
    const customer = customerOfPayment(payment);
    const pending = planOf(customer, 'refund')?.pending ?? null;
    if (pending) forgetPlan(customer, 'refund');
    const refund = {
      id: mockId('re'),
      object: 'refund',
      amount,
      balance_transaction: pending ? null : mockId('txn'),
      charge: chargeOf(payment),
      created: now(),
      currency: payment.currency,
      customer,
      destination_details: {
        card: {
          reference: null,
          reference_status: 'pending',
          reference_type: 'acquirer_reference_number',
          type: 'refund',
        },
        type: 'card',
      },
      metadata,
      payment_intent: intentOf(payment),
      pending_reason: pending,
      reason,
      receipt_number: null,
      source_transfer_reversal: null,
      status: pending ? 'pending' : 'succeeded',
      transfer_reversal: null,
    };
    state.refunds.set(refund.id, refund);
    markCharge(refund, amount);
    return refund;
  }

  /**
   * POST /v1/refunds
   * https://docs.stripe.com/api/refunds/create (read 2026-12-22): of a payment intent; without
   * `amount` all that is left. Sends `refund.created`.
   */
  function createRefund(req, params, path) {
    only(params, ['amount', 'metadata', 'payment_intent', 'reason']);
    const intent = required(params, 'payment_intent');
    const amount = params.amount === undefined ? undefined : positive(params.amount, 'amount');
    oneOf(params.reason, REFUND_REASONS, 'reason');
    const metadata = merged({}, params.metadata);
    return once(req, params, path, (emit) => {
      const payment = paymentOrRefuse(intent);
      refuseIfPlanned(customerOfPayment(payment), 'refund');
      if (payment.status !== 'paid') {
        throw fail(
          400,
          `This PaymentIntent (${intent}) does not have a successful charge to refund.`,
        );
      }
      refuseUnrefundable(payment, amount ?? 0, 'amount');
      const refund = makeRefund(payment, amount ?? unrefunded(payment), {
        metadata,
        reason: params.reason,
      });
      emit('refund.created', refund);
      return refund;
    });
  }

  function paymentOrRefuse(intent) {
    const payment = [...state.invoicePayments.values()].find((p) => intentOf(p) === intent);
    if (!payment) throw noSuch('payment_intent', intent, 'payment_intent');
    return payment;
  }

  /**
   * GET /v1/refunds?payment_intent=&charge=&created[...]=, https://docs.stripe.com/api/refunds/list: "the most recent
   * refunds appearing first".
   * GET /v1/disputes?payment_intent=&charge=&created[...]=, https://docs.stripe.com/api/disputes/list (read 2026-12-22).
   */
  function listOfPayment(objects, params, path, label) {
    only(params, ['charge', 'created', 'limit', 'payment_intent', 'starting_after']);
    const { charge, payment_intent: intent } = params;
    const within = core.createdWithin(params);
    const items = [...objects.values()].filter(
      (item) =>
        (charge === undefined || item.charge === charge) &&
        (intent === undefined || item.payment_intent === intent) &&
        within(item),
    );
    if (intent !== undefined && items.length === 0) paymentOrRefuse(intent);
    return core.listBy(items, params, path, label, [['charge', state.charges]]);
  }

  function refundOf(id) {
    const refund = state.refunds.get(id);
    if (!refund) throw missing(`No such refund: '${id}'`, 'id');
    return refund;
  }

  // ---- Credit notes ----

  /** What a request for a credit note asks for, checked as far as that needs no invoice. */
  function readNote(input) {
    only(input, [
      'credit_amount',
      'invoice',
      'lines',
      'memo',
      'metadata',
      'reason',
      'refund_amount',
    ]);
    oneOf(
      input.reason,
      ['duplicate', 'fraudulent', 'order_change', 'product_unsatisfactory'],
      'reason',
    );
    const { lines } = input;
    if (lines !== undefined && !(Array.isArray(lines) && lines.length > 0)) {
      throw fail(400, 'Invalid array', { param: 'lines' });
    }
    const amountOf = (name) =>
      input[name] === undefined ? undefined : positive(input[name], name);
    return {
      invoice: required(input, 'invoice'),
      credit: amountOf('credit_amount'),
      lines: lines?.map((line, i) => {
        only(line, ['amount', 'invoice_line_item', 'type']);
        oneOf(required(line, 'type'), ['invoice_line_item'], `lines[${i}][type]`);
        return {
          id: required(line, 'invoice_line_item'),
          amount: integer(required(line, 'amount'), `lines[${i}][amount]`),
        };
      }),
      memo: input.memo || null,
      metadata: merged({}, input.metadata),
      reason: input.reason ?? null,
      refund: amountOf('refund_amount'),
    };
  }

  /** What earlier credit notes took of each line, by line id. */
  function creditedLines(invoice) {
    const credited = new Map();
    for (const { amount, invoice_line_item: id } of notesOf(invoice.id).flatMap(
      (note) => note.lines.data,
    )) {
      credited.set(id, (credited.get(id) ?? 0) + amount);
    }
    return credited;
  }

  /**
   * The lines asked for, each within its line of the invoice. "The total amount credited to a
   * negative line item must be negative" and "can't be less than the line item amount"
   * (https://docs.stripe.com/invoicing/dashboard/credit-notes, "Credit negative line items", read
   * 2026-12-22).
   */
  function noteLines(invoice, asked) {
    const entries = state.invoiceLines.get(invoice.id);
    const credited = creditedLines(invoice);
    return asked.map(({ id, amount }, i) => {
      const line = entries.find((entry) => entry.line.id === id)?.line;
      if (!line) throw noSuch('invoice line item', id, `lines[${i}][invoice_line_item]`);
      if (line.taxes[0]?.tax_behavior === 'inclusive') {
        throw fail(400, 'The stand-in credits only lines with their tax on top.');
      }
      const sum = (credited.get(id) ?? 0) + amount;
      if (
        amount * line.amount < 0 ||
        sum < Math.min(0, line.amount) ||
        sum > Math.max(0, line.amount)
      ) {
        throw fail(
          400,
          `The amount (${amount}) is not within what is left to credit of the line item (${line.amount - sum + amount}).`,
          { param: `lines[${i}][amount]` },
        );
      }
      credited.set(id, sum);
      return {
        id: mockId('cnli'),
        object: 'credit_note_line_item',
        amount,
        description: line.description,
        discount_amount: 0,
        discount_amounts: [],
        invoice_line_item: id,
        livemode: false,
        metadata: {},
        pretax_credit_amounts: [],
        quantity: null,
        tax_rates: [],
        taxes: [],
        type: 'invoice_line_item',
        unit_amount: null,
        unit_amount_decimal: null,
      };
    });
  }

  /**
   * The credit note as it would be, not kept. Its tax is that of everything credited so far less
   * what earlier notes gave back, so that notes over the whole invoice give back its tax exactly.
   *
   * "The sum of all credit notes issued for an invoice can't exceed the total amount of the
   * invoice" (https://docs.stripe.com/invoicing/dashboard/credit-notes, "Get started"), whatever
   * became of their refunds: a credit note on a paid invoice cannot be voided. And "for invoices
   * that also have refunds created through the Refund API, the credit note API subtracts those
   * refund amounts from the maximum creditable amount"
   * (https://docs.stripe.com/api/credit_notes/create, read 2026-12-22).
   */
  function planNote(invoice, asked) {
    const lines = noteLines(invoice, asked.lines);
    const subtotal = total(lines, (line) => line.amount);
    const earlier = notesOf(invoice.id);
    const credited = total(earlier, (note) => note.subtotal);
    const taxBefore = total(earlier, (note) => note.total - note.subtotal);
    const isTaxed = invoice.total_taxes.length > 0;
    const tax = isTaxed ? halfUp((credited + subtotal) * core.taxRate) - taxBefore : 0;
    const amount = subtotal + tax;
    if (subtotal <= 0 || amount <= 0) {
      throw fail(400, 'The total amount of the credit note must be positive.', { param: 'lines' });
    }
    if (isTaxed) shareTax(lines, subtotal, tax);
    const payment = paidPaymentOf(invoice);
    const linked = new Set(earlier.flatMap((note) => note.refunds.map((entry) => entry.refund)));
    const outside = payment
      ? refundsOf(intentOf(payment)).filter((refund) => !linked.has(refund.id))
      : [];
    const rest =
      invoice.total -
      total(earlier, (note) => note.total) -
      total(outside, (refund) => refund.amount);
    if (amount > rest) {
      throw fail(
        400,
        `The credit note (${amount}) is greater than the amount that can still be credited on this invoice (${rest}).`,
        { param: 'lines' },
      );
    }
    const id = mockId('cn');
    const at = now();
    return {
      id,
      object: 'credit_note',
      amount,
      amount_shipping: 0,
      created: at,
      currency: invoice.currency,
      customer: invoice.customer,
      customer_account: null,
      customer_balance_transaction: null,
      discount_amount: 0,
      discount_amounts: [],
      effective_at: at,
      invoice: invoice.id,
      lines: {
        object: 'list',
        data: lines,
        has_more: false,
        url: `/v1/credit_notes/${id}/lines`,
      },
      livemode: false,
      memo: asked.memo,
      metadata: asked.metadata,
      number: `${invoice.number}-CN-${String(earlier.length + 1).padStart(2, '0')}`,
      out_of_band_amount: null,
      pdf: `${core.base()}/credit_notes/${id}/pdf`,
      post_payment_amount: amount,
      pre_payment_amount: 0,
      pretax_credit_amounts: [],
      reason: asked.reason,
      refunds: [],
      shipping_cost: null,
      status: 'issued',
      subtotal,
      subtotal_excluding_tax: subtotal,
      total: amount,
      total_excluding_tax: subtotal,
      total_taxes: isTaxed ? [core.taxObject(tax, subtotal, 'exclusive')] : [],
      type: 'post_payment',
      voided_at: null,
    };
  }

  function shareTax(lines, subtotal, tax) {
    let sum = 0;
    let before = 0;
    for (const line of lines) {
      sum += line.amount;
      const part = halfUp((tax * sum) / subtotal) - before;
      before += part;
      line.taxes = [core.taxObject(part, line.amount, 'exclusive')];
    }
  }

  /**
   * "The sum of refunds, customer balance credits, and outside of Stripe credits must equal the
   * `post_payment_amount`" (https://docs.stripe.com/api/credit_notes/create, read 2026-12-22), and
   * only what was paid by the card can go back to it.
   */
  function refuseParts(invoice, note, { refund = 0, credit = 0 }) {
    if (refund + credit !== note.post_payment_amount) {
      throw fail(
        400,
        `The sum of refund_amount and credit_amount (${refund + credit}) must equal the post-payment amount of the credit note (${note.post_payment_amount}).`,
      );
    }
    if (refund === 0) return;
    const payment = paidPaymentOf(invoice);
    if (!payment) {
      throw fail(400, 'This invoice has no payment that could be refunded.', {
        param: 'refund_amount',
      });
    }
    refuseUnrefundable(payment, refund, 'refund_amount');
  }

  /** Paid invoices made here only; Stripe also credits open ones (`pre_payment`). */
  function creditable(invoice) {
    if (!core.isMine(invoice)) throw fail(400, 'The stand-in cannot credit a planted invoice.');
    if (invoice.status === 'paid') return invoice;
    throw fail(
      400,
      `The stand-in issues credit notes only on paid invoices; this one is ${invoice.status}.`,
      { param: 'invoice' },
    );
  }
  function invoiceToCredit(id) {
    if (!state.invoices.has(id)) throw noSuch('invoice', id, 'invoice');
    return core.invoiceOf(id);
  }

  /**
   * Keeps the note, refunds and credits its parts. The balance part is a balance transaction of
   * type `credit_note` (https://docs.stripe.com/invoicing/customer/balance, read 2026-12-22).
   */
  function issue(invoice, asked, emit) {
    const note = planNote(invoice, asked);
    refuseParts(invoice, note, asked);
    const refund = asked.refund ? makeRefund(paidPaymentOf(invoice), asked.refund) : null;
    if (refund) {
      note.refunds.push({
        amount_refunded: refund.amount,
        payment_record_refund: null,
        refund: refund.id,
        type: 'refund',
      });
    }
    if (asked.credit) {
      const entry = core.moveBalance(invoice, -asked.credit, 'credit_note');
      entry.credit_note = note.id;
      note.customer_balance_transaction = entry.id;
    }
    state.creditNotes.set(note.id, note);
    invoice.post_payment_credit_notes_amount += note.post_payment_amount;
    emit('credit_note.created', note);
    if (refund) emit('refund.created', refund);
    return note;
  }

  /**
   * POST /v1/credit_notes
   * https://docs.stripe.com/api/credit_notes/create,
   * https://docs.stripe.com/invoicing/integration/programmatic-credit-notes (read 2026-12-22).
   * Sends `credit_note.created`, and `refund.created` when `refund_amount` made a refund.
   */
  function createNote(req, params, path) {
    const asked = readNote(params);
    required(params, 'lines');
    return once(req, params, path, (emit) => {
      const invoice = invoiceToCredit(asked.invoice);
      refuseIfPlanned(invoice.customer, 'credit-note');
      return issue(creditable(invoice), asked, emit);
    });
  }

  /**
   * GET /v1/credit_notes/preview
   * https://docs.stripe.com/api/credit_notes/preview,
   * https://docs.stripe.com/invoicing/integration/programmatic-credit-notes (read 2026-12-22):
   * "preview the credit note to check [...] `total` before allocating a refund or invoice balance
   * credit": so the parts may be left out; when they are given, they are checked. Nothing is kept.
   */
  function previewNote(params) {
    const asked = readNote(params);
    required(params, 'lines');
    const invoice = creditable(invoiceToCredit(asked.invoice));
    const note = planNote(invoice, asked);
    if (asked.refund || asked.credit) refuseParts(invoice, note, asked);
    return note;
  }

  /** GET /v1/credit_notes?invoice=, https://docs.stripe.com/api/credit_notes/list (read 2026-12-22). */
  function listNotes(params) {
    only(params, ['invoice', 'limit', 'starting_after']);
    const id = params.invoice;
    if (id !== undefined && !state.invoices.has(id)) throw noSuch('invoice', id, 'invoice');
    const notes = id === undefined ? [...state.creditNotes.values()] : notesOf(id);
    return listPage(notes, params, '/v1/credit_notes', 'credit note');
  }

  /** Answers a request to Stripe's API, or `undefined` when the route is not one of these. */
  function api(req, params, path) {
    if (req.method === 'POST') {
      if (path === '/v1/credit_notes') return createNote(req, params, path);
      return path === '/v1/refunds' ? createRefund(req, params, path) : undefined;
    }
    if (req.method !== 'GET') return undefined;
    if (path === '/v1/credit_notes/preview') return previewNote(params);
    if (path === '/v1/credit_notes') return listNotes(params);
    if (path === '/v1/refunds') return listOfPayment(state.refunds, params, path, 'refund');
    if (path === '/v1/disputes') return listOfPayment(state.disputes, params, path, 'dispute');
    // GET /v1/refunds/:id, https://docs.stripe.com/api/refunds/retrieve (read 2026-12-22).
    const m = path.match(/^\/v1\/refunds\/([^/]+)$/);
    if (!m) return undefined;
    only(params, []);
    return refundOf(m[1]);
  }

  // ---- Control (not Stripe's: for tests and scripts) ----

  const performed = (work) => deliver(perform(work));

  /**
   * POST /mock/customers/:id/next-refund { pending: <pending_reason> } | { refuse, ... } | {}
   * POST /mock/customers/:id/next-credit-note { refuse, code?, type?, message? } | {}
   * `pending`: the customer's next refund is held, also one a credit note or the dashboard makes.
   * `refuse`: the next `POST /v1/refunds` or `POST /v1/credit_notes` for the customer is refused
   * with that status, 400 to 499; the dashboard is not. {} takes the wish back.
   */
  function planNext(customerId, kind, input) {
    only(input, [...(kind === 'refund' ? ['pending'] : []), 'code', 'message', 'refuse', 'type']);
    customerOf(customerId);
    const { pending, refuse: status, code, type } = input;
    oneOf(pending, PENDING_REASONS, 'pending');
    if (status !== undefined && !(Number.isInteger(status) && status >= 400 && status < 500)) {
      throw fail(400, 'refuse must be a status from 400 to 499.', { param: 'refuse' });
    }
    if (status === undefined ? code || type || input.message : pending) {
      throw fail(400, 'Give either pending or refuse with its code, type and message.');
    }
    forgetPlan(customerId, kind);
    if (pending === undefined && status === undefined) return { next: null };
    const plan = pending
      ? { pending }
      : {
          refuse: {
            status,
            message: input.message ?? 'The stand-in was told to refuse this.',
            ...(code && { code }),
            ...(type && { type }),
            // "Stripe saves [...] after endpoint execution begins": not a conflict or a rate limit
            // (https://docs.stripe.com/error-low-level, read 2026-12-22).
            isUnsaved: status === 409 || status === 429,
          },
        };
    state.nextMoneyBack.set(`${customerId} ${kind}`, plan);
    return { next: plan };
  }

  /**
   * POST /mock/refunds/:id/succeed | /mock/refunds/:id/fail { reason? } | .../cancel { reason? }
   * https://docs.stripe.com/refunds "Handle failed refunds" and "Cancel a refund",
   * https://docs.stripe.com/testing "Refunds", https://docs.stripe.com/api/events/types (read
   * 2026-12-22):
   * - `succeed`: only a pending one; not while the payment is charged back, for then it fails.
   *   Sends `refund.updated`.
   * - `fail`: a pending one or one that looked `succeeded`; sends `refund.updated` and
   *   `refund.failed`. `charge_for_pending_refund_disputed` needs a pending refund and a dispute.
   * - `cancel`: from the dashboard (Stripe allows it for 30 minutes; the stand-in does not look at
   *   the clock), with `failure_reason` too; sends `refund.updated`.
   */
  function settleRefund(id, act, input) {
    only(input, act === 'succeed' ? [] : ['reason']);
    const reason = input.reason ?? (act === 'cancel' ? 'merchant_request' : 'unknown');
    oneOf(reason, FAILURE_REASONS, 'reason');
    return performed((emit) => {
      const refund = refundOf(id);
      const isPending = refund.status === 'pending';
      if (!isPending && (act === 'succeed' || refund.status !== 'succeeded')) {
        throw fail(400, `This refund is ${refund.status}.`);
      }
      const disputes = disputesOf(refund.payment_intent);
      if (act === 'succeed') {
        if (disputes.some(isWithdrawn)) {
          throw fail(400, 'The payment is charged back: its pending refund can only fail.');
        }
        refund.balance_transaction = mockId('txn');
      } else {
        const isDisputed = reason === 'charge_for_pending_refund_disputed';
        if (isDisputed && !(isPending && disputes.length > 0)) {
          throw fail(400, 'Only a pending refund of a disputed payment fails for this reason.');
        }
        refund.failure_balance_transaction = mockId('txn');
        refund.failure_reason = reason;
      }
      refund.pending_reason = null;
      refund.status = { cancel: 'canceled', fail: 'failed', succeed: 'succeeded' }[act];
      if (act !== 'succeed') markCharge(refund, -refund.amount);
      emit('refund.updated', refund);
      if (act === 'fail') emit('refund.failed', refund);
      return refund;
    });
  }

  function paymentToTake(id) {
    const payment = paidPaymentOf(core.invoiceOf(id));
    if (!payment) throw fail(400, 'This invoice was not paid by card.');
    return payment;
  }

  /**
   * POST /mock/invoices/:id/refund { amount?, reason? }: a refund made in Stripe's dashboard, so
   * without a credit note and without our metadata; by default all that is left.
   * https://docs.stripe.com/refunds, "Issue refunds" (read 2026-12-22).
   */
  function refundInDashboard(id, input) {
    only(input, ['amount', 'reason']);
    oneOf(input.reason, REFUND_REASONS, 'reason');
    const amount = input.amount === undefined ? undefined : positive(input.amount, 'amount');
    return performed((emit) => {
      const payment = paymentToTake(id);
      refuseUnrefundable(payment, amount ?? 0, 'amount');
      const refund = makeRefund(payment, amount ?? unrefunded(payment), { reason: input.reason });
      emit('refund.created', refund);
      return refund;
    });
  }

  /**
   * POST /mock/invoices/:id/credit-note { lines?, refund_amount?, credit_amount?, memo?, reason? }:
   * a credit note made in Stripe's dashboard, so without our metadata. By default over all that is
   * left of every line, to the card as far as it paid and to the balance for the rest.
   * https://docs.stripe.com/invoicing/dashboard/credit-notes, "Create a credit note" (read
   * 2026-12-22).
   */
  function creditInDashboard(id, input) {
    only(input, ['credit_amount', 'lines', 'memo', 'reason', 'refund_amount']);
    const asked = readNote({ ...input, invoice: id });
    return performed((emit) => {
      const invoice = creditable(core.invoiceOf(id));
      const credited = creditedLines(invoice);
      asked.lines ??= state.invoiceLines
        .get(id)
        .map(({ line }) => ({ id: line.id, amount: line.amount - (credited.get(line.id) ?? 0) }));
      if (!asked.refund && !asked.credit) {
        const { total: amount } = planNote(invoice, asked);
        const payment = paidPaymentOf(invoice);
        asked.refund = payment ? Math.min(amount, unrefunded(payment)) : 0;
        asked.credit = amount - asked.refund;
      }
      return issue(invoice, asked, emit);
    });
  }

  // ---- Disputes ----

  /**
   * https://docs.stripe.com/api/balance_transactions/object,
   * https://docs.stripe.com/reports/balance-transaction-types (`adjustment`, "Disputes" and
   * "Dispute reversals"), https://docs.stripe.com/disputes/how-disputes-work, "Dispute fees" (read
   * 2026-12-22): the fee is taken with the amount and does not come back. `minor`: how much of the
   * payment moves; all that is still gone comes back to the unit, whatever was rounded before.
   */
  function moveFunds(dispute, isBack, minor = dispute.amount) {
    const rate = dispute.currency === ACCOUNT_CURRENCY ? null : EXCHANGE_RATE;
    const isRest = isBack && minor === goneOf(dispute);
    const amount = isRest
      ? -total(dispute.balance_transactions, (t) => t.amount)
      : halfUp(minor * (rate ?? 1)) * (isBack ? 1 : -1);
    const fee = isBack ? 0 : DISPUTE_FEE;
    const at = now();
    const words = isBack ? 'Chargeback reversal' : 'Chargeback withdrawal';
    dispute.balance_transactions.push({
      id: mockId('txn'),
      object: 'balance_transaction',
      amount,
      available_on: at,
      balance_type: 'payments',
      created: at,
      currency: ACCOUNT_CURRENCY,
      description: `${words} for ${dispute.charge}`,
      exchange_rate: rate,
      fee,
      fee_details: fee
        ? [
            {
              amount: fee,
              application: null,
              currency: ACCOUNT_CURRENCY,
              description: 'Dispute fee',
              type: 'stripe_fee',
            },
          ]
        : [],
      net: amount - fee,
      reporting_category: isBack ? 'dispute_reversal' : 'dispute',
      source: dispute.id,
      status: 'available',
      type: 'adjustment',
    });
  }

  /** The money goes out: the formal dispute, https://docs.stripe.com/api/disputes/object. */
  function withdraw(dispute, payment) {
    const left = payment.amount_paid - withdrawn(payment);
    if (dispute.amount > left) {
      throw fail(400, `Only ${left} of this payment can still be disputed.`, { param: 'amount' });
    }
    moveFunds(dispute, false);
    dispute.payment_method_details.card.case_type = 'chargeback';
    dispute.status = 'needs_response';
  }

  /** Every dispute of the payment says whether `refuseUnrefundable` lets a refund through. */
  function markRefundable(payment) {
    const isRefundable = withdrawn(payment) === 0;
    for (const dispute of disputesOf(intentOf(payment))) {
      dispute.is_charge_refundable = isRefundable;
    }
  }

  /**
   * POST /mock/invoices/:id/dispute { amount?, inquiry?, reason? }: the customer disputes the card
   * payment of the invoice, or `amount` of it. By default what other disputes have not taken of the
   * whole payment, also when a part was refunded.
   * https://docs.stripe.com/api/disputes/object, https://docs.stripe.com/disputes/how-disputes-work
   * "Inquiries", "Multiple disputes on one payment" and "Disputed amount",
   * https://docs.stripe.com/api/events/types (read 2026-12-22). `inquiry: true`: status
   * `warning_needs_response`, no money moves, `charge.dispute.created` only. Otherwise
   * `needs_response`, the money is withdrawn, and `charge.dispute.funds_withdrawn` follows.
   */
  function openDispute(id, input) {
    only(input, ['amount', 'inquiry', 'reason']);
    const { inquiry = false, reason = 'fraudulent' } = input;
    if (typeof inquiry !== 'boolean') {
      throw fail(400, 'inquiry must be true or false.', { param: 'inquiry' });
    }
    oneOf(reason, DISPUTE_REASONS, 'reason');
    const asked = input.amount === undefined ? undefined : positive(input.amount, 'amount');
    return performed((emit) => {
      const payment = paymentToTake(id);
      const left = payment.amount_paid - withdrawn(payment);
      const amount = asked ?? left;
      if (amount > left || left <= 0) {
        throw fail(400, `Only ${left} of this payment can still be disputed.`, { param: 'amount' });
      }
      const at = now();
      const dispute = {
        id: mockId('du'),
        object: 'dispute',
        amount,
        balance_transactions: [],
        charge: chargeOf(payment),
        created: at,
        currency: payment.currency,
        enhanced_eligibility_types: [],
        evidence: Object.fromEntries(EVIDENCE.map((name) => [name, null])),
        evidence_details: {
          due_by: at + 14 * DAY,
          has_evidence: false,
          past_due: false,
          submission_count: 0,
        },
        is_charge_refundable: true,
        livemode: false,
        metadata: {},
        payment_intent: intentOf(payment),
        payment_method_details: {
          card: { brand: 'visa', case_type: 'inquiry', network: 'visa', network_reason_code: null },
          type: 'card',
        },
        reason,
        status: 'warning_needs_response',
      };
      if (!inquiry) withdraw(dispute, payment);
      state.disputes.set(dispute.id, dispute);
      const charge = state.charges.get(dispute.charge);
      if (charge) charge.disputed = true;
      markRefundable(payment);
      emit('charge.dispute.created', dispute);
      if (!inquiry) emit('charge.dispute.funds_withdrawn', dispute);
      return dispute;
    });
  }

  /**
   * POST /mock/disputes/:id/escalate | win | lose | close
   * https://docs.stripe.com/disputes/how-disputes-work "Review and initial decision", "Late
   * withdrawals and late wins", https://docs.stripe.com/testing "Evidence",
   * https://docs.stripe.com/api/events/types (read 2026-12-22):
   * - `escalate`: "transitions the inquiry to a full dispute and debits your account":
   *   `charge.dispute.funds_withdrawn`. Refused once refunds that succeeded returned the whole
   *   payment: "After the payment has been fully refunded, no further funds are withdrawn"
   *   (https://docs.stripe.com/api/disputes/object, `is_charge_refundable`, read 2026-12-22).
   * - `win`: `won`, the money comes back: `charge.dispute.closed`, then
   *   `charge.dispute.funds_reinstated` ("after a dispute is closed"). Also after it was lost.
   * - `lose`: `lost`, the money stays away: `charge.dispute.closed`.
   *   What `return` gave back before does not come twice.
   * - `close`: an inquiry ends as `warning_closed`, no money moved: `charge.dispute.closed`.
   */
  function decideDispute(id, act, input) {
    only(input, []);
    const from = {
      close: ['warning_needs_response'],
      escalate: ['warning_needs_response'],
      lose: ['needs_response'],
      win: ['needs_response', 'lost'],
    }[act];
    return performed((emit) => {
      const dispute = state.disputes.get(id);
      if (!dispute) throw missing(`No such dispute: '${id}'`, 'id');
      if (!from.includes(dispute.status)) {
        throw fail(400, `Cannot ${act} a dispute that is ${dispute.status}.`);
      }
      const payment = paymentOrRefuse(dispute.payment_intent);
      if (act === 'escalate') {
        const arrived = refundsOf(dispute.payment_intent).filter((r) => r.status === 'succeeded');
        if (total(arrived, (refund) => refund.amount) >= payment.amount_paid) {
          throw fail(400, 'The payment was refunded in full: its inquiry takes no money.');
        }
        withdraw(dispute, payment);
        markRefundable(payment);
        emit('charge.dispute.funds_withdrawn', dispute);
        return dispute;
      }
      dispute.status = { close: 'warning_closed', lose: 'lost', win: 'won' }[act];
      if (act === 'win') {
        moveFunds(dispute, true, goneOf(dispute));
        state.returnedOf.delete(id);
        markRefundable(payment);
      }
      emit('charge.dispute.closed', dispute);
      if (act === 'win') emit('charge.dispute.funds_reinstated', dispute);
      return dispute;
    });
  }

  /**
   * POST /mock/disputes/:id/return { amount }: a part of a lost dispute comes back, in the currency of
   * the payment. https://docs.stripe.com/disputes/best-practices, "Disputes on partially refunded
   * payments" (read 2026-12-24): where a payment refunded in part was disputed in full, and the
   * dispute "is fully resolved in your favor, you receive the entire amount back. If it's not, you
   * only receive the partially refunded amount. In this case, the dispute's `status` is set to
   * `lost`." It stays `lost`; sends `charge.dispute.funds_reinstated`. The page does not say whether
   * the money comes with the closing or after it: `hold` and `release` play both.
   */
  function returnPart(id, input) {
    only(input, ['amount']);
    const amount = positive(required(input, 'amount'), 'amount');
    return performed((emit) => {
      const dispute = state.disputes.get(id);
      if (!dispute) throw missing(`No such dispute: '${id}'`, 'id');
      if (dispute.status !== 'lost' || amount >= goneOf(dispute)) {
        throw fail(400, 'Only a part of a lost dispute can come back.', { param: 'amount' });
      }
      moveFunds(dispute, true, amount);
      state.returnedOf.set(id, dispute.amount - goneOf(dispute) + amount);
      emit('charge.dispute.funds_reinstated', dispute);
      return dispute;
    });
  }

  // ---- Delivery of events ----

  /**
   * Delivers an event of the stand-in, whichever part of it made it, as the mode asks. Answers the
   * webhook's status, or null when the event did not leave.
   */
  async function route(event) {
    const mode = state.delivery;
    if (mode === 'drop') {
      state.events.push({ id: event.id, type: event.type, status: null, event, how: 'dropped' });
      return null;
    }
    if (mode === 'hold') {
      state.held.push({ event, how: 'held' });
      return null;
    }
    if (mode === 'reorder') {
      const at = state.held.findIndex((entry) => entry.how === 'reordered');
      if (at < 0) {
        state.held.push({ event, how: 'reordered' });
        return null;
      }
      const [late] = state.held.splice(at, 1);
      const status = await core.dispatch(event);
      await core.dispatch(late.event, late.how);
      return status;
    }
    const status = await core.dispatch(event);
    if (mode === 'repeat') await core.dispatch(event, 'repeated');
    return status;
  }

  /**
   * POST /mock/events { mode }, for every event of the stand-in from now on. Stripe promises
   * neither order nor "once": https://docs.stripe.com/webhooks, "Event ordering" and "Handle
   * duplicate events" (read 2026-12-22).
   * - `deliver` (the default): one at a time, before the call that caused them answers.
   * - `hold`: kept until `/mock/events/release`; `GET /mock/events/held` shows them.
   * - `drop`: never delivered.
   * - `repeat`: each delivered twice, the same event with a signature of its own.
   * - `reorder`: every second event goes before the one made just before it. One that still waits
   *   for its follower is held, and can be released.
   * Changing the mode sends nothing. `GET /mock/events` lists every delivery; those that are not
   * plain have `how`: `dropped`, `held` (released later), `repeated` (the second), `reordered`
   * (the late one). Answers `{ mode, held }`, `held` the number that waits.
   */
  function setDelivery(input) {
    only(input, ['mode']);
    state.delivery = oneOf(required(input, 'mode'), MODES, 'mode');
    return { mode: state.delivery, held: state.held.length };
  }

  /**
   * POST /mock/events/release { ids? } | { order?: 'made' | 'reversed' }: delivers held events one
   * at a time, whatever the mode is: those named, in the order they are named, or all of them.
   */
  async function release(input) {
    only(input, ['ids', 'order']);
    const order = oneOf(input.order, ['made', 'reversed'], 'order');
    const byId = new Map(state.held.map((entry) => [entry.event.id, entry]));
    let { ids } = input;
    if (ids === undefined) {
      ids = [...byId.keys()];
      if (order === 'reversed') ids.reverse();
    } else if (
      order !== undefined ||
      !Array.isArray(ids) ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => byId.has(id))
    ) {
      throw fail(400, 'ids must name held events, each once, and go without order.', {
        param: 'ids',
      });
    }
    state.held = state.held.filter((entry) => !ids.includes(entry.event.id));
    for (const id of ids) {
      const { event, how } = byId.get(id);
      await core.dispatch(event, how);
    }
    return { released: ids, held: state.held.length };
  }

  // ---- The stand-in's own ledger ----

  /**
   * GET /mock/ledger?customer=: `{ invoices }`, the one-off invoices of the customer (without
   * `customer` of all), oldest first, in minor units of the invoice's currency:
   * - `chargeId`: `metadata.chargeId` of the invoice, or null; `status`: that of the invoice;
   * - `mediaMinor`, `feeMinor`: its lines with `metadata.part` `advertising` and `fee`, without
   *   tax; `taxMinor`: its tax. What was billed, whether or not it was paid;
   * - `paidMinor`: paid through Stripe;
   * - `creditUsedMinor`: customer credit used, 0 once the invoice is void. Below 0 when the invoice
   *   collected an older debt too. The invoice is covered when `paidMinor + creditUsedMinor` is at
   *   least its total; one under the minimum, marked paid, is not;
   * - `refundedMinor`: refunds, pending ones too, but not failed or canceled ones, and what credit
   *   notes put on the customer's balance;
   * - `disputedMinor`: disputed money that is withdrawn now and did not come back. With `refundedMinor` it can be above
   *   what was paid: a customer may dispute what was refunded.
   */
  function ledger(req) {
    const query = new URL(req.url, 'http://stripe-mock.local').searchParams;
    const customer = query.get('customer');
    if (customer !== null) customerOf(customer);
    const invoices = [...state.invoices.values()].filter(
      (invoice) => core.isMine(invoice) && (customer === null || invoice.customer === customer),
    );
    return { invoices: invoices.map((invoice) => ledgerRow(core.invoiceOf(invoice.id))) };
  }

  function ledgerRow(invoice) {
    const lines = state.invoiceLines.get(invoice.id).map(({ line }) => line);
    const billed = (part) =>
      total(
        lines.filter((line) => line.metadata.part === part),
        (line) => line.amount,
      );
    const payment = paidPaymentOf(invoice);
    const { starting_balance: starting, ending_balance: ending } = invoice;
    const isSettled = ending !== null && invoice.status !== 'void';
    const toBalance = total(
      notesOf(invoice.id),
      (note) => note.total - total(note.refunds, (entry) => entry.amount_refunded),
    );
    const refunded = payment ? payment.amount_paid - unrefunded(payment) : 0;
    return {
      id: invoice.id,
      chargeId: invoice.metadata.chargeId ?? null,
      status: invoice.status,
      mediaMinor: billed('advertising'),
      feeMinor: billed('fee'),
      taxMinor: total(invoice.total_taxes, (tax) => tax.amount),
      paidMinor: payment?.amount_paid ?? 0,
      creditUsedMinor: isSettled ? Math.min(0, ending) - starting : 0,
      refundedMinor: refunded + toBalance,
      disputedMinor: payment ? withdrawn(payment) : 0,
    };
  }

  /** Answers a control request, or `undefined` when the route is not one of these. */
  async function control(req, path, input) {
    if (req.method === 'GET') {
      if (path === '/mock/ledger') return ledger(req);
      if (path === '/mock/events/held') return state.held.map((entry) => entry.event);
      return undefined;
    }
    if (req.method !== 'POST') return undefined;
    if (path === '/mock/events') return setDelivery(input);
    if (path === '/mock/events/release') return release(input);
    let m = path.match(/^\/mock\/customers\/([^/]+)\/next-(refund|credit-note)$/);
    if (m) return planNext(m[1], m[2], input);
    m = path.match(/^\/mock\/invoices\/([^/]+)\/(refund|credit-note|dispute)$/);
    if (m) {
      const act = {
        'credit-note': creditInDashboard,
        dispute: openDispute,
        refund: refundInDashboard,
      }[m[2]];
      return act(m[1], input);
    }
    m = path.match(/^\/mock\/refunds\/([^/]+)\/(succeed|fail|cancel)$/);
    if (m) return settleRefund(m[1], m[2], input);
    m = path.match(/^\/mock\/disputes\/([^/]+)\/return$/);
    if (m) return returnPart(m[1], input);
    m = path.match(/^\/mock\/disputes\/([^/]+)\/(escalate|win|lose|close)$/);
    return m ? decideDispute(m[1], m[2], input) : undefined;
  }

  return { api, control, route };
}
