// `billing.checkout` and the attach of its paid session (T06BS08b; docs/design/part-06.md 2.15
// and 4.3): a workspace without a current subscription (a card-less trial, ended or running) pays
// through Stripe Checkout from inside the workspace, and the completed session attaches the
// subscription to that tenant: no signup is marked, nothing is provisioned, the state becomes
// `active` and stays so when the subscription later ends. Only the billing user, signed in by
// themselves; a tenant with a subscription is refused; a forged or unpaid session attaches
// nothing to anyone.
import { createHash, randomBytes } from 'node:crypto';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addOrganizationMember,
  createSupportSession,
  findOrCreateUser,
} from '../../src/auth/index.ts';
import { checkoutParams, priceOf } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  planKeyOf,
  subscriptionsOf,
  type TrialTenant,
  testPlan,
  trialTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let offerId = '';
const plans = { paid: '', ranged: '', hidden: '' };
/** The ended trial that pays first; later the tenant with a subscription. */
let ended: TrialTenant;
let endedSession = { cookie: '' };
let endedSubscription = '';

const client = (session: { cookie: string } | null, host: string) => testApp().as(session, host);
const codeOf = (data: unknown): string | undefined =>
  data && typeof data === 'object' ? (data as { code?: string }).code : undefined;
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The id of the stand-in's Checkout session behind a `billing.checkout` URL. */
const sessionIdOf = (url: string): string => url.slice(url.lastIndexOf('/') + 1);

