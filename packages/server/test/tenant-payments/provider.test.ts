// The payment provider against the stand-in for Stripe, through both of its clients: the SDK's own
// (a developer's machine) and the one behind the gate for outgoing calls (a deployment).
import { inspect } from 'node:util';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONNECT_OPS } from '../../../../tools/stripe-mock/connect.mjs';
import { signature } from '../../../../tools/stripe-mock/server.mjs';
import { PaymentProviderError } from '../../src/tenant-payments/errors.ts';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import { stripeProvider } from '../../src/tenant-payments/provider/stripe.ts';
import {
  checkoutInput,
  type Delivered,
  type PaymentsRig,
  PLANTED_KEY,
  readyAccount,
  startRig,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const provider = (budgetMs?: number): PaymentProvider => {
  const made = paymentProvider(budgetMs === undefined ? {} : { budgetMs });
  if (made === null) throw new Error('the provider is not configured');
  return made;
};
const failure = async (work: Promise<unknown>): Promise<PaymentProviderError> => {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(PaymentProviderError);
    return error as PaymentProviderError;
  }
  throw new Error('nothing was thrown');
};
const eventRequest = ({ payload, headers }: Pick<Delivered, 'payload' | 'headers'>) =>
  new Request('https://app.example.test/api/hooks/payments', {
    method: 'POST',
    headers,
    body: payload,
  });

