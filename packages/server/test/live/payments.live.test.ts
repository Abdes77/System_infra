// Tenant payments against Stripe in test mode, through the provider and the real gate. Run with
// `pnpm test:live payments`; skipped without STRIPE_CONNECT_SECRET_KEY and
// LIVE_STRIPE_CONNECT_ACCOUNT, refused with a key that is not a test-mode key.
//
// A page of Stripe can be paid only in a browser, so there are two runs (docs/HUMAN_TODO.md,
// 12.TWS9-1). The first makes five Checkout pages and prints their addresses. A person pays one
// with the card 4242 4242 4242 4242, one with 4000 0000 0000 0259, which is disputed at once, and
// three, which have Stripe Tax on, with an address in Sweden, in Germany and in France.
// The second, with LIVE_STRIPE_CONNECT_SESSIONS=<paid>,<disputed>,<Sweden>,<Germany>,<France>,
// reads all five, compares Stripe's sum with ours, gives the money of the first back and compares
// what Stripe says was given back with the refunds it lists.
import { writeSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { egressFromEnv } from '@erp/egress';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import { GateHttpClient, PLACEHOLDER_KEY } from '../../src/tenant-payments/provider/transport.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const key = process.env.STRIPE_CONNECT_SECRET_KEY ?? '';
const accountId = process.env.LIVE_STRIPE_CONNECT_ACCOUNT ?? '';
const [paidId = '', disputedId = '', ...taxIds] = (process.env.LIVE_STRIPE_CONNECT_SESSIONS ?? '')
  .split(',')
  .map((id) => id.trim());
/** What is sold on every page, and our sum of it. */
const LINES = [
  { name: 'Live check', quantity: 2, unitMinor: 750 },
  { name: 'Delivery', quantity: 1, unitMinor: 499 },
];
const OURS = 1_999;
const TAX_COUNTRIES = [
  ['SE', 'Sweden'],
  ['DE', 'Germany'],
  ['FR', 'France'],
] as const;
const configured = key !== '' && accountId !== '';
if (!configured) {
  writeSync(
    2,
    'live payments: skipped, STRIPE_CONNECT_SECRET_KEY and LIVE_STRIPE_CONNECT_ACCOUNT are not both set\n',
  );
}

describe.skipIf(!configured)('live tenant payments (Stripe, test mode)', () => {
  let provider: PaymentProvider;
  beforeAll(() => {
    if (!key.includes('_test_')) {
      throw new Error('payments.live: refusing to run with a key that is not a test-mode key');
    }
    // The tests' environment points the gate at a file fake; this check wants the real one.
    setEgressForTests(egressFromEnv());
  });
  afterAll(() => setEgressForTests(null));

  // A provider has one time budget for all its calls, so each case takes its own.
  const fresh = () => {
    const made = paymentProvider();
    if (made === null) throw new Error('payments.live: the provider is not configured');
    provider = made;
    return provider;
  };

  /** Stripe's own words, for what the provider does not hand on. */
  const stripe = () => new Stripe(PLACEHOLDER_KEY, { httpClient: new GateHttpClient(key) });
  const on = { stripeAccount: accountId };

  it('reads the account: Stripe carries its losses, it takes cards and is paid out', async () => {
    expect(fresh().livemode).toBe(false);
    expect(await provider.readAccount(accountId)).toEqual({
      accountId,
      closed: false,
      revoked: false,
      cardPayments: true,
      payouts: true,
      stripeCarriesLosses: true,
    });
  }, 30_000);

  it.skipIf(paidId !== '')(
    'opens five pages, reads them back and prints them',
    async () => {
      const pages = [
        { purpose: 'pay with 4242 4242 4242 4242', automaticTax: false },
        { purpose: 'pay with 4000 0000 0000 0259 (disputed)', automaticTax: false },
        ...TAX_COUNTRIES.map(([, country]) => ({
          purpose: `pay with 4242 4242 4242 4242 and pay with an address in ${country}`,
          automaticTax: true,
        })),
      ];
      for (const { purpose, automaticTax } of pages) {
        fresh();
        const input = {
          paymentId: newId(),
          accountId,
          currency: 'EUR',
          lines: LINES,
          email: 'live-check@example.com',
          automaticTax,
          successUrl: 'https://example.com/thanks',
          cancelUrl: 'https://example.com/basket',
          expiresAt: new Date(Date.now() + 23 * 3_600_000),
        };
        const page = await provider.openCheckout(input);
        expect(await provider.openCheckout(input)).toEqual(page);
        expect(page.sessionId).toMatch(/^cs_test_/);
        expect(await provider.readPayment({ accountId, sessionId: page.sessionId })).toEqual({
          sessionId: page.sessionId,
          paymentRef: input.paymentId,
          session: 'open',
          paid: false,
          failed: false,
          amountMinor: OURS,
          currency: 'EUR',
          intentId: null,
          refunds: [],
          disputes: [],
        });
        writeSync(1, `live payments: ${purpose}\n  session ${page.sessionId}\n  ${page.url}\n`);
      }
    },
    150_000,
  );

  it.skipIf(paidId === '')(
    'reads the paid session and gives its money back',
    async () => {
      const paid = await fresh().readPayment({ accountId, sessionId: paidId });
      expect(paid).toMatchObject({ session: 'complete', paid: true, failed: false, disputes: [] });
      expect(paid.amountMinor).toBe(OURS);
      const { intentId, paymentRef, amountMinor } = paid;
      if (intentId === null || paymentRef === null)
        throw new Error('the session is not of run one');
      expect(await provider.paymentOfIntent({ accountId, intentId })).toEqual({
        paymentRef,
        sessionId: paidId,
      });
      const back = paid.refunds
        .filter((r) => r.state !== 'failed')
        .reduce((sum, r) => sum + r.amountMinor, 0);
      const refundId = newId();
      const refund = { accountId, intentId, refundId, paymentId: paymentRef };
      const made = await provider.createRefund({ ...refund, amountMinor: amountMinor - back });
      expect(made).toMatchObject({ refundRef: refundId, amountMinor: amountMinor - back });
      expect(made.state).not.toBe('failed');
      const { refunds } = await provider.readPayment({ accountId, sessionId: paidId });
      expect(refunds.map((r) => r.id)).toContain(made.id);
      // Stripe's own total of what was given back is the sum of the refunds it lists.
      const listed = refunds
        .filter((r) => r.state !== 'failed')
        .reduce((sum, r) => sum + r.amountMinor, 0);
      const intent = await stripe().paymentIntents.retrieve(
        intentId,
        { expand: ['latest_charge'] },
        on,
      );
      const charge = intent.latest_charge as Stripe.Charge;
      expect(charge.amount_refunded).toBe(listed);
      expect(listed).toBe(OURS);
    },
    60_000,
  );

  it.skipIf(paidId === '')(
    'reads the three sessions with Stripe Tax: tax is inside our sum in every country',
    async () => {
      expect(taxIds).toHaveLength(TAX_COUNTRIES.length);
      for (const [i, [country]] of TAX_COUNTRIES.entries()) {
        const sessionId = taxIds[i] as string;
        const paid = await fresh().readPayment({ accountId, sessionId });
        expect(paid, country).toMatchObject({ paid: true, amountMinor: OURS });
        const session = await stripe().checkout.sessions.retrieve(sessionId, {}, on);
        expect(session.customer_details?.address?.country).toBe(country);
        expect(session.automatic_tax).toMatchObject({ enabled: true, status: 'complete' });
        // Without a tax there is nothing to be inside: the account has no registration there.
        expect(session.total_details?.amount_tax, country).toBeGreaterThan(0);
        expect(session.amount_total, country).toBe(OURS);
      }
    },
    90_000,
  );

  it.skipIf(paidId === '')(
    'reads the disputed session',
    async () => {
      expect(disputedId).not.toBe('');
      const disputed = await fresh().readPayment({ accountId, sessionId: disputedId });
      expect(disputed).toMatchObject({ session: 'complete', paid: true });
      expect(disputed.disputes.length).toBeGreaterThan(0);
    },
    30_000,
  );
});
