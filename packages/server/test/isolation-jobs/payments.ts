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
//
// `payments.refund.send` takes a refund id from its event: each tenant has a paid payment with a
// refund that waits, and `produced` asserts that A's was sent, and nobody else's.
//
// `payments.tell` takes a payment id, a code and a day from its event. The tenants of the world have
// the notification centre: `produced` asserts that each of A's admins has one notice, about A's
// payment, and returns them. The mail of a tenant without it: ../tenant-payments/notices.test.ts.
import { newId } from '@erp/db/id';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import {
  type PaymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import type { ProviderRefund } from '../../src/tenant-payments/types.ts';
import { asMigrator } from '../schedule/support.ts';
import type { JobCaseIds, JobEntry, JobInputs } from './types.ts';

const nothing = async () => {};
const PURPOSE = 'test.isolation';
definePaymentPurpose({
  key: PURPOSE,
  ...{ paid: nothing, waiting: nothing, expired: nothing },
  ...{ refunded: nothing, disputed: nothing, differs: nothing },
});

const accountOf = (tenantId: string) => `k1acct_${tenantId.replaceAll('-', '')}`;
const sessionOf = (paymentId: string) => `cs_k1_${paymentId.replaceAll('-', '')}`;

/** A payment of the tenant whose look is two hours late, on the account of the isolation world. */
async function plantPayment(tenantId: string): Promise<string> {
  const id = newId();
  await asMigrator(
    tenantId,
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
        automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, session_id,
        session_url, look_at, state)
     values ($1::uuid, $2::uuid, $3, 'order', $4::uuid, 1000, 'SEK',
             '[{"name": "Chair", "quantity": 1, "unitMinor": 1000}]', false,
             'https://shop.example.test/', 'https://shop.example.test/', $5,
             encode(sha256($2::text::bytea), 'hex'), now() + interval '1 hour', $6,
             'https://pages.stripe.example/', now() - interval '2 hours', 'started')`,
    [tenantId, id, PURPOSE, newId(), accountOf(tenantId), sessionOf(id)],
  );
  return id;
}

/** A paid payment of the tenant with a refund that was reserved and never sent. */
async function plantRefund(tenantId: string): Promise<{ paymentId: string; refundId: string }> {
  const paymentId = await plantPayment(tenantId);
  const refundId = newId();
  await asMigrator(
    tenantId,
    `update tenant.payments
        set state = 'paid', paid_at = now(), received_minor = amount_minor,
            received_currency = currency, intent_id = $3, look_at = null, looked_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tenantId, paymentId, `pi_${sessionOf(paymentId)}`],
  );
  await asMigrator(
    tenantId,
    `insert into tenant.payment_refunds
       (tenant_id, id, payment_id, command_id, amount_minor, state, created_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 400, 'asked', $4::uuid)`,
    [tenantId, refundId, paymentId, newId()],
  );
  return { paymentId, refundId };
}

