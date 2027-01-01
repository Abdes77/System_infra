// tools/stripe-mock: a local stand-in for the parts of Stripe the product calls
// (packages/server/src/billing), used whenever STRIPE_SECRET_KEY is unset.
//
//   node tools/stripe-mock/server.mjs [--port 12111] [--webhook-url <url>] [--webhook-host <host>]
//                                     [--public-url <url>] [--connect-webhook-url <url>]
// Connected accounts (`/v2/...`, `Stripe-Account`, `/connect/...`, `/mock/connect/...`): connect.mjs.
//
// Stripe API (form-encoded requests, JSON answers, Stripe's object shapes):
//   GET  /v1/prices?lookup_keys[]=&active=&product=&limit=&starting_after=   newest first
//   GET  /v1/prices/:id   (products, and prices made or archived through the API: prices.mjs)
//   POST /v1/checkout/sessions                       GET /v1/checkout/sessions/:id (expand line_items, subscription)
//        `expires_at` as at Stripe: 30 minutes to 24 hours from now, 24 hours when left out; a
//        session past it is `expired`, as after the call below.
//   POST /v1/checkout/sessions/:id/expire   an `open` session becomes `expired` and loses its
//        `url`; one that is `complete` or `expired` answers 400 `invalid_request_error`, an unknown
//        id 404 `resource_missing`. An expired session cannot be paid. The event
//        checkout.session.expired is not sent: the product does not listen to it.
//   GET  /v1/subscriptions/:id                       POST /v1/customers   GET|POST /v1/customers/:id
//   GET  /v1/subscriptions?customer=&status=&limit=&starting_after=   newest first; without
//        `status` every subscription but a `canceled` one (as Stripe), `status=all` every one
//   POST /v1/billing_portal/sessions
//   GET  /mock/counts   how many customers, Checkout sessions, subscriptions and invoices it
//          holds: `{ customers, sessions, subscriptions, invoices }`.
// Subscription changes (T06BS05; the calls of packages/server/src/billing/stripe.ts):
//   POST   /v1/subscriptions/:id   items[0][id|price|quantity], proration_behavior, proration_date:
//          changes the item's price and quantity and sends customer.subscription.updated with
//          `previous_attributes`. The proration is the unused time of the old line (a credit) and
//          the remaining time of the new one, from `proration_date` (default now; it must lie in
//          the current period) to the period's end. `always_invoice`: one invoice for the net at
//          once (with any pending prorations), kept in `state.invoices`, sent as invoice.paid (a
//          negative net is a credit on the customer balance, a credit balance pays a positive one); `create_prorations` (the default):
//          the lines wait in `state.pending` for the next invoice; `none`: no proration. A
//          `trialing` subscription is not prorated. A canceled one answers 400.
//          A price with another interval (TUI08S13a; docs.stripe.com, read on 24 December 2026):
//          in `billing_mode` `classic` a new period starts now and is invoiced at once whatever the
//          behaviour, the full period on a line that is no proration ("The billing_cycle_anchor
//          resets to the current time when switching to a price with a different
//          recurring.interval", billing/subscriptions/billing-cycle); in `flexible`, the default,
//          the billing date stays ("The changes listed in the Classic column don't reset the billing
//          cycle anchor", billing/subscriptions/billing-mode/compare): the new line is the rest of
//          the period of the new interval, a proration. A test sets the mode on the subscription
//          in `state`. `classic` leaves earlier pending lines out of an at-once invoice (same page).
//          An `Idempotency-Key` header works as for `balance_transactions` below.
//          The end (TUI26S02a; docs.stripe.com/billing/subscriptions/cancel, /api/subscriptions/object
//          and /api/subscriptions/update, read on 30 December 2026):
//          `cancel_at_period_end=true` sets it to the end of the period, `false` takes that back;
//          `cancel_at=<seconds>` sets a day to come, `min_period_end` and `max_period_end` the end of
//          the period of now, an empty one takes the day back. `canceled_at` is the time of that
//          request, not of the end, and null once it is taken back; customer.subscription.updated is
//          sent. A `cancel_at` before the period's end shortens the period of the items to it, also of
//          the period a renewal starts ("the subscription's items' current_period_end updates to match
//          the cancel_at date"); taken back, the period is whole again. Its prorations are not made.
//          `cancel_at_period_end=true` also shows the period's end as `cancel_at`, in classic billing mode
//          (docs.stripe.com/billing/subscriptions/billing-mode/compare, read on 30 December 2026; the
//          portal of a flexible one sets `cancel_at` alone). Not on those pages, and chosen here: each
//          parameter takes back only what it set; both in one request are refused.
//          Whether Stripe takes a `cancel_at` for an `unpaid` subscription no page of it says (read on
//          31 December 2026). The stand-in does; after `POST /mock/unpaid-end {refuse: true}` it answers
//          400 `invalid_request_error` instead (a test's choice of words, not Stripe's).
//   DELETE /v1/subscriptions/:id   status `canceled`, `canceled_at`, `ended_at`, sends
//          customer.subscription.deleted; a second cancel answers 400 `invalid_request_error`, an
//          unknown id 404 `resource_missing`.
//   POST   /v1/invoices/create_preview   customer?, subscription, subscription_details[items],
//          [proration_behavior], [proration_date]: an unsaved invoice (`upcoming_in_...`):
//          with `always_invoice` the prorations invoiced at once, otherwise the next regular
//          invoice (at the period's end): pending prorations, these prorations, the new period.
//          The invoice carries its first 10 lines (`has_more`);
//   GET    /v1/invoices/:id/lines?limit=&starting_after=   gives all lines of a preview.
//   A Checkout session with `subscription_data[trial_period_days]` (1 to 730) makes a `trialing`
//   subscription with `trial_start`/`trial_end` (the period ends at the trial end) and a zero
//   first invoice; the session's total is then 0 and its `payment_status` `no_payment_required`.
// Subscriptions with two items (T06DS01b): a seat item and metered ones, in any order.
//   POST   /v1/subscription_items       subscription, price: adds a metered item (`quantity` is
//          refused, as Stripe does; a price per seat too, which only the stand-in does). A second
//          item with the same price is accepted.
//   POST   /v1/subscription_items/:id   price (a metered item's), quantity (a seat item's; 1 when
//          only the price changes), proration_behavior, proration_date
//          Both answer the item and send customer.subscription.updated with `previous_attributes`.
//          The first honours an `Idempotency-Key` header, as the balance transactions below do.
//   Every subscription has one seat item (`seatItem`): a Checkout takes no metered price, and an
//   item keeps its kind of price. Invoices, previews and prorations hold the seat item only. A
//   change takes the item `items[0][id]` names. A trial's end and a renewal start a new period of
//   every item, now; a renewal of a `past_due` subscription is a new attempt at the same period.
// Metered use (T06DS01c). It starts with the active meter `ai_tokens`; a metered price names its
// meter in `recurring.meter`.
//   GET  /v1/billing/meters?status=&limit=&starting_after=   newest first
//   POST /v1/billing/meter_events   event_name, payload[stripe_customer_id], payload[value],
//          identifier? (at most 100 characters), timestamp? (default now). A missing parameter
//          answers 400. An event Stripe cannot count (no or an inactive meter, an unknown customer, a
//          value that is no number, a timestamp over 35 days old or 5 minutes ahead) is answered 200
//          and counted nowhere: Stripe reports it later, in a thin event `v1.billing.meter.*`, which
//          is not sent here but listed by GET /mock/meter-events (`errors`). With `invalid: 'refuse'`
//          it answers 400 with the same code, as the v2 call does.
//          A repeated identifier adds nothing for 24 hours after it was kept: answered as if taken,
//          or 400 `duplicate_meter_event` with `duplicate: 'refuse'` (Stripe's page names neither).
//   GET  /v1/billing/meters/:id/event_summaries?customer=&start_time=&end_time=
//          one summary of start_time <= timestamp < end_time by the meter's formula, none without
//          events; both times on whole minutes, else 400. Stripe counts a little later than it
//          answers, this at once.
// Invoices and credit balance (the service credits of T11C):
//   GET  /v1/invoices?customer=&subscription=&status=&created[gte]=&created[lt]=&limit=&starting_after=
//        newest first, `limit` 10 (at most 100), `has_more`; an unknown `customer`, and an unknown
//        `subscription` that no invoice names, answers 404
//        `resource_missing`. Every invoice is kept, those of "Pay" and renewals too.
//   A failed renewal leaves its invoice `open` and `attempted`, and it stays so until it is paid
//   itself: a later paid renewal pays its own invoice only, as at Stripe ("Other outstanding
//   invoices don't prevent the subscription from becoming `active`", status resolution by the
//   most recent invoice, the default; docs.stripe.com/billing/subscriptions/overview, read on
//   25 December 2026).
//   POST /mock/invoices/:id/pay   (`payInvoice(id)`) the customer pays one open or uncollectible
//        invoice, or Stripe's retry of it succeeds: `invoice.paid`; when it is the subscription's
//        most recent invoice and the subscription was `incomplete`, `past_due` or `unpaid`, the
//        subscription becomes `active` (customer.subscription.updated). Another invoice leaves
//        the status as it is. `payOpen(subscriptionId)` (no route) does so for every open
//        invoice of a subscription.
//   POST /mock/invoices/:id/void   (`voidInvoice(id)`) an open or uncollectible invoice becomes
//        `void` for good: `invoice.voided`. "Voided invoices don't affect subscription status":
//        the most recent invoice that is not void decides it.
//   POST /mock/invoices/:id/uncollectible {reason?='user_forgiven'}   (`writeOff(id, reason)`) an
//        open invoice becomes `uncollectible` with that `status_details.uncollectible.reason`:
//        `invoice.marked_uncollectible`. Forgiven by hand (`user_forgiven`) it settles the
//        invoice; the other four reasons are Stripe's own write-offs (`max_payment_attempts`,
//        `payment_not_received`, `subscription_canceled`, `subscription_paused`), and the status
//        stays (docs.stripe.com/api/invoices/object, docs.stripe.com/billing/subscriptions/overview).
// Reading revenue (TAB2). Lists take `limit` (10, at most 100), `starting_after` and answer
// `has_more`; an unknown id answers 404 `resource_missing` (in a filter too, when nothing matches):
//   GET  /v1/invoices/:id   the invoice as it is now, with its first ten lines and `has_more`
//   GET  /v1/invoices/:id/lines                        all lines, in the invoice's order
//   GET  /v1/invoice_payments?invoice=&payment[type]=&payment[payment_intent]=&status=
//   GET  /v1/charges/:id
//   GET  /v1/refunds?charge=&payment_intent=&created[...]=      GET /v1/refunds/:id
//   GET  /v1/disputes?charge=&payment_intent=&created[...]=     GET /v1/disputes/:id
//   GET  /v1/events?types[]=&type=&created[...]=       newest first, the whole events, also those
//        nobody received
//   Every paid invoice the stand-in makes, when more than 0 was paid, gets a payment intent, a
//   charge and an `invoice_payment`.
//   POST /v1/customers/:id/balance_transactions (amount, currency, description, metadata[...])
//   GET  /v1/customers/:id/balance_transactions?limit=&starting_after=   newest first
//        moves `customer.balance` (negative = credit); the first sets `customer.currency`, another
//        currency answers 400; an `Idempotency-Key` header replays the first answer for the same
//        parameters and answers 400 `idempotency_error` for other parameters.
//   A renewal invoice of a customer with a balance below 0 uses it (`starting_balance`,
//   `amount_due`, `ending_balance`); with balance 0 the invoice is the same as without credit.
// One-off invoices (TADYS05a, ./invoicing.mjs; each route there names its page of Stripe's):
//   POST /v1/invoices   POST|GET|DELETE /v1/invoices/:id   GET /v1/invoices/:id/lines
//   POST /v1/invoiceitems (with `invoice`)   POST /v1/invoices/:id/finalize | pay | void
//   GET  /v1/payment_methods/:id   GET /v1/payment_methods?customer=
//   GET  /v1/customers/:id/payment_methods[/:id]
//   POST /v1/customers/:id also takes `address`, `shipping`, `invoice_settings[default_payment_method]`;
//   POST /v1/subscriptions/:id also takes `default_payment_method` (alone); a customer that was read
//   has `invoice_settings` and `shipping`.
//   On the POST routes of that file (not of the customer) the first answer of an idempotency key is
//   saved, errors included; every key is forgotten 24 hours after its first use, by the clock below.
// Pages for the browser:
//   GET /checkout/:id         the fake Checkout page with the buttons "Pay" and "Fail"
//   GET /portal/:id           the fake billing portal: change the seat count, return
// Control (JSON, for tests and scripts):
//   POST /mock/subscriptions/:id/quantity {quantity}   seat change (customer.subscription.updated)
//   POST /mock/subscriptions/:id/invoice {outcome}     renewal: "paid" or "failed"; a paid one pays
//        its own invoice only and leaves an older open invoice as it is, as Stripe does
//   POST /mock/subscriptions/:id/cancel                cancellation (customer.subscription.deleted);
//        its open invoices stay open
//   POST /mock/subscriptions/:id/period-end   (`endPeriod(id)`) the end a subscription is set to
//        (`cancel_at_period_end`, `cancel_at`) comes now: `canceled` with `ended_at` this moment, to
//        which the end of its period and `cancel_at` move; `canceled_at` stays the time it was asked
//        for (customer.subscription.deleted: "or when a subscription with `cancel_at_period_end: true`
//        reaches the end of its billing period", docs.stripe.com/billing/subscriptions/cancel, read on
//        30 December 2026). One that is not set to end, or is over, is refused.
//   POST /mock/subscriptions/:id/last-day {seconds}   (`toLastDay(id, seconds)`) the time passes until
//        its period ends in so many seconds: the whole period, and a `cancel_at` with it, move back by
//        the same time (customer.subscription.updated). Nothing ends or is renewed by that, and what
//        its invoices say stays. One that is over, or whose period ends sooner, is refused.
//   POST /mock/sessions/:id/decline   (`decline(id)`) the first payment of a Checkout is declined
//        and the customer leaves: an `incomplete` subscription with an open, attempted invoice
//        (customer.subscription.created, invoice.payment_failed). Its invoice can still be paid
//        (`payInvoice`); the session itself cannot any more (a retry inside the session is not
//        modelled). The button "Fail" of the page makes no subscription.
//   POST /mock/subscriptions/:id/expire   (`expireIncomplete(id)`) 23 hours later: the
//        subscription is `incomplete_expired` for good and its invoice `void`
//        (customer.subscription.updated, invoice.voided)
//   POST /mock/subscriptions/:id/trial-end {outcome}   ends a trial now: "paid" makes it `active`
//        (invoice.paid), "failed" `past_due` (invoice.payment_failed), each then
//        customer.subscription.updated; answers `{ subscription, invoice }`
//   POST /mock/prices {lookup_key, unit_amount, currency?='eur', interval?='month',
//                      usage_type?='licensed', meter?, tax_behavior?}   adds a price (it starts with
//        the `standard` price only), `usage_type: 'metered'` one billed by the use of `meter` (an
//        active meter's id, default that of `ai_tokens`); answers the price
//   POST /mock/subscription-items/order {first: 'new' | 'old'}   where POST /v1/subscription_items
//        puts a new item: before the others, or after them (`old`, the start value)
//   POST /mock/meters {event_name, active?=true, formula?, customer_key?, value_key?}   adds a
//        meter, or switches the one of that name on or off (its id stays); answers the meter.
//        `formula`: 'sum' (of a new one), 'count' or 'last'; the keys of an event's payload that
//        name the customer and the value (of a new one `stripe_customer_id` and `value`). Given,
//        they also change a meter that is there, which Stripe does not allow
//   POST /mock/meter-events/config {duplicate?: 'drop' | 'refuse', invalid?: 'report' | 'refuse'}
//        what a repeated identifier and an event that cannot be counted are answered (above; the
//        first of each is the start value)
//   POST /mock/meter-events/fail {customer?, mode: 'before' | 'after', times?=1}   the next `times`
//        meter events (of `customer`, else of anyone) answer 500, before the event is kept or
//        after it (an answer that got lost)
//   POST /mock/meter-events/forget    every identifier is forgotten, as after 24 hours
//   GET  /mock/meter-events           `{ events, repeats, errors }`: every event kept, how many
//        repeats added nothing, and `{ code, identifier }` of each event reported as not countable
//   GET  /mock/events                                  the events sent so far (id, type, status, how?)
//   POST /mock/objects {invoices?, lines?, invoice_payments?, charges?, refunds?, disputes?,
//        events?}   plants whole Stripe objects as given (by id; again replaces); `lines` is a list
//        of line items that name their `invoice`, or an object of such lists by invoice id;
//        answers how many of each were planted
//   POST /mock/refunds {invoice, amount?=all left, status?='succeeded', notify?}   a refund of the
//        invoice's charge; marks the charge; `charge.refunded`; answers the refund
//   POST /mock/refunds/:id {status, notify?}   `refund.updated`, for `failed` also `refund.failed`
//   POST /mock/disputes {invoice, amount?, outcome: 'withdrawn'|'reinstated', notify?}
//        'withdrawn' opens a dispute (amount: default all left) with a balance transaction below 0,
//        `charge.dispute.funds_withdrawn`; 'reinstated' gives the funds of the invoice's withdrawn
//        dispute back (above 0, status `won`), `charge.dispute.funds_reinstated`; answers the dispute
//   With `notify: false` the event is kept for GET /v1/events and not sent.
//   POST /mock/invoices {customer, currency, amount_excluding_tax, tax?, status?='paid',
//                        created?=now, period_days?=30}   plants one invoice, answers it
//   POST /mock/clock {now}   the stand-in's time in seconds, for every `created`, period and key;
//        null: the real time again. Webhook signatures keep the real time.
//   POST /mock/customers/:id/next-payment {fail, decline_code?} | {confirm: true} | {}   the next
//        payment of the customer is refused with that card error, or needs the customer
//        (`invoice_payment_intent_requires_action`, again for the same card until the customer pays)
//   POST /mock/customers/:id/cards {default?='customer'|'subscription'|'none', address?, last4?, ...}
//        saves a card, answers the payment method
//   POST /mock/customers/:id/cards/remove {payment_method?}   removes it, or every card
//   POST /mock/invoices/:id/pay   for a one-off invoice: the customer pays it on its hosted page
//   POST /mock/unpaid-end {refuse: boolean}   (`state.refuseUnpaidEnd`) whether a `cancel_at` is refused for
//        an `unpaid` subscription; taking one back never is
// Credit notes, refunds, disputes, how events are delivered (`POST /mock/events {mode}`) and
//   `GET /mock/ledger?customer=` (TADYS05b): ./money-back.mjs, each route described there.
//
// Tax: a session with `automatic_tax[enabled]=true` gets a stand-in tax of MOCK_TAX_RATE of the
// subtotal (price exclusive of tax) in `total_details.amount_tax`. Like Stripe, the stand-in
// refuses `customer` together with `customer_email`, `customer_update` without `customer`, and
// automatic tax for a `customer` without an address unless `customer_update[address]=auto`.
//
// Webhooks are built from the recorded event fixtures in ./fixtures (the object of the event is
// replaced by the stand-in's own state), signed like Stripe signs them (`Stripe-Signature:
// t=<seconds>,v1=<HMAC-SHA256 of "<t>.<payload>">`) and delivered one at a time, in order,
// before the page that caused them answers.
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnect, DEFAULT_CONNECT_SECRET } from './connect.mjs';
import { createInvoicing } from './invoicing.mjs';
import { createPrices, taxBehavior } from './prices.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** The port `pnpm dev:stack` runs the stand-in on; the server's default STRIPE_MOCK_URL. */
export const DEFAULT_PORT = 12111;
/** The webhook secret shared with packages/server/src/billing/stripe.ts when none is set. */
export const DEFAULT_WEBHOOK_SECRET = 'whsec_erp_local_stripe_mock';
/** Swedish VAT, the stand-in's tax rate; prices are exclusive of tax. */
export const MOCK_TAX_RATE = 0.25;
export const API_VERSION = '2026-11-18.endive';
const DAY = 24 * 60 * 60;
/**
 * Stripe removes an idempotency key once it is at least 24 hours old
 * (https://docs.stripe.com/api/idempotent_requests, read 2026-12-22).
 */