describe.each(['gate', 'standin'] as const)('the provider through the client %s', (client) => {
  let rig: PaymentsRig;
  let account: string;
  beforeAll(async () => {
    rig = await startRig(client);
    rig.use();
    account = await readyAccount(rig, provider());
  });
  afterAll(() => rig.close());
  beforeEach(async () => {
    rig.use();
    rig.mock.connect.clearFaults();
    await rig.mock.connect.idle();
    rig.sent.length = 0;
    rig.delivered.length = 0;
  });

  /** A payment that was opened and paid. */
  async function paid(extra: Parameters<typeof checkoutInput>[1] = {}) {
    const input = checkoutInput(account, extra);
    const { sessionId } = await provider().openCheckout(input);
    const session = await rig.mock.connect.paySession(sessionId);
    return { input, sessionId, intentId: String(session.payment_intent) };
  }
  const book = (id: string) =>
    rig.mock.connect.books().sessions.find((s) => s.object.id === id)?.object;

  it('makes an account whose losses Stripe carries, and reads it', async () => {
    const tenantId = newId();
    const input = {
      tenantId,
      email: 'owner@example.test',
      name: 'Shop',
      country: 'SE',
      key: `acct_${tenantId}_0`,
    };
    const made = await provider().createAccount(input);
    expect(made).toEqual({
      accountId: expect.stringMatching(/^acct_/),
      closed: false,
      revoked: false,
      cardPayments: false,
      payouts: false,
      stripeCarriesLosses: true,
    });
    expect(await provider().createAccount(input)).toEqual(made);
    const book = rig.mock.connect.books().accounts.find((a) => a.account === made.accountId);
    expect(book?.object).toMatchObject({
      dashboard: 'full',
      contact_email: 'owner@example.test',
      display_name: 'Shop',
      identity: { country: 'SE' },
      metadata: { erp_tenant: tenantId },
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
    });
    await rig.mock.connect.setAccount(made.accountId, { cardPayments: true });
    expect(await provider().readAccount(made.accountId)).toEqual({ ...made, cardPayments: true });
    // Only `active` counts, for each of the two.
    for (const payouts of ['pending', 'rejected', 'unsupported', true]) {
      await rig.mock.connect.setAccount(made.accountId, { payouts });
      expect(await provider().readAccount(made.accountId)).toEqual({
        ...made,
        cardPayments: true,
        payouts: payouts === true,
      });
    }
    // What Stripe says counts, not what was asked for.
    await rig.mock.connect.setAccount(made.accountId, {
      lossesCollector: 'application',
      closed: true,
    });
    expect(await provider().readAccount(made.accountId)).toMatchObject({
      closed: true,
      stripeCarriesLosses: false,
    });
  });

  it('gives the page where the account is completed, always the onboarding one', async () => {
    const { url } = await provider().accountPage({
      accountId: account,
      returnUrl: 'https://a.example.test/?payments=returned',
      refreshUrl: 'https://a.example.test/?payments=again',
    });
    expect(url).toMatch(
      client === 'gate' ? /^https:\/\/pages\.stripe\.example\// : /^http:\/\/localhost:\d+\//,
    );
    const link = rig.mock.connect.state.links.get(url.split('/').at(-1) as string);
    expect(link).toMatchObject({
      account,
      returnUrl: 'https://a.example.test/?payments=returned',
      refreshUrl: 'https://a.example.test/?payments=again',
      object: { use_case: { type: 'account_onboarding' } },
    });
  });

  it('opens one page for a payment, however often it is asked', async () => {
    const input = checkoutInput(account);
    const first = await provider().openCheckout(input);
    expect(await provider().openCheckout(structuredClone(input))).toEqual(first);
    const both = await Promise.all([1, 2, 3].map(() => provider().openCheckout(input)));
    for (const again of both) expect(again).toEqual(first);
    const sessions = rig.mock.connect.books().sessions;
    expect(sessions.filter((s) => s.object.client_reference_id === input.paymentId)).toHaveLength(
      1,
    );
    expect(book(first.sessionId)).toMatchObject({
      amount_total: 24_950,
      currency: 'sek',
      adaptive_pricing: { enabled: false },
      automatic_tax: { enabled: false },
      customer_email: 'payer@example.test',
      metadata: { erp_payment: input.paymentId },
      expires_at: Math.floor(input.expiresAt.getTime() / 1000),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });
  });

  it.each([
    ['SE', true],
    ['DE', true],
    ['FR', true],
    ['SE', false],
  ] as const)(
    'Stripe’s total is ours, tax inside every price: %s, Stripe Tax %s',
    async (country, automaticTax) => {
      const lines = [
        { name: 'Chair & table', quantity: 3, unitMinor: 3_333 },
        { name: 'Lamp', quantity: 1, unitMinor: 1_999 },
        { name: 'Delivery', quantity: 1, unitMinor: 4_950 },
      ];
      const ours = 3 * 3_333 + 1_999 + 4_950;
      const input = checkoutInput(account, { automaticTax, lines, email: null });
      const { sessionId } = await provider().openCheckout(input);
      await rig.mock.connect.paySession(sessionId, { country });
      const sentLines = rig.mock.connect.state.sessions.get(sessionId).lines as { tax: string }[];
      expect(sentLines.map((l) => l.tax)).toEqual(['inclusive', 'inclusive', 'inclusive']);
      expect(book(sessionId)).toMatchObject({
        automatic_tax: { enabled: automaticTax },
        customer_details: { address: { country } },
        // Left out, not sent as an empty text.
        customer_email: null,
      });
      const tax = Number(book(sessionId)?.total_details.amount_tax);
      if (automaticTax) expect(tax).toBeGreaterThan(0);
      else expect(tax).toBe(0);
      expect(await provider().readPayment({ accountId: account, sessionId })).toMatchObject({
        paymentRef: input.paymentId,
        amountMinor: ours,
        paid: true,
      });
    },
  );

  it('reads a payment from open to paid', async () => {
    const input = checkoutInput(account);
    const { sessionId } = await provider().openCheckout(input);
    const read = () => provider().readPayment({ accountId: account, sessionId });
    const open = {
      sessionId,
      paymentRef: input.paymentId,
      session: 'open',
      paid: false,
      failed: false,
      amountMinor: 24_950,
      currency: 'SEK',
      intentId: null,
      refunds: [],
      disputes: [],
    };
    expect(await read()).toEqual(open);
    const session = await rig.mock.connect.paySession(sessionId);
    const intentId = String(session.payment_intent);
    expect(await read()).toEqual({ ...open, session: 'complete', paid: true, intentId });
    expect(await provider().paymentOfIntent({ accountId: account, intentId })).toEqual({
      paymentRef: input.paymentId,
      sessionId,
    });
  });

  it('tells an expired page, money under way and money that never came', async () => {
    const open = async () => (await provider().openCheckout(checkoutInput(account))).sessionId;
    const read = (sessionId: string) => provider().readPayment({ accountId: account, sessionId });
    const expired = await open();
    await rig.mock.connect.expireSession(expired);
    expect(await read(expired)).toMatchObject({ session: 'expired', paid: false, failed: false });
    const late = await open();
    await rig.mock.connect.paySession(late, { async: true });
    expect(await read(late)).toMatchObject({ session: 'complete', paid: false, failed: false });
    await rig.mock.connect.settleAsync(late, 'failed');
    expect(await read(late)).toMatchObject({ session: 'complete', paid: false, failed: true });
    const canceled = await open();
    const { payment_intent: id } = await rig.mock.connect.paySession(canceled, { async: true });
    rig.mock.connect.state.intents.get(String(id)).object.status = 'canceled';
    expect(await read(canceled)).toMatchObject({ paid: false, failed: true });
  });

  it('gives money back once per refund id, and reads every state of a refund', async () => {
    const { input, sessionId, intentId } = await paid();
    const of = { accountId: account, intentId, paymentId: input.paymentId };
    const refundId = newId();
    const first = await provider().createRefund({ ...of, refundId, amountMinor: 100 });
    expect(first).toEqual({
      id: expect.stringMatching(/^re_/),
      refundRef: refundId,
      amountMinor: 100,
      state: 'succeeded',
    });
    expect(await provider().createRefund({ ...of, refundId, amountMinor: 100 })).toEqual(first);
    const byHand = await rig.mock.connect.refundByHand(intentId, 200);
    const read = async () =>
      (await provider().readPayment({ accountId: account, sessionId })).refunds;
    expect(await read()).toEqual([
      { id: byHand.id, refundRef: null, amountMinor: 200, state: 'succeeded' },
      first,
    ]);
    const { object } = rig.mock.connect.state.refunds.get(first.id);
    expect(object.metadata).toEqual({ erp_refund: refundId, erp_payment: input.paymentId });
    for (const [status, state] of [
      ['pending', 'pending'],
      ['requires_action', 'pending'],
      ['canceled', 'failed'],
      ['failed', 'failed'],
      ['succeeded', 'succeeded'],
    ]) {
      object.status = status;
      expect((await read())[1]).toEqual({ ...first, state });
    }
  });

  it('reads all pages of the refunds, each under the account', async () => {
    const { sessionId, intentId } = await paid();
    for (let i = 0; i < 205; i++) await rig.mock.connect.refundByHand(intentId, 1);
    rig.sent.length = 0;
    const { refunds } = await provider().readPayment({ accountId: account, sessionId });
    expect(new Set(refunds.map((r) => r.id)).size).toBe(205);
    if (client === 'gate') {
      expect(rig.sent.filter((r) => r.url.startsWith('/v1/refunds'))).toHaveLength(3);
      for (const r of rig.sent) expect(r.headers['stripe-account']).toBe(account);
    }
  });

  it('a list of refunds that ends after its first page is no list', async () => {
    const { sessionId, intentId } = await paid();
    for (let i = 0; i < 101; i++) await rig.mock.connect.refundByHand(intentId, 1);
    let pages = 0;
    const stop = rig.mock.connect.onRequest(({ op, phase }) => {
      if (op !== 'refunds.list' || phase !== 'received') return;
      pages += 1;
      if (pages === 2) rig.mock.connect.fail('refunds.list', 503, { times: 9 });
    });
    const read = provider().readPayment({ accountId: account, sessionId });
    await expect(read).rejects.toMatchObject({ kind: 'unavailable' });
    expect(pages).toBeGreaterThan(1);
    stop();
    rig.mock.connect.clearFaults();
  });

  it('reads the disputes that touch money', async () => {
    const { sessionId, intentId } = await paid();
    const { id } = await rig.mock.connect.openDispute(intentId, { dueBy: 1_800_000_000 });
    const read = async () =>
      (await provider().readPayment({ accountId: account, sessionId })).disputes;
    const { object } = rig.mock.connect.state.disputes.get(id);
    for (const [status, state] of [
      ['needs_response', 'open'],
      ['under_review', 'open'],
      ['appeal_under_review', 'open'],
      ['won', 'won'],
      ['lost', 'lost'],
    ]) {
      object.status = status;
      expect(await read()).toEqual([{ id, state, dueBy: new Date('2027-01-15T08:00:00Z') }]);
    }
    // 0: the bank takes no answer.
    for (const due of [0, null]) {
      object.evidence_details.due_by = due;
      expect(await read()).toEqual([{ id, state: 'lost', dueBy: null }]);
    }
    for (const status of [
      'warning_needs_response',
      'warning_under_review',
      'warning_closed',
      'prevented',
    ]) {
      object.status = status;
      expect(await read()).toEqual([]);
    }
  });

  it('keeps ids and the type of an event, and nothing else', async () => {
    const { input, sessionId, intentId } = await paid();
    await rig.mock.connect.refundByHand(intentId, 100);
    await rig.mock.connect.openDispute(intentId);
    const other = await readyAccount(rig, provider());
    await rig.mock.connect.revokeAccess(other);
    const about = async (type: string) => {
      const delivered = rig.delivered.findLast((d) => d.type === type) as Delivered;
      const event = await provider().verifyEvent(eventRequest(delivered));
      expect(event).toMatchObject({ id: expect.stringMatching(/^evt_/), type, livemode: false });
      expect(Object.keys(event).sort()).toEqual(['about', 'accountId', 'id', 'livemode', 'type']);
      expect(JSON.stringify(event)).not.toMatch(/@|https?:/);
      return [event.accountId, event.about];
    };
    expect(await about('checkout.session.completed')).toEqual([
      account,
      { kind: 'session', id: sessionId, paymentRef: input.paymentId },
    ]);
    expect(await about('charge.dispute.created')).toEqual([
      account,
      { kind: 'intent', id: intentId, paymentRef: null },
    ]);
    // The charge has the metadata of its intent.
    expect(await about('charge.refunded')).toEqual([
      account,
      { kind: 'intent', id: intentId, paymentRef: input.paymentId },
    ]);
    for (const type of ['account.updated', 'account.application.deauthorized']) {
      expect(await about(type)).toEqual([other, { kind: 'account', id: other, paymentRef: null }]);
    }
  });

  it('takes no text of the account’s owner for an id of ours', async () => {
    const { sessionId, intentId } = await paid();
    const { object } = rig.mock.connect.state.sessions.get(sessionId);
    object.client_reference_id = 'anna@example.test';
    object.metadata = { erp_payment: 'anna@example.test' };
    rig.mock.connect.state.intents.get(intentId).object.metadata = {};
    const read = await provider().readPayment({ accountId: account, sessionId });
    expect(read.paymentRef).toBeNull();
    const of = { accountId: account, intentId };
    expect((await provider().paymentOfIntent(of)).paymentRef).toBeNull();
  });

  it('refuses an event that is not signed with the connect secret', async () => {
    await rig.mock.connect.setAccount(account, { cardPayments: true });
    const { payload, headers } = rig.delivered.at(-1) as Delivered;
    const verify = (body: string, signed: Record<string, string>) =>
      failure(provider().verifyEvent(eventRequest({ payload: body, headers: signed })));
    const refused = { kind: 'refused', code: 'invalid_signature' };
    expect(await verify(payload.replace('acct_', 'acct-'), headers)).toMatchObject(refused);
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_billing';
    try {
      const billing = { 'stripe-signature': signature(payload, 'whsec_billing') };
      expect(await verify(payload, billing)).toMatchObject(refused);
      expect(await verify(payload, {})).toMatchObject({
        kind: 'refused',
        code: 'missing_signature',
      });
      // A key without the secret: refused before the billing secret could be asked for.
      process.env.STRIPE_CONNECT_SECRET_KEY = PLANTED_KEY;
      delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
      expect(await verify(payload, billing)).toMatchObject({
        kind: 'not_configured',
        code: 'webhook_secret_missing',
      });
    } finally {
      delete process.env.STRIPE_WEBHOOK_SECRET;
    }
  });

  it('says `revoked` for an account it may not act on, and for nothing else', async () => {
    const other = await readyAccount(rig, provider());
    const { fail, revokeAccess } = rig.mock.connect;
    for (const [status, kind, code] of [
      [401, 'unavailable', 'http_401'],
      [403, 'refused', 'http_403'],
      [404, 'refused', 'http_404'],
      [429, 'unavailable', 'rate_limit'],
    ] as const) {
      fail('accounts.read', status);
      const error = await failure(provider().readAccount(other));
      expect(error).toMatchObject({ kind, code });
    }
    await revokeAccess(other);
    expect(await provider().readAccount(other)).toEqual({
      accountId: other,
      closed: false,
      revoked: true,
      cardPayments: false,
      payouts: false,
      stripeCarriesLosses: false,
    });
    const revoked = { kind: 'refused', code: 'account_revoked' };
    expect(await failure(provider().openCheckout(checkoutInput(other)))).toMatchObject(revoked);
    const page = { accountId: other, returnUrl: 'https://a.test/', refreshUrl: 'https://a.test/' };
    expect(await failure(provider().accountPage(page))).toMatchObject(revoked);
  });

  it('tells a stored 500 from one that passes', async () => {
    const { fail } = rig.mock.connect;
    fail('sessions.create', 500);
    const input = checkoutInput(account);
    // A job tries once: the first answer is a 500 like any other, the second the stored one.
    expect(await failure(provider(8_000).openCheckout(input))).toMatchObject({
      kind: 'unavailable',
      code: 'http_500',
    });
    const stored = { kind: 'unavailable', code: 'replayed_failure' };
    expect(await failure(provider(8_000).openCheckout(input))).toMatchObject(stored);
    fail('sessions.create', 500);
    const second = checkoutInput(account);
    expect(await failure(provider().openCheckout(second))).toMatchObject(stored);
    for (const status of [503, 409]) {
      fail('sessions.create', status);
      await expect(provider().openCheckout(checkoutInput(account))).resolves.toBeDefined();
      fail('sessions.create', status);
      const job = await failure(provider(8_000).openCheckout(checkoutInput(account)));
      expect(job.kind).toBe('unavailable');
    }
  });

  it('calls nothing refused that Stripe may have done', async () => {
    const { input, intentId } = await paid();
    const refund = (refundId: string, amountMinor: number) =>
      provider().createRefund({
        accountId: account,
        intentId,
        refundId,
        paymentId: input.paymentId,
        amountMinor,
      });
    expect(await failure(refund(newId(), 99_999))).toMatchObject({
      kind: 'refused',
      code: 'amount_too_large',
    });
    // The key is taken by another request, and that one was carried out.
    const refundId = newId();
    await refund(refundId, 100);
    expect(await failure(refund(refundId, 101))).toMatchObject({
      kind: 'unavailable',
      code: 'idempotency_error',
    });
    // Carried out without an answer; then the second try is refused.
    const other = await readyAccount(rig, provider());
    const { sessionId } = await provider().openCheckout(checkoutInput(other));
    const session = await rig.mock.connect.paySession(sessionId);
    rig.mock.connect.fail('refunds.create', 503, { acted: true });
    const stop = rig.mock.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'refunds.create' || phase !== 'done') return;
      stop();
      await rig.mock.connect.revokeAccess(other);
    });
    const error = await failure(
      provider().createRefund({
        accountId: other,
        intentId: String(session.payment_intent),
        refundId: newId(),
        paymentId: newId(),
        amountMinor: 100,
      }),
    );
    expect(error).toMatchObject({ kind: 'unavailable', code: 'account_revoked' });
    expect(rig.mock.connect.books().refunds.filter((r) => r.account === other)).toHaveLength(1);
  });

  it('sends nothing without an account, a key or an amount', async () => {
    let arrived = 0;
    const stop = rig.mock.connect.onRequest(() => {
      arrived += 1;
    });
    const refund = {
      accountId: account,
      intentId: 'pi_1',
      refundId: newId(),
      paymentId: newId(),
      amountMinor: 1,
    };
    const calls: ((p: PaymentProvider) => Promise<unknown>)[] = [
      (p) => p.readAccount(''),
      (p) => p.readAccount('../accounts'),
      (p) => p.accountPage({ accountId: '', returnUrl: 'https://a', refreshUrl: 'https://a' }),
      (p) => p.openCheckout(checkoutInput('')),
      (p) => p.openCheckout(checkoutInput(account, { paymentId: '' })),
      (p) => p.readPayment({ accountId: '', sessionId: 'cs_1' }),
      (p) => p.readPayment({ accountId: account, sessionId: '' }),
      (p) => p.paymentOfIntent({ accountId: '', intentId: 'pi_1' }),
      (p) => p.createRefund({ ...refund, accountId: '' }),
      (p) => p.createRefund({ ...refund, refundId: '' }),
      (p) => p.createRefund({ ...refund, amountMinor: 0 }),
      (p) => p.createRefund({ ...refund, amountMinor: undefined as unknown as number }),
      (p) =>
        p.createAccount({ tenantId: newId(), email: 'a@b.se', name: 'A', country: 'SE', key: '' }),
    ];
    for (const call of calls) {
      expect(await failure(call(provider()))).toMatchObject({
        kind: 'refused',
        code: 'invalid_input',
      });
    }
    stop();
    expect(arrived).toBe(0);
  });

  it('puts nothing of a request or an answer into an error', async () => {
    const error = await failure(
      provider().openCheckout(checkoutInput(account, { email: 'nobody@secret-host' })),
    );
    expect(error).toMatchObject({
      kind: 'refused',
      code: 'email_invalid',
      message: 'payment provider: openCheckout: email_invalid',
    });
    const shown = `${inspect(error, { showHidden: true, depth: 9 })}${error.stack}`;
    expect(shown).not.toMatch(/secret-host|acct_|https:|sk_test/);
  });

  describe.each(['answer', 'body'] as const)('with Stripe hanging, no %s', (part) => {
    const BUDGET = 700;
    const ended = async (work: () => Promise<unknown>, budget = BUDGET) => {
      const started = performance.now();
      const error = await failure(work());
      const ms = performance.now() - started;
      expect(ms).toBeLessThan(budget + 500);
      return { error, ms };
    };
    const spent = { kind: 'unavailable', code: 'budget_spent' };

    it('ends every method within its budget', async () => {
      const accountId = account;
      for (const op of CONNECT_OPS) rig.mock.connect.hang(op, part);
      const refund = { refundId: newId(), paymentId: newId(), amountMinor: 1 };
      const never = new ReadableStream({ start() {} });
      const calls: Record<keyof Omit<PaymentProvider, 'livemode'>, () => Promise<unknown>> = {
        createAccount: () =>
          provider(BUDGET).createAccount({
            tenantId: newId(),
            email: 'a@example.test',
            name: 'A',
            country: 'SE',
            key: newId(),
          }),
        readAccount: () => provider(BUDGET).readAccount(accountId),
        accountPage: () =>
          provider(BUDGET).accountPage({
            accountId,
            returnUrl: 'https://a.example.test/',
            refreshUrl: 'https://a.example.test/',
          }),
        openCheckout: () => provider(BUDGET).openCheckout(checkoutInput(accountId)),
        readPayment: () => provider(BUDGET).readPayment({ accountId, sessionId: 'cs_1' }),
        paymentOfIntent: () => provider(BUDGET).paymentOfIntent({ accountId, intentId: 'pi_1' }),
        createRefund: () =>
          provider(BUDGET).createRefund({ ...refund, accountId, intentId: 'pi_1' }),
        verifyEvent: () =>
          provider(BUDGET).verifyEvent(
            new Request('https://a.example.test/', {
              method: 'POST',
              headers: { 'stripe-signature': 't=1,v1=00' },
              body: never,
              duplex: 'half',
            } as RequestInit),
          ),
      };
      await Promise.all(
        Object.values(calls).map(async (call) =>
          expect((await ended(call)).error).toMatchObject(spent),
        ),
      );
    });

    it('counts the calls of one object together, retries included', async () => {
      const { sessionId } = await paid();
      const one = provider(BUDGET);
      const started = performance.now();
      const end = rig.mock.connect.hang('refunds.list', part);
      const read = () => one.readPayment({ accountId: account, sessionId });
      expect((await ended(read)).error).toMatchObject(spent);
      end();
      const next = await ended(read);
      expect(next.error).toMatchObject(spent);
      expect(next.ms).toBeLessThan(BUDGET / 2);
      expect(performance.now() - started).toBeLessThan(BUDGET + 500);
      // The limit of a request, and its retries, inside a longer budget.
      let requests = 0;
      const stop = rig.mock.connect.onRequest(({ op, phase }) => {
        if (op === 'accounts.read' && phase === 'received') requests += 1;
      });
      rig.mock.connect.hang('accounts.read', part);
      const limits = { key: client === 'gate' ? PLANTED_KEY : null, livemode: false };
      const tries = (budgetMs: number, maxNetworkRetries: number) =>
        stripeProvider({ ...limits, budgetMs, requestMs: 250, maxNetworkRetries });
      const single = await ended(() => tries(5_000, 0).readAccount(account), 250);
      expect(single.error).toMatchObject({ kind: 'unavailable', code: 'timeout' });
      expect(requests).toBe(1);
      const several = await ended(() => tries(1_200, 9).readAccount(account), 1_200);
      expect(several.error).toMatchObject(spent);
      expect(requests).toBe(3);
      stop();
    });
  });
});