/** The entry of the job that sends a refund; its fake holds what it was asked to give back. */
function refundEntry(): JobEntry {
  const topic = 'job.payments.refund.send';
  const none = { paymentId: '', refundId: '' };
  const asked: { op: string; accountId: string; paymentId?: string; refundId?: string }[] = [];
  const made = new Map<string, ProviderRefund>();
  let planted = { a: none, b: none, c: none };
  const provider = {
    livemode: false,
    readPayment: async ({ accountId, sessionId }) => {
      const paymentRef =
        Object.values(planted).find((p) => sessionOf(p.paymentId) === sessionId)?.paymentId ?? null;
      asked.push({ op: 'readPayment', accountId, paymentId: paymentRef ?? '' });
      return {
        sessionId,
        paymentRef,
        session: 'complete',
        paid: true,
        failed: false,
        amountMinor: 1000,
        currency: 'SEK',
        intentId: `pi_${sessionId}`,
        refunds: [...made].flatMap(([of, refund]) => (of === paymentRef ? [refund] : [])),
        disputes: [],
      };
    },
    createRefund: async ({ accountId, paymentId, refundId, amountMinor }) => {
      asked.push({ op: 'createRefund', accountId, paymentId, refundId });
      const id = `re_k1_${refundId.replaceAll('-', '')}`;
      const refund: ProviderRefund = { id, refundRef: refundId, amountMinor, state: 'succeeded' };
      made.set(paymentId, refund);
      return refund;
    },
  } satisfies Partial<PaymentProvider> as unknown as PaymentProvider;
  return {
    setup: async ({ b, c }: JobCaseIds) => {
      planted = {
        a: none,
        b: await plantRefund(b.tenantId),
        c: await plantRefund(c.tenantId),
      };
    },
    prepare: async ({ a }) => {
      planted.a = await plantRefund(a.tenantId);
      asked.length = 0;
      setPaymentProviderForTests(provider);
    },
    events: ({ b, c }) => [
      { topic, payload: { ...planted.b, tenantId: b.tenantId } },
      { topic, payload: { ...planted.c, tenantId: c.tenantId } },
      { topic, payload: { refundId: planted.a.refundId } },
    ],
    produced: async ({ a }) => {
      setPaymentProviderForTests(undefined);
      const refunds = await asMigrator<{ id: string; state: string }>(
        a.tenantId,
        'select id, state, payment_id from tenant.payment_refunds where tenant_id = $1::uuid',
        [a.tenantId],
      );
      if (refunds.find((r) => r.id === planted.a.refundId)?.state !== 'done') {
        throw new Error("the run did not settle A's refund");
      }
      const { paymentId, refundId } = planted.a;
      const accountId = accountOf(a.tenantId);
      const expected = [
        { op: 'readPayment', accountId, paymentId },
        { op: 'createRefund', accountId, paymentId, refundId },
        // What is stored is what a new look shows.
        { op: 'readPayment', accountId, paymentId },
      ];
      if (JSON.stringify(asked) !== JSON.stringify(expected)) {
        throw new Error(`the provider was asked ${asked.length} times, not about A's refund alone`);
      }
      return { asked, refunds };
    },
  };
}

/** The entry of one of the two jobs that look; its fake and its payments are made anew for its case. */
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
        payouts: true,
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

/** The entry of the job that tells the admins. */
function tellEntry(): JobEntry {
  const topic = 'job.payments.tell';
  const about = { code: 'dispute_open', day: '2027-01-08' };
  let planted = { a: '', b: '', c: '' };
  return {
    setup: async ({ b, c }: JobCaseIds) => {
      planted = { a: '', b: await plantPayment(b.tenantId), c: await plantPayment(c.tenantId) };
    },
    prepare: async ({ a }) => {
      planted.a = await plantPayment(a.tenantId);
    },
    events: ({ b, c }) => [
      { topic, payload: { paymentId: planted.b, tenantId: b.tenantId, ...about } },
      { topic, payload: { paymentId: planted.c, tenantId: c.tenantId, ...about } },
      { topic, payload: { paymentId: planted.a, ...about } },
    ],
    produced: async ({ a }) => {
      const notices = await asMigrator<{ user_id: string; subject: Record<string, string> }>(
        a.tenantId,
        `select user_id, subject, kind from tenant.notifications
          where tenant_id = $1::uuid and kind = 'payments.dispute' order by user_id`,
        [a.tenantId],
      );
      const admins = (await tenantAdmins(a.tenantId)).map((admin) => admin.userId).sort();
      if (admins.length === 0) throw new Error('A has no admin to tell');
      if (notices.map((n) => n.user_id).join() !== admins.join()) {
        throw new Error(`${notices.length} notices for the ${admins.length} admins of A`);
      }
      if (notices.some((n) => n.subject.paymentId !== planted.a || n.subject.day !== about.day)) {
        throw new Error("a notice is not about A's payment");
      }
      return notices;
    },
  };
}

export const jobs: JobInputs = {
  'payments.look': entryOf('job.payments.look'),
  'payments.daily': entryOf('job.payments.daily'),
  'payments.refund.send': refundEntry(),
  'payments.tell': tellEntry(),
};
