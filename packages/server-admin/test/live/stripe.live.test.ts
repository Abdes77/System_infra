// The Stripe calls of the service credits (T11CS03) in Stripe's test mode. Run with
// `pnpm test:live stripe`; skipped without STRIPE_SECRET_KEY, and refused with a key that is not
// a test-mode key (`sk_test_`). It creates a customer, sends one keyed credit twice (Stripe keeps
// one), reads the customer's balance, and deletes the customer.
import { newId } from '@erp/db/id';
import { createStripeClient, type StripeClient } from '@erp/server';
import { serviceCreditText } from '@erp/server/emails';
import { beforeAll, describe, expect, it } from 'vitest';
import { creditKey } from '../../src/credits/apply.ts';

const key = process.env.STRIPE_SECRET_KEY ?? '';

describe.skipIf(!key)('live Stripe: service credits (test mode)', () => {
  let stripe: StripeClient;
  beforeAll(() => {
    if (!key.startsWith('sk_test_')) {
      throw new Error('stripe.live: refusing to run with a key that is not a test key (sk_test_)');
    }
    stripe = createStripeClient({ key });
  });

  it('applies a keyed balance transaction once, however often it is sent', async () => {
    const run = newId();
    const tenantId = newId();
    const month = '2017-01';
    const customer = await stripe.customers.create({
      email: 'live-check@example.com',
      metadata: { erpLiveCheck: run },
    });
    try {
      const send = () =>
        stripe.customers.createBalanceTransaction(
          customer.id,
          {
            amount: -250,
            currency: 'eur',
            description: serviceCreditText(month),
            metadata: { tenant_id: tenantId, month },
          },
          { idempotencyKey: creditKey(tenantId, month) },
        );
      const first = await send();
      const second = await send();
      expect(second.id).toBe(first.id);
      const list = await stripe.customers.listBalanceTransactions(customer.id, { limit: 10 });
      expect(list.data).toHaveLength(1);
      expect(list.data[0]).toMatchObject({
        amount: -250,
        currency: 'eur',
        metadata: { tenant_id: tenantId, month },
      });
      const after = await stripe.customers.retrieve(customer.id);
      expect('balance' in after ? after.balance : null).toBe(-250);
    } finally {
      const deleted = await stripe.customers.del(customer.id);
      expect(deleted.deleted).toBe(true);
    }
  });
});
