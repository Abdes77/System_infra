// Runs the money of advertising once in Stripe's test mode (track TADY, TADYS12): a charge with a
// test card, its refund by a credit note, an invoice too small to charge, and a refund that fails.
// Run by a person with `STRIPE_SECRET_KEY=sk_test_… pnpm test:live ads-funds`, before the feature key
// `advertising.funds` is switched on. Skipped otherwise, and refused with any other key before the
// first call (`ads-funds.guard.ts`). It needs the local test database, and in the test account Stripe
// Tax with a registration for Sweden (Dashboard, Tax). The product's own code makes every step.
//
// It compares what contract section 15 of the track calls "Not settled", since no page of Stripe says
// it, and prints what it saw: whether an invoice item's metadata stands on the invoice's line; how the
// customer's balance moves with an invoice under the minimum, and back with a credit note over all of
// it; in which order the events around a failed refund come.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attemptCharge } from '../../src/advertising/funds/attempt.ts';
import { ledgerOf } from '../../src/advertising/funds/book.ts';
import { chargeOf } from '../../src/advertising/funds/charges.ts';
import { FUNDS_FEATURE, type FundsDeps, fundsActor } from '../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../src/advertising/funds/fee.ts';
import { ensureInvoice } from '../../src/advertising/funds/invoice.ts';
import { beginRefunds } from '../../src/advertising/funds/refund.ts';
import type { RefundRow } from '../../src/advertising/funds/refund-rows.ts';
import { syncInvoice } from '../../src/advertising/funds/sync.ts';
import { findOrCreateUser, provisionOrganization } from '../../src/auth/index.ts';
import { createStripeClient } from '../../src/billing/index.ts';
import {
  claimedCharge,
  dueCharge,
  fund,
  refundRows,
  SWEDEN,
  setCustomer,
} from '../advertising/funds/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { testModeKey } from './ads-funds.guard.ts';

/** Throws here, before anything else runs, when the key is not one of Stripe's test mode. */
const key = testModeKey(process.env);

const MEDIA = 10_000;
/** Stripe answers in seconds; a refund that fails does so "after a few minutes". */
const WAIT_MS = 120_000;
const FAILS_MS = 900_000;
const CASE_MS = 300_000;