const KEY_LIFE = DAY;
const PERIOD = 30 * DAY;
/** The meter the stand-in starts with: the AI tokens beyond a plan's allowance. */
const AI_METER = 'ai_tokens';
/** How old and how far ahead a meter event's timestamp may be, and how long its identifier counts. */
const METER_PAST = 35 * DAY;
const METER_AHEAD = 5 * 60;
const IDENTIFIER_KEPT = DAY;

export const FIXTURE_TYPES = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
  'refund.updated',
  'refund.failed',
  'charge.dispute.funds_withdrawn',
  'charge.dispute.funds_reinstated',
];

/** Events without a recorded fixture, and the fixture whose envelope they have. */
const SHAPED_LIKE = {
  'invoice.voided': 'invoice.paid',
  'invoice.marked_uncollectible': 'invoice.paid',
  'invoice.payment_action_required': 'invoice.payment_failed',
  'credit_note.created': 'invoice.paid',
  'refund.created': 'refund.updated',
  'charge.dispute.created': 'charge.dispute.funds_withdrawn',
  'charge.dispute.closed': 'charge.dispute.funds_withdrawn',
};

/** The reasons of `status_details.uncollectible` (docs.stripe.com/api/invoices/object). */
export const UNCOLLECTIBLE_REASONS = [
  'max_payment_attempts',
  'payment_not_received',
  'subscription_canceled',
  'subscription_paused',
  'user_forgiven',
];

/** The recorded event of a type, as stored in ./fixtures. */
export function fixture(type) {
  if (!FIXTURE_TYPES.includes(type)) throw new Error(`stripe-mock: no fixture for ${type}`);
  return JSON.parse(readFileSync(join(here, 'fixtures', `${type}.json`), 'utf8'));
}

/** The stand-in address `pay` enters when Checkout collects one. */
const MOCK_ADDRESS = {
  city: 'Stockholm',
  country: 'SE',
  line1: 'Drottninggatan 1',
  line2: null,
  postal_code: '111 51',
  state: null,
};

const clone = (value) => structuredClone(value);
const now = () => Math.floor(Date.now() / 1000);
/** Statuses Stripe never undoes. */
const ENDED_STATUSES = ['canceled', 'incomplete_expired'];
const isMetered = (price) => price.recurring?.usage_type === 'metered';
/** The item that carries the seats, wherever it stands among a subscription's items. */
const seatItem = (sub) => sub.items.data.find((item) => !isMetered(item.price));
const mockId = (prefix) => `${prefix}_mock${randomBytes(9).toString('hex')}`;

