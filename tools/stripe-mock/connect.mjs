// The connected accounts of the Stripe stand-in (track TWS9): a tenant's own account, connected
// to the platform's, that takes direct charges on Stripe's own Checkout page. `server.mjs` hands
// over the requests this file answers and passes the option `connect`.
//
// Stripe API. Anything not named here is refused, so that a call Stripe would refuse, or one the
// product must never make (a fee for the platform), does not pass unseen:
//   JSON bodies, no `Stripe-Account` header:
//   POST /v2/core/accounts        GET /v2/core/accounts/:id?include[]=   POST /v2/core/account_links
//   Form-encoded bodies, with the header `Stripe-Account`; an object is found only under its own
//   account:
//   POST /v1/checkout/sessions (mode=payment)   GET /v1/checkout/sessions/:id
//   GET  /v1/checkout/sessions?payment_intent=  GET /v1/payment_intents/:id
//   POST /v1/refunds   GET /v1/refunds?payment_intent=   GET /v1/disputes?payment_intent=
//        lists: newest first, `limit` 10 (at most 100), `starting_after`, `has_more`
// A parameter outside `OPS[...].params` answers 400 `parameter_unknown`.
//
// `Idempotency-Key`, kept per account: the same request again gets the first answer (header
// `idempotent-replayed: true`), other parameters 400 `idempotency_error`, a first request that is
// still running 409 `idempotency_key_in_use`. As at Stripe, a request refused while its parameters
// were read is not kept, one refused while it was carried out is, and so is a 500 (given again
// with `stripe-should-retry: false`).
//
// Pages: GET /connect/onboarding/:token ("Finish"; the address works once, then it leads to
// `refresh_url`), GET /connect/checkout/:id ("Pay", "Back").
//
// Controls: the functions of the object `startStripeMock` returns as `connect`; those of `CONTROLS`
// also as POST /mock/connect/<name in kebab-case> with their arguments in one JSON object.
// GET /mock/connect/events and GET /mock/connect/books give all events and all objects.
//
// Events carry `account` and are signed with the connect secret. A control waits until its event
// was delivered. An API call does not: at Stripe the event of a refund may come before or after the
// answer. `idle()` waits for every delivery under way.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The secret of connected accounts' events when none is given. Public: only for local use. */
export const DEFAULT_CONNECT_SECRET = 'whsec_erp_local_stripe_connect_mock';

export const CONNECT_FIXTURES = [
  'account',
  'account_link',
  'account_v1',
  'application',
  'charge',
  'checkout_session',
  'dispute',
  'event',
  'payment_intent',
  'refund',
];

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = new Map();

/** The object of a fixture in ./fixtures/connect, a fresh copy each time. */
export function connectFixture(name) {
  if (!CONNECT_FIXTURES.includes(name)) throw new Error(`stripe-mock: no connect fixture ${name}`);
  if (!fixtures.has(name)) {
    const file = join(here, 'fixtures', 'connect', `${name}.json`);
    fixtures.set(name, JSON.parse(readFileSync(file, 'utf8')).object);
  }
  return structuredClone(fixtures.get(name));
}

/**
 * The least amount of a payment in minor units, by currency (Stripe's page "Minimum charge
 * amounts", from memory). A currency that is not here is refused.
 */
export const MINIMUM_AMOUNT = {
  aud: 50,
  cad: 50,
  chf: 50,
  czk: 1500,
  dkk: 250,
  eur: 50,
  gbp: 30,
  nok: 300,
  nzd: 50,
  pln: 200,
  sek: 300,
  usd: 50,
};
const MAXIMUM_AMOUNT = 99_999_999;
/** The rate of the payer's country. Another country is refused. */
const TAX_RATES = { DE: 0.19, FR: 0.2, SE: 0.25 };
const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;
const LINK_MINUTES = 5;

const INCLUDES = [
  'configuration.customer',
  'configuration.merchant',
  'configuration.recipient',
  'defaults',
  'future_requirements',
  'identity',
  'requirements',
];
const LIST_PARAMS = ['payment_intent', 'limit', 'starting_after'];

/** The operations: method, path, and every parameter the product's adapter may send. */
const OPS = {
  'accounts.create': {
    method: 'POST',
    path: /^\/v2\/core\/accounts$/,
    params: [
      'configuration.merchant.capabilities.card_payments.requested',
      'contact_email',
      'dashboard',
      'defaults.responsibilities.fees_collector',
      'defaults.responsibilities.losses_collector',
      'display_name',
      'identity.country',
      'include[]',
      'metadata.*',
    ],
  },
  'accounts.read': {
    method: 'GET',
    path: /^\/v2\/core\/accounts\/([^/]+)$/,
    params: ['include[]'],
  },
  'account_links.create': {
    method: 'POST',
    path: /^\/v2\/core\/account_links$/,
    params: [
      'account',
      'use_case.type',
      'use_case.account_onboarding.refresh_url',
      'use_case.account_onboarding.return_url',
      'use_case.account_onboarding.collection_options.fields',
      'use_case.account_onboarding.collection_options.future_requirements',
      'use_case.account_update.refresh_url',
      'use_case.account_update.return_url',
    ],
  },
  'sessions.create': {
    method: 'POST',
    path: /^\/v1\/checkout\/sessions$/,
    params: [
      'adaptive_pricing.enabled',
      'automatic_tax.enabled',
      'cancel_url',
      'client_reference_id',
      'customer_email',
      'expires_at',
      'line_items[].price_data.currency',
      'line_items[].price_data.product_data.name',
      'line_items[].price_data.tax_behavior',
      'line_items[].price_data.unit_amount',
      'line_items[].quantity',
      'metadata.*',
      'mode',
      'payment_intent_data.metadata.*',
      'success_url',
    ],
  },
  'sessions.read': {
    method: 'GET',
    path: /^\/v1\/checkout\/sessions\/([^/]+)$/,
    params: [],
  },
  'sessions.list': { method: 'GET', path: /^\/v1\/checkout\/sessions$/, params: LIST_PARAMS },
  'intents.read': { method: 'GET', path: /^\/v1\/payment_intents\/([^/]+)$/, params: [] },
  'refunds.create': {
    method: 'POST',
    path: /^\/v1\/refunds$/,
    params: ['amount', 'metadata.*', 'payment_intent'],
  },
  'refunds.list': { method: 'GET', path: /^\/v1\/refunds$/, params: LIST_PARAMS },
  'disputes.list': { method: 'GET', path: /^\/v1\/disputes$/, params: LIST_PARAMS },
};
/** The names `onRequest`, `fail` and `hang` use. */
export const CONNECT_OPS = Object.keys(OPS);

