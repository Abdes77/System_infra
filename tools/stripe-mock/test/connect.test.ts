// The stand-in's connected accounts (connect.mjs): every operation, refusal, idempotency case,
// event, page and control, through the installed Stripe SDK wherever it can send the request.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import {
  CONNECT_FIXTURES,
  CONNECT_OPS,
  connectFixture,
  DEFAULT_CONNECT_SECRET,
} from '../connect.mjs';
import { signature, startStripeMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startStripeMock>>;
interface Sent {
  payload: string;
  signature: string;
  event: Stripe.Event & { account?: string };
}

const PLATFORM_FEES = [
  'application_fee_amount',
  'application_fee_percent',
  'transfer_data',
  'on_behalf_of',
];

let mock: Mock;
let stripe: Stripe;
let sent: Sent[] = [];
let answerWith = 200;

const record = async (payload: string, headers: Record<string, string>) => {
  sent.push({
    payload,
    signature: headers['stripe-signature'] ?? '',
    event: JSON.parse(payload) as Sent['event'],
  });
  return { status: answerWith };
};

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, connect: { deliver: record } });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  mock.connect.clearFaults();
  await mock.connect.idle();
  sent = [];
  answerWith = 200;
});

const types = () => sent.map((s) => s.event.type);
const objectOf = (s: Sent | undefined) =>
  s?.event.data.object as unknown as Record<string, unknown>;

const accountParams = (extra: object = {}): Stripe.V2.Core.AccountCreateParams => ({
  contact_email: 'owner@example.test',
  display_name: 'Example shop',
  dashboard: 'full',
  defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
  configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
  identity: { country: 'SE' },
  metadata: { erp_tenant: 't1' },
  include: ['configuration.merchant', 'defaults'],
  ...extra,
});

async function readyAccount(target = mock, client = stripe): Promise<string> {
  const { id } = await client.v2.core.accounts.create(accountParams());
  await target.connect.setAccount(id, { cardPayments: true, payouts: true });
  return id;
}

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const line = (unit: number, quantity = 1, extra: object = {}) => ({
  quantity,
  price_data: { currency: 'sek', unit_amount: unit, product_data: { name: 'Chair' }, ...extra },
});
const sessionParams = (extra: object = {}): Stripe.Checkout.SessionCreateParams => ({
  mode: 'payment',
  client_reference_id: 'pay-1',
  metadata: { erp_payment: 'pay-1' },
  payment_intent_data: { metadata: { erp_payment: 'pay-1' } },
  adaptive_pricing: { enabled: false },
  customer_email: 'payer@example.test',
  line_items: [line(5000, 2)],
  success_url: 'https://app.example.test/thanks?s={CHECKOUT_SESSION_ID}',
  cancel_url: 'https://app.example.test/basket',
  expires_at: inAnHour(),
  ...extra,
});

async function paidSession(account: string, extra: object = {}) {
  const session = await stripe.checkout.sessions.create(sessionParams(extra), {
    stripeAccount: account,
  });
  const paid = await mock.connect.paySession(session.id);
  return { sessionId: session.id, intentId: paid.payment_intent as unknown as string };
}

interface Refused {
  statusCode?: number;
  code?: string;
  param?: string;
  rawType?: string;
  headers?: Record<string, string>;
}
async function refusal(call: Promise<unknown>): Promise<Refused> {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(stripe.errors.StripeError);
  return error as Refused;
}

/** A form request of an account, for what the SDK's types or its encoding do not allow. */
async function form(path: string, account: string, body: string, key?: string) {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer sk_test_raw',
      'content-type': 'application/x-www-form-urlencoded',
      'stripe-account': account,
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body,
  });
  return { status: res.status, headers: res.headers, body: await res.json() };
}