/** The `Stripe-Signature` header of a payload. */
export function signature(payload, secret, timestamp = now()) {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

/**
 * An event of `type` from its fixture, with a fresh id and time and `object` as its object.
 * `previous` becomes `data.previous_attributes` (subscription updates).
 */
export function buildEvent(type, object, previous) {
  const event = { ...fixture(SHAPED_LIKE[type] ?? type), type };
  event.id = mockId('evt');
  event.created = now();
  event.data = { object: clone(object) };
  if (previous) event.data.previous_attributes = clone(previous);
  return event;
}

/** Stripe's form encoding (`a[b][0][c]=v`) as nested objects and arrays. */
export function parseForm(text) {
  const root = {};
  for (const [key, value] of new URLSearchParams(text)) {
    const parts = key.replace(/\]/g, '').split('[');
    let node = root;
    parts.forEach((part, i) => {
      const name = part === '' ? String(Object.keys(node).length) : part;
      if (i === parts.length - 1) node[name] = value;
      else {
        node[name] ??= {};
        node = node[name];
      }
    });
  }
  const arrays = (v) => {
    if (v === null || typeof v !== 'object') return v;
    const keys = Object.keys(v);
    const list = keys.length > 0 && keys.every((k) => /^\d+$/.test(k));
    if (list) return keys.sort((a, b) => Number(a) - Number(b)).map((k) => arrays(v[k]));
    return Object.fromEntries(keys.map((k) => [k, arrays(v[k])]));
  };
  return arrays(root);
}

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-inline-size: 28rem; margin-block: 3rem;
         margin-inline: auto; padding-inline: 1rem; text-align: start; }
  .row { display: flex; gap: 0.75rem; margin-block-start: 1.5rem; }
  button { padding-block: 0.5rem; padding-inline: 1.25rem; font-size: 1rem; }
  .note { color: #555; font-size: 0.875rem; }
</style></head>
<body><p class="note">Test mode: local Stripe stand-in</p>${body}</body></html>`;
}

/**
 * Starts the stand-in. Options: `port` (0 picks a free one), `host` (default 127.0.0.1),
 * `publicUrl` (the address in page links; default http://localhost:<port>), `webhookSecret`,
 * and where webhooks go: `deliver(payload, headers)` (a function answering `{ status }`), or
 * `webhookUrl` with an optional `webhookHost` (the Host header sent). Without either, events
 * are only recorded. `connect` holds the options of connected accounts (connect.mjs): `secret`,
 * `deliver` or `webhookUrl` with `webhookHost`, and `enforceRefundLimit` (true).
 */
export async function startStripeMock(options = {}) {
  const secret = options.webhookSecret ?? DEFAULT_WEBHOOK_SECRET;
  const log = options.log ?? (() => {});
  const state = {
    /** The stand-in's own time in seconds (`POST /mock/clock`); null: the real time. */
    clock: null,
    prices: new Map(),
    customers: new Map(),
    sessions: new Map(),
    subscriptions: new Map(),
    portals: new Map(),
    /** Every invoice, in the order it was made (credit routes: invoices, balance, idempotency). */
    invoices: new Map(),
    /** Balance transactions by customer id, in the order they were made. */
    balanceTransactions: new Map(),
    /**
     * Idempotency keys: `{ fingerprint, at, answer }` of the first request that used each, or
     * `{ fingerprint, at, error }` (only the routes of invoicing.mjs save an error).
     */
    idempotency: new Map(),
    /** Proration lines waiting for the next invoice, by subscription id (`create_prorations`). */
    pending: new Map(),
    /** All lines of every preview, by the preview's id. */
    previews: new Map(),
    /** Planted lines by id (POST /mock/objects); made invoices keep theirs on the invoice. */
    lines: new Map(),
    invoicePayments: new Map(),
    charges: new Map(),
    refunds: new Map(),
    disputes: new Map(),
    /** Which item stands first after `POST /v1/subscription_items`: the `new` or the `old` one. */
    itemsFirst: 'old',
    /** A `cancel_at` for an `unpaid` subscription is refused (`POST /mock/unpaid-end`). */
    refuseUnpaidEnd: false,
    /** Meters by id, the meter events kept, and what came of the others. */
    meters: new Map(),
    meterEvents: [],
    meterRepeats: 0,
    meterErrors: [],
    /** When each meter event identifier was taken (seconds), by identifier. */
    meterIdentifiers: new Map(),
    meterConfig: { duplicate: 'drop', invalid: 'report' },
    /** The failures ahead: `{ customer, mode, times }`. */
    meterFailures: [],
    /**
     * Every event sent: `{ id, type, status, event }` (status: the webhook's HTTP answer or null),
     * with `how` when a mode of `POST /mock/events` changed its delivery.
     */
    events: [],
    /** Every event Stripe would list, by id: those sent, those not sent and those planted. */
    eventLog: new Map(),
  };
  /** Every `created` follows the stand-in's clock; webhook signatures keep the real time. */
  const now = () => state.clock ?? Math.floor(Date.now() / 1000);
  const standard = clone(fixture('customer.subscription.created').data.object.items.data[0].price);
  state.prices.set(standard.id, standard);
  setMeter({ event_name: AI_METER });

  async function post(payload, headers, to = options) {
    if (to.deliver) return to.deliver(payload, headers);
    if (!to.webhookUrl) return { status: null };
    const url = new URL(to.webhookUrl);
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise((done) => {
      const req = send(
        url,
        {
          method: 'POST',
          headers: {
            ...headers,
            'content-length': Buffer.byteLength(payload),
            ...(to.webhookHost ? { host: to.webhookHost } : {}),
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => done({ status: res.statusCode ?? null }));
        },
      );
      req.on('error', (error) => {
        log(`stripe-mock: webhook to ${url.href} failed: ${error.message}`);
        done({ status: null });
      });
      req.end(payload);
    });
  }

  /** Builds one event and keeps it, as Stripe keeps also events nobody received. */
  function keepEvent(type, object, previous) {
    const event = { ...buildEvent(type, object, previous), created: now() };
    state.eventLog.set(event.id, event);
    return event;
  }

  /** Signs and delivers one event; resolves once the webhook answered, with its status. */
  async function dispatch(event, how) {
    const { id, type } = event;
    const payload = JSON.stringify(event);
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'stripe-signature': signature(payload, secret),
      'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)',
    };
    const { status } = await post(payload, headers);
    state.events.push({ id, type, status, event, ...(how && { how }) });
    log(`stripe-mock: ${type} ${id} -> ${status ?? 'not delivered'}`);
    return status;
  }

  /** Builds one event and delivers it as `POST /mock/events` asks: by default at once. */
  async function send(type, object, previous) {
    const event = keepEvent(type, object, previous);
    return { event, status: await invoicing.route(event) };
  }

  /** Sends the event, or with `notify: false` only keeps it. */
  async function emit(type, object, notify) {
    if (notify === false) keepEvent(type, object);
    else await send(type, object);
  }

  /** What Stripe writes on an invoice's way to `paid`. */
  const transitions = (finalizedAt, paidAt) => ({
    finalized_at: finalizedAt,
    marked_uncollectible_at: null,
    paid_at: paidAt,
    voided_at: null,
  });

  /** Keeps the charge that took `amount` for the invoice with the payment intent. */
  function addCharge({ id, amount, at, intent, invoice }) {
    const charge = {
      id,
      object: 'charge',
      amount,
      amount_captured: amount,
      amount_refunded: 0,
      application: null,
      application_fee: null,
      application_fee_amount: null,
      balance_transaction: mockId('txn'),
      billing_details: { address: null, email: null, name: null, phone: null, tax_id: null },
      calculated_statement_descriptor: null,
      captured: true,
      created: at,
      currency: invoice.currency,
      customer: invoice.customer,
      description: null,
      disputed: false,
      failure_balance_transaction: null,
      failure_code: null,
      failure_message: null,
      fraud_details: null,
      livemode: false,
      metadata: {},
      on_behalf_of: null,
      outcome: null,
      paid: true,
      payment_intent: intent,
      payment_method: null,
      payment_method_details: null,
      receipt_email: null,
      receipt_number: null,
      receipt_url: null,
      refunded: false,
      review: null,
      shipping: null,
      source: null,
      source_transfer: null,
      statement_descriptor: null,
      statement_descriptor_suffix: null,
      status: 'succeeded',
      transfer_data: null,
      transfer_group: null,
    };
    state.charges.set(charge.id, charge);
    return charge;
  }

  /** A paid invoice with money paid gets its payment intent, charge and invoice payment. */
  function settle(invoice) {
    const amount = invoice.amount_paid;
    if (invoice.status !== 'paid' || !(amount > 0)) return;
    const at = invoice.status_transitions.paid_at;
    const intent = mockId('pi');
    addCharge({ id: mockId('ch'), amount, at, intent, invoice });
    const payment = {
      id: mockId('inpay'),
      object: 'invoice_payment',
      amount_paid: amount,
      amount_requested: amount,
      created: at,
      currency: invoice.currency,
      invoice: invoice.id,
      is_default: true,
      livemode: false,
      payment: { type: 'payment_intent', payment_intent: intent },
      status: 'paid',
      status_transitions: { canceled_at: null, paid_at: at },
    };
    state.invoicePayments.set(payment.id, payment);
  }

  function subscriptionOf(id, param = 'id') {
    const sub = state.subscriptions.get(id);
    if (!sub) throw missing(`No such subscription: '${id}'`, param);
    return sub;
  }

  /** The invoice of the subscription's seat item; `amount` overrides price × quantity (a trial: 0). */
  function invoiceFor(sub, type, amountOverride) {
    const invoice = clone(fixture(type).data.object);
    const item = seatItem(sub);
    const amount = amountOverride ?? (item.price.unit_amount ?? 0) * (item.quantity ?? 1);
    const paid = type === 'invoice.paid';
    Object.assign(invoice, {
      id: mockId('in'),
      created: now(),
      customer: sub.customer,
      customer_email: state.customers.get(sub.customer)?.email ?? null,
      amount_due: amount,
      amount_paid: paid ? amount : 0,
      amount_remaining: paid ? 0 : amount,
      subtotal: amount,
      total: amount,
      total_excluding_tax: amount,
      total_taxes: [],
      period_start: item.current_period_start,
      period_end: item.current_period_start,
    });
    invoice.status_transitions = transitions(invoice.created, paid ? invoice.created : null);
    invoice.parent.subscription_details = { metadata: clone(sub.metadata), subscription: sub.id };
    const line = invoice.lines.data[0];
    Object.assign(line, {
      amount,
      quantity: item.quantity,
      period: { start: item.current_period_start, end: item.current_period_end },
    });
    line.parent.subscription_item_details.subscription = sub.id;
    line.parent.subscription_item_details.subscription_item = item.id;
    line.pricing.price_details = { price: item.price.id, product: item.price.product };
    invoice.lines.url = `/v1/invoices/${invoice.id}/lines`;
    sub.latest_invoice = invoice.id;
    state.invoices.set(invoice.id, invoice);
    return invoice;
  }

  // ---- Subscription changes, preview, trials (T06BS05) ----

  /** The length of one billing period of a price, in seconds (the stand-in's month is 30 days). */
  const periodOf = (price) =>
    ({ day: DAY, week: 7 * DAY, month: PERIOD, year: 365 * DAY })[price?.recurring?.interval] ??
    PERIOD;

  /** The whole period's end of each item that a day of cancellation made shorter, by item id. */
  const wholeEnds = new Map();

  /** The period of every item ends on the day the subscription is cancelled to, when that is earlier. */
  function fitPeriods(sub) {
    const day = sub.cancel_at_period_end ? null : sub.cancel_at;
    for (const item of sub.items.data) {
      const whole = wholeEnds.get(item.id) ?? item.current_period_end;
      const shorter = typeof day === 'number' && day < whole;
      if (shorter) wholeEnds.set(item.id, whole);
      else wholeEnds.delete(item.id);
      item.current_period_end = shorter ? day : whole;
    }
  }

  /** Starts a new period of every item at `at`, each as long as its own price's interval. */
  function startPeriod(sub, at) {
    for (const item of sub.items.data) {
      item.current_period_start = at;
      item.current_period_end = at + periodOf(item.price);
      wholeEnds.delete(item.id);
    }
    fitPeriods(sub);
  }

  /**
   * What `cancel_at_period_end` and `cancel_at` of an update make of the subscription's end: its new
   * fields, or null when nothing about it changes.
   */
  function endChange(sub, { cancel_at_period_end: withPeriod, cancel_at: day }) {
    const none = { cancel_at: null, cancel_at_period_end: false, canceled_at: null };
    if (withPeriod !== undefined && day !== undefined) {
      throw badRequest('stripe-mock: only one of cancel_at and cancel_at_period_end.', 'cancel_at');
    }
    const periodEnd = seatItem(sub).current_period_end;
    if (withPeriod !== undefined) {
      if (!['true', 'false', true, false].includes(withPeriod)) {
        throw badRequest(`Invalid boolean: ${withPeriod}`, 'cancel_at_period_end');
      }
      if (String(withPeriod) === 'false') return sub.cancel_at_period_end ? none : null;
      return { cancel_at: periodEnd, cancel_at_period_end: true, canceled_at: now() };
    }
    if (day === undefined) return null;
    if (day === '') return sub.cancel_at_period_end ? null : none;
    if (state.refuseUnpaidEnd && sub.status === 'unpaid') {
      throw badRequest('stripe-mock: no cancel_at for an unpaid subscription.', 'cancel_at');
    }
    const at = ['min_period_end', 'max_period_end'].includes(day) ? periodEnd : Number(day);
    if (!Number.isInteger(at) || at <= now()) {
      throw badRequest('stripe-mock: cancel_at must be a time to come.', 'cancel_at');
    }
    return { cancel_at: at, cancel_at_period_end: false, canceled_at: now() };
  }

  const sum = (lines) => lines.reduce((total, line) => total + line.amount, 0);

  function priceOrRefuse(id, param) {
    const price = state.prices.get(id);
    if (!price) throw badRequest(`No such price: '${id}'`, param);
    return price;
  }

  /** A proration line, as Stripe writes a pending invoice item of a change. */
  function prorationLine(sub, price, quantity, amount, start, end, words) {
    const name = price.nickname ?? price.id;
    return {
      id: mockId('il'),
      object: 'line_item',
      amount,
      currency: price.currency,
      description: `${words} ${quantity} × ${name}`,
      parent: {
        type: 'invoice_item_details',
        invoice_item_details: {
          invoice_item: mockId('ii'),
          proration: true,
          proration_details: { credited_items: null },
          subscription: sub.id,
        },
      },
      period: { start, end },
      pricing: {
        type: 'price_details',
        price_details: { price: price.id, product: price.product },
      },
      quantity,
    };
  }

  /** The regular line of one period of an item at `price` × `quantity`, from `start`. */
  function periodLine(sub, item, price, quantity, start) {
    return {
      id: mockId('il'),
      object: 'line_item',
      amount: (price.unit_amount ?? 0) * quantity,
      currency: price.currency,
      description: `${quantity} × ${price.nickname ?? price.id}`,
      parent: {
        type: 'subscription_item_details',
        subscription_item_details: {
          subscription: sub.id,
          subscription_item: item.id,
          proration: false,
        },
      },
      period: { start, end: start + periodOf(price) },
      pricing: {
        type: 'price_details',
        price_details: { price: price.id, product: price.product },
      },
      quantity,
    };
  }

  /**
   * The change the request asks for (`items[0]` of an update or of `subscription_details`), checked
   * as Stripe checks it: the item must be the subscription's (without `items`: the seat item), the
   * price known, of the same currency and kind, the quantity at least 1 (none for a metered price),
   * the behaviour known and the date in the current period.
   */
  function changeOf(sub, items, behaviorParam, dateParam, prefix) {
    const asked = items?.[0];
    const item = asked ? sub.items.data.find((i) => i.id === asked.id) : seatItem(sub);
    if (!item) {
      throw badRequest(
        `The subscription item '${asked.id}' is not part of the subscription '${sub.id}'.`,
        `${prefix}items[0][id]`,
      );
    }
    const price = asked?.price
      ? priceOrRefuse(asked.price, `${prefix}items[0][price]`)
      : item.price;
    if (price.currency !== item.price.currency) {
      throw badRequest(
        'The price specified has a different currency than the existing subscription.',
        `${prefix}items[0][price]`,
      );
    }
    if (isMetered(price) !== isMetered(item.price)) {
      throw badRequest(
        'stripe-mock: an item cannot change between a price per seat and a metered price.',
        `${prefix}items[0][price]`,
      );
    }
    if (isMetered(price) && asked?.quantity !== undefined) {
      throw badRequest(METERED_QUANTITY, `${prefix}items[0][quantity]`);
    }
    const quantity = asked?.quantity === undefined ? item.quantity : Number(asked.quantity);
    if (!isMetered(price) && (!Number.isInteger(quantity) || quantity < 1)) {
      throw badRequest('Invalid integer: quantity', `${prefix}items[0][quantity]`);
    }
    const behavior = behaviorParam ?? 'create_prorations';
    if (!['always_invoice', 'create_prorations', 'none'].includes(behavior)) {
      throw badRequest(`Invalid proration_behavior: ${behavior}`, `${prefix}proration_behavior`);
    }
    const at = dateParam === undefined ? now() : Number(dateParam);
    if (!Number.isInteger(at) || at < item.current_period_start || at > item.current_period_end) {
      throw badRequest(
        'The proration_date must be within the current billing period of the subscription.',
        `${prefix}proration_date`,
      );
    }
    return { item, price, quantity, behavior, at };
  }

  const isClassic = (sub) => sub.billing_mode?.type === 'classic';

  /**
   * The period a price with another interval gives the item, or null when the period stays:
   * `restarts` (classic) when it begins now, else the one around `change.at` counted from the
   * billing cycle anchor.
   */
  function movedPeriod(sub, { item, price, at }) {
    if (sub.status === 'trialing' || isMetered(price)) return null;
    if (price.recurring.interval === item.price.recurring.interval) {
      return null;
    }
    const length = periodOf(price);
    if (isClassic(sub)) return { start: now(), end: now() + length, restarts: true };
    const anchor = sub.billing_cycle_anchor;
    const start = anchor + Math.floor((at - anchor) / length) * length;
    return { start, end: start + length, restarts: false };
  }

  /**
   * The lines of a change: the unused old line (credit) and the remaining new one, or the whole
   * new period when `moved` restarts it. A metered item has none: it is billed by its use.
   */
  function prorations(sub, change, moved) {
    const { item, price, quantity, behavior, at } = change;
    if (sub.status === 'trialing' || isMetered(price)) return [];
    if (price.id === item.price.id && quantity === item.quantity) return [];
    const whole = moved?.restarts ? [periodLine(sub, item, price, quantity, moved.start)] : [];
    if (behavior === 'none') return whole;
    const start = item.current_period_start;
    const end = item.current_period_end;
    const left = end > start ? (end - at) / (end - start) : 0;
    const old = (item.price.unit_amount ?? 0) * item.quantity;
    const next = (price.unit_amount ?? 0) * quantity;
    const until = moved ? moved.end : end;
    const rest = moved ? (moved.end - at) / (moved.end - moved.start) : left;
    return [
      prorationLine(
        sub,
        item.price,
        item.quantity,
        -Math.round(old * left),
        at,
        end,
        'Unused time on',
      ),
      ...(moved?.restarts
        ? whole
        : [
            prorationLine(
              sub,
              price,
              quantity,
              Math.round(next * rest),
              at,
              until,
              'Remaining time on',
            ),
          ]),
    ];
  }

  /** The pending lines an at-once invoice takes along: classic leaves them, but for a new period. */
  const pendingAtOnce = (sub, moved) =>
    isClassic(sub) && !moved?.restarts ? [] : (state.pending.get(sub.id) ?? []);

  /**
   * An invoice of the subscription made of `lines`. Saved (`state.invoices`, the subscription's
   * `latest_invoice`) and paid, unless `preview`: then a draft with an `upcoming_` id. A negative
   * total of a saved invoice becomes a credit on the customer balance.
   */
  function invoiceOfLines(sub, lines, { reason, at = now(), preview = false }) {
    const invoice = clone(fixture('invoice.paid').data.object);
    const total = sum(lines);
    const due = Math.max(0, total);
    const id = preview ? `upcoming_${mockId('in')}` : mockId('in');
    Object.assign(invoice, {
      id,
      created: now(),
      currency: seatItem(sub).price.currency,
      customer: sub.customer,
      customer_email: state.customers.get(sub.customer)?.email ?? null,
      status: preview ? 'draft' : 'paid',
      billing_reason: reason,
      amount_due: due,
      amount_paid: preview ? 0 : due,
      amount_remaining: preview ? due : 0,
      subtotal: total,
      total,
      total_excluding_tax: total,
      total_taxes: [],
      period_start: at,
      period_end: at,
      next_payment_attempt: preview ? at : null,
    });
    invoice.status_transitions = preview
      ? transitions(null, null)
      : transitions(invoice.created, invoice.created);
    invoice.parent.subscription_details = { metadata: clone(sub.metadata), subscription: sub.id };
    invoice.lines = {
      object: 'list',
      data: preview ? lines.slice(0, 10) : lines,
      has_more: preview && lines.length > 10,
      url: `/v1/invoices/${id}/lines`,
    };
    if (preview) state.previews.set(id, lines);
    if (!preview) {
      state.invoices.set(id, invoice);
      sub.latest_invoice = id;
      // A credit balance pays a positive total first, as Stripe applies it at finalization.
      if (total < 0) creditCustomer(sub.customer, total, invoice);
      else useBalance(invoice);
      settle(invoice);
    }
    return invoice;
  }

  /** A negative invoice total is a credit on the customer balance, as Stripe keeps it. */
  function creditCustomer(customerId, amount, invoice) {
    const customer = state.customers.get(customerId);
    if (!customer) return;
    const starting = customer.balance;
    customer.balance += amount;
    invoice.starting_balance = starting;
    invoice.ending_balance = customer.balance;
    recordBalance(customer, {
      amount,
      currency: invoice.currency,
      type: 'applied_to_invoice',
      invoice: invoice.id,
    });
  }

  /** Puts the subscription's pending proration lines on an invoice being made (renewal, trial end). */
  function addPending(sub, invoice) {
    const lines = state.pending.get(sub.id) ?? [];
    if (lines.length === 0) return;
    state.pending.delete(sub.id);
    invoice.lines.data.push(...lines);
    const total = invoice.total + sum(lines);
    const due = Math.max(0, total);
    const paid = invoice.status === 'paid';
    Object.assign(invoice, {
      subtotal: total,
      total,
      total_excluding_tax: total,
      amount_due: due,
      amount_paid: paid ? due : 0,
      amount_remaining: paid ? 0 : due,
    });
    if (total < 0) creditCustomer(sub.customer, total, invoice);
  }

  /** POST /v1/subscriptions/:id: a change of one item's price and quantity (the seat item's by default). */
  async function updateSubscription(subId, params) {
    const sub = subscriptionOf(subId);
    if (sub.status === 'canceled') {
      throw badRequest(
        'A canceled subscription can only update its cancellation_details and metadata.',
      );
    }
    const change = changeOf(
      sub,
      params.items,
      params.proration_behavior,
      params.proration_date,
      '',
    );
    const end = endChange(sub, params);
    const moved = movedPeriod(sub, change);
    const lines = prorations(sub, change, moved);
    const previous = { items: clone(sub.items) };
    change.item.price = clone(change.price);
    if (!isMetered(change.price)) change.item.quantity = change.quantity;
    if (moved) {
      change.item.current_period_start = moved.start;
      change.item.current_period_end = moved.end;
      wholeEnds.delete(change.item.id);
      if (moved.restarts) sub.billing_cycle_anchor = moved.start;
    }
    if (end) {
      for (const field of Object.keys(end)) previous[field] = sub[field];
      Object.assign(sub, end);
    }
    if (end || moved) fitPeriods(sub);
    if (params.metadata) {
      previous.metadata = clone(sub.metadata);
      Object.assign(sub.metadata, params.metadata);
    }
    let invoice = null;
    if (lines.length > 0 && (change.behavior === 'always_invoice' || moved?.restarts)) {
      const pending = pendingAtOnce(sub, moved);
      if (pending.length > 0) state.pending.delete(sub.id);
      previous.latest_invoice = sub.latest_invoice;
      invoice = invoiceOfLines(sub, [...pending, ...lines], {
        reason: 'subscription_update',
        at: change.at,
      });
    } else if (lines.length > 0) {
      state.pending.set(sub.id, [...(state.pending.get(sub.id) ?? []), ...lines]);
    }
    await send('customer.subscription.updated', sub, previous);
    if (invoice) await send('invoice.paid', invoice);
    return sub;
  }

  /** POST /v1/subscription_items: one more item, metered, in the subscription's current period. */
  async function addItem(params) {
    if (!params.subscription) {
      throw badRequest('Missing required param: subscription.', 'subscription');
    }
    const sub = subscriptionOf(params.subscription, 'subscription');
    if (sub.status === 'canceled') {
      throw badRequest('Items cannot be added to a canceled subscription.', 'subscription');
    }
    if (!params.price) throw badRequest('Missing required param: price.', 'price');
    const price = priceOrRefuse(params.price, 'price');
    if (!isMetered(price)) {
      throw badRequest('stripe-mock: only an item with a metered price can be added.', 'price');
    }
    if (params.quantity !== undefined) throw badRequest(METERED_QUANTITY, 'quantity');
    const seat = seatItem(sub);
    if (price.currency !== seat.price.currency) {
      throw badRequest(
        'The price specified has a different currency than the existing subscription.',
        'price',
      );
    }
    const id = mockId('si');
    const item = {
      id,
      object: 'subscription_item',
      created: now(),
      current_period_end: seat.current_period_end,
      current_period_start: seat.current_period_start,
      metadata: { ...params.metadata },
      price: clone(price),
      subscription: sub.id,
    };
    const previous = { items: clone(sub.items) };
    if (state.itemsFirst === 'new') sub.items.data.unshift(item);
    else sub.items.data.push(item);
    await send('customer.subscription.updated', sub, previous);
    return item;
  }

  /** POST /v1/subscription_items/:id: the change of `updateSubscription`, asked of the item itself. */
  async function updateItem(itemId, params) {
    const sub = [...state.subscriptions.values()].find((s) =>
      s.items.data.some((i) => i.id === itemId),
    );
    if (!sub) throw missing(`No such subscription_item: '${itemId}'`, 'id');
    const item = sub.items.data.find((i) => i.id === itemId);
    const asked = { id: itemId, price: params.price, quantity: params.quantity };
    // Stripe: a new price sets the quantity to 1 unless one is given.
    if (!isMetered(item.price) && params.price && params.price !== item.price.id) {
      asked.quantity ??= 1;
    }
    try {
      await updateSubscription(sub.id, {
        items: [asked],
        proration_behavior: params.proration_behavior,
        proration_date: params.proration_date,
      });
    } catch (error) {
      // Here the parameters are the item's own.
      if (error.param) error.param = error.param.replace(/^items\[0\]\[(\w+)\]$/, '$1');
      throw error;
    }
    return item;
  }

  /** POST /v1/invoices/create_preview: what a change would invoice, saved nowhere. */
  function previewInvoice(params) {
    if (!params.subscription) {
      throw badRequest('Missing required param: subscription.', 'subscription');
    }
    const sub = subscriptionOf(params.subscription);
    if (params.customer !== undefined && params.customer !== sub.customer) {
      throw badRequest(
        `The subscription '${sub.id}' does not belong to the customer '${params.customer}'.`,
        'customer',
      );
    }
    if (sub.status === 'canceled') {
      throw badRequest('No upcoming invoices for a canceled subscription.', 'subscription');
    }
    const details = params.subscription_details ?? {};
    const change = changeOf(
      sub,
      details.items,
      details.proration_behavior,
      details.proration_date,
      'subscription_details[',
    );
    const moved = movedPeriod(sub, change);
    const lines = prorations(sub, change, moved);
    const pending = state.pending.get(sub.id) ?? [];
    if (change.behavior === 'always_invoice' || moved?.restarts) {
      return invoiceOfLines(sub, [...pendingAtOnce(sub, moved), ...lines], {
        reason: 'subscription_update',
        at: change.at,
        preview: true,
      });
    }
    // The next period is the seat item's, at the price and quantity asked when it is the one changed.
    const seat = seatItem(sub);
    const { price, quantity } = change.item === seat ? change : seat;
    const end = moved && change.item === seat ? moved.end : seat.current_period_end;
    const regular = periodLine(sub, seat, price, quantity, end);
    return invoiceOfLines(sub, [...pending, ...lines, regular], {
      reason: 'subscription_cycle',
      at: end,
      preview: true,
    });
  }

  /** DELETE /v1/subscriptions/:id: a second cancel and an unknown id are refused as Stripe does. */
  async function cancelApi(subId) {
    const sub = subscriptionOf(subId);
    if (sub.status === 'canceled') {
      throw badRequest(`The subscription '${subId}' has already been canceled.`);
    }
    return cancel(subId);
  }

  /** Ends a trial now: `paid` makes the subscription active, `failed` past due. */
  async function endTrial(subId, outcome) {
    const sub = subscriptionOf(subId);
    if (sub.status !== 'trialing') throw badRequest(`The subscription '${subId}' is not trialing.`);
    if (outcome !== 'paid' && outcome !== 'failed') {
      throw badRequest('outcome must be "paid" or "failed"', 'outcome');
    }
    const failed = outcome === 'failed';
    const at = now();
    const previous = {
      status: sub.status,
      trial_end: sub.trial_end,
      latest_invoice: sub.latest_invoice,
    };
    Object.assign(sub, { trial_end: at, billing_cycle_anchor: at });
    startPeriod(sub, at);
    const invoice = invoiceFor(sub, failed ? 'invoice.payment_failed' : 'invoice.paid');
    invoice.billing_reason = 'subscription_cycle';
    addPending(sub, invoice);
    useBalance(invoice);
    settle(invoice);
    sub.status = failed ? 'past_due' : 'active';
    await send(failed ? 'invoice.payment_failed' : 'invoice.paid', invoice);
    await send('customer.subscription.updated', sub, previous);
    return { subscription: sub, invoice };
  }

  /** POST /mock/prices: one more recurring price, per seat or metered, for tests of a second plan or item. */
  function addPrice(input) {
    const key = input.lookup_key;
    if (typeof key !== 'string' || key === '') {
      throw badRequest('Missing required param: lookup_key.', 'lookup_key');
    }
    if (!Number.isInteger(input.unit_amount) || input.unit_amount < 0) {
      throw badRequest('Invalid integer: unit_amount', 'unit_amount');
    }
    const interval = input.interval ?? 'month';
    if (!['day', 'week', 'month', 'year'].includes(interval)) {
      throw badRequest(`Invalid interval: ${interval}`, 'interval');
    }
    const usage = input.usage_type ?? 'licensed';
    if (!['licensed', 'metered'].includes(usage)) {
      throw badRequest(`Invalid usage_type: ${usage}`, 'usage_type');
    }
    if (usage !== 'metered' && input.meter !== undefined) {
      throw badRequest('Only a metered price has a meter.', 'meter');
    }
    const meter =
      usage !== 'metered'
        ? null
        : input.meter === undefined
          ? meterNamed(AI_METER)
          : state.meters.get(input.meter);
    if (usage === 'metered' && meter?.status !== 'active') {
      throw badRequest('A metered price needs an active meter.', 'meter');
    }
    const taken = [...state.prices.values()].find((p) => p.lookup_key === key && p.active);
    if (taken) {
      throw badRequest(`A price (\`${taken.id}\`) already uses that lookup key.`, 'lookup_key');
    }
    const price = {
      ...clone(standard),
      id: mockId('price'),
      created: now(),
      lookup_key: key,
      nickname: usage === 'metered' ? `${key}, metered` : `${key}, per seat`,
      product: mockId('prod'),
      currency: String(input.currency ?? standard.currency).toLowerCase(),
      recurring: {
        ...standard.recurring,
        interval,
        interval_count: 1,
        usage_type: usage,
        ...(meter ? { meter: meter.id } : {}),
      },
      unit_amount: input.unit_amount,
      ...(input.tax_behavior === undefined
        ? {}
        : { tax_behavior: taxBehavior(input.tax_behavior) }),
    };
    state.prices.set(price.id, price);
    return price;
  }

  // ---- Metered use (T06DS01c) ----

  function meterNamed(name) {
    return [...state.meters.values()].find((m) => m.event_name === name);
  }

  function meterOf(id) {
    const meter = state.meters.get(id);
    if (!meter) throw missing(`No such meter: '${id}'`, 'id');
    return meter;
  }

  /** POST /mock/meters: a new meter, or the one of that name switched on or off. */
  function setMeter({
    event_name: name,
    active = true,
    formula,
    customer_key: customerKey,
    value_key: valueKey,
  }) {
    if (typeof name !== 'string' || name === '') {
      throw badRequest('Missing required param: event_name.', 'event_name');
    }
    if (typeof active !== 'boolean') throw badRequest('active must be a boolean', 'active');
    if (formula !== undefined && !['sum', 'count', 'last'].includes(formula)) {
      throw badRequest(`Invalid formula: ${formula}`, 'formula');
    }
    let meter = meterNamed(name);
    if (!meter) {
      meter = {
        id: mockId('mtr'),
        object: 'billing.meter',
        created: now(),
        customer_mapping: { event_payload_key: 'stripe_customer_id', type: 'by_id' },
        default_aggregation: { formula: 'sum' },
        display_name: name,
        event_name: name,
        event_time_window: null,
        livemode: false,
        value_settings: { event_payload_key: 'value' },
      };
      state.meters.set(meter.id, meter);
    }
    if (formula) meter.default_aggregation.formula = formula;
    if (customerKey) meter.customer_mapping.event_payload_key = customerKey;
    if (valueKey) meter.value_settings.event_payload_key = valueKey;
    return Object.assign(meter, {
      status: active ? 'active' : 'inactive',
      status_transitions: { deactivated_at: active ? null : now() },
      updated: now(),
    });
  }

  function listMeters(params) {
    if (params.status !== undefined && !['active', 'inactive'].includes(params.status)) {
      throw badRequest(`Invalid status: ${params.status}`, 'status');
    }
    const items = [...state.meters.values()].filter(
      (m) => params.status === undefined || m.status === params.status,
    );
    return listPage(items, params, '/v1/billing/meters', 'meter');
  }

  /** The customer and the value an event names, by the meter's own keys. */
  const payloadOf = (meter, event) => ({
    customer: event.payload[meter.customer_mapping.event_payload_key],
    value: event.payload[meter.value_settings.event_payload_key],
  });

  /** What the meter makes of the events (in the order they were taken), by its formula. */
  function aggregate(meter, events) {
    const values = events.map((event) => Number(payloadOf(meter, event).value));
    const { formula } = meter.default_aggregation;
    if (formula === 'count') return values.length;
    if (formula === 'last') return values.at(-1) ?? 0;
    return values.reduce((total, value) => total + value, 0);
  }

  /** Why Stripe cannot count an event (the codes of its page on recording usage), or null. */
  function meterProblem(event) {
    const meter = meterNamed(event.event_name);
    if (!meter) return ['no_meter', `No meter was found matching event_name ${event.event_name}.`];
    const { customer, value } = payloadOf(meter, event);
    if (meter.status !== 'active') return ['archived_meter', 'The meter is not active.'];
    if (!customer) {
      return [
        'meter_event_no_customer_defined',
        `Customer mapping key ${meter.customer_mapping.event_payload_key} not found in payload.`,
      ];
    }
    if (!state.customers.has(customer)) {
      return ['meter_event_customer_not_found', `No such customer: '${customer}'`];
    }
    if (value === undefined) {
      return [
        'meter_event_value_not_found',
        `Value key ${meter.value_settings.event_payload_key} not found in payload.`,
      ];
    }
    if (String(value).trim() === '' || !Number.isFinite(Number(value))) {
      return ['meter_event_invalid_value', 'The value must be a number.'];
    }
    if (event.timestamp < now() - METER_PAST) {
      return ['timestamp_too_far_in_past', 'The timestamp is more than 35 days in the past.'];
    }
    if (event.timestamp > now() + METER_AHEAD) {
      return ['timestamp_in_future', 'The timestamp is more than 5 minutes in the future.'];
    }
    return null;
  }

  /** POST /v1/billing/meter_events: keeps the event once, or answers for one it does not count. */
  function takeMeterEvent(params) {
    for (const name of ['event_name', 'payload']) {
      if (!params[name]) throw badRequest(`Missing required param: ${name}.`, name);
    }
    for (const name of ['event_name', 'identifier']) {
      if ((params[name]?.length ?? 0) > 100) {
        throw badRequest(`Invalid string: ${name} must be at most 100 characters`, name);
      }
    }
    const timestamp = params.timestamp === undefined ? now() : Number(params.timestamp);
    if (!Number.isInteger(timestamp)) throw badRequest('Invalid timestamp', 'timestamp');
    const event = {
      object: 'billing.meter_event',
      created: now(),
      event_name: params.event_name,
      identifier: params.identifier ?? mockId('mtrevt'),
      livemode: false,
      payload: { ...params.payload },
      timestamp,
    };
    const { duplicate, invalid } = state.meterConfig;
    const problem = meterProblem(event);
    if (problem) {
      const [code, message] = problem;
      if (invalid === 'refuse') throw Object.assign(badRequest(message), { code });
      state.meterErrors.push({ code, identifier: event.identifier });
      return event;
    }
    const taken = state.meterIdentifiers.get(event.identifier);
    if (taken !== undefined && now() - taken < IDENTIFIER_KEPT) {
      state.meterRepeats += 1;
      if (duplicate === 'drop') return event;
      throw Object.assign(
        badRequest('A meter event with a duplicate identifier has already been submitted.'),
        { code: 'duplicate_meter_event' },
      );
    }
    state.meterIdentifiers.set(event.identifier, event.created);
    state.meterEvents.push(event);
    return event;
  }

  /** The event as `takeMeterEvent` answers it, unless a failure was ordered for its customer. */
  function createMeterEvent(params) {
    const failure = state.meterFailures.find(
      (f) => f.customer === null || f.customer === params.payload?.stripe_customer_id,
    );
    if (failure) {
      failure.times -= 1;
      if (failure.times === 0) state.meterFailures.splice(state.meterFailures.indexOf(failure), 1);
    }
    const lost = () =>
      Object.assign(new Error('stripe-mock: a failure that was asked for.'), {
        status: 500,
        type: 'api_error',
      });
    if (failure?.mode === 'before') throw lost();
    const event = takeMeterEvent(params);
    if (failure) throw lost();
    return event;
  }

  /** GET /v1/billing/meters/:id/event_summaries: one summary of the whole range, or none. */
  function meterSummaries(meterId, params) {
    const meter = meterOf(meterId);
    const [from, to] = ['start_time', 'end_time'].map((name) => {
      if (params[name] === undefined) throw badRequest(`Missing required param: ${name}.`, name);
      const at = Number(params[name]);
      if (!Number.isInteger(at) || at % 60 !== 0) {
        throw badRequest(`${name} must be aligned with minute boundaries.`, name);
      }
      return at;
    });
    if (params.customer === undefined) {
      throw badRequest('Missing required param: customer.', 'customer');
    }
    customerOf(params.customer);
    if (from >= to) throw badRequest('end_time must be after start_time.', 'end_time');
    if (params.value_grouping_window !== undefined) {
      throw badRequest('stripe-mock: only the whole range is summed.', 'value_grouping_window');
    }
    const events = state.meterEvents.filter(
      (e) =>
        e.event_name === meter.event_name &&
        payloadOf(meter, e).customer === params.customer &&
        e.timestamp >= from &&
        e.timestamp < to,
    );
    const summary = {
      id: mockId('mtrusg'),
      object: 'billing.meter_event_summary',
      aggregated_value: aggregate(meter, events),
      end_time: to,
      livemode: false,
      meter: meter.id,
      start_time: from,
    };
    return {
      object: 'list',
      data: events.length > 0 ? [summary] : [],
      has_more: false,
      url: `/v1/billing/meters/${meter.id}/event_summaries`,
    };
  }

  /** POST /mock/meter-events/(config|fail|forget). */
  function controlMeterEvents(what, input) {
    if (what === 'config') {
      const next = { ...state.meterConfig, ...input };
      if (!['drop', 'refuse'].includes(next.duplicate)) {
        throw badRequest('duplicate must be "drop" or "refuse"', 'duplicate');
      }
      if (!['report', 'refuse'].includes(next.invalid)) {
        throw badRequest('invalid must be "report" or "refuse"', 'invalid');
      }
      state.meterConfig = { duplicate: next.duplicate, invalid: next.invalid };
      return state.meterConfig;
    }
    if (what === 'fail') {
      const { customer = null, mode, times = 1 } = input;
      if (mode !== 'before' && mode !== 'after') {
        throw badRequest('mode must be "before" or "after"', 'mode');
      }
      if (!Number.isInteger(times) || times < 1)
        throw badRequest('Invalid integer: times', 'times');
      if (customer !== null) customerOf(customer);
      state.meterFailures.push({ customer, mode, times });
      return { customer, mode, times };
    }
    const forgotten = state.meterIdentifiers.size;
    state.meterIdentifiers.clear();
    return { forgotten };
  }

  // ---- Credit balance, invoices list and planting (service credits) ----

  const missing = (message, param) =>
    Object.assign(new Error(message), {
      status: 404,
      code: 'resource_missing',
      param,
      type: 'invalid_request_error',
    });

  /** A renewal invoice of a customer with a balance below 0 uses it, as Stripe does at finalization. */
  function useBalance(invoice) {
    const customer = state.customers.get(invoice.customer);
    if (!customer || !(customer.balance < 0) || invoice.amount_due <= 0) return;
    const used = Math.min(-customer.balance, invoice.amount_due);
    const starting = customer.balance;
    customer.balance += used;
    invoice.starting_balance = starting;
    invoice.ending_balance = customer.balance;
    invoice.amount_due -= used;
    if (invoice.amount_paid > 0) invoice.amount_paid = invoice.amount_due;
    else invoice.amount_remaining = invoice.amount_due;
    recordBalance(customer, {
      amount: used,
      currency: invoice.currency,
      description: null,
      metadata: {},
      type: 'applied_to_invoice',
      invoice: invoice.id,
    });
  }

  function recordBalance(customer, fields) {
    customer.currency ??= fields.currency;
    const entry = {
      id: mockId('cbtxn'),
      object: 'customer_balance_transaction',
      amount: fields.amount,
      created: now(),
      credit_note: null,
      currency: fields.currency,
      customer: customer.id,
      description: fields.description ?? null,
      ending_balance: customer.balance,
      invoice: fields.invoice ?? null,
      livemode: false,
      metadata: fields.metadata ?? {},
      type: fields.type ?? 'adjustment',
    };
    const list = state.balanceTransactions.get(customer.id) ?? [];
    list.push(entry);
    state.balanceTransactions.set(customer.id, list);
    return entry;
  }

  function customerOf(id) {
    const customer = state.customers.get(id);
    if (!customer) throw missing(`No such customer: '${id}'`, 'customer');
    return customer;
  }

  /**
   * Stripe's list paging: newest first (equal times: the later made first), `limit`,
   * `starting_after`. `ordered` items (invoice lines, which have no time) keep their order.
   */
  function listPage(items, params, url, label, ordered = false) {
    let limit = 10;
    if (params.limit !== undefined) {
      limit = Number(params.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw badRequest('Invalid limit: it must be an integer between 1 and 100.', 'limit');
      }
    }
    const sorted = items.map((item, i) => ({ item, i }));
    if (!ordered) sorted.sort((a, b) => b.item.created - a.item.created || b.i - a.i);
    let start = 0;
    if (params.starting_after !== undefined) {
      const at = sorted.findIndex((e) => e.item.id === params.starting_after);
      if (at < 0) throw missing(`No such ${label}: '${params.starting_after}'`, 'starting_after');
      start = at + 1;
    }
    const data = sorted.slice(start, start + limit).map((e) => e.item);
    return { object: 'list', data, has_more: start + limit < sorted.length, url };
  }

  /** The `created[gte|gt|lte|lt]` filter of a list. */
  function createdWithin(params) {
    const created = params.created ?? {};
    const bound = (name) => (created[name] === undefined ? null : Number(created[name]));
    const [gte, gt, lte, lt] = ['gte', 'gt', 'lte', 'lt'].map(bound);
    return (item) =>
      (gte === null || item.created >= gte) &&
      (gt === null || item.created > gt) &&
      (lte === null || item.created <= lte) &&
      (lt === null || item.created < lt);
  }

  function listInvoices(params) {
    if (params.customer !== undefined) customerOf(params.customer);
    const within = createdWithin(params);
    const items = [...state.invoices.values()].filter(
      (inv) =>
        (params.customer === undefined || inv.customer === params.customer) &&
        (params.subscription === undefined ||
          inv.parent?.subscription_details?.subscription === params.subscription) &&
        (params.status === undefined || inv.status === params.status) &&
        within(inv),
    );
    const named = [['subscription', state.subscriptions]];
    const page = listBy(items, params, '/v1/invoices', 'invoice', named);
    return { ...page, data: page.data.map(invoiceView) };
  }

  // ---- Reading revenue: invoice lines, payments, charges, refunds, disputes, events (TAB2) ----

  /** An invoice object as Stripe answers it: with its first ten lines only. */
  function invoiceView(invoice) {
    const lines = invoice.lines;
    if (!(lines?.data.length > 10)) return invoice;
    return { ...invoice, lines: { ...lines, data: lines.data.slice(0, 10), has_more: true } };
  }

  function objectOf(map, id, label) {
    const found = map.get(id);
    if (!found) throw missing(`No such ${label}: '${id}'`, 'id');
    return found;
  }

  /** The invoice's own lines, then the planted ones; a planted line replaces one of its id. */
  function listLines(invoiceId, params) {
    const invoice = objectOf(state.invoices, invoiceId, 'invoice');
    const byId = new Map((invoice.lines?.data ?? []).map((line) => [line.id, line]));
    for (const line of state.lines.values()) {
      if (line.invoice === invoiceId) byId.set(line.id, line);
    }
    const url = `/v1/invoices/${invoiceId}/lines`;
    return listPage([...byId.values()], params, url, 'line item', true);
  }

  /** A list filtered by an object's id: an id that neither exists nor matches is refused. */
  function listBy(items, params, url, label, named) {
    if (items.length === 0) {
      for (const [name, map] of named) {
        if (params[name] !== undefined) objectOf(map, params[name], name);
      }
    }
    return listPage(items, params, url, label);
  }

  function listRefunds(params) {
    const within = createdWithin(params);
    const items = [...state.refunds.values()].filter(
      (r) =>
        (params.charge === undefined || r.charge === params.charge) &&
        (params.payment_intent === undefined || r.payment_intent === params.payment_intent) &&
        within(r),
    );
    return listBy(items, params, '/v1/refunds', 'refund', [['charge', state.charges]]);
  }

  function listDisputes(params) {
    const within = createdWithin(params);
    const items = [...state.disputes.values()].filter(
      (d) => (params.charge === undefined || d.charge === params.charge) && within(d),
    );
    return listBy(items, params, '/v1/disputes', 'dispute', [['charge', state.charges]]);
  }

  function listEvents(params) {
    const within = createdWithin(params);
    const items = [...state.eventLog.values()].filter(
      (e) =>
        (params.types === undefined || params.types.includes(e.type)) &&
        (params.type === undefined || e.type === params.type) &&
        within(e),
    );
    return listPage(items, params, '/v1/events', 'event');
  }

  /** POST /mock/objects: whole objects, kept as given. */
  function plantObjects(input) {
    const maps = {
      invoices: state.invoices,
      lines: state.lines,
      invoice_payments: state.invoicePayments,
      charges: state.charges,
      refunds: state.refunds,
      disputes: state.disputes,
      events: state.eventLog,
    };
    // Everything is checked before anything is planted.
    const planted = Object.entries(input).map(([kind, given]) => {
      if (!Object.hasOwn(maps, kind)) throw badRequest(`Unknown kind of object: ${kind}`, kind);
      const list =
        kind === 'lines' && !Array.isArray(given)
          ? Object.entries(given).flatMap(([invoice, lines]) =>
              lines.map((line) => ({ ...line, invoice })),
            )
          : given;
      if (!Array.isArray(list) || list.some((o) => typeof o?.id !== 'string')) {
        throw badRequest(`${kind} must be a list of objects with an id.`, kind);
      }
      return [kind, list];
    });
    for (const [kind, list] of planted) for (const o of list) maps[kind].set(o.id, o);
    return Object.fromEntries(planted.map(([kind, list]) => [kind, list.length]));
  }

  /** The charge that paid the invoice. */
  function chargeFor(invoiceId) {
    objectOf(state.invoices, invoiceId, 'invoice');
    for (const p of state.invoicePayments.values()) {
      if (p.invoice !== invoiceId || p.status !== 'paid') continue;
      const charge =
        p.payment.type === 'charge'
          ? state.charges.get(p.payment.charge)
          : [...state.charges.values()].find(
              (c) => c.payment_intent && c.payment_intent === p.payment.payment_intent,
            );
      if (charge) return charge;
    }
    throw badRequest(`The invoice '${invoiceId}' has no charge.`, 'invoice');
  }

  /** `input.amount`, else `fallback`: a whole number from 1 to `most`. */
  function amountOf(input, fallback, most) {
    const amount = input.amount ?? fallback;
    if (!Number.isInteger(amount) || amount < 1 || amount > most) {
      throw badRequest(`amount must be an integer from 1 to ${most}.`, 'amount');
    }
    return amount;
  }

  const REFUND_STATUSES = ['pending', 'requires_action', 'succeeded', 'failed', 'canceled'];
  /** What a refund in this status counts in `charge.amount_refunded`. */
  const refunded = (refund) => (['failed', 'canceled'].includes(refund.status) ? 0 : refund.amount);

  function markRefunded(charge, change) {
    charge.amount_refunded += change;
    charge.refunded = charge.amount_refunded >= charge.amount;
  }

  function refundStatus(status) {
    if (!REFUND_STATUSES.includes(status)) throw badRequest(`Invalid status: ${status}`, 'status');
    return status;
  }

  async function makeRefund(input) {
    const charge = chargeFor(input.invoice);
    const status = refundStatus(input.status ?? 'succeeded');
    const left = charge.amount - charge.amount_refunded;
    const refund = {
      id: mockId('re'),
      object: 'refund',
      amount: amountOf(input, left, left),
      application: null,
      balance_transaction: status === 'succeeded' ? mockId('txn') : null,
      charge: charge.id,
      created: now(),
      currency: charge.currency,
      customer: charge.customer,
      customer_account: null,
      metadata: {},
      payment_intent: charge.payment_intent,
      payment_method: null,
      reason: 'requested_by_customer',
      receipt_number: null,
      source_transfer_reversal: null,
      status,
      transfer_reversal: null,
    };
    state.refunds.set(refund.id, refund);
    markRefunded(charge, refunded(refund));
    await emit('charge.refunded', charge, input.notify);
    return refund;
  }

  async function changeRefund(id, input) {
    const refund = objectOf(state.refunds, id, 'refund');
    const status = refundStatus(input.status);
    const before = refunded(refund);
    refund.status = status;
    const charge = state.charges.get(refund.charge);
    if (charge) markRefunded(charge, refunded(refund) - before);
    await emit('refund.updated', refund, input.notify);
    if (status === 'failed') await emit('refund.failed', refund, input.notify);
    return refund;
  }

  /** The balance transaction of a dispute: below 0 the funds are taken, above 0 given back. */
  function disputeMove(dispute, amount) {
    const at = now();
    return {
      id: mockId('txn'),
      object: 'balance_transaction',
      amount,
      available_on: at,
      balance_type: 'payments',
      created: at,
      currency: dispute.currency,
      description: null,
      exchange_rate: null,
      fee: 0,
      fee_details: [],
      net: amount,
      reporting_category: amount < 0 ? 'dispute' : 'dispute_reversal',
      source: dispute.id,
      status: 'available',
      type: 'adjustment',
    };
  }

  function openDispute(charge, amount) {
    const dispute = {
      id: mockId('du'),
      object: 'dispute',
      amount,
      balance_transactions: [],
      charge: charge.id,
      created: now(),
      currency: charge.currency,
      enhanced_eligibility_types: [],
      evidence: clone(fixture('charge.dispute.funds_withdrawn').data.object.evidence),
      evidence_details: {
        due_by: null,
        enhanced_eligibility: {},
        has_evidence: false,
        past_due: false,
        submission_count: 0,
        submission_method: 'not_submitted',
      },
      intended_submission_method: null,
      is_charge_refundable: false,
      livemode: false,
      metadata: {},
      payment_intent: charge.payment_intent,
      reason: 'general',
      status: 'needs_response',
    };
    dispute.balance_transactions.push(disputeMove(dispute, -amount));
    state.disputes.set(dispute.id, dispute);
    charge.disputed = true;
    return dispute;
  }

  async function makeDispute(input) {
    const charge = chargeFor(input.invoice);
    if (input.outcome === 'withdrawn') {
      const left = charge.amount - charge.amount_refunded;
      const dispute = openDispute(charge, amountOf(input, left, charge.amount));
      await emit('charge.dispute.funds_withdrawn', dispute, input.notify);
      return dispute;
    }
    if (input.outcome !== 'reinstated') {
      throw badRequest('outcome must be "withdrawn" or "reinstated"', 'outcome');
    }
    const open = [...state.disputes.values()].findLast(
      (d) =>
        d.charge === charge.id &&
        d.balance_transactions.some((t) => t.amount < 0) &&
        !d.balance_transactions.some((t) => t.amount > 0),
    );
    if (!open) throw badRequest('No dispute of this invoice has funds withdrawn.', 'invoice');
    open.balance_transactions.push(disputeMove(open, amountOf(input, open.amount, open.amount)));
    open.status = 'won';
    await emit('charge.dispute.funds_reinstated', open, input.notify);
    return open;
  }

  /** GET /v1/subscriptions: Stripe leaves `canceled` ones out unless `status` names them or is `all`. */
  function listSubscriptions(params) {
    if (params.customer !== undefined) customerOf(params.customer);
    const status = params.status;
    const items = [...state.subscriptions.values()].filter(
      (sub) =>
        (params.customer === undefined || sub.customer === params.customer) &&
        (status === 'all' ||
          (status === undefined ? sub.status !== 'canceled' : sub.status === status)),
    );
    return listPage(items, params, '/v1/subscriptions', 'subscription');
  }

  const fingerprintOf = (req, params, path) => JSON.stringify([req.method, path, params]);

  /**
   * What was saved for the request's idempotency key, or `undefined` for a new one, one without a key
   * and one whose key has expired. While its first request is still running: 409, whatever it asks;
   * then the same key with other parameters: 400.
   */
  function recall(req, params, path) {
    const key = req.headers['idempotency-key'];
    const known = key ? state.idempotency.get(key) : undefined;
    if (!known) return undefined;
    if (now() - known.at >= KEY_LIFE) {
      state.idempotency.delete(key);
      return undefined;
    }
    if (!known.answer && !known.error) {
      throw Object.assign(
        new Error(`There is currently another in-progress request using the key '${key}'.`),
        { status: 409, code: 'idempotency_key_in_use', type: 'idempotency_error' },
      );
    }
    if (known.fingerprint !== fingerprintOf(req, params, path)) {
      throw Object.assign(
        new Error(
          `Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than '${key}' if you meant to execute a different request.`,
        ),
        { status: 400, type: 'idempotency_error' },
      );
    }
    return known;
  }

  /**
   * The first answer of a key again (header `Idempotent-Replayed`). A request that was refused leaves
   * its key unused (docs.stripe.com/api/idempotent_requests).
   */
  async function idempotent(req, res, params, path, make) {
    const known = recall(req, params, path);
    if (known) {
      res.setHeader('idempotent-replayed', 'true');
      return known.answer;
    }
    const key = req.headers['idempotency-key'];
    if (!key) return make();
    const entry = { fingerprint: fingerprintOf(req, params, path), at: now(), answer: null };
    state.idempotency.set(key, entry);
    try {
      const answer = await make();
      entry.answer = clone(answer);
      return answer;
    } catch (error) {
      state.idempotency.delete(key);
      throw error;
    }
  }

  function createBalanceTransaction(customerId, params) {
    const customer = customerOf(customerId);
    const amount = Number(params.amount);
    if (params.amount === undefined || !Number.isInteger(amount)) {
      throw badRequest('Invalid integer: amount', 'amount');
    }
    const currency = String(params.currency ?? '').toLowerCase();
    if (!currency) throw badRequest('Missing required param: currency.', 'currency');
    if (customer.currency && customer.currency !== currency) {
      throw badRequest(
        `You cannot combine currencies on a single customer. This customer has had a transaction in ${customer.currency}, but you are trying to use ${currency}.`,
        'currency',
      );
    }
    customer.balance += amount;
    return recordBalance(customer, {
      amount,
      currency,
      description: params.description,
      metadata: params.metadata ? { ...params.metadata } : {},
    });
  }

  /** Plants an invoice (POST /mock/invoices): one line whose period covers `period_days`. */
  function plantInvoice(input) {
    const customer = customerOf(input.customer);
    const currency = String(input.currency ?? '').toLowerCase();
    const excluding = input.amount_excluding_tax;
    const tax = input.tax ?? 0;
    if (!currency) throw badRequest('Missing required param: currency.', 'currency');
    if (!Number.isInteger(excluding) || !Number.isInteger(tax) || excluding < 0 || tax < 0) {
      throw badRequest('amount_excluding_tax and tax must be integers of at least 0.');
    }
    const status = input.status ?? 'paid';
    if (!['draft', 'open', 'paid', 'uncollectible', 'void'].includes(status)) {
      throw badRequest(`Invalid status: ${status}`, 'status');
    }
    const created = input.created ?? now();
    const days = input.period_days ?? 30;
    const total = excluding + tax;
    const paid = status === 'paid';
    const invoice = clone(fixture('invoice.paid').data.object);
    const id = mockId('in');
    const line = {
      id: mockId('il'),
      object: 'line_item',
      amount: excluding,
      currency,
      description: null,
      parent: null,
      period: { start: created, end: created + days * DAY },
      pricing: null,
      quantity: 1,
    };
    Object.assign(invoice, {
      id,
      created,
      currency,
      customer: customer.id,
      customer_email: customer.email ?? null,
      status,
      billing_reason: 'manual',
      amount_due: total,
      amount_paid: paid ? total : 0,
      amount_remaining: paid ? 0 : total,
      subtotal: excluding,
      total,
      total_excluding_tax: excluding,
      total_taxes:
        tax > 0
          ? [
              {
                amount: tax,
                tax_behavior: 'exclusive',
                tax_rate_details: null,
                taxability_reason: 'standard_rated',
                taxable_amount: excluding,
                type: 'tax_rate_details',
              },
            ]
          : [],
      period_start: line.period.start,
      period_end: line.period.end,
      parent: null,
      lines: { object: 'list', data: [line], has_more: false, url: `/v1/invoices/${id}/lines` },
    });
    invoice.status_transitions = transitions(created, paid ? created : null);
    state.invoices.set(id, invoice);
    settle(invoice);
    return invoice;
  }

  /** A session by its id; one whose time is over is `expired` from then on. */
  function sessionOf(id) {
    const session = state.sessions.get(id);
    if (session?.status === 'open' && session.expires_at <= now()) {
      Object.assign(session, { status: 'expired', url: null });
    }
    return session;
  }

  /** POST /v1/checkout/sessions/:id/expire: from now on nobody can pay the session. */
  function expireSession(id) {
    const session = sessionOf(id);
    if (!session) throw missing(`No such checkout.session: '${id}'`, 'session');
    if (session.status !== 'open') {
      throw badRequest(
        `Only Checkout Sessions with a status in ["open"] can be expired. This Checkout Session has a status of \`${session.status}\`.`,
      );
    }
    return Object.assign(session, { status: 'expired', url: null });
  }

  /** The customer and the subscription a Checkout session makes, with its first invoice. */
  function subscribe(session, paid) {
    const created = now();
    // The address Checkout collects when it is required (the stand-in always "enters" this one).
    const collected =
      session.billing_address_collection === 'required' || session.automatic_tax?.enabled
        ? { ...MOCK_ADDRESS }
        : null;
    let customer = session.customer ? state.customers.get(session.customer) : undefined;
    if (customer) {
      const update = session._customer_update ?? {};
      if (update.address === 'auto' && collected) customer.address = { ...collected };
    } else {
      customer = {
        id: mockId('cus'),
        object: 'customer',
        created,
        address: collected ? { ...collected } : null,
        email: session.customer_email,
        livemode: false,
        metadata: {},
        name: null,
        balance: 0,
        currency: null,
      };
      state.customers.set(customer.id, customer);
    }
    const line = session._line_items[0];
    const sub = clone(fixture('customer.subscription.created').data.object);
    const subId = mockId('sub');
    Object.assign(sub, {
      id: subId,
      created,
      start_date: created,
      billing_cycle_anchor: created,
      customer: customer.id,
      metadata: clone(session._subscription_metadata),
      status: paid ? 'active' : 'incomplete',
    });
    const trialDays = session._trial_days;
    const price = clone(state.prices.get(line.price));
    const periodEnd = trialDays ? created + trialDays * DAY : created + periodOf(price);
    if (trialDays) {
      Object.assign(sub, { status: 'trialing', trial_start: created, trial_end: periodEnd });
    }
    sub.items = {
      object: 'list',
      data: [
        {
          ...seatItem(sub),
          id: mockId('si'),
          created,
          current_period_start: created,
          current_period_end: periodEnd,
          price,
          quantity: line.quantity,
          subscription: subId,
        },
      ],
      has_more: false,
      url: `/v1/subscription_items?subscription=${subId}`,
    };
    state.subscriptions.set(subId, sub);
    // A trial's first invoice is zero; Stripe charges at the trial's end.
    const invoice = invoiceFor(
      sub,
      paid ? 'invoice.paid' : 'invoice.payment_failed',
      trialDays ? 0 : undefined,
    );
    settle(invoice);
    return { customer, sub, invoice, collected };
  }

  /** "Pay": customer, subscription and paid invoice; the three webhooks of a paid Checkout. */
  async function pay(sessionId) {
    const session = sessionOf(sessionId);
    if (!session) throw Object.assign(new Error('no such session'), { status: 404 });
    if (session.status === 'complete') return session;
    if (session.status !== 'open') throw badRequest('This Checkout Session has expired.');
    const { customer, sub, invoice, collected } = subscribe(session, true);
    Object.assign(session, {
      status: 'complete',
      // Stripe's answer for a session whose payment is delayed to the trial's end.
      payment_status: session._trial_days ? 'no_payment_required' : 'paid',
      customer: customer.id,
      subscription: sub.id,
      invoice: invoice.id,
      customer_details: {
        ...session.customer_details,
        address: collected ? { ...collected } : null,
        email: customer.email ?? session.customer_email,
      },
      url: null,
    });
    await send('customer.subscription.created', sub);
    await send('invoice.paid', invoice);
    await send('checkout.session.completed', publicSession(session));
    return session;
  }

  /** The first payment of a Checkout is declined, and the customer leaves it. */
  async function decline(sessionId) {
    const session = sessionOf(sessionId);
    if (!session) throw Object.assign(new Error('no such session'), { status: 404 });
    if (session.status !== 'open') throw badRequest('This Checkout session is not open.', 'id');
    if (session._trial_days) throw badRequest('A session with a trial has no first payment.', 'id');
    const { sub, invoice } = subscribe(session, false);
    invoice.billing_reason = 'subscription_create';
    Object.assign(session, { status: 'expired', url: null });
    await send('customer.subscription.created', sub);
    await send('invoice.payment_failed', invoice);
    return { subscription: sub, invoice };
  }

  /** 23 hours after a first payment that never came: the subscription expires, its invoice is void. */
  async function expireIncomplete(subId) {
    const sub = subscriptionOf(subId);
    if (sub.status !== 'incomplete') {
      throw badRequest(`The subscription '${subId}' is not incomplete.`);
    }
    const invoice = invoiceOf(sub.latest_invoice);
    const previous = { status: sub.status };
    sub.status = 'incomplete_expired';
    invoice.status = 'void';
    await send('customer.subscription.updated', sub, previous);
    await send('invoice.voided', invoice);
    return { subscription: sub, invoice };
  }

  async function setQuantity(subId, quantity) {
    const sub = subscriptionOf(subId);
    const item = seatItem(sub);
    const previous = { items: clone(sub.items) };
    item.quantity = quantity;
    await send('customer.subscription.updated', sub, previous);
    return sub;
  }

  /** The invoice of that id, or 404 `resource_missing` as Stripe answers. */
  function invoiceOf(id) {
    const invoice = state.invoices.get(id);
    if (!invoice) throw missing(`No such invoice: '${id}'`, 'id');
    return invoice;
  }

  /** Marks an invoice as paid, as Stripe shows one that was paid after it had failed. */
  function markPaid(invoice) {
    Object.assign(invoice, {
      status: 'paid',
      attempted: true,
      amount_paid: invoice.amount_due,
      amount_remaining: 0,
      status_transitions: { ...invoice.status_transitions, paid_at: now() },
    });
    settle(invoice);
  }

  /** Whether nothing is owed of the invoice at Stripe: paid, or forgiven by hand. */
  const isSettled = (invoice) =>
    invoice.status === 'paid' ||
    (invoice.status === 'uncollectible' &&
      invoice.status_details?.uncollectible?.reason === 'user_forgiven');

  /**
   * Sends the event of an invoice that changed, then what it did to its subscription. Stripe's
   * default: the status follows the most recent invoice that is not void, so settling that one
   * makes an `incomplete`, `past_due` or `unpaid` subscription `active`; another one changes no
   * status. A subscription that ended stays as it is.
   */
  async function invoiceChanged(type, invoice) {
    const subId = invoice.parent?.subscription_details?.subscription;
    const sub = state.subscriptions.get(subId);
    const latest = [...state.invoices.values()]
      .filter((i) => i.parent?.subscription_details?.subscription === subId && i.status !== 'void')
      .at(-1);
    const recovers =
      sub &&
      latest &&
      isSettled(latest) &&
      (type === 'invoice.voided' || latest.id === invoice.id) &&
      ['incomplete', 'past_due', 'unpaid'].includes(sub.status);
    const previous = recovers ? { status: sub.status } : null;
    if (recovers) sub.status = 'active';
    await send(type, invoice);
    if (previous) await send('customer.subscription.updated', sub, previous);
    return invoice;
  }

  /** Pays one invoice (open, or written off before) and sends its `invoice.paid`. */
  async function payInvoice(invoiceId) {
    const invoice = invoiceOf(invoiceId);
    if (!['open', 'uncollectible'].includes(invoice.status)) {
      throw badRequest('Invoice is not open.', 'id');
    }
    markPaid(invoice);
    return invoiceChanged('invoice.paid', invoice);
  }

  /** The customer pays every invoice of the subscription that is open, the oldest first, each with its event. */
  async function payOpen(subId) {
    const open = listInvoices({ subscription: subId, status: 'open', limit: 100 }).data;
    const paid = [];
    for (const invoice of open.reverse()) paid.push(await payInvoice(invoice.id));
    return paid;
  }

  /** Voids one invoice by hand and sends its `invoice.voided`. */
  async function voidInvoice(invoiceId) {
    const invoice = invoiceOf(invoiceId);
    if (!['open', 'uncollectible'].includes(invoice.status)) {
      throw badRequest('You can only void an invoice that is open or uncollectible.', 'id');
    }
    invoice.status = 'void';
    return invoiceChanged('invoice.voided', invoice);
  }

  /** Writes one open invoice off, for the reason Stripe gives, and sends the event of it. */
  async function writeOff(invoiceId, reason = 'user_forgiven') {
    const invoice = invoiceOf(invoiceId);
    if (!UNCOLLECTIBLE_REASONS.includes(reason)) {
      throw badRequest(`Invalid reason: ${reason}`, 'reason');
    }
    if (invoice.status !== 'open') throw badRequest('Invoice is not open.', 'id');
    Object.assign(invoice, {
      status: 'uncollectible',
      status_details: { ...invoice.status_details, uncollectible: { reason } },
    });
    return invoiceChanged('invoice.marked_uncollectible', invoice);
  }

  /**
   * A renewal: a paid invoice makes a past-due subscription active and pays its own invoice only (what
   * failed before stays open, as at Stripe, until `payInvoice`); a failed one makes it past due and
   * stays open.
   */
  async function renew(subId, outcome) {
    const sub = subscriptionOf(subId);
    const failed = outcome === 'failed';
    // A past-due subscription is in the period it has not paid yet.
    if (sub.status !== 'past_due') startPeriod(sub, now());
    const invoice = invoiceFor(sub, failed ? 'invoice.payment_failed' : 'invoice.paid');
    addPending(sub, invoice);
    useBalance(invoice);
    settle(invoice);
    const status = failed ? 'past_due' : 'active';
    const previous = sub.status === status ? null : { status: sub.status };
    sub.status = status;
    await send(failed ? 'invoice.payment_failed' : 'invoice.paid', invoice);
    if (previous) await send('customer.subscription.updated', sub, previous);
    return invoice;
  }

  async function cancel(subId) {
    const sub = subscriptionOf(subId);
    const at = now();
    Object.assign(sub, { status: 'canceled', canceled_at: at, ended_at: at });
    await send('customer.subscription.deleted', sub);
    return sub;
  }

  /** The time passes until the period of a subscription ends in `seconds`: it moves back whole. */
  async function toLastDay(subId, seconds) {
    const sub = subscriptionOf(subId);
    if (!Number.isInteger(seconds) || seconds < 1) {
      throw badRequest('seconds must be a whole number of 1 or more', 'seconds');
    }
    const passed = seatItem(sub).current_period_end - (now() + seconds);
    if (ENDED_STATUSES.includes(sub.status) || passed < 0) {
      throw badRequest(`The subscription '${subId}' has no such time left.`);
    }
    const previous = { items: clone(sub.items), cancel_at: sub.cancel_at };
    for (const item of sub.items.data) {
      item.current_period_start -= passed;
      item.current_period_end -= passed;
      const whole = wholeEnds.get(item.id);
      if (whole !== undefined) wholeEnds.set(item.id, whole - passed);
    }
    if (sub.cancel_at !== null) sub.cancel_at -= passed;
    await send('customer.subscription.updated', sub, previous);
    return sub;
  }

  /** The end a subscription is set to comes now, as when its last period runs out. */
  async function endPeriod(subId) {
    const sub = subscriptionOf(subId);
    const set = sub.cancel_at_period_end || sub.cancel_at !== null;
    if (ENDED_STATUSES.includes(sub.status) || !set) {
      throw badRequest(`The subscription '${subId}' is not set to end.`);
    }
    const at = now();
    for (const item of sub.items.data) {
      item.current_period_end = at;
      wholeEnds.delete(item.id);
    }
    if (sub.cancel_at !== null) sub.cancel_at = at;
    if (sub.status === 'trialing') sub.trial_end = at;
    Object.assign(sub, { status: 'canceled', ended_at: at });
    await send('customer.subscription.deleted', sub);
    return sub;
  }

  const publicSession = (session, expand = []) => {
    const out = Object.fromEntries(Object.entries(session).filter(([k]) => !k.startsWith('_')));
    if (expand.includes('line_items')) {
      out.line_items = {
        object: 'list',
        data: session._line_items.map((l, i) => ({
          id: `li_mock${i}${session.id.slice(-8)}`,
          object: 'item',
          currency: 'eur',
          description: state.prices.get(l.price)?.nickname ?? null,
          price: clone(state.prices.get(l.price)),
          quantity: l.quantity,
        })),
        has_more: false,
        url: `/v1/checkout/sessions/${session.id}/line_items`,
      };
    }
    if (expand.includes('subscription') && out.subscription) {
      out.subscription = clone(state.subscriptions.get(out.subscription));
    }
    return out;
  };

  let base = '';

  function createSession(params) {
    const lines = (params.line_items ?? []).map((l) => ({
      price: l.price,
      quantity: Number(l.quantity ?? 1),
    }));
    if (params.mode !== 'subscription') throw badRequest('mode must be subscription');
    if (lines.length !== 1) throw badRequest('exactly one line item is supported');
    const price = state.prices.get(lines[0].price);
    if (!price) throw badRequest(`No such price: '${lines[0].price}'`, 'line_items[0][price]');
    if (isMetered(price)) {
      throw badRequest('stripe-mock: a Checkout takes a price per seat.', 'line_items[0][price]');
    }
    if (!Number.isInteger(lines[0].quantity) || lines[0].quantity < 1) {
      throw badRequest('quantity must be at least 1', 'line_items[0][quantity]');
    }
    if (!params.success_url) throw badRequest('Missing required param: success_url.');
    const flag = (v) => v === true || v === 'true';
    const tax = flag(params.automatic_tax?.enabled);
    let customer = null;
    if (params.customer !== undefined) {
      customer = state.customers.get(params.customer);
      if (!customer) throw badRequest(`No such customer: '${params.customer}'`, 'customer');
      if (params.customer_email !== undefined) {
        throw badRequest(
          'You may only specify one of these parameters: customer, customer_email.',
          'customer_email',
        );
      }
    }
    const update = params.customer_update;
    if (update !== undefined && !customer) {
      throw badRequest(
        'You can only pass `customer_update` when you also pass `customer`.',
        'customer_update',
      );
    }
    if (tax && customer && !customer.address && update?.address !== 'auto') {
      throw badRequest(
        'Automatic tax calculation in Checkout requires a valid address on the Customer. Add a valid address to the Customer or set `customer_update[address]` to `auto` to save the address collected in Checkout.',
        'customer',
      );
    }
    let trialDays = null;
    if (params.subscription_data?.trial_period_days !== undefined) {
      trialDays = Number(params.subscription_data.trial_period_days);
      if (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 730) {
        throw badRequest(
          'trial_period_days must be an integer between 1 and 730.',
          'subscription_data[trial_period_days]',
        );
      }
    }
    const expiresAt = params.expires_at === undefined ? now() + DAY : Number(params.expires_at);
    // A few seconds of grace for the time between the caller's clock and this one.
    if (!(expiresAt >= now() + 30 * 60 - 5 && expiresAt <= now() + DAY + 5)) {
      throw badRequest(
        'The `expires_at` timestamp must be between 30 minutes and 24 hours from Checkout Session creation.',
        'expires_at',
      );
    }
    const session = clone(fixture('checkout.session.completed').data.object);
    const id = `cs_test_${randomBytes(12).toString('hex')}`;
    // With a trial nothing is due today.
    const amount = trialDays ? 0 : (price.unit_amount ?? 0) * lines[0].quantity;
    const amountTax = tax ? Math.round(amount * MOCK_TAX_RATE) : 0;
    Object.assign(session, {
      id,
      created: now(),
      expires_at: expiresAt,
      amount_subtotal: amount,
      amount_total: amount + amountTax,
      automatic_tax: {
        enabled: tax,
        liability: null,
        provider: null,
        status: tax ? 'complete' : null,
      },
      billing_address_collection: params.billing_address_collection ?? null,
      tax_id_collection: { enabled: flag(params.tax_id_collection?.enabled), required: 'never' },
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: amountTax },
      cancel_url: params.cancel_url ?? null,
      success_url: params.success_url,
      client_reference_id: params.client_reference_id ?? null,
      customer: customer?.id ?? null,
      customer_email: params.customer_email ?? null,
      customer_details: null,
      invoice: null,
      metadata: params.metadata ?? {},
      mode: params.mode,
      payment_method_collection: params.payment_method_collection ?? 'always',
      payment_status: 'unpaid',
      status: 'open',
      subscription: null,
      url: `${base}/checkout/${id}`,
      _customer_update: update ? { ...update } : null,
      _line_items: lines,
      _subscription_metadata: params.subscription_data?.metadata ?? {},
      // Kept only when asked for (a session without a trial holds nothing about one).
      ...(trialDays ? { _trial_days: trialDays } : {}),
    });
    state.sessions.set(id, session);
    return session;
  }

  const METERED_QUANTITY = 'Quantity should not be specified where usage_type is `metered`.';

  const badRequest = (message, param) =>
    Object.assign(new Error(message), { status: 400, param, type: 'invalid_request_error' });

  function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json', 'request-id': mockId('req') });
    res.end(JSON.stringify(body));
  }
  function html(res, status, body) {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  }
  function redirect(res, location) {
    res.writeHead(303, { location });
    res.end();
  }

  async function readBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }

  async function api(req, res, url, body) {
    const auth = req.headers.authorization ?? '';
    if (!/^Bearer sk_test_\S+$/.test(auth)) {
      return json(res, 401, {
        error: { type: 'invalid_request_error', message: 'Invalid API Key provided' },
      });
    }
    const params = req.method === 'GET' ? parseForm(url.search.slice(1)) : parseForm(body);
    const path = url.pathname;
    let m;
    const invoiced = await invoicing.api(req, params, path);
    if (invoiced !== undefined) return json(res, 200, invoiced);
    const priced = await prices.api(req, res, params, path);
    if (priced !== undefined) return json(res, 200, priced);
    if (req.method === 'GET' && path === '/v1/prices') {
      const keys = params.lookup_keys ?? [];
      let data = [...state.prices.values()];
      if (keys.length > 0) data = data.filter((p) => keys.includes(p.lookup_key));
      if (params.active !== undefined)
        data = data.filter((p) => String(p.active) === params.active);
      if (params.product !== undefined) {
        const { id } = prices.productOf(params.product, 'product');
        data = data.filter((p) => p.product === id);
      }
      return json(res, 200, listPage(data, params, '/v1/prices', 'price'));
    }
    m = req.method === 'GET' ? path.match(/^\/v1\/prices\/([^/]+)$/) : null;
    if (m) {
      const price = state.prices.get(m[1]);
      if (price) return json(res, 200, price);
    }
    if (req.method === 'POST' && path === '/v1/checkout/sessions') {
      return json(res, 200, publicSession(createSession(params)));
    }
    m = req.method === 'GET' ? path.match(/^\/v1\/checkout\/sessions\/([^/]+)$/) : null;
    if (m) {
      const session = sessionOf(m[1]);
      if (session) return json(res, 200, publicSession(session, params.expand ?? []));
    }
    m = req.method === 'POST' ? path.match(/^\/v1\/checkout\/sessions\/([^/]+)\/expire$/) : null;
    if (m) return json(res, 200, publicSession(expireSession(m[1]), params.expand ?? []));
    if (req.method === 'GET' && path === '/v1/subscriptions') {
      return json(res, 200, listSubscriptions(params));
    }
    m = req.method === 'GET' ? path.match(/^\/v1\/subscriptions\/([^/]+)$/) : null;
    if (m) {
      const sub = state.subscriptions.get(m[1]);
      if (sub) return json(res, 200, sub);
      throw missing(`No such subscription: '${m[1]}'`, 'id');
    }
    m = path.match(/^\/v1\/subscriptions\/([^/]+)$/);
    if (m && req.method === 'POST') {
      const answer = await idempotent(req, res, params, path, () =>
        updateSubscription(m[1], params),
      );
      return json(res, 200, answer);
    }
    if (m && req.method === 'DELETE') return json(res, 200, await cancelApi(m[1]));
    if (req.method === 'POST' && path === '/v1/subscription_items') {
      return json(res, 200, await idempotent(req, res, params, path, () => addItem(params)));
    }
    m = req.method === 'POST' ? path.match(/^\/v1\/subscription_items\/([^/]+)$/) : null;
    if (m) return json(res, 200, await updateItem(m[1], params));
    if (req.method === 'GET' && path === '/v1/billing/meters') {
      return json(res, 200, listMeters(params));
    }
    if (req.method === 'POST' && path === '/v1/billing/meter_events') {
      return json(res, 200, createMeterEvent(params));
    }
    m =
      req.method === 'GET' ? path.match(/^\/v1\/billing\/meters\/([^/]+)\/event_summaries$/) : null;
    if (m) return json(res, 200, meterSummaries(m[1], params));
    if (req.method === 'POST' && path === '/v1/invoices/create_preview') {
      return json(res, 200, previewInvoice(params));
    }
    m = req.method === 'GET' ? path.match(/^\/v1\/invoices\/([^/]+)\/lines$/) : null;
    const lines = m && state.previews.get(m[1]);
    if (lines) {
      const start = lines.findIndex((line) => line.id === params.starting_after) + 1;
      const data = lines.slice(start, start + Number(params.limit ?? 10));
      return json(res, 200, {
        object: 'list',
        data,
        has_more: start + data.length < lines.length,
        url: path,
      });
    }
    if (req.method === 'POST' && path === '/v1/customers') {
      const customer = {
        id: mockId('cus'),
        object: 'customer',
        created: now(),
        address: params.address ? { ...params.address } : null,
        email: params.email ?? null,
        livemode: false,
        metadata: params.metadata ? { ...params.metadata } : {},
        name: params.name ?? null,
        balance: 0,
        currency: null,
      };
      state.customers.set(customer.id, customer);
      return json(res, 200, customer);
    }
    if (req.method === 'GET' && path === '/v1/invoices') {
      return json(res, 200, listInvoices(params));
    }
    m = req.method === 'GET' ? path.match(/^\/v1\/invoices\/([^/]+)(\/lines)?$/) : null;
    if (m) {
      if (m[2]) return json(res, 200, listLines(m[1], params));
      return json(res, 200, invoiceView(objectOf(state.invoices, m[1], 'invoice')));
    }
    if (req.method === 'GET') {
      const lists = {
        '/v1/refunds': listRefunds,
        '/v1/disputes': listDisputes,
        '/v1/events': listEvents,
      };
      if (Object.hasOwn(lists, path)) return json(res, 200, lists[path](params));
      m = path.match(/^\/v1\/(charges|refunds|disputes)\/([^/]+)$/);
      if (m) return json(res, 200, objectOf(state[m[1]], m[2], m[1].slice(0, -1)));
    }
    m = path.match(/^\/v1\/customers\/([^/]+)\/balance_transactions$/);
    if (m && req.method === 'POST') {
      const answer = await idempotent(req, res, params, path, () =>
        createBalanceTransaction(m[1], params),
      );
      return json(res, 200, answer);
    }
    if (m && req.method === 'GET') {
      customerOf(m[1]);
      return json(
        res,
        200,
        listPage(state.balanceTransactions.get(m[1]) ?? [], params, path, 'balance transaction'),
      );
    }
    m = path.match(/^\/v1\/customers\/([^/]+)$/);
    if (m) {
      const customer = state.customers.get(m[1]);
      if (customer) {
        if (req.method === 'POST') {
          for (const k of ['name', 'email']) if (params[k] !== undefined) customer[k] = params[k];
          if (params.metadata) Object.assign(customer.metadata, params.metadata);
        }
        return json(res, 200, customer);
      }
    }
    if (req.method === 'POST' && path === '/v1/billing_portal/sessions') {
      if (!state.customers.has(params.customer)) {
        throw badRequest(`No such customer: '${params.customer}'`, 'customer');
      }
      const id = mockId('bps');
      const portal = {
        id,
        object: 'billing_portal.session',
        created: now(),
        customer: params.customer,
        livemode: false,
        locale: params.locale ?? null,
        return_url: params.return_url ?? null,
        url: `${base}/portal/${id}`,
      };
      state.portals.set(id, portal);
      return json(res, 200, portal);
    }
    return json(res, 404, {
      error: {
        type: 'invalid_request_error',
        message: `Unrecognized request URL (${req.method}: ${path}) or no such object.`,
      },
    });
  }

  function checkoutPage(session) {
    const line = session._line_items[0];
    const price = state.prices.get(line.price);
    const money = (minor) => (minor / 100).toFixed(2);
    const code = esc(price.currency.toUpperCase());
    const taxAmount = session.total_details?.amount_tax ?? 0;
    const total = money(session.amount_total);
    return page(
      'Checkout',
      `<h1>Checkout</h1>
<p>${esc(price.nickname ?? price.id)}: ${line.quantity} × ${(price.unit_amount / 100).toFixed(2)} ${esc(price.currency.toUpperCase())} per ${esc(price.recurring.interval)}</p>
<p data-slot="tax">Tax (${session.automatic_tax?.enabled ? `${MOCK_TAX_RATE * 100}% VAT` : 'none'}): ${money(taxAmount)} ${code}</p>
<p>Total today: <strong>${total} ${code}</strong></p>
<p>${esc(session.customer_email ?? '')}</p>
<div class="row">
  <form method="post" action="/checkout/${esc(session.id)}/pay"><button type="submit">Pay</button></form>
  <form method="post" action="/checkout/${esc(session.id)}/fail"><button type="submit">Fail</button></form>
</div>`,
    );
  }

  function portalPage(portal) {
    const sub = [...state.subscriptions.values()].find(
      (s) => s.customer === portal.customer && s.status !== 'canceled',
    );
    const seats = sub
      ? `<p>Subscription: ${esc(sub.status)}, ${seatItem(sub).quantity} seats</p>
<form method="post" action="/portal/${esc(portal.id)}/seats" class="row">
  <label>Seats <input type="number" name="quantity" min="1" value="${seatItem(sub).quantity}"></label>
  <button type="submit">Update seats</button>
</form>`
      : '<p>No active subscription.</p>';
    const back = portal.return_url ? `<p><a href="${esc(portal.return_url)}">Return</a></p>` : '';
    return page('Billing portal', `<h1>Billing portal</h1>${seats}${back}`);
  }

  async function pages(req, res, url, body) {
    const path = url.pathname;
    let m;
    if (path.startsWith('/mock/')) {
      const input = req.method === 'POST' && body ? JSON.parse(body) : {};
      const done = await invoicing.control(req, path, input);
      if (done !== undefined) return json(res, 200, done);
    }
    m = path.match(/^\/checkout\/([^/]+)(\/pay|\/fail)?$/);
    if (m) {
      const session = sessionOf(m[1]);
      if (!session) return html(res, 404, page('Not found', '<h1>No such Checkout session</h1>'));
      if (req.method === 'GET' && !m[2]) {
        if (session.status === 'complete') return redirect(res, successUrl(session));
        if (session.status === 'expired') {
          return html(res, 200, page('Expired', '<h1>This Checkout session has expired</h1>'));
        }
        return html(res, 200, checkoutPage(session));
      }
      if (req.method === 'POST' && m[2] === '/pay') {
        await pay(session.id);
        return redirect(res, successUrl(session));
      }
      if (req.method === 'POST' && m[2] === '/fail') {
        // A declined card: the session stays open and nothing is sent.
        return redirect(res, session.cancel_url ?? '/');
      }
    }
    m = path.match(/^\/portal\/([^/]+)(\/seats)?$/);
    if (m) {
      const portal = state.portals.get(m[1]);
      if (!portal) return html(res, 404, page('Not found', '<h1>No such portal session</h1>'));
      if (req.method === 'GET' && !m[2]) return html(res, 200, portalPage(portal));
      if (req.method === 'POST' && m[2]) {
        const quantity = Number(new URLSearchParams(body).get('quantity'));
        const sub = [...state.subscriptions.values()].find(
          (s) => s.customer === portal.customer && s.status !== 'canceled',
        );
        if (sub && Number.isInteger(quantity) && quantity >= 1) await setQuantity(sub.id, quantity);
        return redirect(res, `/portal/${portal.id}`);
      }
    }
    m = path.match(
      /^\/mock\/subscriptions\/([^/]+)\/(quantity|invoice|cancel|trial-end|period-end|last-day|expire)$/,
    );
    if (m) {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      const input = body ? JSON.parse(body) : {};
      if (m[2] === 'quantity')
        return json(res, 200, await setQuantity(m[1], Number(input.quantity)));
      if (m[2] === 'invoice') return json(res, 200, await renew(m[1], input.outcome));
      if (m[2] === 'trial-end') return json(res, 200, await endTrial(m[1], input.outcome));
      if (m[2] === 'expire') return json(res, 200, await expireIncomplete(m[1]));
      if (m[2] === 'period-end') return json(res, 200, await endPeriod(m[1]));
      if (m[2] === 'last-day') return json(res, 200, await toLastDay(m[1], input.seconds));
      return json(res, 200, await cancel(m[1]));
    }
    if (path === '/mock/prices') {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      return json(res, 200, addPrice(body ? JSON.parse(body) : {}));
    }
    m = path.match(/^\/mock\/invoices\/([^/]+)\/(pay|void|uncollectible)$/);
    if (m) {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      if (m[2] === 'pay') return json(res, 200, await payInvoice(m[1]));
      if (m[2] === 'void') return json(res, 200, await voidInvoice(m[1]));
      const input = body ? JSON.parse(body) : {};
      return json(res, 200, await writeOff(m[1], input.reason));
    }
    m = path.match(/^\/mock\/sessions\/([^/]+)\/decline$/);
    if (m) {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      return json(res, 200, await decline(m[1]));
    }
    if (path === '/mock/meters') {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      return json(res, 200, setMeter(body ? JSON.parse(body) : {}));
    }
    if (req.method === 'GET' && path === '/mock/meter-events') {
      const { meterEvents: events, meterRepeats: repeats, meterErrors: errors } = state;
      return json(res, 200, { events, repeats, errors });
    }
    m = path.match(/^\/mock\/meter-events\/(config|fail|forget)$/);
    if (m) {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      return json(res, 200, controlMeterEvents(m[1], body ? JSON.parse(body) : {}));
    }
    if (path === '/mock/unpaid-end') {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      const { refuse } = body ? JSON.parse(body) : {};
      if (typeof refuse !== 'boolean') throw badRequest('refuse must be true or false', 'refuse');
      state.refuseUnpaidEnd = refuse;
      return json(res, 200, { refuse });
    }
    if (path === '/mock/subscription-items/order') {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      const { first } = body ? JSON.parse(body) : {};
      if (first !== 'new' && first !== 'old') {
        throw badRequest('first must be "new" or "old"', 'first');
      }
      state.itemsFirst = first;
      return json(res, 200, { first });
    }
    if (path === '/mock/invoices') {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      return json(res, 200, plantInvoice(body ? JSON.parse(body) : {}));
    }
    m = path.match(/^\/mock\/(objects|refunds|disputes)(?:\/([^/]+))?$/);
    if (m && (!m[2] || m[1] === 'refunds')) {
      if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
      const input = body ? JSON.parse(body) : {};
      if (m[1] === 'objects') return json(res, 200, plantObjects(input));
      if (m[1] === 'disputes') return json(res, 200, await makeDispute(input));
      return json(res, 200, m[2] ? await changeRefund(m[2], input) : await makeRefund(input));
    }
    if (req.method === 'GET' && path === '/mock/events') {
      const sent = state.events.map(({ id, type, status, how }) => ({
        id,
        type,
        status,
        ...(how && { how }),
      }));
      return json(res, 200, sent);
    }
    if (req.method === 'GET' && path === '/mock/counts') {
      const { customers, sessions, subscriptions, invoices } = state;
      return json(res, 200, {
        customers: customers.size,
        sessions: sessions.size,
        subscriptions: subscriptions.size,
        invoices: invoices.size,
      });
    }
    if (req.method === 'GET' && path === '/health') return json(res, 200, { ok: true });
    return html(res, 404, page('Not found', '<h1>Not found</h1>'));
  }

  const successUrl = (session) =>
    session.success_url.replaceAll('{CHECKOUT_SESSION_ID}', encodeURIComponent(session.id));

  /** One-off invoices, their payments, saved cards and the clock (invoicing.mjs). */
  const invoicing = createInvoicing({
    state,
    now,
    send,
    dispatch,
    mockId,
    base: () => base,
    taxRate: MOCK_TAX_RATE,
    missing,
    customerOf,
    listPage,
    recordBalance,
    listBy,
    createdWithin,
    invoiceView,
    addCharge,
    markRefunded,
    recall,
    fingerprint: fingerprintOf,
  });
  /** Products, and prices made through the API (prices.mjs). */
  const prices = createPrices({ state, now, mockId, missing, idempotent });

  const kit = {
    parseForm,
    signature,
    post,
    log,
    page,
    esc,
    json,
    html,
    redirect,
    base: () => base,
  };
  const { handle: handleConnect, connect } = createConnect(options.connect ?? {}, kit);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://stripe-mock.local');
    try {
      const body = await readBody(req);
      if (await handleConnect(req, res, url, body)) return;
      if (url.pathname.startsWith('/v1/')) await api(req, res, url, body);
      else await pages(req, res, url, body);
    } catch (error) {
      const status = error.status ?? 500;
      if (status === 500) log(`stripe-mock: ${error.stack ?? error}`);
      if (!res.headersSent) {
        json(res, status, {
          error: {
            type: error.type ?? (status === 500 ? 'api_error' : 'invalid_request_error'),
            ...(error.code ? { code: error.code } : {}),
            ...(error.decline_code ? { decline_code: error.decline_code } : {}),
            message: error.message,
            ...(error.param ? { param: error.param } : {}),
          },
        });
      }
    }
  });

  const host = options.host ?? '127.0.0.1';
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? DEFAULT_PORT, host, done);
  });
  const { port } = server.address();
  base = (options.publicUrl ?? `http://localhost:${port}`).replace(/\/$/, '');

  return {
    /** The address the Stripe client is pointed at (STRIPE_MOCK_URL). */
    url: `http://${host}:${port}`,
    publicUrl: base,
    port,
    secret,
    state,
    send,
    pay,
    setQuantity,
    renew,
    payInvoice,
    payOpen,
    voidInvoice,
    writeOff,
    decline,
    expireIncomplete,
    cancel,
    endPeriod,
    toLastDay,
    endTrial,
    addPrice,
    invoicing,
    /** Products and prices: what was asked, and the failures and answers a test orders (prices.mjs). */
    prices,
    /** Connected accounts: their secret, state and controls (connect.mjs). */
    connect,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}

function argOf(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const mock = await startStripeMock({
    port: Number(argOf(argv, '--port') ?? DEFAULT_PORT),
    publicUrl: argOf(argv, '--public-url'),
    webhookUrl: argOf(argv, '--webhook-url'),
    webhookHost: argOf(argv, '--webhook-host'),
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || DEFAULT_WEBHOOK_SECRET,
    connect: {
      webhookUrl: argOf(argv, '--connect-webhook-url'),
      webhookHost: argOf(argv, '--webhook-host'),
      secret: process.env.STRIPE_CONNECT_WEBHOOK_SECRET || DEFAULT_CONNECT_SECRET,
    },
    log: (line) => console.log(line),
  });
  console.log(`stripe-mock: listening on ${mock.url} (pages at ${mock.publicUrl})`);
  const stop = () => mock.close().then(() => process.exit(0));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
}