/** "Pay" on the stand-in's Checkout page: customer, subscription, paid invoice and webhooks. */
async function pay(url: string): Promise<string> {
  const id = sessionIdOf(url);
  const res = await fetch(`${rig.mock.url}/checkout/${id}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  expect(res.status).toBe(303);
  const subscription = rig.mock.state.sessions.get(id)?.subscription as string | undefined;
  if (!subscription) throw new Error('pay: the stand-in made no subscription');
  return subscription;
}

const stateOf = async (tenantId: string) => (await platformApi().billing_state(tenantId)).state;

const tenantRow = async (tenantId: string) =>
  (
    await platformSql(
      `select t.status, t.plan_key, b.trial_ends_at, b.trial_offer_id::text as offer
         from platform.tenants t join platform.tenant_billing b on b.tenant_id = t.id
        where t.id = $1::uuid`,
      [tenantId],
    )
  )[0];

/** Signups and tenants that a payment could have made for this workspace's owner and name. */
async function madeFor(t: TrialTenant): Promise<{ signups: number; tenants: number }> {
  const [signups] = await platformSql(
    `select count(*)::int as n from platform.signups where user_id = $1::uuid`,
    [t.ownerId],
  );
  const [tenants] = await platformSql(
    `select count(*)::int as n from platform.tenants where name = $1`,
    [t.companyName],
  );
  return { signups: signups?.n as number, tenants: tenants?.n as number };
}

/** A support hand-off of a staff member for `userId`, redeemed just now (as F-05's test makes it). */
async function supportCookie(userId: string, tenantId: string): Promise<{ cookie: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await platformSql(
    `insert into platform.handoffs
       (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
     values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid, now() + interval '1 minute', now())`,
    [handoff.id, hash, userId, tenantId, handoff.staffId],
  );
  const support = await createSupportSession(userId, tenantId, handoff.id, handoff.staffId);
  return { cookie: support.setCookie.split(';')[0] as string };
}

/** A signed event of `type` whose object is `session` (the stand-in has no fixture for every type). */
function sessionEvent(type: string, session: Stripe.Checkout.Session) {
  return { ...buildEvent('checkout.session.completed', session), type };
}

beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by the procedures) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plans.paid = await testPlan(rig, 'ctpaid', { unitAmount: 2000 });
  plans.ranged = await testPlan(rig, 'ctrange', { unitAmount: 1000, seatMin: 3, seatMax: 4 });
  plans.hidden = await testPlan(rig, 'cthidden', { unitAmount: 1000, public: false });
  offerId = await cardlessOffer();
  // Ended five days ago: within the policy's 30 read-only days, so `restricted`.
  ended = await trialTenant(rig, offerId, -5);
  endedSession = await signInAs(ended.ownerEmail, ended.host);
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('a card-less trial pays from inside the workspace', () => {
  it('restricted trial → billing.checkout → Pay → webhook → active, without a new tenant or signup', async () => {
    const app = client(endedSession, ended.host);
    expect(await stateOf(ended.tenantId)).toBe('restricted');
    // No payment customer yet: there is no payment page to offer.
    expect((await app.call('billing.status')).data).toMatchObject({
      state: 'restricted',
      portal: false,
      subscribed: false,
    });
    const before = await madeFor(ended);
    expect(before).toEqual({ signups: 1, tenants: 1 });

    const res = await app.call('billing.checkout', { planKey: plans.paid, seats: 1 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { url } = res.data as { url: string };
    expect(url.startsWith(`${rig.mock.publicUrl}/checkout/`)).toBe(true);
    // The session names the tenant (never a signup), has no trial, and goes back to the workspace.
    const session = await rig.stripe.checkout.sessions.retrieve(sessionIdOf(url));
    expect(session.metadata).toEqual({
      tenantId: ended.tenantId,
      planKey: plans.paid,
      priceId: await priceOf(rig.stripe, plans.paid),
    });
    expect(session.client_reference_id).toBeNull();
    expect(session.customer).toBeNull();
    expect(session.customer_email).toBe(ended.ownerEmail);
    expect(session.success_url).toBe(`https://${ended.host}/billing?checkout=done`);
    expect(session.cancel_url).toBe(`https://${ended.host}/billing`);
    const stored = rig.mock.state.sessions.get(session.id) as {
      _subscription_metadata: unknown;
      _trial_days?: number;
    };
    expect(stored._subscription_metadata).toEqual({ tenantId: ended.tenantId });
    expect(stored._trial_days).toBeUndefined();

    endedSubscription = await pay(url);
    const rows = await subscriptionsOf(ended.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      stripe_subscription_id: endedSubscription,
      status: 'active',
      seats: 1,
    });
    expect(await planKeyOf(ended.tenantId)).toBe(plans.paid);
    expect(await stateOf(ended.tenantId)).toBe('active');
    expect((await app.call('billing.status')).data).toMatchObject({
      state: 'active',
      stage: 'ok',
      plan: { key: plans.paid },
      seats: { limit: 1 },
      trialEndsAt: null,
      portal: true,
    });
    // Nothing was marked paid or provisioned: the same tenant, the same one signup.
    expect(rig.paid).toEqual([]);
    expect(await madeFor(ended)).toEqual(before);
    // The trial stays as history.
    const row = await tenantRow(ended.tenantId);
    expect(row?.trial_ends_at).not.toBeNull();
    expect(row?.offer).toBe(offerId);
    expect(row?.status).toBe('active');
  });

  it('a running trial pays the same way, after the guard and the checks refused the others', async () => {
    const running = await trialTenant(rig, offerId, 10);
    const memberEmail = `${unique('member')}@example.test`;
    const memberId = await findOrCreateUser(memberEmail);
    await addOrganizationMember(running.tenantId, memberId);
    const owner = await signInAs(running.ownerEmail, running.host);
    const member = await signInAs(memberEmail, running.host);
    expect(await stateOf(running.tenantId)).toBe('trialing');
    const sessions = rig.mock.state.sessions.size;
    const input = { planKey: plans.paid, seats: 2 };

    // A member, the billing user's support session, and an admin who is not the billing user.
    const forbidden = async (session: { cookie: string }, who: string) => {
      const res = await client(session, running.host).call('billing.checkout', input);
      expect(res.status, who).toBe(403);
      expect(codeOf(res.data), who).toBe('FORBIDDEN');
    };
    await forbidden(member, 'member');
    await forbidden(await supportCookie(running.ownerId, running.tenantId), 'support session');
    await platformSql(
      'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
      [running.tenantId, memberId],
    );
    try {
      await forbidden(owner, 'admin who is not the billing user');
    } finally {
      await platformSql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [running.tenantId, running.ownerId],
      );
    }
    expect(rig.mock.state.sessions.size).toBe(sessions);

    // The checks of `billing.change`, in its order; a body naming a tenant is refused by the schema.
    const app = client(owner, running.host);
    const refused = async (body: unknown) => app.call('billing.checkout', body);
    for (const planKey of [plans.hidden, 'no-such-plan']) {
      const res = await refused({ planKey, seats: 1 });
      expect(res.status, planKey).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'planKey', code: 'plan_not_available' }]);
    }
    const range = await refused({ planKey: plans.ranged, seats: 5 });
    expect(issuesOf(range.data)).toEqual([{ path: 'seats', code: 'seats_out_of_range' }]);
    const below = await refused({ planKey: plans.paid, seats: 1 });
    expect(below.status).toBe(402);
    expect(below.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: 2, limit: 1 } });
    expect((await refused({ ...input, tenantId: ended.tenantId })).status).toBe(400);
    expect(rig.mock.state.sessions.size).toBe(sessions);

    const res = await app.call('billing.checkout', input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const subscription = await pay((res.data as { url: string }).url);
    expect(await subscriptionsOf(running.tenantId)).toEqual([
      expect.objectContaining({ stripe_subscription_id: subscription, status: 'active', seats: 2 }),
    ]);
    expect(await stateOf(running.tenantId)).toBe('active');
    expect(await planKeyOf(running.tenantId)).toBe(plans.paid);
    expect(rig.paid).toEqual([]);
    expect(await madeFor(running)).toEqual({ signups: 1, tenants: 1 });
  });

  it('refuses a tenant that has a current subscription: VALIDATION has_subscription', async () => {
    const sessions = rig.mock.state.sessions.size;
    // Even with a plan that is not available: the subscription answers first.
    for (const planKey of [plans.paid, plans.hidden]) {
      const res = await client(endedSession, ended.host).call('billing.checkout', {
        planKey,
        seats: 1,
      });
      expect(res.status, planKey).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'subscription', code: 'has_subscription' }]);
    }
    expect(rig.mock.state.sessions.size).toBe(sessions);
  });
});

