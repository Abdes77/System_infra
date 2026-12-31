// The stand-in's one-off invoices (TADYS05a, SPEC Q41.527): drafts, lines, finalising with tax,
// balance and minimum, paying, voiding, invoice payments, saved cards and the stand-in's clock.
// `server.mjs` asks `api` and `control` first and answers everything they leave `undefined`.
// Credit notes, refunds, disputes, the delivery of events and the ledger are in `money-back.mjs`.
//
// Every route names the page it was written from and the date it was read. A parameter or a value
// the stand-in does not act on is refused, never ignored, so that code which needs it is not proven
// here by mistake.
//
// How it differs from Stripe, on purpose:
// - Only the events `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required` and
//   `invoice.voided` are sent (no `invoice.created`, `invoice.finalized`, `invoice.deleted`).
// - `auto_advance` is kept and answered; nothing is ever finalised or charged by itself.
// - Tax is the stand-in's one rate for every usable address, as in its Checkout.
// - Paying an invoice of a subscription here does not change the subscription; use
//   `/mock/subscriptions/:id/invoice` for that.
// - `hosted_invoice_url` has no page; `POST /mock/invoices/:id/pay` does what the customer does
//   there.
import { createMoneyBack } from './money-back.mjs';

/** An invoice shows its first lines; the rest are read page by page. */
const LINES_SHOWN = 10;

/**
 * https://docs.stripe.com/currencies, "Minimum charge amount by currency", in minor units (read
 * 2026-12-22).
 */
const MINIMUM = {
  usd: 50,
  aed: 200,
  ars: 50,
  aud: 50,
  brl: 50,
  cad: 50,
  chf: 50,
  cop: 50,
  czk: 1500,
  dkk: 250,
  eur: 50,
  gbp: 30,
  hkd: 400,
  huf: 17500,
  idr: 50,
  ils: 50,
  inr: 50,
  jpy: 50,
  krw: 50,
  mxn: 1000,
  myr: 200,
  nok: 300,
  nzd: 50,
  php: 50,
  pln: 200,
  ron: 200,
  rub: 50,
  sek: 300,
  sgd: 50,
  thb: 1000,
  zar: 50,
};
/**
 * For the others Stripe converts the minimum of the account's own currency; the stand-in has no
 * rates.
 */
const OTHER_MINIMUM = 50;

/**
 * https://docs.stripe.com/error-codes, the codes a card can be refused with (read 2026-12-22), and
 * a message for each.
 */
const CARD_ERRORS = {
  authentication_required: 'The payment requires authentication to proceed.',
  card_declined: 'Your card was declined.',
  expired_card: 'Your card has expired.',
  incorrect_cvc: "Your card's security code is incorrect.",
  processing_error: 'An error occurred while processing your card. Try again in a little bit.',
};

const ADDRESS = ['city', 'country', 'line1', 'line2', 'postal_code', 'state'];
const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

const clone = (value) => structuredClone(value);
/**
 * Half up to the whole minor unit (https://docs.stripe.com/tax/calculating, "Round tax amounts");
 * never -0.
 */
const halfUp = (value) => Math.round(value) + 0;
const fail = (status, message, more = {}) =>
  Object.assign(new Error(message), { status, type: 'invalid_request_error', ...more });

/** An object named by a parameter that does not exist: 400, unlike one named by the path (404). */
const noSuch = (what, id, param) =>
  fail(400, `No such ${what}: '${id}'`, { code: 'resource_missing', param });

// ---- Reading parameters (all of them text, from the form encoding) ----

/** Refuses what the route does not act on. */
function only(params, names) {
  for (const name of Object.keys(params)) {
    if (names.includes(name)) continue;
    throw fail(400, `The stand-in does not know the parameter: ${name}`, {
      code: 'parameter_unknown',
      param: name,
    });
  }
}
function required(params, name) {
  const value = params[name];
  if (value === undefined || value === '') {
    throw fail(400, `Missing required param: ${name}.`, { code: 'parameter_missing', param: name });
  }
  return value;
}
/** `undefined` when it is not given. */
function flag(value, param) {
  if (value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw fail(400, `Invalid boolean: ${value}`, { param });
}
function integer(value, param) {
  const number = /^-?\d+$/.test(String(value)) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number)) {
    throw fail(400, `Invalid integer: ${value}`, { code: 'parameter_invalid_integer', param });
  }
  return number;
}
function oneOf(value, allowed, param) {
  if (value !== undefined && !allowed.includes(value)) {
    throw fail(400, `Invalid ${param}: must be one of ${allowed.join(', ')}`, { param });
  }
  return value;
}
function currencyCode(value) {
  if (value === undefined) return undefined;
  const code = String(value).toLowerCase();
  if (!/^[a-z]{3}$/.test(code)) {
    throw fail(400, `Invalid currency: ${value}`, { param: 'currency' });
  }
  return code;
}
/** Metadata as posted onto what is there: an empty value unsets a key, an empty `metadata` all. */
function merged(metadata, posted) {
  if (posted === undefined) return metadata;
  if (posted === '') return {};
  if (typeof posted !== 'object') throw fail(400, 'Invalid object', { param: 'metadata' });
  const all = { ...metadata, ...posted };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== ''));
}
/** What `expand[]` asks for: only the payments of an invoice are known here. */
function expandOf(params) {
  const asked = params.expand ?? [];
  for (const name of asked) {
    if (name === 'payments') continue;
    throw fail(400, `This property cannot be expanded in the stand-in (${name}).`, {
      param: 'expand',
    });
  }
  return asked;
}

const addressOf = (input) =>
  input && typeof input === 'object'
    ? Object.fromEntries(ADDRESS.map((key) => [key, input[key] || null]))
    : null;
const isGiven = (address) => ADDRESS.some((key) => address?.[key]);

/**
 * Whether Stripe can tell the place of taxation: a known country, with a postal code in the United
 * States, a postal code or a state in Canada and India
 * (https://docs.stripe.com/tax/customer-locations, "Minimal address collection", read 2026-12-22).
 */
function isUsable(address) {
  const country = address?.country ?? '';
  if (!/^[A-Z]{2}$/.test(country)) return false;
  if (country === 'ZZ' || regions.of(country) === undefined) return false;
  if (country === 'US') return /^\d{5}(-?\d{4})?$/.test(address.postal_code ?? '');
  if (country === 'CA' || country === 'IN') return Boolean(address.postal_code || address.state);
  return true;
}

/**
 * The invoicing part of one stand-in. `core` is what it needs of the server:
 * - `state`: the server's maps; this part adds `invoiceLines`, `paymentMethods`, `nextPayment`
 *   and `confirmations`;
 * - `now()`, `send(type, object, previous?)`, `mockId(prefix)`, `base()` (the address in links),
 *   `taxRate`;
 * - `missing`, `customerOf`, `listPage`, `recordBalance`;
 * - `recall(req, params, path)`: the saved first answer of the request's idempotency key;
 * - `dispatch(event, how?)`: signs and delivers one event (for `money-back.mjs`).
 */