/** The controls that are also routes; the others take or give a function. */
const CONTROLS = {
  setAccount: ({ id, ...change }) => [id, change],
  revokeAccess: ({ id }) => [id],
  paySession: ({ id, ...how }) => [id, how],
  settleAsync: ({ id, outcome }) => [id, outcome],
  expireSession: ({ id }) => [id],
  refundByHand: ({ intentId, amount }) => [intentId, amount],
  setRefund: ({ id, state }) => [id, state],
  openDispute: ({ intentId, ...how }) => [intentId, how],
  closeDispute: ({ id, outcome }) => [id, outcome],
  redeliver: ({ eventId }) => [eventId],
  forgetKeys: () => [],
  fail: ({ op, status, ...options }) => [op, status, options],
  hang: ({ op, part }) => [op, part],
  clearFaults: () => [],
  idle: () => [],
};
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const clone = (value) => structuredClone(value);
const now = () => Math.floor(Date.now() / 1000);
const newMockId = (prefix) => `${prefix}_mock${randomBytes(9).toString('hex')}`;

/** An answer that is an error. `kept`: the operation had begun, so its key keeps the answer. */
function refusal(status, message, { type = 'invalid_request_error', code, param, kept } = {}) {
  return Object.assign(new Error(message), { status, type, code, param, kept });
}
const badParam = (message, param, code) => refusal(400, message, { param, code });
const required = (param) =>
  badParam(`Missing required param: ${param}.`, param, 'parameter_missing');
const noSuch = (what, id, param) =>
  refusal(404, `No such ${what}: '${id}'`, { code: 'resource_missing', param });
const noAccess = (id) =>
  refusal(
    403,
    `The provided key 'sk_test_***' does not have access to account '${id}' (or that account does not exist). Application access may have been revoked.`,
    { code: 'account_invalid' },
  );
const errorBody = (error) => ({
  error: {
    type: error.type,
    ...(error.code ? { code: error.code } : {}),
    message: error.message,
    ...(error.param ? { param: error.param } : {}),
  },
});

/** Every value of nested parameters: `[pattern, name, value]`, e.g. `['a[].b', 'a[0][b]', '1']`. */
function leaves(value, v2, pattern = '', name = '') {
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length > 0) {
      return entries.flatMap(([key, child]) => {
        const step = Array.isArray(value) ? '[]' : pattern === '' ? key : `.${key}`;
        const label = name === '' ? key : v2 ? `${name}.${key}` : `${name}[${key}]`;
        return leaves(child, v2, `${pattern}${step}`, label);
      });
    }
  }
  return pattern === '' ? [] : [[pattern, name, value]];
}

function checkParams(allowed, params, v2) {
  const known = (pattern) =>
    allowed.some((a) =>
      a.endsWith('.*')
        ? pattern.startsWith(a.slice(0, -1)) && !/[.[]/.test(pattern.slice(a.length - 1))
        : a === pattern,
    );
  for (const [pattern, name, value] of leaves(params, v2)) {
    if (!known(pattern)) {
      throw badParam(`Received unknown parameter: ${name}`, name, 'parameter_unknown');
    }
    // The SDK sends null in a form as an empty value; only in metadata does that mean "no value".
    if (!v2 && value === '' && !/(^|\.)metadata\./.test(pattern)) {
      throw badParam(`You passed an empty string for '${name}'.`, name, 'parameter_invalid_empty');
    }
  }
}

/** The metadata to store: a key with an empty value is one that is not set. */
function metadataOf(value, param = 'metadata') {
  const entries = Object.entries(value ?? {}).filter(([, text]) => text !== '');
  if (entries.length > 50) throw badParam('Metadata can hold at most 50 keys.', param);
  for (const [key, text] of entries) {
    if (typeof text !== 'string' || key.length > 40 || text.length > 500) {
      throw badParam(
        'Metadata keys can have up to 40 characters and values up to 500 characters.',
        `${param}[${key}]`,
      );
    }
  }
  return Object.fromEntries(entries);
}

function wholeNumber(text, param) {
  if (text === undefined) throw required(param);
  if (!/^-?\d+$/.test(String(text))) throw badParam(`Invalid integer: ${text}`, param);
  return Number(text);
}

function flagOf(text, param) {
  if (text === undefined) return false;
  if (text !== 'true' && text !== 'false') throw badParam(`Invalid boolean: ${text}`, param);
  return text === 'true';
}

/** An address of a person: Stripe refuses one whose domain has no dot. */
const isEmail = (text) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text);

function webAddress(text, param) {
  if (!text) throw required(param);
  const url = typeof text === 'string' ? URL.parse(text) : null;
  if (!url || !/^https?:$/.test(url.protocol))
    throw badParam('Not a valid URL', param, 'url_invalid');
  return text;
}

function oneOf(value, allowed, param) {
  if (!allowed.includes(value)) {
    throw badParam(`Invalid ${param}: must be one of ${allowed.join(', ')}`, param);
  }
  return value;
}

/**
 * The connected accounts of one stand-in. `kit` holds what `server.mjs` shares: its parsing,
 * signing, delivery and page helpers, and `base()`, the address of its pages.
 *
 * @param {{ secret?: string, webhookUrl?: string, webhookHost?: string,
 *   enforceRefundLimit?: boolean,
 *   deliver?: (payload: string, headers: Record<string, string>) => unknown }} options
 */
