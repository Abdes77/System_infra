// Tenant payments against Stripe in test mode, through the provider and the real gate. Run with
// `pnpm test:live payments`; skipped without STRIPE_CONNECT_SECRET_KEY and
// LIVE_STRIPE_CONNECT_ACCOUNT, refused with a key that is not a test-mode key.
//
// A page of Stripe can be paid only in a browser, so there are two runs (docs/HUMAN_TODO.md,
// 12.TWS9-1). The first makes two Checkout pages and prints their addresses. A person pays one
// with the card 4242 4242 4242 4242 and one with 4000 0000 0000 0259, which is disputed at once.
// The second, with LIVE_STRIPE_CONNECT_SESSIONS=<paid session>,<disputed session>, reads both and
// gives the money of the first back.
import { writeSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { egressFromEnv } from '@erp/egress';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';

const key = process.env.STRIPE_CONNECT_SECRET_KEY ?? '';
const accountId = process.env.LIVE_STRIPE_CONNECT_ACCOUNT ?? '';
const [paidId = '', disputedId = ''] = (process.env.LIVE_STRIPE_CONNECT_SESSIONS ?? '')
  .split(',')
  .map((id) => id.trim());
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

  it('reads the account: Stripe carries its losses, and it takes cards', async () => {
    expect(fresh().livemode).toBe(false);
    expect(await provider.readAccount(accountId)).toEqual({
      accountId,
      closed: false,
      revoked: false,
      cardPayments: true,
      stripeCarriesLosses: true,
    });
  }, 30_000);

  it.skipIf(paidId !== '')(
    'opens two pages, reads them back and prints them',
    async () => {
      for (const purpose of [
        'pay with 4242 4242 4242 4242',
        'pay with 4000 0000 0000 0259 (disputed)',
      ]) {
        fresh();
        const input = {
          paymentId: newId(),
          accountId,
          currency: 'EUR',
          lines: [{ name: 'Live check', quantity: 2, unitMinor: 750 }],
          email: 'live-check@example.com',
          automaticTax: false,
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
          amountMinor: 1_500,
          currency: 'EUR',
          intentId: null,
          refunds: [],
          disputes: [],
        });
        writeSync(1, `live payments: ${purpose}\n  session ${page.sessionId}\n  ${page.url}\n`);
      }
    },
    60_000,
  );

  it.skipIf(paidId === '')(
    'reads the paid session and gives its money back',
    async () => {
      const paid = await fresh().readPayment({ accountId, sessionId: paidId });
      expect(paid).toMatchObject({ session: 'complete', paid: true, failed: false, disputes: [] });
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
    },
    60_000,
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