describe('the bytes that are sent', () => {
  let rig: PaymentsRig;
  beforeAll(async () => {
    rig = await startRig('gate');
    rig.use();
  });
  afterAll(() => rig.close());

  it('name the account, hold no fee, and are the same for the same payment', async () => {
    const accountId = await readyAccount(rig, provider());
    const input = checkoutInput(accountId, { automaticTax: true });
    const { sessionId } = await provider().openCheckout(input);
    await provider().openCheckout(structuredClone(input));
    const session = await rig.mock.connect.paySession(sessionId);
    const intentId = String(session.payment_intent);
    const refundId = newId();
    const { paymentId } = input;
    await provider().createRefund({ accountId, intentId, refundId, paymentId, amountMinor: 1 });
    await provider().readPayment({ accountId, sessionId });
    await provider().paymentOfIntent({ accountId, intentId });
    await provider().readAccount(accountId);
    const page = { returnUrl: 'https://a.example.test/1', refreshUrl: 'https://a.example.test/2' };
    await provider().accountPage({ accountId, ...page });

    const [first, second] = rig.sent.filter(
      (r) => r.method === 'POST' && r.url === '/v1/checkout/sessions',
    );
    expect(second?.body).toBe(first?.body);
    for (const opened of [first, second]) {
      expect(opened?.headers['idempotency-key']).toBe(paymentId);
    }
    expect(Object.fromEntries(new URLSearchParams(first?.body))).toEqual({
      mode: 'payment',
      client_reference_id: paymentId,
      'metadata[erp_payment]': paymentId,
      'payment_intent_data[metadata][erp_payment]': paymentId,
      'adaptive_pricing[enabled]': 'false',
      'automatic_tax[enabled]': 'true',
      'line_items[0][quantity]': '2',
      'line_items[0][price_data][currency]': 'sek',
      'line_items[0][price_data][unit_amount]': '10000',
      'line_items[0][price_data][product_data][name]': 'Chair & table',
      'line_items[0][price_data][tax_behavior]': 'inclusive',
      'line_items[1][quantity]': '1',
      'line_items[1][price_data][currency]': 'sek',
      'line_items[1][price_data][unit_amount]': '4950',
      'line_items[1][price_data][product_data][name]': 'Delivery',
      'line_items[1][price_data][tax_behavior]': 'inclusive',
      customer_email: 'payer@example.test',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      expires_at: String(Math.floor(input.expiresAt.getTime() / 1000)),
    });
    // Without Stripe Tax the same is sent, but for the switch.
    const plain = { ...input, paymentId: newId(), automaticTax: false };
    await provider().openCheckout(plain);
    const off = (rig.sent.pop()?.body ?? '').replaceAll(plain.paymentId, paymentId);
    const on = new URLSearchParams(first?.body);
    on.delete('automatic_tax[enabled]');
    expect(Object.fromEntries(new URLSearchParams(off))).toEqual(Object.fromEntries(on));
    const refund = rig.sent.find((r) => r.method === 'POST' && r.url === '/v1/refunds');
    expect(refund?.headers['idempotency-key']).toBe(refundId);

    expect(rig.sent).toHaveLength(11);
    for (const { url, body, headers } of rig.sent) {
      expect(`${url} ${body}`).not.toMatch(/application_fee|transfer_data|on_behalf_of/);
      expect(headers.authorization).toBe(`Bearer ${PLANTED_KEY}`);
      if (url.startsWith('/v1/')) expect(headers['stripe-account']).toBe(accountId);
      else expect(headers['stripe-account']).toBeUndefined();
      // Accounts v2 names the account in the path or the body; the first request makes it.
      if (url !== '/v2/core/accounts') {
        expect(`${url} ${body} ${headers['stripe-account'] ?? ''}`).toContain(accountId);
      }
    }
  });

  it('lead to no page that is not https, also when Stripe made it', async () => {
    const plain = await startRig('gate', { publicUrl: 'http://pages.example.test' });
    try {
      plain.use();
      const accountId = await readyAccount(plain, provider());
      const page = { accountId, returnUrl: 'https://a.test/', refreshUrl: 'https://a.test/' };
      for (const call of [
        provider().openCheckout(checkoutInput(accountId)),
        provider().accountPage(page),
      ]) {
        expect(await failure(call)).toMatchObject({ kind: 'unavailable', code: 'bad_answer' });
      }
    } finally {
      await plain.close();
      rig.use();
    }
  });
});
