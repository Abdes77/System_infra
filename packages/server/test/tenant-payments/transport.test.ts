// The SDK's requests through the real gate to a test server: what arrives there, and that the key
// is in nothing the SDK or the provider hands back.
import { inspect } from 'node:util';
import { createTestEgress, type TestReply } from '@erp/egress/testing';
import Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { PaymentProviderError } from '../../src/tenant-payments/errors.ts';
import { paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import {
  GateHttpClient,
  PLACEHOLDER_KEY,
  TimeBudget,
} from '../../src/tenant-payments/provider/transport.ts';
import { type Harness, startHarness } from '../connectors/support.ts';
import { clearPaymentsEnv, gateTo, PLANTED_KEY, STRIPE_HOST } from './support.ts';

const ACCOUNT = 'acct_1Transport';
const INTENT = { id: 'pi_1', object: 'payment_intent', metadata: {} };
const json = (value: unknown, status = 200, headers = {}): TestReply => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(value),
});

let harness: Harness;
let answers: (() => TestReply)[] = [];

beforeAll(async () => {
  harness = await startHarness([STRIPE_HOST], () => (answers.shift() ?? (() => json(INTENT)))());
});
afterAll(async () => {
  clearPaymentsEnv();
  await harness.server.close();
});
beforeEach(() => {
  clearPaymentsEnv();
  process.env.STRIPE_CONNECT_SECRET_KEY = PLANTED_KEY;
  setEgressForTests(gateTo(harness.server.port));
  harness.server.requests.length = 0;
  answers = [];
});

const sdk = (options: Stripe.StripeConfig = {}) =>
  new Stripe(PLACEHOLDER_KEY, {
    httpClient: new GateHttpClient(PLANTED_KEY),
    maxNetworkRetries: 0,
    telemetry: false,
    ...options,
  });
const caught = async (work: Promise<unknown>): Promise<Error> => {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};
/** Everything a log of the value could show: hidden members, getters, causes, the stack. */
const everything = (value: unknown) =>
  inspect(value, { depth: 20, showHidden: true, getters: true, maxStringLength: null }) +
  String((value as Error).stack) +
  inspect((value as Error).cause, { depth: 20 });
const expectClean = (value: unknown) => {
  for (const text of [PLANTED_KEY, PLACEHOLDER_KEY, 'stripeConnectKey']) {
    expect(everything(value)).not.toContain(text);
  }
};