describe.skipIf(key === null)('live advertising money (Stripe test mode)', () => {
  let stripe: Stripe;
  let deps: FundsDeps;
  let planKey: string;
  const customers: string[] = [];
  const began = Math.floor(Date.now() / 1_000);

  beforeAll(async () => {
    stripe = createStripeClient({ key: String(key) });
    deps = { stripe };
    planKey = await seedPlan(['core']);
  });
  afterAll(async () => {
    for (const customer of customers) await stripe.customers.del(customer);
  });

  /** Not by `console`: vitest keeps the output of a case that passes to itself. */
  const say = (what: string, seen: unknown) =>
    process.stdout.write(`ads-funds.live: ${what}: ${JSON.stringify(seen, null, 2)}\n`);

  /** A tenant of the local database whose customer at Stripe has an address and this test card. */
  async function tenantWith(card: string) {
    const { tenantId, host } = await createTestTenant({ planKey });
    const db = getTenantDb(tenantId);
    const userId = await findOrCreateUser(`${unique('live')}@example.test`);
    await provisionOrganization(tenantId, 'Live check', userId, undefined, host);
    const { id: customer, livemode } = await stripe.customers.create({
      address: SWEDEN,
      metadata: { erpLiveCheck: tenantId },
    });
    customers.push(customer);
    expect(livemode).toBe(false);
    const { id: method } = await stripe.paymentMethods.attach(card, { customer });
    await stripe.customers.update(customer, {
      invoice_settings: { default_payment_method: method },
    });
    await setCustomer(tenantId, customer);
    await grantTenantFeature(tenantId, FUNDS_FEATURE);
    await setFeeOverride(db, { userId: null, staffId: newId(), requestId: newId() }, 1_500);
    await fund(db, {
      currency: 'EUR',
      renew: true,
      wantedMinor: MEDIA,
      agreedAt: new Date(),
      agreedBy: userId,
      agreedFeeBp: 1_500,
      agreedBudgetMinor: MEDIA,
    });
    return { tenantId, db, customer, currency: 'EUR' };
  }
  type Tenant = Awaited<ReturnType<typeof tenantWith>>;

  /** Asks again every two seconds until there is an answer. */
  async function until<T>(
    what: string,
    ask: () => Promise<T | null>,
    waitMs = WAIT_MS,
  ): Promise<T> {
    const end = Date.now() + waitMs;
    for (;;) {
      const answer = await ask();
      if (answer !== null) return answer;
      if (Date.now() > end) throw new Error(`ads-funds.live: waited too long for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }

  /** One charge of 100.00 and the fee, tried as the product tries it, until it is paid. */
  async function paidCharge(tenant: Tenant) {
    const { db } = tenant;
    const { id } = await dueCharge(tenant, new Date(), { mediaMinor: MEDIA, budgetMinor: MEDIA });
    const attempt = await attemptCharge(db, id, deps);
    say('the attempt', { state: attempt.state, code: attempt.code });
    expect(attempt.code).toBeNull();
    const charge = await until('the payment', async () => {
      const row = await db.read((tx) => chargeOf(tx, id));
      if (row.state === 'paid') return row;
      if (row.stripeInvoiceId) await syncInvoice(row.stripeInvoiceId, deps);
      return null;
    });
    return { charge, invoiceId: String(charge.stripeInvoiceId) };
  }

  /** Our refund of all that is left, once Stripe has said what became of it. */
  async function refunded(db: TenantDb, invoiceId: string): Promise<RefundRow> {
    await fund(db, { renew: false, stoppedAt: new Date(), refundAfter: new Date() });
    await beginRefunds(db, fundsActor(), 'stopped', deps);
    return until('the refund', async () => {
      const [row] = await refundRows(db);
      if (row && row.state !== 'sending') return row;
      await syncInvoice(invoiceId, deps);
      return null;
    });
  }

  /** The events this track listens to about a customer, oldest first. */
  async function eventsOf(customer: string, invoiceId: string) {
    const { data: payments } = await stripe.invoicePayments.list({ invoice: invoiceId });
    const intents = payments.map(({ payment }) => payment.payment_intent);
    const seen: { type: string; created: number; status: unknown }[] = [];
    for await (const event of stripe.events.list({
      types: [
        'invoice.paid',
        'invoice.payment_failed',
        'credit_note.created',
        'refund.created',
        'refund.updated',
        'refund.failed',
      ],
      created: { gte: began },
      limit: 100,
    })) {
      const object = event.data.object as {
        customer?: unknown;
        payment_intent?: unknown;
        status?: unknown;
      };
      const isMine =
        object.customer === customer || intents.includes(object.payment_intent as string);
      if (isMine) seen.push({ type: event.type, created: event.created, status: object.status });
    }
    return seen.reverse();
  }

  it(
    'a charge is paid with the saved card, booked, and goes back by a credit note',
    async () => {
      const tenant = await tenantWith('pm_card_visa');
      const { db, tenantId, customer } = tenant;
      const { charge, invoiceId } = await paidCharge(tenant);
      const invoice = await stripe.invoices.retrieve(invoiceId);
      say('the paid invoice', {
        status: invoice.status,
        total: invoice.total,
        total_excluding_tax: invoice.total_excluding_tax,
        starting_balance: invoice.starting_balance,
        ending_balance: invoice.ending_balance,
        metadata: invoice.metadata,
        lines: invoice.lines.data.map(({ amount, metadata }) => ({ amount, metadata })),
      });
      expect(invoice).toMatchObject({
        livemode: false,
        status: 'paid',
        total_excluding_tax: MEDIA + charge.feeMinor,
        starting_balance: 0,
        ending_balance: 0,
        metadata: { kind: 'advertising_funds', tenantId, chargeId: charge.id },
      });
      // Not settled by a page: the metadata of an invoice item stands on the invoice's line.
      expect(invoice.lines.data.map(({ metadata }) => metadata.part).sort()).toEqual([
        'advertising',
        'fee',
      ]);
      const view = await db.read(ledgerOf);
      expect(view.leftMinor + view.feeMinor + view.taxMinor).toBe(invoice.total);

      const row = await refunded(db, invoiceId);
      const notes = (await stripe.creditNotes.list({ invoice: invoiceId })).data;
      const refund = await stripe.refunds.retrieve(String(row.stripeRefundId));
      say('the refund', {
        state: row.state,
        notes: notes.map(({ total, metadata, refunds }) => ({ total, metadata, refunds })),
        refund: {
          status: refund.status,
          amount: refund.amount,
          metadata: refund.metadata,
          balance_transaction: refund.balance_transaction,
        },
      });
      // Refunds of a test account whose balance is too low wait: that is right too.
      expect(['done', 'waiting']).toContain(row.state);
      expect(notes).toMatchObject([{ total: invoice.total, metadata: { refundId: row.id } }]);
      expect(refund.amount).toBe(invoice.total);
      expect(await db.read(ledgerOf)).toMatchObject({ leftMinor: 0, feeMinor: 0, taxMinor: 0 });
      say('the events, oldest first', await eventsOf(customer, invoiceId));
    },
    CASE_MS,
  );

  it(
    'an invoice under the minimum is marked paid and becomes a debt; our credit note takes it back',
    async () => {
      const tenant = await tenantWith('pm_card_visa');
      const { db, customer } = tenant;
      const small = { mediaMinor: 700, feeBp: 1_429, budgetMinor: 700 };
      const charge = await claimedCharge(tenant, new Date(), small);
      let credit = 0;
      // The tax is known once both lines stand on the draft: credit for all but 0.30.
      const invoice = (await ensureInvoice(db, charge, {
        ...deps,
        at: async (point) => {
          if (point !== 'line_fee') return;
          const { stripeInvoiceId } = await db.read((tx) => chargeOf(tx, charge.id));
          const { total } = await stripe.invoices.retrieve(String(stripeInvoiceId));
          credit = total - 30;
          await stripe.customers.createBalanceTransaction(customer, {
            amount: -credit,
            currency: 'eur',
          });
        },
      })) as Stripe.Invoice;
      const balance = async () =>
        ((await stripe.customers.retrieve(customer)) as Stripe.Customer).balance;
      const { status, total, amount_paid, starting_balance, ending_balance } = invoice;
      const before = await balance();
      say('the small invoice', {
        ...{ status, total, amount_paid, starting_balance, ending_balance },
        balance: before,
      });
      expect(invoice).toMatchObject({
        status: 'paid',
        amount_paid: 0,
        starting_balance: -credit,
        ending_balance: 30,
      });
      expect(before).toBe(30);

      await syncInvoice(invoice.id, deps);
      const after = await balance();
      say('the balance after our credit note', after);
      expect(after).toBe(-credit);
      expect(await db.read(ledgerOf)).toMatchObject({ receivedMinor: 0 });
    },
    CASE_MS,
  );

  it(
    'a refund that fails comes back; the order of its events is printed',
    async () => {
      // https://docs.stripe.com/testing, "Simulate an asynchronous refund": it looks succeeded at first and fails later.
      const tenant = await tenantWith('pm_card_refundFail');
      const { db, customer } = tenant;
      const { invoiceId } = await paidCharge(tenant);
      const first = await refunded(db, invoiceId);
      say('the refund at first', { state: first.state, errorCode: first.errorCode });
      const row = await until(
        'the failure of the refund',
        async () => {
          await syncInvoice(invoiceId, deps);
          const [now] = await refundRows(db);
          return now?.state === 'failed' ? now : null;
        },
        FAILS_MS,
      );
      say('the refund at last', { state: row.state, errorCode: row.errorCode });
      expect(await db.read(ledgerOf)).toMatchObject({ leftMinor: MEDIA });
      say('the events, oldest first', await eventsOf(customer, invoiceId));
    },
    FAILS_MS + CASE_MS,
  );
});