describe('what a paid session attaches', () => {
  let third: TrialTenant;
  let session: Stripe.Checkout.Session;
  let subscription = '';

  beforeAll(async () => {
    third = await trialTenant(rig, offerId, -2);
    const owner = await signInAs(third.ownerEmail, third.host);
    const res = await client(owner, third.host).call('billing.checkout', {
      planKey: plans.paid,
      seats: 1,
    });
    const { url } = res.data as { url: string };
    // Paid at the stand-in while its webhooks are held: the subscription exists, nothing arrived.
    subscription = await rig.hold(() => pay(url));
    session = await rig.stripe.checkout.sessions.retrieve(sessionIdOf(url));
    expect(await subscriptionsOf(third.tenantId)).toEqual([]);
  }, 30_000);

  it('a forged event naming another tenant that has a subscription changes nothing of it', async () => {
    const before = await subscriptionsOf(ended.tenantId);
    const plan = await planKeyOf(ended.tenantId);
    // The paid session of a third tenant, its metadata rewritten to name the paying tenant, or a
    // tenant that does not exist.
    for (const tenantId of [ended.tenantId, newId()]) {
      const forged = { ...session, metadata: { tenantId } };
      const res = await rig.post(sessionEvent('checkout.session.completed', forged));
      expect(res.status).toBe(200);
    }
    // A session made for the paying tenant itself, bypassing `billing.checkout`: it already has a
    // current subscription, so the second one is not attached.
    const stripe = rig.stripe;
    const own = await stripe.checkout.sessions.create(
      checkoutParams({
        tenantId: ended.tenantId,
        seats: 3,
        successUrl: 'https://x.erp.test/',
        cancelUrl: 'https://x.erp.test/',
        email: ended.ownerEmail,
        priceId: await priceOf(stripe, 'standard'),
      }),
    );
    await rig.hold(() => pay(own.url as string));
    const paidOwn = await stripe.checkout.sessions.retrieve(own.id);
    expect((await rig.post(sessionEvent('checkout.session.completed', paidOwn))).status).toBe(200);

    expect(await subscriptionsOf(ended.tenantId)).toEqual(before);
    expect(await planKeyOf(ended.tenantId)).toBe(plan);
    expect(await subscriptionsOf(third.tenantId)).toEqual([]);
    const [stray] = await platformSql(
      `select count(*)::int as n from auth.subscription
        where stripe_subscription_id = any($1::text[])`,
      [[subscription, paidOwn.subscription]],
    );
    expect(stray?.n).toBe(0);
  });

  it('a session completed unpaid attaches nothing until async_payment_succeeded', async () => {
    const unpaid = { ...session, payment_status: 'unpaid' as const };
    expect((await rig.post(sessionEvent('checkout.session.completed', unpaid))).status).toBe(200);
    expect(await subscriptionsOf(third.tenantId)).toEqual([]);
    expect(await stateOf(third.tenantId)).toBe('restricted');

    const settled = sessionEvent('checkout.session.async_payment_succeeded', session);
    expect((await rig.post(settled)).status).toBe(200);
    expect(await subscriptionsOf(third.tenantId)).toEqual([
      expect.objectContaining({ stripe_subscription_id: subscription, status: 'active' }),
    ]);
    expect(await stateOf(third.tenantId)).toBe('active');
    expect(await planKeyOf(third.tenantId)).toBe(plans.paid);
    expect(rig.paid).toEqual([]);
  });
});