async function control(name: string, body: object = {}) {
  const res = await fetch(`${mock.url}/mock/connect/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const visit = (url: string, method = 'GET') => fetch(url, { method, redirect: 'manual' });
const local = (url: string) => url.replace(/^http:\/\/localhost:\d+/, mock.url);

describe('fixtures', () => {
  it('each names the SDK type it was made from, and whether a real answer confirmed it', () => {
    const dir = join(import.meta.dirname, '..', 'fixtures', 'connect');
    const files = readdirSync(dir).sort();
    expect(files).toEqual([...CONNECT_FIXTURES].sort().map((name) => `${name}.json`));
    for (const file of files) {
      const { source, confirmed, object } = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      const type = /^stripe 23\.2\.0, esm\/(resources\/[\w/]+\.d\.ts), interface (\w+)/.exec(
        source,
      );
      expect(type, file).not.toBeNull();
      const sdk = join(
        import.meta.dirname,
        '../../../packages/server/node_modules/stripe/esm',
        type?.[1] ?? '',
      );
      expect(readFileSync(sdk, 'utf8')).toContain(`export interface ${type?.[2]} `);
      expect(confirmed).toBe(false);
      expect(object).toEqual(connectFixture(file.replace('.json', '')));
    }
  });
});

describe('accounts', () => {
  it('creates an account whose card payments wait for the onboarding', async () => {
    const account = await stripe.v2.core.accounts.create(accountParams());
    expect(account).toMatchObject({
      object: 'v2.core.account',
      applied_configurations: ['merchant'],
      closed: false,
      contact_email: 'owner@example.test',
      dashboard: 'full',
      livemode: false,
      metadata: { erp_tenant: 't1' },
      defaults: {
        responsibilities: {
          fees_collector: 'stripe',
          losses_collector: 'stripe',
          requirements_collector: 'stripe',
        },
      },
    });
    const missing = {
      status: 'restricted',
      status_details: [{ code: 'requirements_past_due', resolution: 'provide_info' }],
    };
    expect(account.configuration?.merchant?.capabilities).toEqual({
      card_payments: missing,
      stripe_balance: { payouts: missing },
    });
    // Not asked for with `include`.
    expect(account.identity).toBeNull();
    expect(account.requirements).toBeNull();
    expect(sent).toEqual([]);
  });

  it('answers only the members `include` names', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams({ include: undefined }));
    const bare = await stripe.v2.core.accounts.retrieve(id);
    expect(bare).toMatchObject({ id, configuration: null, defaults: null, requirements: null });
    const some = await stripe.v2.core.accounts.retrieve(id, {
      include: ['identity', 'requirements', 'configuration.merchant'],
    });
    expect(some.identity?.country).toBe('SE');
    expect(some.requirements?.entries).toHaveLength(1);
    expect(some.configuration?.merchant?.applied).toBe(true);
    expect(some.defaults).toBeNull();
    const unknown = { include: ['money'] } as never;
    expect(await refusal(stripe.v2.core.accounts.retrieve(id, unknown))).toMatchObject({
      statusCode: 400,
      param: 'include',
    });
    expect(await refusal(stripe.v2.core.accounts.retrieve('acct_none'))).toMatchObject({
      statusCode: 404,
      code: 'not_found',
    });
  });

  it('leaves the losses with the platform when the request does not say', async () => {
    const account = await stripe.v2.core.accounts.create(accountParams({ defaults: undefined }));
    expect(account.defaults?.responsibilities.losses_collector).toBe('application');
  });

  it('refuses what is missing or wrong', async () => {
    const cases: [object, string][] = [
      [{ contact_email: undefined }, 'contact_email'],
      [{ contact_email: 'nobody' }, 'contact_email'],
      [{ contact_email: 'owner@localhost' }, 'contact_email'],
      [{ identity: undefined }, 'identity.country'],
      [{ identity: { country: 'Sweden' } }, 'identity.country'],
      [{ dashboard: 'half' }, 'dashboard'],
      [
        {
          configuration: { merchant: { capabilities: { card_payments: { requested: 'true' } } } },
        },
        'configuration.merchant.capabilities.card_payments',
      ],
      [
        {
          defaults: {
            responsibilities: { fees_collector: 'stripe', losses_collector: 'application' },
          },
        },
        'defaults.responsibilities.fees_collector',
      ],
    ];
    for (const [change, param] of cases) {
      const error = await refusal(stripe.v2.core.accounts.create(accountParams(change)));
      expect(error).toMatchObject({ statusCode: 400, param });
    }
    const books = mock.connect.books().accounts.length;
    const fee = accountParams({ application_fee_percent: 2 });
    expect(await refusal(stripe.v2.core.accounts.create(fee))).toMatchObject({
      statusCode: 400,
      code: 'parameter_unknown',
      param: 'application_fee_percent',
    });
    const withAccount = stripe.v2.core.accounts.create(accountParams(), {
      stripeAccount: 'acct_x',
    });
    expect(await refusal(withAccount)).toMatchObject({ statusCode: 400 });
    expect(mock.connect.books().accounts).toHaveLength(books);
  });

  it('takes JSON on /v2 and forms on /v1, and only a test key', async () => {
    const id = await readyAccount();
    const headers = { authorization: 'Bearer sk_test_raw', 'stripe-account': id };
    const json = await fetch(`${mock.url}/v1/refunds`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(json.status).toBe(400);
    const text = await fetch(`${mock.url}/v2/core/accounts`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer sk_test_raw',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'dashboard=full',
    });
    expect(text.status).toBe(400);
    const keyless = await fetch(`${mock.url}/v1/refunds?payment_intent=pi_1`, {
      headers: { 'stripe-account': id, authorization: 'Bearer sk_live_1' },
    });
    expect(keyless.status).toBe(401);
    const unknown = await fetch(`${mock.url}/v1/charges`, { headers });
    expect(unknown.status).toBe(404);
  });

  it('setAccount changes the account and sends account.updated in the v1 shape', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    await mock.connect.setAccount(id, { cardPayments: true });
    await mock.connect.setAccount(id, { cardPayments: false });
    await mock.connect.setAccount(id, { closed: true, lossesCollector: 'application' });
    expect(types()).toEqual(['account.updated', 'account.updated', 'account.updated']);
    expect(sent.map((s) => s.event.account)).toEqual([id, id, id]);
    expect(objectOf(sent[0])).toMatchObject({
      id,
      object: 'account',
      charges_enabled: true,
      capabilities: { card_payments: 'active' },
      controller: { losses: { payments: 'stripe' }, stripe_dashboard: { type: 'full' } },
    });
    expect(sent[0]?.event.data.previous_attributes).toEqual({ charges_enabled: false });
    expect(objectOf(sent[1])).toMatchObject({
      charges_enabled: false,
      capabilities: { card_payments: 'inactive' },
      requirements: { disabled_reason: 'requirements.past_due' },
    });
    const closed = await stripe.v2.core.accounts.retrieve(id, { include: ['defaults'] });
    expect(closed.closed).toBe(true);
    expect(closed.defaults?.responsibilities.losses_collector).toBe('application');
    await expect(mock.connect.setAccount(id, { cardPayments: 'maybe' })).rejects.toThrow();
  });

  it('setAccount changes payouts apart from cards; each shows what is missing for it', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    const read = async () => {
      const { configuration, requirements } = await stripe.v2.core.accounts.retrieve(id, {
        include: ['configuration.merchant', 'requirements'],
      });
      const capabilities = configuration?.merchant?.capabilities;
      return {
        cards: capabilities?.card_payments?.status,
        payouts: capabilities?.stripe_balance?.payouts?.status,
        held: requirements?.entries?.flatMap((e) =>
          e.impact.restricts_capabilities?.map((r) => r.capability),
        ),
      };
    };
    const [cards, payouts] = ['card_payments', 'stripe_balance.payouts'];
    expect(await read()).toEqual({
      cards: 'restricted',
      payouts: 'restricted',
      held: [cards, payouts],
    });
    await mock.connect.setAccount(id, { cardPayments: true });
    expect(await read()).toEqual({ cards: 'active', payouts: 'restricted', held: [payouts] });
    await mock.connect.setAccount(id, { payouts: true });
    expect(await read()).toEqual({ cards: 'active', payouts: 'active', held: [] });
    await mock.connect.setAccount(id, { payouts: 'pending' });
    expect(await read()).toEqual({ cards: 'active', payouts: 'pending', held: [] });
    const shown = sent.map((s) => {
      const { charges_enabled, payouts_enabled } = objectOf(s);
      return [charges_enabled, payouts_enabled, s.event.data.previous_attributes];
    });
    expect(shown).toEqual([
      [true, false, { charges_enabled: false }],
      [true, true, { payouts_enabled: false }],
      [true, false, { payouts_enabled: true }],
    ]);
    // Cards are taken all the same, as far as the stand-in goes.
    const open = stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    expect((await open).status).toBe('open');
    await expect(mock.connect.setAccount(id, { payouts: 'maybe' })).rejects.toThrow();
  });

  it('revokeAccess: every call answers 403 account_invalid, and nothing but that event comes', async () => {
    const id = await readyAccount();
    const open = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    const { intentId, sessionId } = await paidSession(id);
    sent = [];
    await mock.connect.revokeAccess(id);
    expect(types()).toEqual(['account.application.deauthorized']);
    expect(sent[0]?.event.account).toBe(id);
    expect(objectOf(sent[0])).toMatchObject({ object: 'application' });
    const as = { stripeAccount: id };
    const calls = [
      stripe.v2.core.accounts.retrieve(id),
      stripe.v2.core.accountLinks.create({
        account: id,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: { refresh_url: 'https://app.example.test/again' },
        },
      }),
      stripe.checkout.sessions.create(sessionParams(), as),
      stripe.checkout.sessions.retrieve(sessionId, undefined, as),
      stripe.checkout.sessions.list({ payment_intent: intentId }, as),
      stripe.paymentIntents.retrieve(intentId, undefined, as),
      stripe.refunds.create({ payment_intent: intentId, amount: 1 }, as),
      stripe.refunds.list({ payment_intent: intentId }, as),
      stripe.disputes.list({ payment_intent: intentId }, as),
    ];
    for (const call of calls) {
      expect(await refusal(call)).toMatchObject({ statusCode: 403, code: 'account_invalid' });
    }
    // An account that never existed answers the same.
    const never = stripe.checkout.sessions.create(sessionParams(), { stripeAccount: 'acct_no' });
    expect(await refusal(never)).toMatchObject({ statusCode: 403, code: 'account_invalid' });
    await mock.connect.paySession(open.id);
    expect(types()).toHaveLength(1);
    await expect(mock.connect.revokeAccess(id)).rejects.toThrow();
  });
});

describe('account links and the onboarding page', () => {
  const link = (account: string, type = 'account_onboarding', extra: object = {}) =>
    stripe.v2.core.accountLinks.create({
      account,
      use_case: {
        type,
        [type]: {
          refresh_url: 'https://app.example.test/again',
          return_url: 'https://app.example.test/back',
          ...extra,
        },
      },
    } as Stripe.V2.Core.AccountLinkCreateParams);

  it('leads to a page whose "Finish" makes the account ready, once', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    const made = await link(id);
    expect(made).toMatchObject({
      object: 'v2.core.account_link',
      account: id,
      livemode: false,
      use_case: { type: 'account_onboarding' },
    });
    expect(Date.parse(made.expires_at)).toBeGreaterThan(Date.now());
    const page = await visit(local(made.url));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('>Finish</button>');
    // An opened address works no second time.
    expect((await visit(local(made.url))).headers.get('location')).toBe(
      'https://app.example.test/again',
    );
    const finish = await visit(`${local(made.url)}/finish`, 'POST');
    expect(finish.status).toBe(303);
    expect(finish.headers.get('location')).toBe('https://app.example.test/back');
    expect(types()).toEqual(['account.updated']);
    expect(objectOf(sent[0])).toMatchObject({
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    const again = await visit(`${local(made.url)}/finish`, 'POST');
    expect(again.headers.get('location')).toBe('https://app.example.test/again');
    expect(sent).toHaveLength(1);
    const now = await stripe.v2.core.accounts.retrieve(id, { include: ['configuration.merchant'] });
    const capabilities = now.configuration?.merchant?.capabilities;
    expect(capabilities?.card_payments?.status).toBe('active');
    expect(capabilities?.stripe_balance?.payouts?.status).toBe('active');
    expect((await visit(`${mock.url}/connect/onboarding/none`)).status).toBe(404);
  });

  it('refuses account_update for an account with a Stripe dashboard', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    expect(await refusal(link(id, 'account_update'))).toMatchObject({
      statusCode: 400,
      param: 'use_case.type',
    });
    const none = await stripe.v2.core.accounts.create(
      accountParams({ dashboard: 'none', defaults: undefined }),
    );
    expect((await link(none.id, 'account_update')).use_case.type).toBe('account_update');
  });

  it('refuses other types, addresses, accounts and parameters', async () => {
    const id = await readyAccount();
    expect(await refusal(link(id, 'account_dashboard'))).toMatchObject({ statusCode: 400 });
    expect(await refusal(link(id, 'account_onboarding', { refresh_url: '/x' }))).toMatchObject({
      code: 'url_invalid',
    });
    expect(await refusal(link(id, 'account_onboarding', { refresh_url: undefined }))).toMatchObject(
      { code: 'parameter_missing' },
    );
    expect(await refusal(link(id, 'account_onboarding', { collect: 'x' }))).toMatchObject({
      code: 'parameter_unknown',
      param: 'use_case.account_onboarding.collect',
    });
    expect(await refusal(link('acct_none'))).toMatchObject({ statusCode: 404 });
    await mock.connect.setAccount(id, { closed: true });
    expect(await refusal(link(id))).toMatchObject({ statusCode: 400, param: 'account' });
  });
});

describe('Checkout sessions', () => {
  it('creates and reads an open page without an intent', async () => {
    const id = await readyAccount();
    const params = sessionParams();
    const session = await stripe.checkout.sessions.create(params, { stripeAccount: id });
    expect(session).toMatchObject({
      object: 'checkout.session',
      adaptive_pricing: { enabled: false },
      amount_subtotal: 10_000,
      amount_total: 10_000,
      client_reference_id: 'pay-1',
      currency: 'sek',
      expires_at: params.expires_at,
      livemode: false,
      metadata: { erp_payment: 'pay-1' },
      mode: 'payment',
      payment_intent: null,
      payment_status: 'unpaid',
      status: 'open',
    });
    expect(session.url).toBe(`${mock.publicUrl}/connect/checkout/${session.id}`);
    const read = await stripe.checkout.sessions.retrieve(session.id, undefined, {
      stripeAccount: id,
    });
    expect(read).toEqual(session);
  });

  it('every object is found only under its own account', async () => {
    const mine = await readyAccount();
    const other = await readyAccount();
    const { sessionId, intentId } = await paidSession(mine);
    const as = { stripeAccount: other };
    for (const call of [
      stripe.checkout.sessions.retrieve(sessionId, undefined, as),
      stripe.checkout.sessions.list({ payment_intent: intentId }, as),
      stripe.paymentIntents.retrieve(intentId, undefined, as),
      stripe.refunds.create({ payment_intent: intentId, amount: 1 }, as),
      stripe.refunds.list({ payment_intent: intentId }, as),
      stripe.disputes.list({ payment_intent: intentId }, as),
      // Without the header the platform's own objects are searched.
      stripe.checkout.sessions.retrieve(sessionId),
      stripe.paymentIntents.retrieve(intentId),
    ]) {
      expect(await refusal(call)).toMatchObject({ statusCode: 404 });
    }
    expect(mock.connect.books().refunds.filter((r) => r.account === other)).toEqual([]);
  });

  it('refuses every fee field and every parameter the adapter does not send', async () => {
    const id = await readyAccount();
    const good = 'mode=payment&success_url=https%3A%2F%2Fa.test';
    const before = mock.connect.books().sessions.length;
    for (const field of PLATFORM_FEES) {
      for (const name of [field, `payment_intent_data[${field}]`]) {
        const answer = await form('/v1/checkout/sessions', id, `${good}&${name}=1`);
        expect(answer.status).toBe(400);
        expect(answer.body.error).toMatchObject({ code: 'parameter_unknown', param: name });
      }
      const refund = await form('/v1/refunds', id, `payment_intent=pi_1&${field}=1`);
      expect(refund.body.error).toMatchObject({ code: 'parameter_unknown', param: field });
    }
    for (const name of ['locale', 'line_items[0][price]', 'metadata[a][b]', 'expand[0]']) {
      const answer = await form('/v1/checkout/sessions', id, `${good}&${name}=1`);
      expect(answer.body.error).toMatchObject({ code: 'parameter_unknown', param: name });
    }
    const listed = stripe.refunds.list({ payment_intent: 'pi_1', charge: 'ch_1' } as never, {
      stripeAccount: id,
    });
    expect(await refusal(listed)).toMatchObject({ code: 'parameter_unknown', param: 'charge' });
    expect(mock.connect.books().sessions).toHaveLength(before);
  });

  it('refuses wrong values', async () => {
    const id = await readyAccount();
    const seconds = Math.floor(Date.now() / 1000);
    const cases: [object, string, string?][] = [
      [{ mode: undefined }, 'mode'],
      [{ mode: 'subscription' }, 'mode'],
      [{ success_url: undefined }, 'success_url'],
      [{ success_url: 'javascript:alert(1)' }, 'success_url', 'url_invalid'],
      [{ cancel_url: 'basket' }, 'cancel_url', 'url_invalid'],
      [{ customer_email: 'nobody' }, 'customer_email', 'email_invalid'],
      [{ customer_email: 'payer@localhost' }, 'customer_email', 'email_invalid'],
      // The SDK sends null as an empty value.
      [{ customer_email: null }, 'customer_email', 'parameter_invalid_empty'],
      [{ client_reference_id: '' }, 'client_reference_id', 'parameter_invalid_empty'],
      [{ client_reference_id: 'x'.repeat(201) }, 'client_reference_id'],
      [{ expires_at: seconds + 29 * 60 }, 'expires_at'],
      [{ expires_at: seconds + 24 * 3600 + 60 }, 'expires_at'],
      [{ line_items: undefined }, 'line_items'],
      [{ line_items: [line(100, 1)] }, 'line_items', 'amount_too_small'],
      [{ line_items: [line(99_999_999, 2)] }, 'line_items', 'amount_too_large'],
      [{ line_items: [line(-1)] }, 'line_items[0][price_data][unit_amount]'],
      [{ line_items: [line(10.5)] }, 'line_items[0][price_data][unit_amount]'],
      [{ line_items: [line(5000, 0)] }, 'line_items[0][quantity]'],
      [{ line_items: [line(5000, 1, { currency: 'SEK' })] }, 'line_items[0][price_data][currency]'],
      [
        { line_items: [line(5000), line(5000, 1, { currency: 'eur' })] },
        'line_items[1][price_data][currency]',
      ],
      [
        { line_items: [line(5000, 1, { product_data: { name: '' } })] },
        'line_items[0][price_data][product_data][name]',
      ],
      [{ metadata: { erp_payment: 'x'.repeat(501) } }, 'metadata[erp_payment]'],
      [{ automatic_tax: { enabled: true } }, 'line_items[0][price_data][tax_behavior]'],
    ];
    for (const [change, param, code] of cases) {
      const call = stripe.checkout.sessions.create(sessionParams(change), { stripeAccount: id });
      const error = await refusal(call);
      expect(error, JSON.stringify(change).slice(0, 80)).toMatchObject({
        statusCode: 400,
        param,
        ...(code ? { code } : {}),
      });
    }
    for (const expires of [seconds + 30 * 60 + 30, seconds + 24 * 3600 - 30]) {
      const params = sessionParams({ expires_at: expires });
      const made = await stripe.checkout.sessions.create(params, { stripeAccount: id });
      expect(made.expires_at).toBe(expires);
    }
  });

  it('stores no metadata key whose value is empty', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const metadata = { erp_payment: 'pay-1', note: '' };
    const params = sessionParams({ metadata, payment_intent_data: { metadata } });
    const session = await stripe.checkout.sessions.create(params, as);
    expect(session.metadata).toEqual({ erp_payment: 'pay-1' });
    const paid = await mock.connect.paySession(session.id);
    const intentId = paid.payment_intent as unknown as string;
    const intent = await stripe.paymentIntents.retrieve(intentId, undefined, as);
    expect(intent.metadata).toEqual({ erp_payment: 'pay-1' });
  });

  it('opens no page for an account that may not take cards, or is closed', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    const open = () => stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    expect(await refusal(open())).toMatchObject({ statusCode: 400 });
    await mock.connect.setAccount(id, { cardPayments: true });
    expect((await open()).status).toBe('open');
    await mock.connect.setAccount(id, { closed: true });
    expect(await refusal(open())).toMatchObject({ statusCode: 400 });
  });

  it('paySession: the session is complete, the intent has the money, one event', async () => {
    const id = await readyAccount();
    sent = [];
    const { sessionId, intentId } = await paidSession(id);
    const as = { stripeAccount: id };
    const session = await stripe.checkout.sessions.retrieve(sessionId, undefined, as);
    expect(session).toMatchObject({
      status: 'complete',
      payment_status: 'paid',
      payment_intent: intentId,
      amount_total: 10_000,
      url: null,
      customer_details: { email: 'payer@example.test' },
    });
    const intent = await stripe.paymentIntents.retrieve(intentId, undefined, as);
    expect(intent).toMatchObject({
      status: 'succeeded',
      amount: 10_000,
      amount_received: 10_000,
      application_fee_amount: null,
      currency: 'sek',
      metadata: { erp_payment: 'pay-1' },
      on_behalf_of: null,
      transfer_data: null,
    });
    const found = await stripe.checkout.sessions.list({ payment_intent: intentId }, as);
    expect(found.data.map((s) => s.id)).toEqual([sessionId]);
    expect(types()).toEqual(['checkout.session.completed']);
    expect(sent[0]?.event).toMatchObject({ account: id, livemode: false, object: 'event' });
    expect(objectOf(sent[0])).toEqual(JSON.parse(JSON.stringify(session)));
    await expect(mock.connect.paySession(sessionId)).rejects.toThrow(/complete/);
  });

  it('paySession can bring another amount and currency than was asked', async () => {
    const id = await readyAccount();
    const session = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    await mock.connect.paySession(session.id, { amount: 1, currency: 'EUR' });
    expect(objectOf(sent.at(-1))).toMatchObject({ amount_total: 1, currency: 'eur' });
    await expect(mock.connect.paySession(session.id, { amount: 0 })).rejects.toThrow();
  });

  it('money that comes later is paid or failed by settleAsync', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    for (const outcome of ['paid', 'failed'] as const) {
      sent = [];
      const session = await stripe.checkout.sessions.create(sessionParams(), as);
      const waiting = await mock.connect.paySession(session.id, { async: true });
      expect(waiting).toMatchObject({ status: 'complete', payment_status: 'unpaid' });
      const intentId = waiting.payment_intent as unknown as string;
      const read = () => stripe.paymentIntents.retrieve(intentId, undefined, as);
      expect(await read()).toMatchObject({ status: 'processing', amount_received: 0 });
      const early = stripe.refunds.create({ payment_intent: intentId, amount: 1 }, as);
      expect(await refusal(early)).toMatchObject({ statusCode: 400 });
      const settled = await mock.connect.settleAsync(session.id, outcome);
      expect(settled.payment_status).toBe(outcome === 'paid' ? 'paid' : 'unpaid');
      expect(await read()).toMatchObject(
        outcome === 'paid'
          ? { status: 'succeeded', amount_received: 10_000 }
          : { status: 'requires_payment_method', amount_received: 0 },
      );
      expect(types()).toEqual([
        'checkout.session.completed',
        outcome === 'paid'
          ? 'checkout.session.async_payment_succeeded'
          : 'checkout.session.async_payment_failed',
      ]);
      await expect(mock.connect.settleAsync(session.id, outcome)).rejects.toThrow();
    }
  });

  it('expireSession ends an open page; a paid one stays paid', async () => {
    const id = await readyAccount();
    sent = [];
    const session = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    const expired = await mock.connect.expireSession(session.id);
    expect(expired).toMatchObject({ status: 'expired', payment_status: 'unpaid', url: null });
    expect(types()).toEqual(['checkout.session.expired']);
    await expect(mock.connect.paySession(session.id)).rejects.toThrow(/expired/);
    const { sessionId } = await paidSession(id);
    await expect(mock.connect.expireSession(sessionId)).rejects.toThrow(/complete/);
  });

  it('a page past its time is expired when it is next looked at', async () => {
    const id = await readyAccount();
    sent = [];
    const session = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    const stored = mock.connect.state.sessions.get(session.id);
    stored.object.expires_at = Math.floor(Date.now() / 1000) - 1;
    const read = await stripe.checkout.sessions.retrieve(session.id, undefined, {
      stripeAccount: id,
    });
    expect(read.status).toBe('expired');
    await mock.connect.idle();
    expect(types()).toEqual(['checkout.session.expired']);
  });

  it('tax inside the price leaves the total in every country, tax on top raises it', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    // The sum we ask for is 10,000: a line sent `exclusive` never comes to it.
    for (const [country, behavior, total, tax] of [
      [undefined, 'inclusive', 10_000, 2_000],
      ['SE', 'inclusive', 10_000, 2_000],
      ['DE', 'inclusive', 10_000, 1_597],
      ['FR', 'inclusive', 10_000, 1_667],
      ['SE', 'exclusive', 12_500, 2_500],
      ['DE', 'exclusive', 11_900, 1_900],
      ['FR', 'exclusive', 12_000, 2_000],
    ] as const) {
      const params = sessionParams({
        automatic_tax: { enabled: true },
        line_items: [line(10_000, 1, { tax_behavior: behavior })],
      });
      const session = await stripe.checkout.sessions.create(params, as);
      expect(session.automatic_tax.status).toBe('requires_location_inputs');
      expect(session.amount_total).toBe(10_000);
      const how = country === undefined ? {} : { country };
      const paid = await mock.connect.paySession(session.id, how);
      expect(paid.amount_total).toBe(total);
      expect(paid.total_details.amount_tax).toBe(tax);
      expect(paid.automatic_tax.status).toBe('complete');
      expect(paid.customer_details.address.country).toBe(country ?? 'SE');
    }
  });

  it('paySession refuses a country whose rate it does not know, and the page stays open', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const session = await stripe.checkout.sessions.create(sessionParams(), as);
    for (const country of ['NO', 'se', '', 'toString']) {
      await expect(mock.connect.paySession(session.id, { country })).rejects.toThrow(/country/);
    }
    expect((await stripe.checkout.sessions.retrieve(session.id, undefined, as)).status).toBe(
      'open',
    );
  });

  it('the page has "Pay" and "Back"', async () => {
    const id = await readyAccount();
    const session = await stripe.checkout.sessions.create(
      sessionParams({ line_items: [line(5000, 2, { product_data: { name: '<b>Chair</b>' } })] }),
      { stripeAccount: id },
    );
    const url = local(session.url ?? '');
    const text = await (await visit(url)).text();
    expect(text).toContain('&lt;b&gt;Chair&lt;/b&gt;');
    expect(text).toContain('100.00 SEK');
    expect(text).toContain('>Pay</button>');
    expect(text).toContain('>Back</button>');
    const back = await visit(`${url}/back`, 'POST');
    expect(back.headers.get('location')).toBe('https://app.example.test/basket');
    sent = [];
    const pay = await visit(`${url}/pay`, 'POST');
    const thanks = `https://app.example.test/thanks?s=${session.id}`;
    expect(pay.headers.get('location')).toBe(thanks);
    expect(types()).toEqual(['checkout.session.completed']);
    expect((await visit(url)).headers.get('location')).toBe(thanks);
    const other = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    await mock.connect.expireSession(other.id);
    expect((await visit(local(other.url ?? ''))).status).toBe(410);
    expect((await visit(`${mock.url}/connect/checkout/cs_none`)).status).toBe(404);
  });
});