export function createConnect(options, kit) {
  const secret = options.secret ?? DEFAULT_CONNECT_SECRET;
  const enforceRefundLimit = options.enforceRefundLimit ?? true;
  /** Every object by id: `{ account, object, ... }` (an account: `{ object, revoked }`). */
  const state = {
    accounts: new Map(),
    links: new Map(),
    sessions: new Map(),
    intents: new Map(),
    refunds: new Map(),
    disputes: new Map(),
    /** Every event: `{ id, type, account, event, payload, statuses }`, a status a delivery. */
    events: [],
  };
  /** `<account> <key>` to `{ fingerprint, running, answer }`. */
  const keys = new Map();
  const hooks = new Set();
  const faults = new Set();
  const hangs = new Set();
  const underWay = new Set();

  // ---- events ----

  async function deliver(entry) {
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'stripe-signature': kit.signature(entry.payload, secret),
      'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)',
    };
    let status = null;
    try {
      status = (await kit.post(entry.payload, headers, options))?.status ?? null;
    } catch (error) {
      kit.log(`stripe-mock: connect ${entry.type} ${entry.id} failed: ${error}`);
    }
    entry.statuses.push(status);
    kit.log(`stripe-mock: connect ${entry.type} ${entry.id} -> ${status ?? 'not delivered'}`);
    return { status };
  }

  function track(delivery) {
    underWay.add(delivery);
    return delivery.finally(() => underWay.delete(delivery));
  }

  /** Records and sends an event of an account. Without access the platform gets none of them. */
  async function emit(type, account, object, { previous, key } = {}) {
    if (state.accounts.get(account)?.revoked && type !== 'account.application.deauthorized') return;
    const event = connectFixture('event');
    event.id = newMockId('evt');
    event.account = account;
    event.created = now();
    event.type = type;
    event.data = { object: clone(object) };
    if (previous) event.data.previous_attributes = previous;
    if (key) event.request = { id: newMockId('req'), idempotency_key: key };
    const entry = {
      id: event.id,
      type,
      account,
      event,
      payload: JSON.stringify(event),
      statuses: [],
    };
    state.events.push(entry);
    await track(deliver(entry));
  }

  // ---- accounts ----

  /** The capabilities the stand-in knows, by their names in `requirements`. */
  const capabilitiesOf = (account) => {
    const all = account.configuration.merchant?.capabilities;
    return {
      card_payments: all?.card_payments,
      'stripe_balance.payouts': all?.stripe_balance?.payouts,
    };
  };
  const cardStatus = (account) => capabilitiesOf(account).card_payments?.status ?? null;
  const isOpen = (record) => !record.revoked && !record.object.closed;
  const canCharge = (record) => isOpen(record) && cardStatus(record.object) === 'active';
  const canPayOut = (record) =>
    isOpen(record) && capabilitiesOf(record.object)['stripe_balance.payouts']?.status === 'active';

  function setCapability(account, name, status) {
    const capability = capabilitiesOf(account)[name];
    if (!capability) throw badParam('The account did not ask for card payments');
    const blank = connectFixture('account');
    capability.status = status;
    capability.status_details = {
      active: [],
      pending: [{ code: 'determining_status', resolution: 'no_resolution' }],
      restricted: capabilitiesOf(blank)[name].status_details,
      rejected: [{ code: 'rejected_other', resolution: 'contact_stripe' }],
      unsupported: [{ code: 'unsupported_country', resolution: 'no_resolution' }],
    }[status];
    // What is missing holds back the capabilities that are restricted now.
    const held = Object.entries(capabilitiesOf(account))
      .filter(([, c]) => c?.status === 'restricted')
      .map(([restricted]) => restricted);
    account.requirements = held.length > 0 ? blank.requirements : { entries: [], summary: null };
    for (const { impact } of account.requirements.entries) {
      impact.restricts_capabilities = impact.restricts_capabilities.filter((r) =>
        held.includes(r.capability),
      );
    }
  }

  /** What the answer shows: the members not asked for with `include` are null. */
  function accountView(record, include = INCLUDES) {
    const view = clone(record.object);
    for (const member of ['defaults', 'future_requirements', 'identity', 'requirements']) {
      if (!include.includes(member)) view[member] = null;
    }
    const configurations = include.filter((i) => i.startsWith('configuration.'));
    if (configurations.length === 0) view.configuration = null;
    for (const name of Object.keys(view.configuration ?? {})) {
      if (!configurations.includes(`configuration.${name}`)) view.configuration[name] = null;
    }
    return view;
  }

  /** The account as the event `account.updated` shows it: the object of the v1 API. */
  function accountV1(record) {
    const { object } = record;
    const { responsibilities } = object.defaults;
    const charges = canCharge(record);
    const payouts = canPayOut(record);
    const v1 = connectFixture('account_v1');
    const card = cardStatus(object);
    v1.id = object.id;
    v1.capabilities =
      card === null
        ? {}
        : { card_payments: card === 'active' || card === 'pending' ? card : 'inactive' };
    v1.charges_enabled = charges;
    v1.payouts_enabled = payouts;
    v1.details_submitted = record.submitted;
    v1.controller.fees.payer =
      responsibilities.fees_collector === 'stripe' ? 'account' : responsibilities.fees_collector;
    v1.controller.losses.payments = responsibilities.losses_collector;
    v1.controller.requirement_collection = responsibilities.requirements_collector;
    v1.controller.stripe_dashboard.type = object.dashboard;
    v1.country = object.identity.country.toUpperCase();
    v1.created = Math.floor(Date.parse(object.created) / 1000);
    v1.default_currency = undefined;
    v1.email = object.contact_email;
    v1.metadata = clone(object.metadata);
    if (!charges || !payouts) {
      const due = object.requirements.entries.map((e) => e.description);
      v1.requirements.currently_due = due;
      v1.requirements.past_due = due;
      v1.requirements.disabled_reason = object.closed ? 'other' : 'requirements.past_due';
    }
    return v1;
  }

  async function changeAccount(record, change) {
    const before = accountV1(record);
    change();
    const after = accountV1(record);
    const previous = Object.fromEntries(
      ['charges_enabled', 'payouts_enabled']
        .filter((name) => before[name] !== after[name])
        .map((name) => [name, before[name]]),
    );
    await emit('account.updated', after.id, after, { previous });
  }

  function accountRecord(id) {
    const record = state.accounts.get(id);
    if (!record) throw noSuch('account', id, 'id');
    return record;
  }

  // ---- payments ----

  function find(map, what, id, account, param = 'id') {
    const record = map.get(id);
    if (!record || (account !== undefined && record.account !== account)) {
      throw noSuch(what, id, param);
    }
    return record;
  }

  const ofIntent = (map, intentId) =>
    [...map.values()].filter((r) => r.object.payment_intent === intentId);

  /** A session past its time is expired, as if Stripe had done it at that moment. */
  function expireIfDue(record) {
    if (record.object.status !== 'open' || record.object.expires_at > now()) return;
    void expire(record);
  }
  function expire(record) {
    record.object.status = 'expired';
    record.object.url = null;
    return emit('checkout.session.expired', record.account, record.object);
  }

  /** A refund, asked for through the API (`key`) or by hand in Stripe's own dashboard. */
  function makeRefund(intentRecord, amount, metadata, key) {
    const { account, object: intent } = intentRecord;
    if (intent.status !== 'succeeded') {
      throw refusal(400, `This PaymentIntent (${intent.id}) has no successful charge to refund.`, {
        kept: true,
      });
    }
    if (ofIntent(state.disputes, intent.id).some((d) => !d.object.is_charge_refundable)) {
      throw refusal(400, `Charge ${intent.latest_charge} has been charged back; cannot refund.`, {
        code: 'charge_disputed',
        kept: true,
      });
    }
    const refunded = ofIntent(state.refunds, intent.id)
      .filter((r) => r.object.status !== 'failed' && r.object.status !== 'canceled')
      .reduce((sum, r) => sum + r.object.amount, 0);
    const left = intent.amount_received - refunded;
    if (enforceRefundLimit || amount === undefined) {
      if (left <= 0) {
        throw refusal(400, `Charge ${intent.latest_charge} has already been refunded.`, {
          code: 'charge_already_refunded',
          kept: true,
        });
      }
      if (amount > left) {
        throw refusal(
          400,
          `Refund amount (${amount}) is greater than unrefunded amount on charge (${left})`,
          { code: 'amount_too_large', param: 'amount', kept: true },
        );
      }
    }
    const refund = connectFixture('refund');
    refund.id = newMockId('re');
    refund.amount = amount ?? left;
    refund.balance_transaction = newMockId('txn');
    refund.charge = intent.latest_charge;
    refund.created = now();
    refund.currency = intent.currency;
    refund.metadata = metadata;
    refund.payment_intent = intent.id;
    refund.payment_method = intent.payment_method;
    state.refunds.set(refund.id, { account, object: refund });
    const sent = Promise.all([
      emit('refund.created', account, refund, { key }),
      emit('charge.refunded', account, chargeOf(intentRecord), { key }),
    ]);
    return { refund: clone(refund), sent };
  }

  /**
   * The charge of an intent as `charge.refunded` shows it. `amount_refunded` is Stripe's own total:
   * a refund counts from the moment it is made, and no longer once it failed.
   */
  function chargeOf({ object: intent }) {
    const charge = connectFixture('charge');
    charge.id = intent.latest_charge;
    charge.amount = intent.amount;
    charge.amount_captured = intent.amount_received;
    charge.amount_refunded = ofIntent(state.refunds, intent.id)
      .filter((r) => r.object.status !== 'failed' && r.object.status !== 'canceled')
      .reduce((sum, r) => sum + r.object.amount, 0);
    charge.created = intent.created;
    charge.currency = intent.currency;
    // Stripe copies the metadata of the intent to its charge.
    charge.metadata = clone(intent.metadata);
    charge.payment_intent = intent.id;
    charge.payment_method = intent.payment_method;
    charge.refunded = charge.amount_refunded >= charge.amount_captured;
    return charge;
  }

  function list(map, call, path) {
    const { params, account } = call;
    const intentId = params.payment_intent;
    if (!intentId) throw required('payment_intent');
    find(state.intents, 'payment_intent', intentId, account, 'payment_intent');
    const limit = params.limit === undefined ? 10 : wholeNumber(params.limit, 'limit');
    if (limit < 1 || limit > 100) {
      throw badParam('Invalid integer: limit must be between 1 and 100', 'limit');
    }
    const all = ofIntent(map, intentId).reverse();
    let from = 0;
    if (params.starting_after !== undefined) {
      from = all.findIndex((r) => r.object.id === params.starting_after) + 1;
      if (from === 0) throw noSuch('object', params.starting_after, 'starting_after');
    }
    return {
      object: 'list',
      data: all.slice(from, from + limit).map((r) => clone(r.object)),
      has_more: all.length > from + limit,
      url: path,
    };
  }

  function linesOf(items) {
    if (!Array.isArray(items) || items.length === 0) throw required('line_items');
    if (items.length > 100) throw badParam('At most 100 line items are allowed', 'line_items');
    let currency;
    const lines = items.map((item, i) => {
      const at = (rest) => `line_items[${i}]${rest}`;
      const data = item?.price_data ?? {};
      if (!data.currency) throw required(at('[price_data][currency]'));
      if (!Object.hasOwn(MINIMUM_AMOUNT, data.currency)) {
        throw badParam(`Invalid currency: ${data.currency}`, at('[price_data][currency]'));
      }
      currency ??= data.currency;
      if (currency !== data.currency) {
        throw badParam('All line items must have the same currency', at('[price_data][currency]'));
      }
      if (!data.product_data?.name) throw required(at('[price_data][product_data][name]'));
      const unit = wholeNumber(data.unit_amount, at('[price_data][unit_amount]'));
      const quantity = wholeNumber(item.quantity, at('[quantity]'));
      if (unit < 0) throw badParam('Invalid non-negative integer', at('[price_data][unit_amount]'));
      if (quantity < 1) throw badParam('quantity must be at least 1', at('[quantity]'));
      if (data.tax_behavior !== undefined) {
        oneOf(
          data.tax_behavior,
          ['exclusive', 'inclusive', 'unspecified'],
          at('[price_data][tax_behavior]'),
        );
      }
      return {
        name: data.product_data.name,
        amount: unit * quantity,
        quantity,
        tax: data.tax_behavior ?? 'unspecified',
      };
    });
    return { currency, lines };
  }

  /** The tax of a line at the rate of the payer's country: contained in the price, or on top. */
  const taxOf = (line, rate) =>
    line.tax === 'inclusive'
      ? line.amount - Math.round(line.amount / (1 + rate))
      : Math.round(line.amount * rate);

  // ---- the operations ----

  const run = {
    'accounts.create'({ params }) {
      const { responsibilities } = params.defaults ?? {};
      if (!params.contact_email) throw required('contact_email');
      if (!isEmail(params.contact_email)) {
        throw badParam('Invalid email address', 'contact_email', 'email_invalid');
      }
      if (!params.identity?.country) throw required('identity.country');
      if (!/^[a-z]{2}$/i.test(params.identity.country)) {
        throw badParam('Invalid country', 'identity.country');
      }
      const requested = params.configuration?.merchant?.capabilities?.card_payments?.requested;
      if (requested !== undefined && typeof requested !== 'boolean') {
        throw badParam('Must be a boolean', 'configuration.merchant.capabilities.card_payments');
      }
      const include = includeOf(params.include);
      // What is not said falls to the platform: whoever forgets it sees it in the answer.
      const fees = oneOf(
        responsibilities?.fees_collector ?? 'application',
        ['application', 'application_custom', 'application_express', 'stripe'],
        'defaults.responsibilities.fees_collector',
      );
      const losses = oneOf(
        responsibilities?.losses_collector ?? 'application',
        ['application', 'stripe'],
        'defaults.responsibilities.losses_collector',
      );
      if (losses === 'application' && fees === 'stripe') {
        throw badParam(
          'losses_collector=application requires fees_collector=application',
          'defaults.responsibilities.fees_collector',
        );
      }
      const account = connectFixture('account');
      account.id = newMockId('acct');
      account.contact_email = params.contact_email;
      account.created = new Date().toISOString();
      account.dashboard = oneOf(
        params.dashboard ?? 'none',
        ['express', 'full', 'none'],
        'dashboard',
      );
      account.defaults.responsibilities = {
        fees_collector: fees,
        losses_collector: losses,
        requirements_collector: losses,
      };
      account.display_name = params.display_name ?? null;
      account.identity.country = params.identity.country;
      account.metadata = metadataOf(params.metadata);
      if (requested !== true) {
        account.configuration.merchant = null;
        account.applied_configurations = [];
        account.requirements = { entries: [], summary: null };
      }
      const record = { object: account, revoked: false, submitted: false };
      state.accounts.set(account.id, record);
      return accountView(record, include);
    },

    'accounts.read'({ params, id }) {
      const include = includeOf(params.include);
      const record = state.accounts.get(id);
      if (!record) throw refusal(404, `No such account: '${id}'`, { code: 'not_found' });
      return accountView(record, include);
    },

    'account_links.create'({ params }) {
      if (!params.account) throw required('account');
      const record = state.accounts.get(params.account);
      if (!record)
        throw refusal(404, `No such account: '${params.account}'`, { code: 'not_found' });
      const { dashboard, defaults, closed } = record.object;
      const useCase = params.use_case ?? {};
      if (!useCase.type) throw required('use_case.type');
      const type = oneOf(useCase.type, ['account_onboarding', 'account_update'], 'use_case.type');
      if (
        type === 'account_update' &&
        (dashboard !== 'none' || defaults.responsibilities.requirements_collector === 'stripe')
      ) {
        throw badParam(
          'You cannot create account_update links for accounts that have access to a Stripe-hosted Dashboard, or whose requirements Stripe collects.',
          'use_case.type',
        );
      }
      const other = type === 'account_update' ? 'account_onboarding' : 'account_update';
      if (useCase[other]) throw badParam(`Does not match use_case.type`, `use_case.${other}`);
      const flow = useCase[type] ?? {};
      webAddress(flow.refresh_url, `use_case.${type}.refresh_url`);
      if (flow.return_url !== undefined) webAddress(flow.return_url, `use_case.${type}.return_url`);
      if (closed) throw badParam('This account is closed', 'account');
      const token = randomBytes(12).toString('hex');
      const link = connectFixture('account_link');
      link.account = params.account;
      link.created = new Date().toISOString();
      link.expires_at = new Date(Date.now() + LINK_MINUTES * MINUTE * 1000).toISOString();
      link.url = `${kit.base()}/connect/onboarding/${token}`;
      link.use_case = clone(useCase);
      state.links.set(token, {
        account: params.account,
        object: link,
        refreshUrl: flow.refresh_url,
        returnUrl: flow.return_url,
        opened: false,
        finished: false,
      });
      return clone(link);
    },

    'sessions.create'({ params, account }) {
      if (!params.mode) throw required('mode');
      if (params.mode !== 'payment') throw badParam('mode must be payment', 'mode');
      webAddress(params.success_url, 'success_url');
      if (params.cancel_url !== undefined) webAddress(params.cancel_url, 'cancel_url');
      if (params.customer_email !== undefined && !isEmail(params.customer_email)) {
        throw badParam(
          `Invalid email address: ${params.customer_email}`,
          'customer_email',
          'email_invalid',
        );
      }
      if ((params.client_reference_id ?? '').length > 200) {
        throw badParam('Must be at most 200 characters', 'client_reference_id');
      }
      const created = now();
      const expiresAt =
        params.expires_at === undefined
          ? created + DAY
          : wholeNumber(params.expires_at, 'expires_at');
      if (expiresAt < created + 30 * MINUTE || expiresAt > created + DAY) {
        throw badParam(
          'The `expires_at` timestamp must be between 30 minutes and 24 hours from Checkout Session creation.',
          'expires_at',
        );
      }
      const { currency, lines } = linesOf(params.line_items);
      const automaticTax = flagOf(params.automatic_tax?.enabled, 'automatic_tax[enabled]');
      if (automaticTax && lines.some((l) => l.tax === 'unspecified')) {
        throw badParam(
          'Automatic tax needs `tax_behavior` on every price: inclusive or exclusive.',
          'line_items[0][price_data][tax_behavior]',
        );
      }
      // Left out, the setting of the account's own dashboard decides, and that is on.
      const adaptive = params.adaptive_pricing?.enabled ?? 'true';
      const metadata = metadataOf(params.metadata);
      const intentMetadata = metadataOf(
        params.payment_intent_data?.metadata,
        'payment_intent_data[metadata]',
      );
      const total = lines.reduce((sum, l) => sum + l.amount, 0);
      if (total < MINIMUM_AMOUNT[currency]) {
        throw badParam(
          `The Checkout Session's total amount due must add up to at least ${MINIMUM_AMOUNT[currency]} ${currency} in minor units`,
          'line_items',
          'amount_too_small',
        );
      }
      if (total > MAXIMUM_AMOUNT) {
        throw badParam(
          `The Checkout Session's total amount must be no more than ${MAXIMUM_AMOUNT}`,
          'line_items',
          'amount_too_large',
        );
      }
      if (!canCharge(state.accounts.get(account))) {
        throw refusal(400, 'This account cannot currently make charges.', { kept: true });
      }
      const session = connectFixture('checkout_session');
      session.id = newMockId('cs_test');
      session.adaptive_pricing = { enabled: flagOf(adaptive, 'adaptive_pricing[enabled]') };
      session.amount_subtotal = total;
      session.amount_total = total;
      if (automaticTax) {
        session.automatic_tax = {
          enabled: true,
          liability: { type: 'self' },
          provider: 'stripe',
          status: 'requires_location_inputs',
        };
      }
      session.cancel_url = params.cancel_url ?? null;
      session.client_reference_id = params.client_reference_id ?? null;
      session.created = created;
      session.currency = currency;
      session.customer_email = params.customer_email ?? null;
      session.expires_at = expiresAt;
      session.metadata = metadata;
      session.success_url = params.success_url;
      session.url = `${kit.base()}/connect/checkout/${session.id}`;
      state.sessions.set(session.id, { account, object: session, lines, intentMetadata });
      return clone(session);
    },

    'sessions.read'({ id, account }) {
      const record = find(state.sessions, 'checkout.session', id, account, 'session');
      expireIfDue(record);
      return clone(record.object);
    },
    'sessions.list': (call) => list(state.sessions, call, '/v1/checkout/sessions'),
    'intents.read': ({ id, account }) =>
      clone(find(state.intents, 'payment_intent', id, account, 'intent').object),

    'refunds.create'({ params, account, key }) {
      if (!params.payment_intent) throw required('payment_intent');
      const amount = params.amount === undefined ? undefined : wholeNumber(params.amount, 'amount');
      if (amount !== undefined && amount < 1) {
        throw badParam('Invalid positive integer', 'amount', 'parameter_invalid_integer');
      }
      const metadata = metadataOf(params.metadata);
      const intent = find(
        state.intents,
        'payment_intent',
        params.payment_intent,
        account,
        'payment_intent',
      );
      return makeRefund(intent, amount, metadata, key).refund;
    },
    'refunds.list': (call) => list(state.refunds, call, '/v1/refunds'),
    'disputes.list': (call) => list(state.disputes, call, '/v1/disputes'),
  };

  function includeOf(include = []) {
    if (!Array.isArray(include)) throw badParam('Must be a list', 'include');
    for (const member of include) oneOf(member, INCLUDES, 'include');
    return include;
  }

  // ---- one request ----

  function takeFault(op, kept) {
    for (const fault of faults) {
      if (fault.op !== op || fault.kept !== kept) continue;
      fault.times -= 1;
      if (fault.times < 1) faults.delete(fault);
      return fault;
    }
    return null;
  }

  function faultAnswer(status) {
    const error = {
      401: { type: 'invalid_request_error', message: 'Invalid API Key provided: sk_test_***' },
      409: { type: 'invalid_request_error', code: 'lock_timeout', message: 'Try again later' },
      429: { type: 'invalid_request_error', code: 'rate_limit', message: 'Too many requests' },
    }[status];
    const other =
      status >= 500
        ? { type: 'api_error', message: 'An unknown error occurred' }
        : { type: 'invalid_request_error', message: `The stand-in was told to answer ${status}` };
    return { status, body: { error: error ?? other } };
  }

  /** The params of a request; the encoding of the other API version is refused, as at Stripe. */
  function readParams(req, url, body, v2) {
    if (req.method === 'GET') return kit.parseForm(url.search.slice(1));
    const isJson = /^application\/json\b/.test(req.headers['content-type'] ?? '');
    if (body !== '' && isJson !== v2) {
      throw badParam(`${v2 ? '/v2 takes JSON' : '/v1 takes form-encoded'} request bodies`);
    }
    if (!v2) return kit.parseForm(body);
    const parsed = (() => {
      try {
        return JSON.parse(body || '{}');
      } catch {
        return null;
      }
    })();
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw badParam('The request body is not a JSON object');
    }
    return parsed;
  }

  function access(call, op, v2) {
    if (!v2) {
      const record = state.accounts.get(call.account);
      if (!record || record.revoked) throw noAccess(call.account);
      return;
    }
    if (call.account !== undefined) {
      throw badParam('/v2/core/accounts is called as the platform, without Stripe-Account');
    }
    const id = op === 'account_links.create' ? call.params.account : call.id;
    if (state.accounts.get(id)?.revoked) throw noAccess(id);
  }

  /** What the operation answers, from its key, a fault or its own work. */
  function answerOf(op, call, claim, v2) {
    const passing = takeFault(op, false);
    if (passing && !passing.acted) return faultAnswer(passing.status);
    let answer;
    let kept = true;
    try {
      access(call, op, v2);
      if (claim.conflict) throw claim.conflict;
      if (claim.known) {
        const { status, body } = claim.known;
        const headers = { 'idempotent-replayed': 'true' };
        if (status >= 500) headers['stripe-should-retry'] = 'false';
        return passing ? faultAnswer(passing.status) : { status, headers, body: clone(body) };
      }
      const lasting = takeFault(op, true);
      if (lasting && !lasting.acted) answer = faultAnswer(lasting.status);
      else {
        checkParams(OPS[op].params, call.params, v2);
        answer = { status: 200, body: run[op](call) };
        if (lasting) answer = faultAnswer(lasting.status);
      }
    } catch (error) {
      if (!error.status) throw error;
      answer = { status: error.status, body: errorBody(error) };
      kept = error.kept === true;
    }
    if (kept && claim.slot) keys.set(claim.slot, { fingerprint: claim.fingerprint, answer });
    return passing ? faultAnswer(passing.status) : { ...answer, body: clone(answer.body) };
  }

  /** Marks the key of a request as in use, at the moment the request arrives. */
  function claimKey(req, call, path) {
    const { key } = call;
    if (key === undefined) return {};
    if (key.length > 255)
      return { conflict: badParam('Idempotency keys have at most 255 characters') };
    const slot = `${call.account ?? 'platform'} ${key}`;
    const fingerprint = JSON.stringify([req.method, path, call.params]);
    const known = keys.get(slot);
    if (!known) {
      keys.set(slot, { fingerprint, running: true });
      return { slot, fingerprint };
    }
    if (known.fingerprint !== fingerprint) {
      return {
        conflict: refusal(
          400,
          `Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than '${key}' if you meant to execute a different request.`,
          { type: 'idempotency_error' },
        ),
      };
    }
    if (known.running) {
      return {
        conflict: refusal(
          409,
          `There is currently another in-progress request using this Idempotent Key: ${key}. Please try again later.`,
          { type: 'idempotency_error', code: 'idempotency_key_in_use' },
        ),
      };
    }
    return { known: known.answer };
  }

  async function notify(op, phase) {
    for (const hook of [...hooks]) await hook({ op, phase });
  }

  async function api(req, res, url, body) {
    const path = url.pathname;
    const v2 = path.startsWith('/v2/');
    if (!/^Bearer sk_test_\S+$/.test(req.headers.authorization ?? '')) {
      return kit.json(res, 401, faultAnswer(401).body);
    }
    const op = CONNECT_OPS.find((o) => OPS[o].method === req.method && OPS[o].path.test(path));
    if (!op) {
      throw refusal(
        404,
        `Unrecognized request URL (${req.method}: ${path}) for a connected account.`,
      );
    }
    const call = {
      account: req.headers['stripe-account'],
      id: path.match(OPS[op].path)[1],
      key: req.method === 'POST' ? req.headers['idempotency-key'] : undefined,
      params: readParams(req, url, body, v2),
    };
    const claim = claimKey(req, call, path);
    let answer;
    try {
      await notify(op, 'received');
      answer = answerOf(op, call, claim, v2);
    } finally {
      // Refused before the work began, or broken off: the key is free again.
      if (claim.slot && keys.get(claim.slot)?.running) keys.delete(claim.slot);
    }
    await notify(op, 'done');
    const hanging = [...hangs].find((h) => h.op === op);
    if (hanging?.part === 'answer') return;
    for (const [name, value] of Object.entries(answer.headers ?? {})) res.setHeader(name, value);
    if (hanging) {
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.flushHeaders();
      return;
    }
    kit.json(res, answer.status, answer.body);
  }

  // ---- controls ----

  function opOf(op) {
    if (!CONNECT_OPS.includes(op)) throw badParam(`No operation ${op}: ${CONNECT_OPS.join(', ')}`);
    return op;
  }

  const controls = {
    /**
     * Changes what an account may do and sends `account.updated`. `cardPayments`, `payouts`: true
     * (`active`), false (`restricted`) or a capability status; each changes its own alone.
     *
     * @param {string} id
     * @param {{ cardPayments?: boolean | string, payouts?: boolean | string, closed?: boolean,
     *   lossesCollector?: 'stripe' | 'application' }} change
     */
    async setAccount(id, change = {}) {
      const record = accountRecord(id);
      const { closed, lossesCollector } = change;
      const statusOf = (param) => {
        const asked = change[param];
        if (asked === undefined) return undefined;
        const status = typeof asked === 'boolean' ? (asked ? 'active' : 'restricted') : asked;
        return oneOf(status, ['active', 'pending', 'rejected', 'restricted', 'unsupported'], param);
      };
      const cards = statusOf('cardPayments');
      const payouts = statusOf('payouts');
      await changeAccount(record, () => {
        if (cards !== undefined) setCapability(record.object, 'card_payments', cards);
        if (payouts !== undefined) setCapability(record.object, 'stripe_balance.payouts', payouts);
        if (cards === 'active') record.submitted = true;
        if (closed !== undefined) record.object.closed = closed;
        if (lossesCollector) {
          record.object.defaults.responsibilities.losses_collector = lossesCollector;
        }
      });
      return accountView(record);
    },

    /** The tenant takes the platform's access away in its own Stripe dashboard. */
    async revokeAccess(id) {
      const record = accountRecord(id);
      if (record.revoked) throw badParam(`Access to ${id} is revoked already`);
      record.revoked = true;
      await emit('account.application.deauthorized', id, connectFixture('application'));
    },

    /**
     * A person pays on Stripe's page. `amount` and `currency` differ from the session's to show a
     * payment that is not ours; `async`: a method whose money comes later (`settleAsync`);
     * `country`: of the payer's address (`SE`, `DE` or `FR`), whose rate Stripe Tax takes.
     *
     * @param {string} id
     * @param {{ amount?: number, currency?: string, async?: boolean, country?: string }} how
     */
    async paySession(id, how = {}) {
      const record = find(state.sessions, 'checkout.session', id);
      const { object: session, account } = record;
      expireIfDue(record);
      if (session.status !== 'open') throw badParam(`Session ${id} is ${session.status}`);
      const { amount, currency, country = 'SE' } = how;
      const rate = TAX_RATES[oneOf(country, Object.keys(TAX_RATES), 'country')];
      if (amount !== undefined && !(Number.isInteger(amount) && amount > 0)) {
        throw badParam('amount must be a whole number above 0', 'amount');
      }
      if (session.automatic_tax.enabled) {
        const onTop = record.lines.filter((l) => l.tax === 'exclusive');
        session.automatic_tax.status = 'complete';
        session.total_details.amount_tax = record.lines.reduce((sum, l) => sum + taxOf(l, rate), 0);
        session.amount_total += onTop.reduce((sum, l) => sum + taxOf(l, rate), 0);
      }
      if (amount !== undefined) {
        session.amount_subtotal = amount;
        session.amount_total = amount;
      }
      if (currency !== undefined) session.currency = currency.toLowerCase();
      const intent = connectFixture('payment_intent');
      intent.id = newMockId('pi');
      intent.amount = session.amount_total;
      intent.amount_received = how.async ? 0 : session.amount_total;
      intent.client_secret = `${intent.id}_secret_mock`;
      intent.created = now();
      intent.currency = session.currency;
      intent.latest_charge = newMockId('ch');
      intent.metadata = clone(record.intentMetadata);
      intent.payment_method = newMockId('pm');
      intent.status = how.async ? 'processing' : 'succeeded';
      state.intents.set(intent.id, { account, object: intent });
      session.customer_details = {
        address: {
          city: null,
          country,
          line1: null,
          line2: null,
          postal_code: null,
          state: null,
        },
        business_name: null,
        email: session.customer_email ?? 'payer@example.test',
        individual_name: null,
        name: 'Test Payer',
        phone: null,
        tax_exempt: 'none',
        tax_ids: [],
      };
      session.payment_intent = intent.id;
      session.payment_status = how.async ? 'unpaid' : 'paid';
      session.status = 'complete';
      session.url = null;
      const paid = clone(session);
      await emit('checkout.session.completed', account, paid);
      return paid;
    },

    /** The end of an `async` payment. */
    async settleAsync(id, outcome) {
      const { object: session, account } = find(state.sessions, 'checkout.session', id);
      oneOf(outcome, ['paid', 'failed'], 'outcome');
      const intent = state.intents.get(session.payment_intent)?.object;
      if (intent?.status !== 'processing') throw badParam(`Session ${id} waits for no money`);
      if (outcome === 'paid') {
        intent.status = 'succeeded';
        intent.amount_received = intent.amount;
        session.payment_status = 'paid';
      } else {
        intent.status = 'requires_payment_method';
        intent.payment_method = null;
        intent.last_payment_error = {
          code: 'payment_intent_payment_attempt_failed',
          message: 'The payment failed.',
          type: 'invalid_request_error',
        };
      }
      const settled = clone(session);
      const type = outcome === 'paid' ? 'async_payment_succeeded' : 'async_payment_failed';
      await emit(`checkout.session.${type}`, account, settled);
      return settled;
    },

    async expireSession(id) {
      const record = find(state.sessions, 'checkout.session', id);
      if (record.object.status !== 'open') {
        throw badParam(`Session ${id} is ${record.object.status}`);
      }
      const sent = expire(record);
      const expired = clone(record.object);
      await sent;
      return expired;
    },

    /**
     * A refund the tenant makes in its own Stripe dashboard: it carries none of our references.
     *
     * @param {string} intentId
     * @param {number} [amount] default: all that is left
     */
    async refundByHand(intentId, amount) {
      if (amount !== undefined && !(Number.isInteger(amount) && amount > 0)) {
        throw badParam('amount must be a whole number above 0', 'amount');
      }
      const { refund, sent } = makeRefund(
        find(state.intents, 'payment_intent', intentId),
        amount,
        {},
      );
      await sent;
      return refund;
    },

    /** The bank moves a refund on. A failed or canceled one is over. */
    async setRefund(id, status) {
      const { object: refund, account } = find(state.refunds, 'refund', id);
      oneOf(status, ['pending', 'requires_action', 'succeeded', 'failed', 'canceled'], 'state');
      if (refund.status === 'failed' || refund.status === 'canceled') {
        throw badParam(`Refund ${id} is ${refund.status}`);
      }
      const previous = { status: refund.status };
      refund.status = status;
      if (status === 'failed') {
        refund.failure_reason = 'expired_or_canceled_card';
        refund.failure_balance_transaction = newMockId('txn');
      }
      const changed = clone(refund);
      await emit('refund.updated', account, changed, { previous });
      if (status === 'failed') await emit('refund.failed', account, changed);
      return changed;
    },

    /**
     * The payer's bank takes the money back; until it is won nothing can be refunded. `dueBy`: the
     * end of the time to answer, in seconds (a week from now); 0 where the bank takes no answer.
     *
     * @param {string} intentId
     * @param {{ dueBy?: number }} how
     */
    async openDispute(intentId, { dueBy = now() + 7 * DAY } = {}) {
      const { object: intent, account } = find(state.intents, 'payment_intent', intentId);
      if (intent.status !== 'succeeded') throw badParam(`${intentId} is ${intent.status}`);
      if (ofIntent(state.disputes, intentId).some((d) => d.object.status === 'needs_response')) {
        throw badParam(`${intentId} is disputed already`);
      }
      const dispute = connectFixture('dispute');
      dispute.id = newMockId('du');
      dispute.amount = intent.amount_received;
      dispute.charge = intent.latest_charge;
      dispute.created = now();
      dispute.currency = intent.currency;
      dispute.evidence_details.due_by = dueBy;
      dispute.payment_intent = intentId;
      state.disputes.set(dispute.id, { account, object: dispute });
      const opened = clone(dispute);
      await emit('charge.dispute.created', account, opened);
      return opened;
    },

    async closeDispute(id, outcome) {
      const { object: dispute, account } = find(state.disputes, 'dispute', id);
      oneOf(outcome, ['won', 'lost'], 'outcome');
      if (dispute.status !== 'needs_response') throw badParam(`${id} is ${dispute.status}`);
      dispute.status = outcome;
      dispute.is_charge_refundable = outcome === 'won';
      const closed = clone(dispute);
      await emit('charge.dispute.closed', account, closed);
      return closed;
    },

    /** Every event so far: `{ id, type, account, event, payload, statuses }`. */
    events: () => clone(state.events),

    /** The same event once more, signed anew. */
    async redeliver(eventId) {
      const entry = state.events.find((e) => e.id === eventId);
      if (!entry) throw noSuch('event', eventId, 'eventId');
      return track(deliver(entry));
    },

    /** Every object as it is now, each with the account it belongs to. */
    books() {
      const objects = (map) =>
        [...map.values()].map((r) => ({ account: r.account, object: clone(r.object) }));
      return {
        accounts: [...state.accounts.values()].map((r) => ({
          account: r.object.id,
          revoked: r.revoked,
          object: accountView(r),
        })),
        sessions: objects(state.sessions),
        intents: objects(state.intents),
        refunds: objects(state.refunds),
        disputes: objects(state.disputes),
        /** What each payment that was paid says of itself, with the total that was given back. */
        charges: [...state.intents.values()]
          .filter((r) => r.object.status === 'succeeded')
          .map((r) => ({ account: r.account, object: chargeOf(r) })),
      };
    },

    /** Drops every finished key, as Stripe does after about 24 hours. */
    forgetKeys() {
      for (const [slot, known] of keys) if (!known.running) keys.delete(slot);
    },

    /**
     * Awaited for every request: when it has arrived (`received`; its key is in use from then on)
     * and when its work is done but the answer not yet sent (`done`). Answers a function that
     * takes the hook away.
     *
     * @param {(at: { op: string, phase: 'received' | 'done' }) => unknown} fn
     */
    onRequest(fn) {
      hooks.add(fn);
      return () => hooks.delete(fn);
    },

    /**
     * The next `times` (1) requests of `op` answer `status`. `kept` (true for 500): the key keeps
     * that answer, as Stripe keeps a 500; else the same request works afterwards. `acted` (false):
     * the operation is carried out all the same. Answers a function that ends it.
     *
     * @param {string} op
     * @param {number} status
     * @param {{ times?: number, kept?: boolean, acted?: boolean }} options
     */
    fail(op, status, { times = 1, kept = status === 500, acted = false } = {}) {
      if (!Number.isInteger(status) || status < 400 || status > 599) {
        throw badParam('status must be 400 to 599', 'status');
      }
      const fault = { op: opOf(op), status, times, kept, acted };
      faults.add(fault);
      return () => faults.delete(fault);
    },

    /**
     * From now on requests of `op` are carried out but get no `answer`, or its headers and no
     * `body`. Answers a function that ends it for later requests.
     *
     * @param {string} op
     * @param {'answer' | 'body'} part
     */
    hang(op, part = 'answer') {
      const hanging = { op: opOf(op), part: oneOf(part, ['answer', 'body'], 'part') };
      hangs.add(hanging);
      return () => hangs.delete(hanging);
    },

    /** Ends every `fail` and `hang`. */
    clearFaults() {
      faults.clear();
      hangs.clear();
    },

    /** Resolves once no delivery is under way. */
    async idle() {
      while (underWay.size > 0) await Promise.allSettled([...underWay]);
    },
  };

  async function control(req, res, path, body) {
    const name = path.slice('/mock/connect/'.length);
    if (req.method === 'GET' && name === 'events') return kit.json(res, 200, controls.events());
    if (req.method === 'GET' && name === 'books') return kit.json(res, 200, controls.books());
    const known = Object.keys(CONTROLS).find((c) => kebab(c) === name);
    if (!known) throw refusal(404, `No control ${name}`);
    if (req.method !== 'POST') throw refusal(405, 'POST only');
    const result = await controls[known](...CONTROLS[known](body ? JSON.parse(body) : {}));
    const plain = result !== undefined && typeof result !== 'function';
    return kit.json(res, 200, plain ? result : { ok: true });
  }

  // ---- pages ----

  const { esc, page, html, redirect } = kit;
  const button = (action, label) =>
    `<form method="post" action="${esc(action)}"><button type="submit">${label}</button></form>`;

  async function onboarding(req, res, token, finish) {
    const link = state.links.get(token);
    if (!link) return html(res, 404, page('Not found', '<h1>No such address</h1>'));
    const record = state.accounts.get(link.account);
    const over =
      link.finished ||
      record.revoked ||
      record.object.closed ||
      Date.parse(link.object.expires_at) <= Date.now();
    if (req.method === 'POST' && finish) {
      if (over) return redirect(res, link.refreshUrl);
      link.finished = true;
      await changeAccount(record, () => {
        record.submitted = true;
        if (cardStatus(record.object) === null) return;
        for (const name of Object.keys(capabilitiesOf(record.object))) {
          setCapability(record.object, name, 'active');
        }
      });
      return redirect(res, link.returnUrl ?? link.refreshUrl);
    }
    if (over || link.opened) return redirect(res, link.refreshUrl);
    link.opened = true;
    return html(
      res,
      200,
      page(
        'Connect an account',
        `<h1>Connect an account</h1>
<p>${esc(record.object.display_name ?? record.object.id)}</p>
<div class="row">${button(`/connect/onboarding/${token}/finish`, 'Finish')}</div>`,
      ),
    );
  }

  async function checkout(req, res, id, action) {
    const record = state.sessions.get(id);
    if (!record) return html(res, 404, page('Not found', '<h1>No such Checkout session</h1>'));
    expireIfDue(record);
    const { object: session } = record;
    const done = () =>
      redirect(
        res,
        session.success_url.replaceAll('{CHECKOUT_SESSION_ID}', encodeURIComponent(session.id)),
      );
    if (req.method === 'POST' && action === 'back') {
      return redirect(res, session.cancel_url ?? `/connect/checkout/${id}`);
    }
    if (session.status === 'complete') return done();
    if (session.status === 'expired') {
      return html(res, 410, page('Expired', '<h1>This Checkout session has expired</h1>'));
    }
    if (req.method === 'POST' && action === 'pay') {
      await controls.paySession(id);
      return done();
    }
    const money = (minor) => `${(minor / 100).toFixed(2)} ${esc(session.currency.toUpperCase())}`;
    const rows = record.lines
      .map((l) => `<li>${l.quantity} × ${esc(l.name)}: ${money(l.amount)}</li>`)
      .join('');
    return html(
      res,
      200,
      page(
        'Checkout',
        `<h1>Checkout</h1>
<ul>${rows}</ul>
<p>Total: <strong>${money(session.amount_total)}</strong></p>
<div class="row">${button(`/connect/checkout/${id}/pay`, 'Pay')}
${button(`/connect/checkout/${id}/back`, 'Back')}</div>`,
      ),
    );
  }

  /** Answers a request that belongs to this file; false leaves it to `server.mjs`. */
  async function handle(req, res, url, body) {
    const path = url.pathname;
    if (path.startsWith('/mock/connect/')) {
      await control(req, res, path, body);
      return true;
    }
    let m = path.match(/^\/connect\/onboarding\/([^/]+)(\/finish)?$/);
    if (m) {
      await onboarding(req, res, m[1], m[2] !== undefined);
      return true;
    }
    m = path.match(/^\/connect\/checkout\/([^/]+?)(?:\/(pay|back))?$/);
    if (m) {
      await checkout(req, res, m[1], m[2]);
      return true;
    }
    const ours =
      path.startsWith('/v2/') ||
      (path.startsWith('/v1/') && req.headers['stripe-account'] !== undefined);
    if (ours) await api(req, res, url, body);
    return ours;
  }

  return { handle, connect: { secret, state, ...controls } };
}