describe('GateHttpClient', () => {
  it('brings the account and the real key to Stripe, and never the placeholder', async () => {
    await sdk().paymentIntents.retrieve('pi_1', {}, { stripeAccount: ACCOUNT });
    answers = [() => json({ id: 're_1', object: 'refund' })];
    await sdk().refunds.create(
      { payment_intent: 'pi_1', amount: 5 },
      { stripeAccount: ACCOUNT, idempotencyKey: 'refund-1' },
    );
    const [read, write] = harness.server.requests;
    expect(read).toMatchObject({ method: 'GET', url: '/v1/payment_intents/pi_1', body: '' });
    expect(write).toMatchObject({ method: 'POST', url: '/v1/refunds' });
    expect(write?.body).toBe('payment_intent=pi_1&amount=5');
    expect(write?.headers['idempotency-key']).toBe('refund-1');
    expect(write?.headers['content-type']).toBe('application/x-www-form-urlencoded');
    for (const request of harness.server.requests) {
      expect(request.headers.host).toBe(STRIPE_HOST);
      expect(request.headers['stripe-account']).toBe(ACCOUNT);
      expect(request.headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
      expect(JSON.stringify(request)).not.toContain(PLACEHOLDER_KEY);
    }
  });

  it('keeps the key out of the SDK and of what it answers', async () => {
    const stripe = sdk();
    const intent = await stripe.paymentIntents.retrieve('pi_1', {}, { stripeAccount: ACCOUNT });
    expect(inspect(stripe, { depth: 20, showHidden: true })).not.toContain(PLANTED_KEY);
    expectClean({ ...intent, last: intent.lastResponse });
  });

  it('goes to api.stripe.com only, and follows no redirect', async () => {
    const elsewhere = sdk({ host: 'files.stripe.com' });
    expect(await caught(elsewhere.paymentIntents.retrieve('pi_1'))).toMatchObject({
      type: 'StripeConnectionError',
    });
    answers = [() => ({ status: 302, headers: { location: 'https://api.stripe.com/v1/other' } })];
    await caught(sdk().paymentIntents.retrieve('pi_1'));
    expect(harness.server.requests).toHaveLength(1);
  });

  it('makes a failure of the gate a connection error, which the SDK tries again', async () => {
    let lookups = 0;
    setEgressForTests(
      createTestEgress({
        resolve: { [STRIPE_HOST]: () => (++lookups === 1 ? [] : ['127.0.0.1']) },
        allowAddresses: ['127.0.0.1'],
        connect: { [STRIPE_HOST]: { address: '127.0.0.1', port: harness.server.port } },
      }),
    );
    const provider = paymentProvider();
    answers = [() => json(INTENT), () => json({ object: 'list', data: [], has_more: false })];
    const of = { accountId: ACCOUNT, intentId: 'pi_1' };
    await expect(provider?.paymentOfIntent(of)).resolves.toEqual({
      paymentRef: null,
      sessionId: null,
    });
    expect(lookups).toBe(3);
    lookups = 0;
    const once = await caught(paymentProvider({ budgetMs: 8_000 })?.paymentOfIntent(of) as never);
    expect(once).toMatchObject({ kind: 'unavailable', code: 'connection' });
    expect(lookups).toBe(1);
  });

  const echo = `Bad key ${PLANTED_KEY}, Bearer ${PLANTED_KEY}`;
  const failures: [string, () => TestReply, string][] = [
    [
      'a refusal that repeats the key',
      () => json({ error: { type: 'invalid_request_error', message: echo } }, 400),
      'http_400',
    ],
    [
      'a wrong key',
      () => json({ error: { type: 'invalid_request_error', message: echo } }, 401),
      'http_401',
    ],
    ['no answer', () => ({ hang: true }), 'timeout'],
    [
      'an answer that is no JSON',
      () => ({ status: 200, body: `<html>${echo}</html>` }),
      'bad_answer',
    ],
    [
      'an answer that stops halfway',
      () => ({ status: 200, headers: { 'content-length': '9000' }, body: `{"id":"${echo}` }),
      'timeout',
    ],
    ['JSON of a proxy in between', () => json({ message: echo }, 502), 'bad_answer'],
    ['a refusal of a proxy in between', () => json({ error: echo }, 403), 'bad_answer'],
    ['JSON that is no object', () => ({ status: 200, body: 'null' }), 'bad_answer'],
  ];
  it.each(failures)('after %s no error holds the key', async (_name, reply, code) => {
    answers = [reply, reply];
    const raw = await caught(
      sdk({ timeout: 300 }).paymentIntents.retrieve('pi_1', {}, { stripeAccount: ACCOUNT }),
    );
    expect(raw).toBeInstanceOf(Stripe.errors.StripeError);
    expectClean(raw);
    const spent = code === 'timeout' ? 300 : 5_000;
    const provider = paymentProvider({ budgetMs: spent });
    const ours = await caught(
      provider?.paymentOfIntent({ accountId: ACCOUNT, intentId: 'pi_1' }) as Promise<unknown>,
    );
    expect(ours).toBeInstanceOf(PaymentProviderError);
    expect(ours).toMatchObject({
      kind: code === 'http_400' ? 'refused' : 'unavailable',
      code: code === 'timeout' ? 'budget_spent' : code,
    });
    expect(ours.cause).toBeUndefined();
    expectClean(ours);
    expect(everything(ours)).not.toMatch(/acct_|pi_1/);
  });

  it('prints no notice of Stripe', async () => {
    const warnings: unknown[] = [];
    const listen = (warning: unknown) => warnings.push(warning);
    process.on('warning', listen);
    try {
      answers = [() => json(INTENT, 200, { 'stripe-notice': 'a notice for the console' })];
      await sdk().paymentIntents.retrieve('pi_1');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(warnings).toEqual([]);
    } finally {
      process.off('warning', listen);
    }
  });
});

describe('TimeBudget', () => {
  it('runs from the first look at it, and is whole milliseconds down to 0', async () => {
    const budget = new TimeBudget(120);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(budget.left()).toBe(120);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(Number.isInteger(budget.left())).toBe(true);
    expect(budget.left()).toBeLessThan(100);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(budget.left()).toBe(0);
  });

  it('has all of it at the first look, whatever the clock says', () => {
    // 1048479.1396467426 + 120 - 1048479.1396467426 is 119.99999999988358.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1048479.1396467426);
    try {
      expect(new TimeBudget(120).left()).toBe(120);
    } finally {
      clock.mockRestore();
    }
  });
});