describe('refunds and disputes', () => {
  it('refunds in parts up to what was paid', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const { intentId } = await paidSession(id);
    sent = [];
    const first = await stripe.refunds.create(
      { payment_intent: intentId, amount: 4000, metadata: { erp_refund: 'r1' } },
      { ...as, idempotencyKey: 'refund-r1' },
    );
    expect(first).toMatchObject({
      object: 'refund',
      amount: 4000,
      currency: 'sek',
      metadata: { erp_refund: 'r1' },
      payment_intent: intentId,
      status: 'succeeded',
    });
    await mock.connect.idle();
    expect(types()).toEqual(['refund.created', 'charge.refunded']);
    for (const { event } of sent) {
      expect(event).toMatchObject({ account: id, request: { idempotency_key: 'refund-r1' } });
    }
    expect(objectOf(sent[0])).toMatchObject({ id: first.id });
    expect(objectOf(sent[1])).toMatchObject({
      ...{ object: 'charge', payment_intent: intentId, amount: 10_000, currency: 'sek' },
      ...{ amount_captured: 10_000, amount_refunded: 4_000, refunded: false },
    });
    const more = stripe.refunds.create({ payment_intent: intentId, amount: 6001 }, as);
    expect(await refusal(more)).toMatchObject({ statusCode: 400, code: 'amount_too_large' });
    const rest = await stripe.refunds.create({ payment_intent: intentId }, as);
    expect(rest.amount).toBe(6000);
    const none = stripe.refunds.create({ payment_intent: intentId, amount: 1 }, as);
    expect(await refusal(none)).toMatchObject({
      statusCode: 400,
      code: 'charge_already_refunded',
    });
    for (const amount of [0, -5, 1.5]) {
      const call = stripe.refunds.create({ payment_intent: intentId, amount }, as);
      expect(await refusal(call)).toMatchObject({ statusCode: 400, param: 'amount' });
    }
    expect(await refusal(stripe.refunds.create({ amount: 5 }, as))).toMatchObject({
      param: 'payment_intent',
    });
  });

  it('enforceRefundLimit false leaves the limit to the caller', async () => {
    const free = await startStripeMock({
      port: 0,
      connect: { deliver: async () => ({ status: 200 }), enforceRefundLimit: false },
    });
    try {
      const client = createStripeClient({ mockUrl: free.url });
      const id = await readyAccount(free, client);
      const as = { stripeAccount: id };
      const session = await client.checkout.sessions.create(sessionParams(), as);
      const paid = await free.connect.paySession(session.id);
      const intentId = paid.payment_intent as unknown as string;
      for (const amount of [9000, 9000]) {
        await client.refunds.create({ payment_intent: intentId, amount }, as);
      }
      const { refunds } = free.connect.books();
      expect(refunds.map((r) => r.object.amount)).toEqual([9000, 9000]);
    } finally {
      await free.close();
    }
  });

  it('refundByHand has none of our references, and counts', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const { intentId } = await paidSession(id);
    sent = [];
    const byHand = await mock.connect.refundByHand(intentId, 9000);
    expect(byHand.metadata).toEqual({});
    expect(types()).toEqual(['refund.created', 'charge.refunded']);
    const over = stripe.refunds.create({ payment_intent: intentId, amount: 1001 }, as);
    expect(await refusal(over)).toMatchObject({ code: 'amount_too_large' });
    await expect(mock.connect.refundByHand(intentId, 0)).rejects.toThrow();
  });

  it('setRefund moves a refund; a failed one no longer counts and is over', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const { intentId } = await paidSession(id);
    const refund = await stripe.refunds.create({ payment_intent: intentId, amount: 10_000 }, as);
    await mock.connect.idle();
    sent = [];
    await mock.connect.setRefund(refund.id, 'pending');
    expect(types()).toEqual(['refund.updated']);
    expect(sent[0]?.event.data.previous_attributes).toEqual({ status: 'succeeded' });
    await mock.connect.setRefund(refund.id, 'failed');
    expect(types()).toEqual(['refund.updated', 'refund.updated', 'refund.failed']);
    expect(objectOf(sent[2])).toMatchObject({ id: refund.id, status: 'failed' });
    await expect(mock.connect.setRefund(refund.id, 'succeeded')).rejects.toThrow(/failed/);
    const again = await stripe.refunds.create({ payment_intent: intentId, amount: 10_000 }, as);
    expect(again.status).toBe('succeeded');
    await expect(mock.connect.setRefund(again.id, 'gone')).rejects.toThrow();
  });

  it('a refund that fails later lowers the total of its charge', async () => {
    const id = await readyAccount();
    const { intentId } = await paidSession(id);
    const total = () => {
      const { charges } = mock.connect.books();
      const [charge, ...more] = charges.filter((c) => c.object.payment_intent === intentId);
      expect([charge?.account, more]).toEqual([id, []]);
      return [charge?.object.amount_refunded, charge?.object.refunded];
    };
    expect(total()).toEqual([0, false]);
    const first = await mock.connect.refundByHand(intentId, 4_000);
    const second = await mock.connect.refundByHand(intentId, 6_000);
    await mock.connect.setRefund(first.id, 'pending');
    expect(total()).toEqual([10_000, true]);
    await mock.connect.setRefund(first.id, 'failed');
    expect(total()).toEqual([6_000, false]);
    await mock.connect.setRefund(second.id, 'canceled');
    expect(total()).toEqual([0, false]);
    // And so does the event of the next refund.
    sent = [];
    await mock.connect.refundByHand(intentId, 500);
    const event = sent.find((e) => e.event.type === 'charge.refunded');
    expect(event?.event.data.object).toMatchObject({ amount_refunded: 500, refunded: false });
  });

  it('lists refunds newest first, page by page', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const { intentId } = await paidSession(id);
    const made: string[] = [];
    for (let i = 0; i < 12; i++) {
      const params = { payment_intent: intentId, amount: 10 + i };
      made.unshift((await stripe.refunds.create(params, as)).id);
    }
    const page = await stripe.refunds.list({ payment_intent: intentId }, as);
    expect(page.data.map((r) => r.id)).toEqual(made.slice(0, 10));
    expect(page.has_more).toBe(true);
    const all: string[] = [];
    for await (const r of stripe.refunds.list({ payment_intent: intentId, limit: 5 }, as)) {
      all.push(r.id);
    }
    expect(all).toEqual(made);
    const list = (params: object) => refusal(stripe.refunds.list(params, as));
    expect(await list({ payment_intent: intentId, limit: 101 })).toMatchObject({ param: 'limit' });
    expect(await list({})).toMatchObject({ param: 'payment_intent' });
    expect(await list({ payment_intent: 'pi_none' })).toMatchObject({ code: 'resource_missing' });
    expect(await list({ payment_intent: intentId, starting_after: 're_none' })).toMatchObject({
      param: 'starting_after',
    });
  });

  it('a disputed payment cannot be refunded until the dispute is won', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    for (const outcome of ['won', 'lost'] as const) {
      const { intentId } = await paidSession(id);
      const refund = () => stripe.refunds.create({ payment_intent: intentId, amount: 10 }, as);
      sent = [];
      const dispute = await mock.connect.openDispute(intentId);
      expect(dispute).toMatchObject({ status: 'needs_response', amount: 10_000, currency: 'sek' });
      expect(await refusal(refund())).toMatchObject({ statusCode: 400, code: 'charge_disputed' });
      await expect(mock.connect.openDispute(intentId)).rejects.toThrow();
      await mock.connect.closeDispute(dispute.id, outcome);
      await expect(mock.connect.closeDispute(dispute.id, outcome)).rejects.toThrow();
      expect(types()).toEqual(['charge.dispute.created', 'charge.dispute.closed']);
      expect(objectOf(sent[1])).toMatchObject({ status: outcome, payment_intent: intentId });
      const listed = await stripe.disputes.list({ payment_intent: intentId }, as);
      expect(listed.data.map((d) => d.status)).toEqual([outcome]);
      if (outcome === 'won') expect((await refund()).status).toBe('succeeded');
      else expect(await refusal(refund())).toMatchObject({ code: 'charge_disputed' });
    }
  });

  it('a dispute can be answered for a week, until the time that is asked for, or not at all', async () => {
    const id = await readyAccount();
    const due = async (how?: { dueBy: number }) => {
      const { intentId } = await paidSession(id);
      await mock.connect.openDispute(intentId, how);
      const listed = await stripe.disputes.list(
        { payment_intent: intentId },
        { stripeAccount: id },
      );
      return listed.data[0]?.evidence_details.due_by;
    };
    const week = Math.floor(Date.now() / 1000) + 7 * 86_400;
    expect(Math.abs(((await due()) ?? 0) - week)).toBeLessThan(60);
    expect(await due({ dueBy: 1_800_000_000 })).toBe(1_800_000_000);
    expect(await due({ dueBy: 0 })).toBe(0);
  });
});

