// A subscription that ended with an unpaid invoice: the clock starts on it, the workspace goes the
// whole way to the lock (notices, read-only, shut) and comes back by each of its ways out: the
// invoice is paid, a new subscription is paid, staff move the dates or give the debt up.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import { createCheckout } from '../../src/billing/index.ts';
import { emailText } from '../../src/emails/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { signInAs } from '../../src/testing.ts';
import {
  daysAgo,
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  platformSql,
  storedOf,
  sweepClock,
  usePolicy,
} from './advance-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  DOMAIN,
  ensureStandardPlan,
  startSignup,
  subscriptionsOf,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-ended-debt-'));
delete process.env.RESEND_API_KEY;

let rig: BillingRig;
let planKey: string;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  planKey = await testPlan(rig, 'ended', { unitAmount: 1000 });
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
  await rig?.close();
}, 30_000);

const clockOf = async (tenantId: string) =>
  (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;
const stateOf = async (tenantId: string) => (await platformApi().billing_state(tenantId)).state;
const held = (sub: string) => {
  const found = rig.mock.state.subscriptions.get(sub);
  if (!found) throw new Error(`the stand-in has no subscription ${sub}`);
  return found;
};
const about = (type: string, invoiceId: string) =>
  buildEvent(type, rig.mock.state.invoices.get(invoiceId));
async function done(event: { id: string }) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
}

async function paidSignup() {
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    { signupId: signup.id, seats: 2, successUrl: 'https://a.test/', cancelUrl: 'https://a.test/' },
    { stripe: rig.stripe },
  );
  const session = await rig.mock.pay(checkout.id);
  const tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  const host = `${signup.subdomain}.${DOMAIN}`;
  return { signup, tenantId, host, sub: session.subscription as string };
}

/**
 * A renewal fails and the subscription is cancelled at Stripe; the end arrives first and the
 * failure is still to come (`failed`).
 */
async function endedUnpaid() {
  const made = await paidSignup();
  const invoice = await rig.hold(() => rig.mock.renew(made.sub, 'failed'));
  await rig.mock.cancel(made.sub);
  expect(await subscriptionsOf(made.tenantId)).toMatchObject([{ status: 'canceled' }]);
  return { ...made, invoice: invoice.id as string };
}

