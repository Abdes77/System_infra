// Isolation entries of the jobs of tenant payments (packages/server/src/tenant-payments/jobs.ts; see
// README.md).
//
// `setup` gives B and C, and `prepare` gives A, one payment each that is `started`, has a page at
// the provider and an overdue look: whatever a run touched, it would find work there. The provider
// is a fake that calls every page paid and records what it was asked.
//
// `payments.look` takes a payment id from its event: the events name A's, B's and C's payment.
// `payments.daily` reads no payload; its events name the same ids. `produced` asserts the real
// effect, that A's payment was paid by the run, and returns the questions and A's rows. Of B and C
// nothing was asked, and the suite compares their rows.
import { newId } from '@erp/db/id';
import {
  type PaymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { asMigrator } from '../schedule/support.ts';
import type { JobCaseIds, JobEntry, JobInputs } from './types.ts';

const nothing = async () => {};
const PURPOSE = 'test.isolation';
definePaymentPurpose({ key: PURPOSE, paid: nothing, expired: nothing, refunded: nothing });

const accountOf = (tenantId: string) => `k1acct_${tenantId.replaceAll('-', '')}`;
const sessionOf = (paymentId: string) => `cs_k1_${paymentId.replaceAll('-', '')}`;

/** A payment of the tenant whose look is two hours late, on the account of the isolation world. */
async function plantPayment(tenantId: string): Promise<string> {
  const id = newId();
  await asMigrator(
    tenantId,
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
        automatic_tax, success_url, cancel_url, account_id, opens_until, expires_at, session_id,
        session_url, look_at, state)
     values ($1::uuid, $2::uuid, $3, 'order', $4::uuid, 1000, 'SEK',
             '[{"name": "Chair", "quantity": 1, "unitMinor": 1000}]', false,
             'https://shop.example.test/', 'https://shop.example.test/', $5,
             now() + interval '20 hours', now() + interval '21 hours', $6,
             'https://pages.stripe.example/', now() - interval '2 hours', 'started')`,
    [tenantId, id, PURPOSE, newId(), accountOf(tenantId), sessionOf(id)],
  );
  return id;
}

/** The entry of one of the two jobs; its fake and its payments are made anew for its case. */
function entryOf(topic: string): JobEntry {
  const asked: { op: string; accountId: string; sessionId?: string }[] = [];
  let planted = { a: '', b: '', c: '' };
  const provider = {
    livemode: false,
    readAccount: async (accountId) => {
      asked.push({ op: 'readAccount', accountId });
      return {
        accountId,
        closed: false,
        revoked: false,
        cardPayments: true,
        stripeCarriesLosses: true,
      };
    },
    readPayment: async ({ accountId, sessionId }) => {
      asked.push({ op: 'readPayment', accountId, sessionId });
      const paymentRef = Object.values(planted).find((id) => sessionOf(id) === sessionId) ?? null;
      return {
        sessionId,
        paymentRef,
        session: 'complete',
        paid: true,
        failed: false,
        amountMinor: 1000,
        currency: 'SEK',
        intentId: `pi_${sessionId}`,
        refunds: [],
        disputes: [],
      };
    },
  } satisfies Partial<PaymentProvider> as unknown as PaymentProvider;
  return {
    setup: async ({ b, c }: JobCaseIds) => {
      planted = {
        a: '',
        b: await plantPayment(b.tenantId),
        c: await plantPayment(c.tenantId),
      };
    },
    prepare: async ({ a }) => {
      planted.a = await plantPayment(a.tenantId);
      asked.length = 0;
      setPaymentProviderForTests(provider);
    },
    events: ({ b, c }) => [
      { topic, payload: { paymentId: planted.b, tenantId: b.tenantId } },
      { topic, payload: { paymentId: planted.c, tenantId: c.tenantId } },
      { topic, payload: { paymentId: planted.a } },
    ],
    produced: async ({ a }) => {
      setPaymentProviderForTests(undefined);
      const payments = await asMigrator<{ id: string; state: string }>(
        a.tenantId,
        'select id, state, session_id, alarm_code from tenant.payments where tenant_id = $1::uuid',
        [a.tenantId],
      );
      if (payments.find((p) => p.id === planted.a)?.state !== 'paid') {
        throw new Error("the run did not find that A's payment was paid");
      }
      const reads = asked.filter((q) => q.op === 'readPayment').map((q) => q.sessionId);
      if (reads.join() !== sessionOf(planted.a)) {
        throw new Error(`the provider was asked about ${reads.length} payments, not A's alone`);
      }
      if (asked.some((q) => q.accountId !== accountOf(a.tenantId))) {
        throw new Error("the provider was asked on an account that is not A's");
      }
      return { asked, payments };
    },
  };
}

export const jobs: JobInputs = {
  'payments.look': entryOf('job.payments.look'),
  'payments.daily': entryOf('job.payments.daily'),
};