describe('Idempotency-Key', () => {
  it('the same request gets the first answer again, and one object is made', async () => {
    const id = await readyAccount();
    const params = sessionParams();
    const options = { stripeAccount: id, idempotencyKey: 'pay-same' };
    const first = await stripe.checkout.sessions.create(params, options);
    const second = await stripe.checkout.sessions.create(params, options);
    expect(second).toEqual(first);
    expect(second.lastResponse.headers['idempotent-replayed']).toBe('true');
    expect(first.lastResponse.headers['idempotent-replayed']).toBeUndefined();
    // The first answer even after the page was paid: what is true now has to be read.
    await mock.connect.paySession(first.id);
    expect((await stripe.checkout.sessions.create(params, options)).status).toBe('open');
    const sessions = mock.connect.books().sessions.filter((s) => s.account === id);
    expect(sessions).toHaveLength(1);
  });

  it('other parameters answer 400 idempotency_error; another account has its own keys', async () => {
    const [id, other] = [await readyAccount(), await readyAccount()];
    const options = { stripeAccount: id, idempotencyKey: 'pay-other' };
    const params = sessionParams();
    const first = await stripe.checkout.sessions.create(params, options);
    const changed = stripe.checkout.sessions.create(
      { ...params, customer_email: 'b@c.de' },
      options,
    );
    expect(await refusal(changed)).toMatchObject({
      statusCode: 400,
      rawType: 'idempotency_error',
    });
    const theirs = await stripe.checkout.sessions.create(params, {
      ...options,
      stripeAccount: other,
    });
    expect(theirs.id).not.toBe(first.id);
    const long = { stripeAccount: id, idempotencyKey: 'k'.repeat(256) };
    expect(await refusal(stripe.checkout.sessions.create(params, long))).toMatchObject({
      statusCode: 400,
    });
  });

  it('accounts have keys too', async () => {
    const options = { idempotencyKey: 'account-t1' };
    const first = await stripe.v2.core.accounts.create(accountParams(), options);
    expect((await stripe.v2.core.accounts.create(accountParams(), options)).id).toBe(first.id);
    const abroad = accountParams({ identity: { country: 'DE' } });
    expect(await refusal(stripe.v2.core.accounts.create(abroad, options))).toMatchObject({
      statusCode: 400,
      rawType: 'idempotency_error',
    });
  });

  it('a first request still running answers 409', async () => {
    const id = await readyAccount();
    const params = sessionParams();
    const options = { stripeAccount: id, idempotencyKey: 'pay-slow' };
    let arrived = () => {};
    let go = () => {};
    const here = new Promise<void>((done) => {
      arrived = done;
    });
    const held = new Promise<void>((done) => {
      go = done;
    });
    let calls = 0;
    const off = mock.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'sessions.create' || phase !== 'received' || calls++ > 0) return;
      arrived();
      await held;
    });
    const first = stripe.checkout.sessions.create(params, options);
    await here;
    expect(await refusal(stripe.checkout.sessions.create(params, options))).toMatchObject({
      statusCode: 409,
      code: 'idempotency_key_in_use',
    });
    go();
    const made = await first;
    off();
    expect((await stripe.checkout.sessions.create(params, options)).id).toBe(made.id);
  });

  it('a refusal of the parameters is not kept, one of the work is', async () => {
    const id = await readyAccount();
    const bad = await form('/v1/checkout/sessions', id, 'mode=payment', 'k-params');
    expect(bad.status).toBe(400);
    const good = await stripe.checkout.sessions.create(sessionParams(), { stripeAccount: id });
    await mock.connect.paySession(good.id);
    const repeat = await form('/v1/checkout/sessions', id, 'mode=payment', 'k-params');
    expect(repeat.headers.get('idempotent-replayed')).toBeNull();

    const { intentId } = await paidSession(id);
    const hand = await mock.connect.refundByHand(intentId, 10_000);
    const body = `payment_intent=${intentId}&amount=5`;
    expect((await form('/v1/refunds', id, body, 'k-work')).body.error.code).toBe(
      'charge_already_refunded',
    );
    // There would be money again, but the key keeps its answer.
    await mock.connect.setRefund(hand.id, 'failed');
    const kept = await form('/v1/refunds', id, body, 'k-work');
    expect(kept.status).toBe(400);
    expect(kept.headers.get('idempotent-replayed')).toBe('true');
    expect((await form('/v1/refunds', id, body, 'k-new')).status).toBe(200);
  });

  it('a stored 500 is given again with its headers, until forgetKeys()', async () => {
    const id = await readyAccount();
    const params = sessionParams();
    const options = { stripeAccount: id, idempotencyKey: 'pay-500' };
    const create = () => stripe.checkout.sessions.create(params, options);
    mock.connect.fail('sessions.create', 500);
    const first = await refusal(create());
    expect(first.statusCode).toBe(500);
    expect(first.headers?.['idempotent-replayed']).toBeUndefined();
    const again = await refusal(create());
    expect(again.statusCode).toBe(500);
    expect(again.headers).toMatchObject({
      'idempotent-replayed': 'true',
      'stripe-should-retry': 'false',
    });
    mock.connect.forgetKeys();
    expect((await create()).status).toBe('open');
  });

  it('forgetKeys() makes a repeated request a new one', async () => {
    const id = await readyAccount();
    const { intentId } = await paidSession(id);
    const refund = () =>
      stripe.refunds.create(
        { payment_intent: intentId, amount: 10 },
        { stripeAccount: id, idempotencyKey: 'refund-day' },
      );
    const first = await refund();
    expect((await refund()).id).toBe(first.id);
    mock.connect.forgetKeys();
    expect((await refund()).id).not.toBe(first.id);
  });
});