describe('two paid sessions of one tenant', () => {
  it('delivered at once: exactly one current subscription is kept', async () => {
    const t = await trialTenant(rig, offerId, 3);
    const owner = await signInAs(t.ownerEmail, t.host);
    // Two sessions made before either was paid (`billing.checkout` refuses only a current
    // subscription), both paid while the webhooks are held, then both delivered at the same time.
    const urls: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const res = await client(owner, t.host).call('billing.checkout', {
        planKey: plans.paid,
        seats: 1,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      urls.push((res.data as { url: string }).url);
    }
    const paid = await rig.hold(async () => [await pay(urls[0] ?? ''), await pay(urls[1] ?? '')]);
    const sessions = await Promise.all(
      urls.map((url) => rig.stripe.checkout.sessions.retrieve(sessionIdOf(url))),
    );
    const answers = await Promise.all(
      sessions.map((s) => rig.post(sessionEvent('checkout.session.completed', s))),
    );
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    const rows = await subscriptionsOf(t.tenantId);
    expect(rows).toHaveLength(1);
    expect(paid).toContain(rows[0]?.stripe_subscription_id);
    expect(rows[0]).toMatchObject({ status: 'active' });
    expect(await stateOf(t.tenantId)).toBe('active');
    expect(rig.paid).toEqual([]);
  });
});

describe('the end of the paid subscription', () => {
  it('trial → paid → cancelled at Stripe: never closed, and billing_advance does not close it', async () => {
    const res = await fetch(`${rig.mock.url}/mock/subscriptions/${endedSubscription}/cancel`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    expect(await subscriptionsOf(ended.tenantId)).toEqual([
      expect.objectContaining({ stripe_subscription_id: endedSubscription, status: 'canceled' }),
    ]);
    // The old trial end moved past the policy's 30 read-only days: a tenant that never had a
    // subscription would now be `closed` (rule 3), this one is not.
    await platformSql(
      `update platform.tenant_billing set trial_ends_at = now() - interval '40 days'
        where tenant_id = $1::uuid`,
      [ended.tenantId],
    );
    expect(await stateOf(ended.tenantId)).toBe('active');
    const status = await client(endedSession, ended.host).call('billing.status');
    expect(status.status).toBe(200);
    // It has a payment customer and nothing it pays for: the page can offer to pay again.
    expect(status.data).toMatchObject({ state: 'active', portal: true, subscribed: false });
    const again = { planKey: plans.paid, seats: 1 };
    const checkout = await client(endedSession, ended.host).call('billing.checkout', again);
    expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);

    // `billing_advance` acts on every tenant of the shared database: rolled back.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const rows = await c.query(
          'select * from platform_api.billing_advance($1::int)',
          [1_000_000],
        );
        expect(rows.filter((r) => r.tenant_id === ended.tenantId)).toEqual([]);
        const [after] = await c.query('select status from platform.tenants where id = $1::uuid', [
          ended.tenantId,
        ]);
        expect(after?.status).toBe('active');
      } finally {
        await c.query('rollback');
      }
    });
    expect((await tenantRow(ended.tenantId))?.status).toBe('active');
  });
});