export function createInvoicing(core) {
  const { state, now, mockId, missing, customerOf, listPage } = core;
  Object.assign(state, {
    /** The lines of the invoices made here: `{ line, tax_behavior, tax_code }` by invoice id. */
    invoiceLines: new Map(),
    /** Saved cards by id; a removed one stays with `customer: null`. */
    paymentMethods: new Map(),
    /** What `/mock/customers/:id/next-payment` asked for, by customer id. */
    nextPayment: new Map(),
    /** The card that waits for the customer's confirmation, by invoice id. */
    confirmations: new Map(),
    /** The last refusal of a card by invoice id: `{ type, code, decline_code }`. */
    paymentErrors: new Map(),
  });
  let number = 0;

  // ---- Idempotency and events ----

  /**
   * Does the work of a request and then sends its events. With an idempotency key the first answer
   * is saved, errors included, and answered again (https://docs.stripe.com/api/idempotent_requests
   * and https://docs.stripe.com/error-low-level, read 2026-12-22): "Stripe saves the status code
   * and body of the first request [...] after endpoint execution begins". Refused parameters are
   * not saved: a route checks them before it calls this. All work is done without waiting, and the
   * answer is saved before the first event leaves, so no second request can meet a half-done one.
   */
  async function once(req, params, path, work) {
    const seen = core.recall(req, params, path);
    if (seen) {
      if (seen.error) throw fail(seen.error.status, seen.error.message, seen.error);
      return clone(seen.answer);
    }
    const key = req.headers['idempotency-key'];
    if (key && key.length > 255) {
      throw fail(400, 'Idempotency keys can be up to 255 characters long.');
    }
    const { answer, error, events } = perform(work);
    // A refusal planned as a conflict or a rate limit is not kept (`next-refund`).
    if (key && !error?.isUnsaved) {
      const { type, code, param, decline_code, status, message } = error ?? {};
      state.idempotency.set(key, {
        fingerprint: core.fingerprint(req, params, path),
        at: now(),
        ...(error
          ? { error: { type, code, param, decline_code, status, message } }
          : { answer: clone(answer) }),
      });
    }
    return deliver({ answer, error, events });
  }

  /** Runs `work(emit)`: its answer or its refusal, and the events it caused, as they were then. */
  function perform(work) {
    const events = [];
    const emit = (type, object, previous) => events.push([type, clone(object), previous]);
    try {
      return { answer: clone(work(emit)), events };
    } catch (error) {
      if (!error.status) throw error;
      return { error, events };
    }
  }

  async function deliver({ answer, error, events }) {
    for (const [type, object, previous] of events) await core.send(type, object, previous);
    if (error) throw error;
    return answer;
  }

  // ---- Customer balance ----

  /**
   * "A balance in a given currency only applies to invoices in that same currency"
   * (https://docs.stripe.com/invoicing/customer/balance,
   * https://docs.stripe.com/invoicing/multi-currency-customers, read 2026-12-22): `balance` is that
   * of the customer's own currency, `invoice_credit_balance` holds the others.
   */
  const isOwnCurrency = (customer, currency) =>
    !customer.currency || customer.currency === currency;
  const balanceOf = (customer, currency) =>
    isOwnCurrency(customer, currency)
      ? customer.balance
      : (customer.invoice_credit_balance?.[currency] ?? 0);

  /** Answers the entry it made, or `undefined` for no amount. */
  function moveBalance(invoice, amount, type) {
    if (amount === 0) return undefined;
    const customer = customerOf(invoice.customer);
    const { currency } = invoice;
    const ending = balanceOf(customer, currency) + amount;
    if (isOwnCurrency(customer, currency)) customer.balance = ending;
    else {
      customer.invoice_credit_balance = { ...customer.invoice_credit_balance, [currency]: ending };
    }
    const entry = core.recordBalance(customer, { amount, currency, type, invoice: invoice.id });
    entry.ending_balance = ending;
    return entry;
  }

  // ---- Cards ----

  /** https://docs.stripe.com/api/payment_methods/object (read 2026-12-22). */
  function cardObject(customerId, input = {}) {
    return {
      id: input.id ?? mockId('pm'),
      object: 'payment_method',
      allow_redisplay: 'unspecified',
      billing_details: {
        address: addressOf(input.address ?? {}),
        email: null,
        name: null,
        phone: null,
        tax_id: null,
      },
      card: {
        brand: input.brand ?? 'visa',
        checks: {
          address_line1_check: null,
          address_postal_code_check: null,
          cvc_check: 'pass',
        },
        country: input.country ?? 'SE',
        display_brand: input.brand ?? 'visa',
        exp_month: input.exp_month ?? 12,
        exp_year: input.exp_year ?? 2034,
        fingerprint: 'mockFingerprint',
        funding: 'credit',
        generated_from: null,
        last4: input.last4 ?? '4242',
        networks: { available: [input.brand ?? 'visa'], preferred: null },
        three_d_secure_usage: { supported: true },
        wallet: null,
      },
      created: input.created ?? now(),
      customer: customerId,
      livemode: false,
      metadata: {},
      type: 'card',
    };
  }

  const subscriptionsOf = (customerId) =>
    [...state.subscriptions.values()].filter((sub) => sub.customer === customerId);

  /**
   * The cards of a customer. Every subscription of the stand-in's Checkout names the same card id
   * (from its fixture), which so belongs to each customer with such a subscription.
   */
  function cardsOf(customerId) {
    const cards = [...state.paymentMethods.values()].filter((pm) => pm.customer === customerId);
    for (const sub of subscriptionsOf(customerId)) {
      const id = sub.default_payment_method;
      if (!id || state.paymentMethods.has(id) || cards.some((card) => card.id === id)) continue;
      cards.push(cardObject(customerId, { id, created: sub.created }));
    }
    return cards;
  }

  function cardOrRefuse(customerId, id, param) {
    const card = cardsOf(customerId).find((pm) => pm.id === id);
    if (!card) throw noSuch('PaymentMethod', id, param);
    return card;
  }

  /**
   * The customer with the fields Stripe always answers and the stand-in's older routes leave out.
   */
  function completeCustomer(customer) {
    customer.invoice_settings ??= {
      custom_fields: null,
      default_payment_method: null,
      footer: null,
      rendering_options: null,
    };
    customer.shipping ??= null;
    return customer;
  }
  const defaultCardOf = (customer) => customer.invoice_settings?.default_payment_method ?? null;

  // ---- Invoices ----

  const isMine = (invoice) => state.invoiceLines.has(invoice.id);

  /** The invoice of the path, as it is now. */
  function invoiceOf(id) {
    const invoice = state.invoices.get(id);
    if (!invoice) throw missing(`No such invoice: '${id}'`, 'invoice');
    return refresh(invoice);
  }

  /**
   * The address Stripe Tax goes by: shipping, then billing, then the most specific default card.
   * One that is there but cannot be used is an error, not a reason to take the next
   * (https://docs.stripe.com/tax/customer-locations, "Customer v1", read 2026-12-22).
   */
  function hasTaxLocation(invoice, customer) {
    for (const address of [customer.shipping?.address, customer.address]) {
      if (isGiven(address)) return isUsable(address);
    }
    const cards = cardsOf(customer.id);
    const id = invoice.default_payment_method ?? defaultCardOf(customer);
    return isUsable(cards.find((card) => card.id === id)?.billing_details.address);
  }

  /** Tax of the lines of one behaviour: rounded once, over their sum, then shared out to them. */
  function taxOf(entries, factor, behavior) {
    let sum = 0;
    let before = 0;
    for (const { line } of entries) {
      sum += line.amount;
      const amount = halfUp(sum * factor) - before;
      before += amount;
      line.taxes = [taxObject(amount, line.amount, behavior)];
    }
    return entries.length === 0 ? null : taxObject(before, sum, behavior);
  }
  const taxObject = (amount, base, behavior) => ({
    amount,
    tax_behavior: behavior,
    tax_rate_details: { tax_rate: 'txr_mock' },
    taxability_reason: 'standard_rated',
    taxable_amount: behavior === 'inclusive' ? base - amount : base,
    type: 'tax_rate_details',
  });

  /**
   * A draft follows its customer, its lines and the balance until it is finalised
   * (https://docs.stripe.com/api/invoices/object: `customer_address`, `customer_email`,
   * `customer_name`, `starting_balance`, read 2026-12-22). Any other invoice stays as it is.
   */
  function refresh(invoice) {
    if (invoice.status !== 'draft' || !isMine(invoice)) return invoice;
    const customer = customerOf(invoice.customer);
    const entries = state.invoiceLines.get(invoice.id);
    const { enabled } = invoice.automatic_tax;
    const located = enabled && hasTaxLocation(invoice, customer);
    const taxed = { exclusive: null, inclusive: null };
    for (const { line } of entries) line.taxes = [];
    if (located) {
      const inclusive = entries.filter((entry) => entry.tax_behavior === 'inclusive');
      const exclusive = entries.filter((entry) => entry.tax_behavior !== 'inclusive');
      const rate = core.taxRate;
      taxed.exclusive = taxOf(exclusive, rate, 'exclusive');
      taxed.inclusive = taxOf(inclusive, rate / (1 + rate), 'inclusive');
    }
    const subtotal = entries.reduce((sum, { line }) => sum + line.amount, 0);
    const excluding = subtotal - (taxed.inclusive?.amount ?? 0);
    const total = subtotal + (taxed.exclusive?.amount ?? 0);
    const starting = balanceOf(customer, invoice.currency);
    const due = Math.max(0, total + starting);
    return Object.assign(invoice, {
      customer_address: clone(customer.address ?? null),
      customer_email: customer.email ?? null,
      customer_name: customer.name ?? null,
      customer_shipping: clone(customer.shipping ?? null),
      automatic_tax: {
        disabled_reason: null,
        enabled,
        liability: enabled ? { type: 'self' } : null,
        provider: enabled ? 'stripe' : null,
        status: enabled ? (located ? 'complete' : 'requires_location_inputs') : null,
      },
      lines: {
        object: 'list',
        data: entries.slice(0, LINES_SHOWN).map(({ line }) => line),
        has_more: entries.length > LINES_SHOWN,
        total_count: entries.length,
        url: `/v1/invoices/${invoice.id}/lines`,
      },
      subtotal,
      subtotal_excluding_tax: excluding,
      total,
      total_excluding_tax: excluding,
      total_taxes: [taxed.exclusive, taxed.inclusive].filter(Boolean),
      starting_balance: starting,
      amount_due: due,
      amount_remaining: due,
    });
  }

  /** The answer for an invoice, with its payments when `expand[]=payments` asks for them. */
  function answerOf(invoice, expand = []) {
    if (!expand.includes('payments')) return invoice;
    return {
      ...invoice,
      payments: {
        ...listPage(paymentsOf(invoice.id), { limit: 10 }, '/v1/invoice_payments', 'payment'),
        total_count: paymentsOf(invoice.id).length,
      },
    };
  }

  /** https://docs.stripe.com/api/invoices/create, the invoice of its response (read 2026-12-22). */
  function newInvoice(customer, input) {
    const at = now();
    return {
      id: mockId('in'),
      object: 'invoice',
      account_country: 'US',
      account_name: 'Stripe stand-in',
      account_tax_ids: null,
      amount_due: 0,
      amount_overpaid: 0,
      amount_paid: 0,
      amount_remaining: 0,
      amount_shipping: 0,
      application: null,
      attempt_count: 0,
      attempted: false,
      auto_advance: input.auto_advance,
      automatic_tax: { enabled: input.automatic_tax },
      automatically_finalizes_at: null,
      billing_reason: 'manual',
      collection_method: 'charge_automatically',
      created: at,
      currency: input.currency ?? customer.currency ?? 'usd',
      custom_fields: null,
      customer: customer.id,
      customer_address: null,
      customer_email: null,
      customer_name: null,
      customer_phone: null,
      customer_shipping: null,
      customer_tax_exempt: 'none',
      customer_tax_ids: [],
      default_payment_method: input.default_payment_method ?? null,
      default_source: null,
      default_tax_rates: [],
      description: input.description ?? null,
      discounts: [],
      due_date: null,
      effective_at: null,
      ending_balance: null,
      footer: input.footer ?? null,
      from_invoice: null,
      hosted_invoice_url: null,
      invoice_pdf: null,
      issuer: { type: 'self' },
      last_finalization_error: null,
      latest_revision: null,
      lines: null,
      livemode: false,
      metadata: input.metadata,
      next_payment_attempt: null,
      number: null,
      on_behalf_of: null,
      parent: null,
      payment_settings: {
        default_mandate: null,
        payment_method_options: null,
        payment_method_types: null,
      },
      period_end: at,
      period_start: at,
      post_payment_credit_notes_amount: 0,
      pre_payment_credit_notes_amount: 0,
      receipt_number: null,
      shipping_cost: null,
      shipping_details: null,
      starting_balance: 0,
      statement_descriptor: null,
      status: 'draft',
      status_transitions: {
        finalized_at: null,
        marked_uncollectible_at: null,
        paid_at: null,
        voided_at: null,
      },
      subtotal: 0,
      subtotal_excluding_tax: 0,
      test_clock: null,
      total: 0,
      total_discount_amounts: [],
      total_excluding_tax: 0,
      total_taxes: [],
      webhooks_delivered_at: at,
    };
  }

  /** The fields an update may name, read and checked; `undefined` where it does not name them. */
  function fieldsOf(params) {
    const text = (name) => (params[name] === undefined ? undefined : params[name] || null);
    if (params.automatic_tax !== undefined) {
      if (params.automatic_tax?.enabled === undefined) {
        throw fail(400, 'Missing required param: automatic_tax[enabled].', {
          code: 'parameter_missing',
          param: 'automatic_tax[enabled]',
        });
      }
      only(params.automatic_tax, ['enabled']);
    }
    merged({}, params.metadata);
    return {
      auto_advance: flag(params.auto_advance, 'auto_advance'),
      automatic_tax: flag(params.automatic_tax?.enabled, 'automatic_tax[enabled]'),
      default_payment_method: text('default_payment_method'),
      description: text('description'),
      footer: text('footer'),
    };
  }

  /**
   * POST /v1/invoices
   * https://docs.stripe.com/api/invoices/create (read 2026-12-22): "creates a draft invoice for a
   * given customer"; an unknown customer is an error; `auto_advance` is false unless given. Only
   * `collection_method=charge_automatically`; there are never pending invoice items here, so both
   * values of `pending_invoice_items_behavior` make an empty draft.
   */
  function create(req, params, path) {
    only(params, [
      'auto_advance',
      'automatic_tax',
      'collection_method',
      'currency',
      'customer',
      'default_payment_method',
      'description',
      'expand',
      'footer',
      'metadata',
      'pending_invoice_items_behavior',
    ]);
    const customerId = required(params, 'customer');
    oneOf(params.collection_method, ['charge_automatically'], 'collection_method');
    oneOf(
      params.pending_invoice_items_behavior,
      ['exclude', 'include'],
      'pending_invoice_items_behavior',
    );
    const currency = currencyCode(params.currency);
    const fields = fieldsOf(params);
    const expand = expandOf(params);
    return once(req, params, path, () => {
      const customer = state.customers.get(customerId);
      if (!customer) throw noSuch('customer', customerId, 'customer');
      if (fields.default_payment_method) {
        cardOrRefuse(customer.id, fields.default_payment_method, 'default_payment_method');
      }
      const invoice = newInvoice(customer, {
        ...fields,
        auto_advance: fields.auto_advance ?? false,
        automatic_tax: fields.automatic_tax ?? false,
        currency,
        metadata: merged({}, params.metadata),
      });
      state.invoices.set(invoice.id, invoice);
      state.invoiceLines.set(invoice.id, []);
      return answerOf(refresh(invoice), expand);
    });
  }

  /**
   * POST /v1/invoices/:id
   * https://docs.stripe.com/api/invoices/update,
   * https://docs.stripe.com/invoicing/invoice-edits?testing-method=with-code and
   * https://docs.stripe.com/error-codes `invoice_not_editable` (read 2026-12-22): a draft can be
   * changed; of an open or uncollectible invoice `description` and `footer` can, but no amount, tax
   * or customer field. `metadata` can always be changed; `auto_advance` and the default card until
   * it is paid or void.
   */
  function update(req, params, path, id) {
    only(params, [
      'auto_advance',
      'automatic_tax',
      'default_payment_method',
      'description',
      'expand',
      'footer',
      'metadata',
    ]);
    const fields = fieldsOf(params);
    const expand = expandOf(params);
    return once(req, params, path, () => {
      const invoice = invoiceOf(id);
      const named = Object.keys(fields).filter((name) => fields[name] !== undefined);
      const isOver = invoice.status === 'paid' || invoice.status === 'void';
      const isFixed = invoice.status !== 'draft' && named.includes('automatic_tax');
      if (isFixed || (isOver && named.length > 0))
        throw notEditable(isFixed ? 'automatic_tax' : named[0]);
      if (fields.default_payment_method) {
        cardOrRefuse(invoice.customer, fields.default_payment_method, 'default_payment_method');
      }
      for (const name of named) {
        if (name === 'automatic_tax') invoice.automatic_tax = { enabled: fields.automatic_tax };
        else invoice[name] = fields[name];
      }
      invoice.metadata = merged(invoice.metadata, params.metadata);
      return answerOf(refresh(invoice), expand);
    });
  }
  const notEditable = (param) =>
    fail(400, 'This invoice is no longer editable', { code: 'invoice_not_editable', param });

  /**
   * DELETE /v1/invoices/:id
   * https://docs.stripe.com/api/invoices/delete (read 2026-12-22): only a one-off draft; "this
   * cannot be undone"; deleting it again is an error. Afterwards nothing of it can be read. No
   * idempotency key.
   */
  function remove(id) {
    const invoice = invoiceOf(id);
    if (invoice.status !== 'draft' || invoice.parent) {
      throw fail(400, 'You can only delete one-off draft invoices. Void this invoice instead.');
    }
    state.invoices.delete(id);
    state.invoiceLines.delete(id);
    return { id, object: 'invoice', deleted: true };
  }

  /**
   * GET /v1/invoices/:id/lines
   * https://docs.stripe.com/api/invoice-line-item/retrieve (read 2026-12-22); the order is that of
   * `lines` in https://docs.stripe.com/api/invoices/object: items added to a draft in the order
   * they were added.
   */
  function linesOf(id, params) {
    only(params, ['limit', 'starting_after']);
    invoiceOf(id);
    const lines = state.invoiceLines.get(id).map(({ line }) => line);
    const url = `/v1/invoices/${id}/lines`;
    // `listPage` answers the last made first when the times are the same: turned round, the first.
    const turned = lines.map((line) => ({ created: 0, id: line.id, line })).reverse();
    const page = listPage(turned, params, url, 'line item');
    return { ...page, data: page.data.map(({ line }) => line), total_count: lines.length };
  }

  /**
   * POST /v1/invoiceitems with `invoice`
   * https://docs.stripe.com/api/invoiceitems/create and
   * https://docs.stripe.com/api/invoice-line-item/object (read 2026-12-22): "You can only add
   * invoice items to draft invoices and there is a maximum of 250 items per invoice"; else
   * `invoice_not_editable` (https://docs.stripe.com/error-codes). Only a bare `amount`, which may
   * be 0 or negative. The line takes over description, period and metadata of the item.
   */
  function addItem(req, params, path) {
    only(params, [
      'amount',
      'currency',
      'customer',
      'description',
      'invoice',
      'metadata',
      'period',
      'tax_behavior',
      'tax_code',
    ]);
    const invoiceId = required(params, 'invoice');
    const amount = integer(required(params, 'amount'), 'amount');
    const currency = currencyCode(params.currency);
    oneOf(params.tax_behavior, ['exclusive', 'inclusive', 'unspecified'], 'tax_behavior');
    if (params.tax_code !== undefined && !/^txcd_\d{8}$/.test(params.tax_code)) {
      throw noSuch('tax code', params.tax_code, 'tax_code');
    }
    const metadata = merged({}, params.metadata);
    const period = params.period && {
      end: integer(params.period.end, 'period[end]'),
      start: integer(params.period.start, 'period[start]'),
    };
    return once(req, params, path, () => {
      const invoice = state.invoices.get(invoiceId);
      if (!invoice) throw noSuch('invoice', invoiceId, 'invoice');
      if (invoice.status !== 'draft' || !isMine(invoice)) throw notEditable('invoice');
      if (params.customer !== undefined && params.customer !== invoice.customer) {
        throw fail(400, 'The invoice belongs to another customer.', { param: 'customer' });
      }
      if (currency !== undefined && currency !== invoice.currency) {
        throw fail(400, `The currency of the invoice is ${invoice.currency}, not ${currency}.`, {
          param: 'currency',
        });
      }
      const entries = state.invoiceLines.get(invoice.id);
      if (entries.length >= 250) throw fail(400, 'An invoice can have at most 250 items.');
      const at = now();
      const item = {
        id: mockId('ii'),
        object: 'invoiceitem',
        amount,
        currency: invoice.currency,
        customer: invoice.customer,
        date: at,
        description: params.description || null,
        discountable: true,
        discounts: [],
        invoice: invoice.id,
        livemode: false,
        metadata,
        parent: null,
        period: period ?? { end: at, start: at },
        pricing: null,
        proration: false,
        quantity: 1,
        quantity_decimal: '1',
        tax_rates: [],
        test_clock: null,
      };
      const line = {
        id: mockId('il'),
        object: 'line_item',
        amount,
        currency: item.currency,
        description: item.description,
        discount_amounts: [],
        discountable: true,
        discounts: [],
        invoice: invoice.id,
        livemode: false,
        metadata: clone(metadata),
        parent: {
          type: 'invoice_item_details',
          invoice_item_details: {
            invoice_item: item.id,
            proration: false,
            proration_details: { credited_items: null },
            subscription: null,
          },
          subscription_item_details: null,
        },
        period: clone(item.period),
        pretax_credit_amounts: [],
        pricing: null,
        quantity: 1,
        quantity_decimal: '1',
        subtotal: amount,
        taxes: [],
      };
      entries.push({
        line,
        tax_behavior: params.tax_behavior ?? 'unspecified',
        tax_code: params.tax_code ?? null,
      });
      return item;
    });
  }

  /**
   * POST /v1/invoices/:id/finalize
   * https://docs.stripe.com/api/invoices/finalize,
   * https://docs.stripe.com/invoicing/integration/workflow-transitions,
   * https://docs.stripe.com/invoicing/customer/balance, https://docs.stripe.com/currencies,
   * https://docs.stripe.com/tax/customer-locations (read 2026-12-22).
   * - Automatic tax without a usable address: 400 `customer_tax_location_invalid`, the invoice
   *   stays a draft and can be finalised once the address is corrected.
   * - The customer's balance in the invoice's currency is used up first; a debit is added.
   * - "If no amount is due after the customer's credit balance is applied, or the amount due is
   *   less than the minimum charge amount", it is marked paid; the too small amount becomes a debit
   *   on the balance (`invoice_too_small`). So `ending_balance - starting_balance` is the total.
   * - Otherwise it is `open` with one open default payment
   *   (https://docs.stripe.com/api/invoice-payment/object).
   */
  function finalize(req, params, path, id) {
    only(params, ['auto_advance', 'expand']);
    const autoAdvance = flag(params.auto_advance, 'auto_advance');
    const expand = expandOf(params);
    return once(req, params, path, (emit) => {
      const invoice = invoiceOf(id);
      if (invoice.status !== 'draft') {
        throw fail(
          400,
          "This invoice is already finalized, you can't re-finalize a non-draft invoice.",
        );
      }
      if (!isMine(invoice)) throw fail(400, 'The stand-in cannot finalize a planted draft.');
      if (invoice.automatic_tax.status === 'requires_location_inputs') {
        const error = fail(
          400,
          "The customer's location isn't recognized. Set a valid customer address in order to automatically calculate tax.",
          { code: 'customer_tax_location_invalid' },
        );
        const { type, code, message } = error;
        invoice.last_finalization_error = { type, code, message };
        throw error;
      }
      const at = now();
      number += 1;
      if (autoAdvance !== undefined) invoice.auto_advance = autoAdvance;
      const link = `${core.base()}/invoice/${id}`;
      Object.assign(invoice, {
        effective_at: at,
        hosted_invoice_url: link,
        invoice_pdf: `${link}/pdf`,
        last_finalization_error: null,
        number: `MOCKINV-${String(number).padStart(4, '0')}`,
        status: 'open',
      });
      invoice.status_transitions.finalized_at = at;
      settleBalance(invoice);
      if (invoice.amount_due > 0) openPayment(invoice);
      else {
        invoice.attempted = true;
        markPaid(invoice, emit);
      }
      return answerOf(invoice, expand);
    });
  }

  /** Uses the balance for an invoice being finalised; sets what is due and the ending balance. */
  function settleBalance(invoice) {
    const { total, starting_balance: starting } = invoice;
    const left = total + starting;
    const isTooSmall = left > 0 && left < (MINIMUM[invoice.currency] ?? OTHER_MINIMUM);
    const due = isTooSmall ? 0 : Math.max(0, left);
    const ending = isTooSmall ? left : Math.min(0, left);
    // The credit that was there goes first; the rest of the change is the amount too small to
    // charge.
    const small = isTooSmall ? total - Math.min(total, Math.max(0, -starting)) : 0;
    moveBalance(invoice, ending - starting - small, 'applied_to_invoice');
    moveBalance(invoice, small, 'invoice_too_small');
    Object.assign(invoice, { amount_due: due, amount_remaining: due, ending_balance: ending });
  }

  // ---- Payments ----

  const paymentsOf = (invoiceId) =>
    [...state.invoicePayments.values()].filter((payment) => payment.invoice === invoiceId);

  /**
   * https://docs.stripe.com/api/invoice-payment/object (read 2026-12-22): `amount_paid` is null
   * until it is `paid`.
   */
  function openPayment(invoice) {
    const payment = {
      id: mockId('inpay'),
      object: 'invoice_payment',
      amount_paid: null,
      amount_requested: invoice.amount_remaining,
      created: now(),
      currency: invoice.currency,
      invoice: invoice.id,
      is_default: true,
      livemode: false,
      payment: { type: 'payment_intent', payment_intent: mockId('pi') },
      status: 'open',
      status_transitions: { canceled_at: null, paid_at: null },
    };
    state.invoicePayments.set(payment.id, payment);
    return payment;
  }
  const openPaymentOf = (invoice) => paymentsOf(invoice.id).find((p) => p.status === 'open');

  function cancelPayment(invoice) {
    const payment = openPaymentOf(invoice);
    if (!payment) return;
    payment.status = 'canceled';
    payment.status_transitions.canceled_at = now();
  }

  function markPaid(invoice, emit) {
    const at = now();
    state.confirmations.delete(invoice.id);
    state.paymentErrors.delete(invoice.id);
    Object.assign(invoice, {
      amount_paid: invoice.amount_due,
      amount_remaining: 0,
      next_payment_attempt: null,
      status: 'paid',
      status_transitions: { ...invoice.status_transitions, paid_at: at },
    });
    emit('invoice.paid', invoice);
  }

  /** One attempt to charge `cardId`. `present`: the customer is there and can confirm. */
  function charge(invoice, cardId, present, emit) {
    const plan = state.nextPayment.get(invoice.customer);
    state.nextPayment.delete(invoice.customer);
    invoice.attempted = true;
    // Attempts asked for by API after the first are not counted
    // (https://docs.stripe.com/api/invoices/object).
    invoice.attempt_count ||= 1;
    const payment = openPaymentOf(invoice) ?? openPayment(invoice);
    if (plan?.fail) {
      state.confirmations.delete(invoice.id);
      const error = { type: 'card_error', code: plan.fail, decline_code: plan.decline_code };
      state.paymentErrors.set(invoice.id, error);
      emit('invoice.payment_failed', invoice);
      throw fail(402, CARD_ERRORS[plan.fail], error);
    }
    if (!present && (plan?.confirm || state.confirmations.get(invoice.id) === cardId)) {
      state.confirmations.set(invoice.id, cardId);
      state.paymentErrors.delete(invoice.id);
      emit('invoice.payment_action_required', invoice);
      emit('invoice.payment_failed', invoice);
      throw fail(
        402,
        'This payment requires additional user action before it can be completed successfully. Payment can be completed using the PaymentIntent associated with the invoice.',
        { type: 'card_error', code: 'invoice_payment_intent_requires_action' },
      );
    }
    payment.status = 'paid';
    payment.amount_paid = invoice.amount_remaining;
    payment.status_transitions.paid_at = now();
    const { payment_intent: intent } = payment.payment;
    const id = intent.replace(/^pi_/, 'ch_');
    core.addCharge({ id, amount: payment.amount_paid, at: now(), intent, invoice });
    markPaid(invoice, emit);
  }

  /**
   * https://docs.stripe.com/invoicing/overview, "Invoice statuses" (read 2026-12-22): paid and void
   * are terminal.
   */
  function refuseUnpayable(invoice) {
    if (invoice.status === 'open' || invoice.status === 'uncollectible') return;
    if (invoice.status === 'paid') throw fail(400, 'Invoice is already paid');
    if (invoice.status === 'draft') {
      throw fail(400, 'This invoice is a draft; finalize it before you pay it.');
    }
    throw fail(400, 'This invoice is void and can no longer be paid.');
  }

  /**
   * POST /v1/invoices/:id/pay
   * https://docs.stripe.com/api/invoices/pay,
   * https://docs.stripe.com/invoicing/integration/workflow-transitions,
   * https://docs.stripe.com/error-codes, https://docs.stripe.com/api/errors,
   * https://docs.stripe.com/api/events/types,
   * https://docs.stripe.com/billing/subscriptions/webhooks (read 2026-12-22).
   * - The card must belong to the invoice's customer; without one given: the default card of the
   *   invoice, else of its subscription, else of the customer
   *   (https://docs.stripe.com/api/invoices/object, `default_payment_method`); without any, an
   *   error and `invoice.payment_failed` ("lack of a stored payment method").
   * - A declined card: 402, `card_error`, the code of the refusal; the invoice stays open.
   * - A payment that needs the customer: `invoice_payment_intent_requires_action`, with
   *   `invoice.payment_action_required` and `invoice.payment_failed` (its PaymentIntent is then
   *   `requires_action`). The same card asks again until the customer confirms
   *   (`POST /mock/invoices/:id/pay`); another card may pay.
   * - `paid_out_of_band=true` marks it paid without a charge; its open payment is canceled.
   * - A draft cannot be paid: "If an invoice isn't finalized, you can't collect payment."
   */
  function pay(req, params, path, id) {
    only(params, ['expand', 'off_session', 'paid_out_of_band', 'payment_method']);
    // On session, too, Stripe answers that the customer has to act: only the hosted page confirms.
    flag(params.off_session, 'off_session');
    const outOfBand = flag(params.paid_out_of_band, 'paid_out_of_band');
    const expand = expandOf(params);
    return once(req, params, path, (emit) => {
      const invoice = invoiceOf(id);
      refuseUnpayable(invoice);
      if (outOfBand) {
        cancelPayment(invoice);
        markPaid(invoice, emit);
        return answerOf(invoice, expand);
      }
      const customer = customerOf(invoice.customer);
      const ofSubscription = state.subscriptions.get(
        invoice.parent?.subscription_details?.subscription,
      )?.default_payment_method;
      const cardId =
        params.payment_method ??
        invoice.default_payment_method ??
        ofSubscription ??
        defaultCardOf(customer);
      if (!cardId) {
        invoice.attempted = true;
        invoice.attempt_count ||= 1;
        emit('invoice.payment_failed', invoice);
        throw fail(
          400,
          'This customer has no attached payment source or default payment method. Please consider adding a default payment method.',
          { code: 'resource_missing' },
        );
      }
      cardOrRefuse(customer.id, cardId, 'payment_method');
      charge(invoice, cardId, false, emit);
      return answerOf(invoice, expand);
    });
  }

  /**
   * POST /v1/invoices/:id/void
   * https://docs.stripe.com/api/invoices/void, https://docs.stripe.com/invoicing/overview "Void
   * invoices" and https://docs.stripe.com/invoicing/customer/balance (read 2026-12-22): only an
   * open or uncollectible invoice; terminal; its open payment is canceled, and the balance it had
   * used is given back (`unapplied_from_invoice`).
   */
  function voidInvoice(req, params, path, id) {
    only(params, ['expand']);
    const expand = expandOf(params);
    return once(req, params, path, (emit) => {
      const invoice = invoiceOf(id);
      if (invoice.status !== 'open' && invoice.status !== 'uncollectible') {
        throw fail(
          400,
          `You can only void an open or uncollectible invoice; this one is ${invoice.status}.`,
        );
      }
      const used = (invoice.ending_balance ?? 0) - (invoice.starting_balance ?? 0);
      moveBalance(invoice, -used, 'unapplied_from_invoice');
      cancelPayment(invoice);
      state.confirmations.delete(invoice.id);
      invoice.status = 'void';
      invoice.next_payment_attempt = null;
      invoice.status_transitions = { ...invoice.status_transitions, voided_at: now() };
      emit('invoice.voided', invoice);
      return answerOf(invoice, expand);
    });
  }

  /**
   * The PaymentIntent of a payment: https://docs.stripe.com/api/payment_intents/object,
   * https://docs.stripe.com/payments/paymentintents/lifecycle and
   * https://docs.stripe.com/billing/subscriptions/webhooks (read 2026-12-22): `requires_action`
   * while the customer has to confirm; after a refusal `requires_payment_method` again, with
   * `last_payment_error`.
   */
  function intentOf({ status, invoice, payment, ...entry }) {
    const statusOf = {
      paid: 'succeeded',
      canceled: 'canceled',
      open: state.confirmations.has(invoice) ? 'requires_action' : 'requires_payment_method',
    };
    const error = status === 'open' && state.paymentErrors.get(invoice);
    return {
      id: payment.payment_intent,
      object: 'payment_intent',
      amount: entry.amount_requested,
      currency: entry.currency,
      last_payment_error: error
        ? {
            type: error.type,
            code: error.code,
            ...(error.decline_code && { decline_code: error.decline_code }),
          }
        : null,
      status: statusOf[status],
    };
  }

  /**
   * GET /v1/invoice_payments?invoice=&payment[type]=payment_intent&payment[payment_intent]=&status=
   * https://docs.stripe.com/api/invoice-payment/list (read 2026-12-22). `expand[]` takes
   * `data.payment.payment_intent` (https://docs.stripe.com/api/expanding_objects). `created` is taken
   * and narrows nothing here: whoever sends it looks through the answer itself.
   */
  function listPayments(params) {
    only(params, ['created', 'expand', 'invoice', 'limit', 'payment', 'starting_after', 'status']);
    const expand = params.expand ?? [];
    for (const name of expand) oneOf(name, ['data.payment.payment_intent'], 'expand');
    oneOf(params.status, ['canceled', 'open', 'paid'], 'status');
    const { payment } = params;
    if (payment !== undefined) {
      if (payment.type === undefined) {
        throw fail(400, 'Missing required param: payment[type].', {
          code: 'parameter_missing',
          param: 'payment[type]',
        });
      }
      oneOf(payment.type, ['charge', 'payment_intent'], 'payment[type]');
      only(payment, ['payment_intent', 'type']);
    }
    const items = [...state.invoicePayments.values()].filter(
      (entry) =>
        (params.invoice === undefined || entry.invoice === params.invoice) &&
        (params.status === undefined || entry.status === params.status) &&
        (payment === undefined || entry.payment.type === payment.type) &&
        (payment?.payment_intent === undefined ||
          entry.payment.payment_intent === payment.payment_intent),
    );
    // An id that neither exists nor is named by a payment is refused.
    if (items.length === 0 && params.invoice !== undefined && !state.invoices.has(params.invoice)) {
      throw missing(`No such invoice: '${params.invoice}'`, 'invoice');
    }
    const page = listPage(items, params, '/v1/invoice_payments', 'invoice payment');
    if (expand.length === 0) return page;
    const expanded = (entry) => ({
      ...entry,
      payment: { ...entry.payment, payment_intent: intentOf(entry) },
    });
    return { ...page, data: page.data.map(expanded) };
  }

  // ---- Default cards, address ----

  /**
   * POST /v1/customers/:id with `address`, `shipping` or `invoice_settings[default_payment_method]`
   * https://docs.stripe.com/api/customers/update, https://docs.stripe.com/api/customers/object
   * (read 2026-12-22): an empty value unsets; the default card must be the customer's own. The
   * server's own route does the rest and answers.
   */
  function updateCustomer(id, params) {
    const customer = state.customers.get(id);
    if (!customer) return;
    completeCustomer(customer);
    const settings = params.invoice_settings;
    if (settings !== undefined) only(settings, ['default_payment_method']);
    const cardId = settings?.default_payment_method;
    if (cardId) cardOrRefuse(id, cardId, 'invoice_settings[default_payment_method]');
    if (cardId !== undefined) customer.invoice_settings.default_payment_method = cardId || null;
    if (params.address !== undefined) customer.address = addressOf(params.address);
    if (params.shipping !== undefined) {
      customer.shipping = params.shipping
        ? {
            address: addressOf(params.shipping.address),
            name: params.shipping.name ?? null,
            phone: params.shipping.phone ?? null,
          }
        : null;
    }
  }

  /**
   * POST /v1/subscriptions/:id with `default_payment_method`
   * https://docs.stripe.com/api/subscriptions/update (read 2026-12-22): the card must belong to the
   * subscription's customer; empty unsets it. Alone only: together with a change of the items it is
   * refused here.
   */
  function updateSubscriptionCard(req, params, path, id) {
    only(params, ['default_payment_method']);
    return once(req, params, path, (emit) => {
      const sub = state.subscriptions.get(id);
      if (!sub) throw missing(`No such subscription: '${id}'`, 'id');
      const cardId = params.default_payment_method || null;
      if (cardId) cardOrRefuse(sub.customer, cardId, 'default_payment_method');
      const previous = { default_payment_method: sub.default_payment_method ?? null };
      sub.default_payment_method = cardId;
      if (cardId !== previous.default_payment_method) {
        emit('customer.subscription.updated', sub, previous);
      }
      return sub;
    });
  }

  /**
   * GET /v1/payment_methods/:id, GET /v1/customers/:id/payment_methods/:id
   * https://docs.stripe.com/api/payment_methods/retrieve,
   * https://docs.stripe.com/api/payment_methods/customer (read 2026-12-22).
   */
  function readCard(id, customerId) {
    const holders = customerId ? [customerOf(customerId).id] : [...state.customers.keys()];
    const card =
      (customerId ? undefined : state.paymentMethods.get(id)) ??
      holders.flatMap(cardsOf).find((pm) => pm.id === id);
    if (!card) throw missing(`No such PaymentMethod: '${id}'`, 'payment_method');
    return card;
  }

  /**
   * GET /v1/customers/:id/payment_methods, GET /v1/payment_methods?customer=
   * https://docs.stripe.com/api/payment_methods/customer_list,
   * https://docs.stripe.com/api/payment_methods/list (read 2026-12-22).
   */
  function listCards(customerId, params, path) {
    only(params, ['customer', 'limit', 'starting_after', 'type']);
    const cards = cardsOf(customerOf(customerId).id).filter(
      (pm) => params.type === undefined || pm.type === params.type,
    );
    return listPage(cards, params, path, 'PaymentMethod');
  }

  // ---- The routes ----

  /** Answers a request to Stripe's API, or `undefined` when the route is the server's own. */
  async function api(req, params, path) {
    const { method } = req;
    const moneyBackAnswer = await moneyBack.api(req, params, path);
    if (moneyBackAnswer !== undefined) return moneyBackAnswer;
    let m;
    if (path === '/v1/invoices') {
      if (method === 'POST') return create(req, params, path);
      // GET /v1/invoices, https://docs.stripe.com/api/invoices/list (read 2026-12-22): the server's
      // list; drafts are brought up to date first.
      for (const invoice of state.invoices.values()) refresh(invoice);
      return undefined;
    }
    if (method === 'POST' && path === '/v1/invoiceitems') return addItem(req, params, path);
    if (method === 'GET' && path === '/v1/invoice_payments') return listPayments(params);
    m = path.match(/^\/v1\/invoices\/([^/]+)\/(lines|finalize|pay|void)$/);
    if (m && method === 'GET' && m[2] === 'lines') {
      // Those of the other invoices, planted ones too, the server lists itself.
      return state.invoiceLines.has(m[1]) ? linesOf(m[1], params) : undefined;
    }
    if (m && method === 'POST' && m[2] !== 'lines') {
      const act = { finalize, pay, void: voidInvoice }[m[2]];
      return act(req, params, path, m[1]);
    }
    m = path.match(/^\/v1\/invoices\/([^/]+)$/);
    if (m && m[1] !== 'create_preview') {
      if (method === 'GET') {
        // GET /v1/invoices/:id, https://docs.stripe.com/api/invoices/retrieve (read 2026-12-22); an
        // unknown or deleted one: 404 `resource_missing`.
        only(params, ['expand']);
        return answerOf(core.invoiceView(invoiceOf(m[1])), expandOf(params));
      }
      if (method === 'POST') return update(req, params, path, m[1]);
      if (method === 'DELETE') return remove(m[1]);
    }
    m = path.match(/^\/v1\/customers\/([^/]+)$/);
    if (m && method === 'POST') return updateCustomer(m[1], params);
    if (m && method === 'GET') {
      // GET /v1/customers/:id, https://docs.stripe.com/api/customers/object (read 2026-12-22):
      // `invoice_settings` and `shipping` are always there; the server's route answers.
      const customer = state.customers.get(m[1]);
      if (customer) completeCustomer(customer);
      return undefined;
    }
    m = path.match(/^\/v1\/subscriptions\/([^/]+)$/);
    if (m && method === 'POST' && params.default_payment_method !== undefined) {
      return updateSubscriptionCard(req, params, path, m[1]);
    }
    if (method !== 'GET') return undefined;
    m = path.match(/^\/v1\/customers\/([^/]+)\/payment_methods(?:\/([^/]+))?$/);
    if (m) return m[2] ? readCard(m[2], m[1]) : listCards(m[1], params, path);
    if (path === '/v1/payment_methods')
      return listCards(required(params, 'customer'), params, path);
    m = path.match(/^\/v1\/payment_methods\/([^/]+)$/);
    return m ? readCard(m[1]) : undefined;
  }

  // ---- Control (not Stripe's: for tests and scripts) ----

  /** POST /mock/clock { now }: seconds since 1970; null goes back to the real time. */
  function setClock(input) {
    only(input, ['now']);
    if (input.now !== null && !(Number.isSafeInteger(input.now) && input.now >= 0)) {
      throw fail(400, 'now must be whole seconds since 1970, or null.', { param: 'now' });
    }
    state.clock = input.now;
    return { clock: state.clock, now: now() };
  }

  /**
   * POST /mock/customers/:id/next-payment { fail, decline_code? } | { confirm: true } | {}
   * The next payment of the customer (one, of any invoice, also on the hosted page) is refused with
   * the card error `fail`, or asks for the customer's confirmation; {} takes the wish back.
   */
  function planPayment(id, input) {
    only(input, ['confirm', 'decline_code', 'fail']);
    customerOf(id);
    const { confirm = false } = input;
    if (input.fail !== undefined && !Object.hasOwn(CARD_ERRORS, input.fail)) {
      const known = Object.keys(CARD_ERRORS).join(', ');
      throw fail(400, `fail must be one of ${known}.`, { param: 'fail' });
    }
    if (typeof confirm !== 'boolean' || (confirm && input.fail !== undefined)) {
      throw fail(400, 'Give either fail or confirm: true.', { param: 'confirm' });
    }
    if (!confirm && input.fail === undefined) {
      state.nextPayment.delete(id);
      return { next_payment: null };
    }
    const declined = input.fail === 'card_declined' ? 'generic_decline' : undefined;
    const plan = confirm
      ? { confirm: true }
      : { fail: input.fail, decline_code: input.decline_code ?? declined };
    state.nextPayment.set(id, plan);
    return { next_payment: plan };
  }

  /**
   * POST /mock/customers/:id/cards { default?: 'customer' | 'subscription' | 'none', brand?,
   * last4?, exp_month?, exp_year?, country?, address? }: saves a card, by default as the customer's
   * default card, or as that of the newest subscription; answers the payment method.
   */
  function attachCard(id, input) {
    only(input, ['address', 'brand', 'country', 'default', 'exp_month', 'exp_year', 'last4']);
    const customer = completeCustomer(customerOf(id));
    const place = input.default ?? 'customer';
    oneOf(place, ['customer', 'none', 'subscription'], 'default');
    const sub = subscriptionsOf(id).findLast((entry) => entry.status !== 'canceled');
    if (place === 'subscription' && !sub) {
      throw fail(400, 'The customer has no subscription.', { param: 'default' });
    }
    const card = cardObject(id, input);
    state.paymentMethods.set(card.id, card);
    if (place === 'customer') customer.invoice_settings.default_payment_method = card.id;
    if (place === 'subscription') sub.default_payment_method = card.id;
    return card;
  }

  /**
   * POST /mock/customers/:id/cards/remove { payment_method? }: takes the card, or every card, away
   * from the customer, the invoices not paid yet and the subscriptions; answers the ids.
   */
  function removeCards(id, input) {
    only(input, ['payment_method']);
    const customer = completeCustomer(customerOf(id));
    const wanted = input.payment_method;
    const removed = wanted
      ? [cardOrRefuse(id, wanted, 'payment_method').id]
      : cardsOf(id).map((card) => card.id);
    const holders = [
      customer.invoice_settings,
      ...subscriptionsOf(id),
      ...[...state.invoices.values()].filter(
        (invoice) => invoice.customer === id && !['paid', 'void'].includes(invoice.status),
      ),
    ];
    for (const holder of holders) {
      if (removed.includes(holder.default_payment_method)) holder.default_payment_method = null;
    }
    for (const cardId of removed) {
      const card = state.paymentMethods.get(cardId);
      if (card) card.customer = null;
    }
    return { removed };
  }

  /**
   * POST /mock/invoices/:id/pay: the customer pays the open invoice on its hosted page with a card
   * of their own choice and confirms what the bank asks; answers the invoice. A refusal planned
   * with `next-payment` meets this payment too.
   */
  function payAsCustomer(id, input) {
    only(input, []);
    return deliver(
      perform((emit) => {
        const invoice = invoiceOf(id);
        refuseUnpayable(invoice);
        charge(invoice, null, true, emit);
        return invoice;
      }),
    );
  }

  /** Answers a control request, or `undefined` when the route is the server's own. */
  async function control(req, path, input) {
    const moneyBackAnswer = await moneyBack.control(req, path, input);
    if (moneyBackAnswer !== undefined) return moneyBackAnswer;
    const customer = path.match(/^\/mock\/customers\/([^/]+)\/(next-payment|cards|cards\/remove)$/);
    // The server pays the other invoices itself: theirs can change a subscription.
    const paid = path.match(/^\/mock\/invoices\/([^/]+)\/pay$/);
    const invoice = paid && state.invoiceLines.has(paid[1]) ? paid : null;
    if (path !== '/mock/clock' && !customer && !invoice) return undefined;
    if (req.method !== 'POST') throw fail(405, 'POST only');
    if (invoice) return payAsCustomer(invoice[1], input);
    if (!customer) return setClock(input);
    const act = { 'next-payment': planPayment, cards: attachCard, 'cards/remove': removeCards };
    return act[customer[2]](customer[1], input);
  }

  const moneyBack = createMoneyBack({
    ...core,
    once,
    perform,
    deliver,
    moveBalance,
    paymentsOf,
    invoiceOf,
    isMine,
    taxObject,
    halfUp,
    read: { fail, noSuch, only, required, integer, oneOf, merged },
  });

  return { api, control, route: moneyBack.route };
}