describe('events', () => {
  it('are signed with the connect secret, not with the one of the billing events', async () => {
    const id = await readyAccount();
    expect(mock.connect.secret).toBe(DEFAULT_CONNECT_SECRET);
    expect(mock.secret).not.toBe(DEFAULT_CONNECT_SECRET);
    const last = sent.at(-1) as Sent;
    const event = stripe.webhooks.constructEvent(
      last.payload,
      last.signature,
      'whsec_erp_local_stripe_connect_mock',
    );
    expect(event).toMatchObject({ type: 'account.updated', account: id, livemode: false });
    expect(() =>
      stripe.webhooks.constructEvent(last.payload, last.signature, mock.secret),
    ).toThrow();
  });

  it('can be held, reordered and repeated', async () => {
    const id = await readyAccount();
    sent = [];
    answerWith = 503;
    const { sessionId, intentId } = await paidSession(id);
    await mock.connect.refundByHand(intentId, 100);
    const held = mock.connect.events().filter((e) => e.account === id && e.statuses[0] === 503);
    expect(held.map((e) => e.type)).toEqual([
      'checkout.session.completed',
      'refund.created',
      'charge.refunded',
    ]);
    answerWith = 200;
    sent = [];
    for (const e of [...held].reverse()) {
      expect(await mock.connect.redeliver(e.id)).toEqual({ status: 200 });
    }
    await mock.connect.redeliver(held[0]?.id ?? '');
    expect(types()).toEqual([
      'charge.refunded',
      'refund.created',
      'checkout.session.completed',
      'checkout.session.completed',
    ]);
    // The same bytes each time: the event does not follow the object.
    expect(sent[2]?.payload).toBe(held[0]?.payload);
    expect(sent[3]?.payload).toBe(sent[2]?.payload);
    expect(objectOf(sent[2])).toMatchObject({ id: sessionId });
    const after = mock.connect.events().find((e) => e.id === held[0]?.id);
    expect(after?.statuses).toEqual([503, 200, 200]);
    await expect(mock.connect.redeliver('evt_none')).rejects.toThrow();
  });

  it('go to webhookUrl with webhookHost when no function takes them', async () => {
    const { createServer } = await import('node:http');
    const got: { host?: string; url?: string; ok: boolean }[] = [];
    const hook = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const payload = Buffer.concat(chunks).toString('utf8');
      const seconds = Number(/t=(\d+)/.exec(String(req.headers['stripe-signature']))?.[1]);
      const ok = req.headers['stripe-signature'] === signature(payload, 'whsec_own', seconds);
      got.push({ host: req.headers.host, url: req.url, ok });
      res.writeHead(204).end();
    });
    await new Promise<void>((done) => hook.listen(0, '127.0.0.1', done));
    const { port } = hook.address() as { port: number };
    const own = await startStripeMock({
      port: 0,
      connect: {
        webhookUrl: `http://127.0.0.1:${port}/api/hooks/payments`,
        webhookHost: 'app.example.test',
        secret: 'whsec_own',
      },
    });
    try {
      await readyAccount(own, createStripeClient({ mockUrl: own.url }));
      expect(got).toEqual([{ host: 'app.example.test', url: '/api/hooks/payments', ok: true }]);
      expect(own.connect.events()[0]?.statuses).toEqual([204]);
      // The platform's own events do not go there.
      expect(own.state.events).toEqual([]);
    } finally {
      await own.close();
      await new Promise((done) => hook.close(done));
    }
  });
});