/** The workspace's billing user, in the app the webhooks reach. */
async function payerOf(made: { signup: { email: string }; host: string }) {
  const who = await signInAs(made.signup.email, made.host);
  const client = rig.app.as(who, made.host);
  return {
    client,
    /** What a change of the workspace answers: 402 when its stage refuses it. */
    async refusal() {
      const res = await client.call('records.create', { typeId: 'none', values: {} });
      return res.status === 402 ? (res.data as { code: string }).code : null;
    },
    async comeBack(): Promise<string> {
      const res = await client.call('billing.checkout', { planKey, seats: 2 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as { url: string }).url.split('/').at(-1) as string;
    },
  };
}

/** Moves the start of the running clock `days` back, as if they had passed. */
const pass = (tenantId: string, days: number) =>
  platformSql(
    `update platform.tenant_billing set past_due_since = $2
      where tenant_id = $1::uuid and past_due_since is not null`,
    [tenantId, daysAgo(days)],
  );

/** Any harmless event, so that the app drops the state it cached. */
const wake = (sub: string) => done(buildEvent('customer.subscription.deleted', held(sub)));

describe('a subscription that ended with a debt', () => {
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdSweep();
  }, 120_000);
  afterAll(() => release?.());

  it('goes the whole way: the clock starts, the notices are mailed, read-only, shut, and the old invoice paid opens it again', async () => {
    const made = await endedUnpaid();
    const { tenantId, sub, invoice } = made;
    const payer = await payerOf(made);
    // The end starts the clock: its newest invoice is owed, whether or not the failure is told.
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    expect(await stateOf(tenantId)).toBe('past_due');

    // The failure comes late: the clock keeps its start.
    await done(about('invoice.payment_failed', invoice));
    expect(await clockOf(tenantId)).toEqual(since);
    expect(await stateOf(tenantId)).toBe('past_due');
    expect(await payer.refusal()).toBeNull();

    await usePolicy([tenantId]);
    const clock = await sweepClock();
    const notices = async () => {
      const since = Date.now();
      await runBillingAdvance(FULL_BUDGET, {
        now: () => clock.next(),
        platform: narrowedPlatform([tenantId]),
        memory: billingAdvanceMemory(),
      });
      await runJobsUntilIdle({ tenantIds: [tenantId] });
      const mails = await readFakeInboxSince(made.signup.email, since);
      return mails.map((m) => m.subject).sort();
    };
    const [tenant] = await platformSql('select name from platform.tenants where id = $1::uuid', [
      tenantId,
    ]);
    const mail = (...kinds: string[]) =>
      kinds
        .map((k) =>
          emailText(`billingMail.${k}.subject`, 'en', { workspace: String(tenant?.name) }),
        )
        .sort();
    expect(await notices()).toEqual(mail('payment_failed'));

    await pass(tenantId, 15);
    expect(await notices()).toEqual(mail('payment_failed', 'restricted'));
    expect(await storedOf(tenantId)).toEqual({ state: 'restricted', status: 'active' });
    await wake(sub);
    expect(await payer.refusal()).toBe('TENANT_READ_ONLY');

    await pass(tenantId, 31);
    expect(await notices()).toEqual(mail('payment_failed', 'shut'));
    // Shut, never closed: nothing is lost, and the billing pages still answer.
    expect(await storedOf(tenantId)).toEqual({ state: 'shut', status: 'active' });
    await wake(sub);
    expect(await payer.refusal()).toBe('TENANT_LOCKED');
    expect((await payer.client.call('billing.status')).data).toMatchObject({
      locked: true,
      billingUser: true,
    });
    expect((await payer.client.call('billing.portal')).status).toBe(200);

    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
    expect(await payer.refusal()).toBeNull();
    expect(await stateOf(tenantId)).toBe('active');
    // Its subscription is over all the same: it is told until when it is open (SPEC D10).
    expect(await notices()).toEqual(mail('ending_open'));
    expect(await notices()).toEqual([]);
    // The failure delivered once more starts nothing: the invoice is paid.
    await done(about('invoice.payment_failed', invoice));
    expect(await clockOf(tenantId)).toBeNull();
  }, 60_000);

  it('shut, then a new subscription is paid from the billing page: open at once, and it runs on the new one', async () => {
    const made = await endedUnpaid();
    const { tenantId, sub, invoice } = made;
    const payer = await payerOf(made);
    await done(about('invoice.payment_failed', invoice));
    await pass(tenantId, 31);
    await wake(sub);
    expect(await payer.refusal()).toBe('TENANT_LOCKED');
    // A Checkout that is declined opens nothing.
    await rig.mock.decline(await payer.comeBack());
    expect(await payer.refusal()).toBe('TENANT_LOCKED');
    const session = await rig.mock.pay(await payer.comeBack());
    expect(await clockOf(tenantId)).toBeNull();
    expect(await payer.refusal()).toBeNull();

    // An old event of the ended subscription, its debt still open at Stripe, comes after that.
    await done(about('invoice.payment_failed', invoice));
    expect(await clockOf(tenantId), 'the workspace runs on a paid one').toBeNull();
    // The new one fails: its own clock.
    await rig.mock.renew(session.subscription as string, 'failed');
    expect(await clockOf(tenantId)).not.toBeNull();
  });

  it('staff open it: a later date for now, then the debt given up', async () => {
    const made = await endedUnpaid();
    const { tenantId, sub, invoice } = made;
    const payer = await payerOf(made);
    await done(about('invoice.payment_failed', invoice));
    await pass(tenantId, 31);
    await wake(sub);
    expect(await payer.refusal()).toBe('TENANT_LOCKED');
    // What `overrides.setStage` stores.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, grace_until, shut_until)
         values ($1::uuid, now() + interval '3 days', now() + interval '9 days')
         on conflict (tenant_id) do update
           set grace_until = excluded.grace_until, shut_until = excluded.shut_until`,
        [tenantId],
      ),
    );
    await wake(sub);
    expect(await payer.refusal()).toBeNull();
    expect(await stateOf(tenantId)).toBe('past_due');
    await rig.mock.voidInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
    expect(await stateOf(tenantId)).toBe('active');
  });
});

describe('when a failure of an ended subscription starts the clock', () => {
  it('a debt Stripe wrote off starts it, one that is paid, void, forgiven or never tried does not', async () => {
    for (const [settle, stays] of [
      [(id: string) => rig.mock.writeOff(id, 'max_payment_attempts'), true],
      [(id: string) => rig.mock.writeOff(id, 'subscription_canceled'), true],
      [(id: string) => rig.mock.writeOff(id, 'user_forgiven'), false],
      [rig.mock.voidInvoice, false],
      [rig.mock.payInvoice, false],
      [
        async (id: string) =>
          Object.assign(rig.mock.state.invoices.get(id) ?? {}, { attempted: false }),
        false,
      ],
    ] as const) {
      const { tenantId, invoice } = await endedUnpaid();
      // The end started it, for the invoice was owed then.
      const since = await clockOf(tenantId);
      expect(since).not.toBeNull();
      const failed = about('invoice.payment_failed', invoice);
      await rig.hold(async () => {
        await settle(invoice);
      });
      await done(failed);
      const now = rig.mock.state.invoices.get(invoice);
      const label = `${now?.status} ${JSON.stringify(now?.status_details ?? null)}`;
      expect(await clockOf(tenantId), label).toEqual(stays ? since : null);
    }
  });

  it('a Checkout that was never paid starts none when it is cancelled, and holds none for a paid debt', async () => {
    const made = await endedUnpaid();
    const { tenantId, invoice } = made;
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    const declined = await rig.mock.decline(await (await payerOf(made)).comeBack());
    // The workspace never ran on it: it gets no row, by its end neither.
    await rig.mock.cancel(declined.subscription.id);
    expect(await subscriptionsOf(tenantId)).toHaveLength(1);
    await done(about('invoice.payment_failed', declined.invoice.id));
    await done(about('invoice.payment_failed', invoice));
    // The clock is that of the old debt alone.
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
    await done(about('invoice.payment_failed', declined.invoice.id));
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the attach of a paid new subscription clears the clock by itself, when its payment event was lost', async () => {
    const made = await endedUnpaid();
    const { tenantId, invoice } = made;
    await done(about('invoice.payment_failed', invoice));
    expect(await clockOf(tenantId)).not.toBeNull();
    const id = await (await payerOf(made)).comeBack();
    const from = rig.held.length;
    await rig.hold(() => rig.mock.pay(id));
    const events = rig.held.slice(from).map((p) => JSON.parse(p) as { id: string; type: string });
    await done(events.find((e) => e.type === 'checkout.session.completed') as { id: string });
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a late failure between the payment of a new subscription and its attach leaves no clock', async () => {
    const made = await endedUnpaid();
    const { tenantId, invoice } = made;
    const id = await (await payerOf(made)).comeBack();
    const from = rig.held.length;
    await rig.hold(() => rig.mock.pay(id));
    const events = rig.held.slice(from).map((p) => JSON.parse(p) as { id: string; type: string });
    const of = (type: string) => events.find((e) => e.type === type) as { id: string };
    await done(of('invoice.paid'));
    await done(about('invoice.payment_failed', invoice));
    await done(of('checkout.session.completed'));
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
    expect(await clockOf(tenantId)).toBeNull();
  });
});