describe('controls', () => {
  it('onRequest sees every operation before and after its work', async () => {
    const id = await readyAccount();
    const as = { stripeAccount: id };
    const seen: string[] = [];
    let atReceived = 0;
    const off = mock.connect.onRequest(({ op, phase }) => {
      seen.push(`${op} ${phase}`);
      if (op !== 'sessions.create') return;
      const count = mock.connect.books().sessions.filter((s) => s.account === id).length;
      if (phase === 'received') atReceived = count;
      else expect(count).toBe(atReceived + 1);
    });
    const session = await stripe.checkout.sessions.create(sessionParams(), as);
    await stripe.checkout.sessions.retrieve(session.id, undefined, as);
    const paid = await mock.connect.paySession(session.id);
    const intentId = paid.payment_intent as unknown as string;
    await stripe.checkout.sessions.list({ payment_intent: intentId }, as);
    await stripe.paymentIntents.retrieve(intentId, undefined, as);
    await stripe.refunds.create({ payment_intent: intentId, amount: 5 }, as);
    await stripe.refunds.list({ payment_intent: intentId }, as);
    await stripe.disputes.list({ payment_intent: intentId }, as);
    const made = await stripe.v2.core.accounts.create(accountParams());
    await stripe.v2.core.accounts.retrieve(made.id);
    await stripe.v2.core.accountLinks.create({
      account: made.id,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: { refresh_url: 'https://app.example.test/again' },
      },
    });
    off();
    await stripe.v2.core.accounts.retrieve(made.id);
    expect(seen).toHaveLength(CONNECT_OPS.length * 2);
    for (const op of CONNECT_OPS) {
      expect(seen.filter((s) => s.startsWith(`${op} `))).toEqual([`${op} received`, `${op} done`]);
    }
  });

  it('fail: a passing answer leaves the key free, or the work done', async () => {
    const id = await readyAccount();
    const params = sessionParams();
    const count = () => mock.connect.books().sessions.filter((s) => s.account === id).length;
    const create = (key: string) =>
      stripe.checkout.sessions.create(params, { stripeAccount: id, idempotencyKey: key });
    for (const status of [401, 403, 409, 429, 503]) {
      mock.connect.fail('sessions.create', status, { times: 2 });
      expect(await refusal(create(`f${status}`))).toMatchObject({ statusCode: status });
      expect(await refusal(create(`f${status}`))).toMatchObject({ statusCode: status });
      const before = count();
      expect((await create(`f${status}`)).status).toBe('open');
      expect(count()).toBe(before + 1);
    }
    const before = count();
    mock.connect.fail('sessions.create', 503, { acted: true });
    expect(await refusal(create('acted'))).toMatchObject({ statusCode: 503 });
    expect(count()).toBe(before + 1);
    expect((await create('acted')).status).toBe('open');
    expect(count()).toBe(before + 1);
    mock.connect.fail('sessions.create', 500, { acted: true });
    expect(await refusal(create('acted-500'))).toMatchObject({ statusCode: 500 });
    expect(await refusal(create('acted-500'))).toMatchObject({ statusCode: 500 });
    expect(count()).toBe(before + 2);
    const undo = mock.connect.fail('sessions.create', 503, { times: 9 });
    undo();
    expect((await create('undone')).status).toBe('open');
    expect(() => mock.connect.fail('sessions.close', 500)).toThrow();
    expect(() => mock.connect.fail('sessions.create', 200)).toThrow();
  });

  it('hang: the answer never comes, or only its headers do; the work is done', async () => {
    const id = await readyAccount();
    const ask = (signal: AbortSignal) =>
      fetch(`${mock.url}/v2/core/accounts/${id}`, {
        headers: { authorization: 'Bearer sk_test_raw' },
        signal,
      });
    mock.connect.hang('accounts.read');
    await expect(ask(AbortSignal.timeout(200))).rejects.toThrow();
    mock.connect.clearFaults();
    const undo = mock.connect.hang('accounts.read', 'body');
    const res = await ask(AbortSignal.timeout(500));
    expect(res.status).toBe(200);
    await expect(res.text()).rejects.toThrow();
    undo();
    expect((await ask(AbortSignal.timeout(5000))).status).toBe(200);

    const { intentId } = await paidSession(id);
    mock.connect.hang('refunds.create');
    const refund = { payment_intent: intentId, amount: 7 };
    const options = { stripeAccount: id, idempotencyKey: 'hung' };
    await refusal(stripe.refunds.create(refund, { ...options, timeout: 200 }));
    mock.connect.clearFaults();
    const done = await stripe.refunds.create(refund, options);
    const made = mock.connect.books().refunds.filter((r) => r.object.payment_intent === intentId);
    expect(made.map((r) => r.object.id)).toEqual([done.id]);
  });

  it('are routes too, for a stand-in in its own process', async () => {
    const { id } = await stripe.v2.core.accounts.create(accountParams());
    const as = { stripeAccount: id };
    expect((await control('set-account', { id, cardPayments: true })).status).toBe(200);
    const open = async () => (await stripe.checkout.sessions.create(sessionParams(), as)).id;
    const paid = await control('pay-session', { id: await open(), amount: 9000 });
    const intentId = paid.body.payment_intent as string;
    expect(paid.body.amount_total).toBe(9000);
    const later = await open();
    await control('pay-session', { id: later, async: true });
    expect((await control('settle-async', { id: later, outcome: 'paid' })).body).toMatchObject({
      payment_status: 'paid',
    });
    expect((await control('expire-session', { id: await open() })).body.status).toBe('expired');
    const refund = await control('refund-by-hand', { intentId, amount: 100 });
    expect(refund.body.amount).toBe(100);
    const moved = await control('set-refund', { id: refund.body.id, state: 'pending' });
    expect(moved.body.status).toBe('pending');
    const dispute = await control('open-dispute', { intentId });
    const closed = await control('close-dispute', { id: dispute.body.id, outcome: 'won' });
    expect(closed.body.status).toBe('won');
    expect((await control('forget-keys')).body).toEqual({ ok: true });
    await control('fail', { op: 'refunds.create', status: 429, times: 1 });
    const limited = stripe.refunds.create({ payment_intent: intentId, amount: 1 }, as);
    expect(await refusal(limited)).toMatchObject({ statusCode: 429 });
    expect((await control('hang', { op: 'refunds.list' })).body).toEqual({ ok: true });
    expect((await control('clear-faults')).body).toEqual({ ok: true });
    expect((await stripe.refunds.list({ payment_intent: intentId }, as)).data).toHaveLength(1);
    expect((await control('idle')).body).toEqual({ ok: true });
    const events = await (await fetch(`${mock.url}/mock/connect/events`)).json();
    const again = await control('redeliver', { eventId: events.at(-1).id });
    expect(again.body).toEqual({ status: 200 });
    expect((await control('revoke-access', { id })).status).toBe(200);
    const books = await (await fetch(`${mock.url}/mock/connect/books`)).json();
    expect(books.accounts.find((a: { account: string }) => a.account === id).revoked).toBe(true);
    expect((await control('on-request')).status).toBe(404);
    expect((await control('pay-session', { id: 'cs_none' })).status).toBe(404);
    expect((await fetch(`${mock.url}/mock/connect/idle`)).status).toBe(405);
  });
});
