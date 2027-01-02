// The attack cases of track T06B (docs/design/part-06.md 5.3, Q6.47), through the real app
// (`testApp()`) and the isolation world: tenant A pays (its owner is the billing user, its
// subscription is a real one at the Stripe stand-in), tenant B is the target. Each case is titled
// after the attack it makes:
// - a member who is not the billing user, an admin who is not, and a support session are refused
//   by `billing.plans`, `billing.preview`, `billing.change` and `billing.checkout`;
// - `billing.change` to a retired plan, to a plan that is not public, to seats below the members
//   in use, and with a forged body naming B's subscription: refused, B and A unchanged;
// - `signup.verify` with five wrong codes ends the signup; a signup whose offer needs a card is
//   never marked `trial`; `provision_tenant` refuses a `started` signup;
// - a trialing tenant reaches no `domains.custom` procedure and has its offer's limits, also
//   outside the request path (mail: F-37).
// Nothing is mocked: the guard, the checks, the code store and the database functions run as in
// production; only Stripe is the stand-in of tools/stripe-mock.
import './faults.ts';
import { PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { sendSignupCode } from '../../src/auth/index.ts';
import { createStripeClient, priceObjectOf } from '../../src/billing/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  ensureStandardPlan,
  type StripeMock,
  supportCookie,
  testPlan,
} from '../billing/support.ts';
import { address, content, freshEnv, messageRows, restoreEnv } from '../email/tenant-support.ts';
import { APP_HOST, changed, createWorld, fingerprint, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const DAY = 86_400_000;
/** A's paid seats: more than its members and open invitation (5), so a change to 6 is valid. */
const SEATS = 6;

let w: World;
let before: Record<string, string>;
let mock: StripeMock;
let stripe: Stripe;
let member: TestSession;
let stripeSubId = '';
const plans = { open: '', retired: '', hidden: '' };

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const codeOf = (data: unknown): string | undefined =>
  data && typeof data === 'object' ? (data as { code?: string }).code : undefined;
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
/** A fresh app for each call: no tenant state cached from before a change of this file. */
const onA = (session: { cookie: string }, procedure: string, input?: unknown) =>
  testApp().as(session, w.a.ids.host).call(procedure, input);

/** The procedures of the billing user, each with a valid input for A. */
const guarded = (): [string, unknown][] => [
  ['billing.plans', undefined],
  ['billing.preview', { planKey: plans.open, seats: SEATS }],
  [
    'billing.change',
    { planKey: plans.open, seats: SEATS, prorationDate: Math.floor(Date.now() / 1000) },
  ],
  ['billing.checkout', { planKey: plans.open, seats: SEATS }],
  ['billing.cancel', { endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString() }],
  ['billing.resume', undefined],
  ['billing.takeOffer', { offerId: newId() }],
];

/** A's subscription as the platform and the stand-in hold it, and B's rows: what must not move. */
async function subscriptions() {
  const rows = await platformSql(
    `select reference_id::text, x::text from auth.subscription x
      where reference_id = any($1::uuid[]) order by 1, 2`,
    [[w.a.ids.tenantId, w.b.ids.tenantId]],
  );
  const sub = await stripe.subscriptions.retrieve(stripeSubId);
  const item = sub.items.data[0];
  const ends = [sub.cancel_at_period_end, sub.cancel_at];
  return { rows, atStripe: [sub.status, item?.price.lookup_key, item?.quantity, ...ends] };
}
const updatesSent = () =>
  (mock.state.events as { type: string }[]).filter(
    (e) => e.type === 'customer.subscription.updated',
  ).length;

/** Runs `attack`, then proves that B, A's subscription and the stand-in did not change. */
async function nothingMoves(attack: () => Promise<void>): Promise<void> {
  const was = await subscriptions();
  const sent = updatesSent();
  await attack();
  expect(await subscriptions(), "A's and B's subscriptions").toEqual(was);
  expect(updatesSent(), 'subscription updates at the stand-in').toBe(sent);
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
}

/** Each of these procedures answers FORBIDDEN to the session. */
async function refusedAll(session: { cookie: string }, who: string): Promise<void> {
  await nothingMoves(async () => {
    for (const [procedure, input] of guarded()) {
      const res = await onA(session, procedure, input);
      expect(res.status, `${who}: ${procedure} ${JSON.stringify(res.data)}`).toBe(403);
      expect(codeOf(res.data), `${who}: ${procedure}`).toBe('FORBIDDEN');
    }
  });
}

/** A's billing user (`tenant_billing.billing_user_id`). */
const setBillingUser = (userId: string) =>
  platformSql('update platform.tenant_billing set billing_user_id = $2 where tenant_id = $1', [
    w.a.ids.tenantId,
    userId,
  ]);

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  stripe = createStripeClient({ mockUrl: mock.url });
  await ensureStandardPlan();
  w = await createWorld(testApp());
  plans.open = await testPlan({ mock }, 'k1open', { unitAmount: 1000 });
  plans.retired = await testPlan({ mock }, 'k1retired', { unitAmount: 1000, status: 'retired' });
  plans.hidden = await testPlan({ mock }, 'k1hidden', { unitAmount: 1000, public: false });

  // A pays for SEATS seats of the open plan through the stand-in's Checkout; the world's
  // subscription row of A becomes that subscription, A's organization its customer.
  const price = await priceObjectOf(stripe, plans.open);
  if (!price) throw new Error('the stand-in has no price for the open plan');
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price.id, quantity: SEATS }],
    success_url: 'https://app.erp.test/done',
    customer_email: w.a.ownerEmail,
    metadata: { tenantId: w.a.ids.tenantId },
    subscription_data: { metadata: { tenantId: w.a.ids.tenantId } },
  });
  await fetch(`${mock.url}/checkout/${session.id}/pay`, { method: 'POST', redirect: 'manual' });
  const paid = mock.state.sessions.get(session.id) as { customer: string; subscription: string };
  stripeSubId = paid.subscription;
  await platformSql('update auth.organization set stripe_customer_id = $2 where id = $1', [
    w.a.ids.tenantId,
    paid.customer,
  ]);
  await platformSql(
    `update auth.subscription
        set stripe_subscription_id = $2, stripe_customer_id = $3, plan = $4, seats = $5,
            status = 'active', period_start = now()
      where id = $1`,
    [w.a.ids.subscriptionId, paid.subscription, paid.customer, plans.open, SEATS],
  );
  member = await signInAs(w.a.memberEmail, w.a.ids.host);
  before = await fingerprint(w.b);
}, 180_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await mock?.close();
});

describe('T06B attack cases: the billing user alone (design part 6, 5.3)', () => {
  it("the billing user's own preview answers: A's subscription is found, so a refusal below is the guard's or the check's", async () => {
    const res = await onA(w.a.owner, 'billing.preview', { planKey: plans.open, seats: SEATS });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const plansRes = await onA(w.a.owner, 'billing.plans');
    expect(plansRes.status).toBe(200);
    expect((plansRes.data as { current: { seats: number } }).current.seats).toBe(SEATS);
  });

  it('T06B attack: a member who is not the billing user is refused by billing.plans, billing.preview, billing.change and billing.checkout', async () => {
    await refusedAll(member, 'member');
  });

  it('T06B attack: an admin who is not the billing user is refused by billing.plans, billing.preview, billing.change and billing.checkout', async () => {
    // The owner holds every grant; another member pays for A.
    await setBillingUser(w.a.ids.spareId);
    try {
      await refusedAll(w.a.owner, 'admin');
    } finally {
      await setBillingUser(w.a.ids.ownerId);
    }
  });

  it('T06B attack: a support session (as the billing user) is refused by billing.plans, billing.preview, billing.change and billing.checkout', async () => {
    const support = await supportCookie(w.a.ids.ownerId, w.a.ids.tenantId);
    const me = await onA(support, 'me.get');
    expect((me.data as { support: unknown }).support, 'the session is a support session').not.toBe(
      null,
    );
    await refusedAll(support, 'support session');
  });
});

describe('T06B attack cases: billing.change (design part 6, 5.3)', () => {
  const change = (planKey: string, seats: number, extra: Record<string, unknown> = {}) =>
    onA(w.a.owner, 'billing.change', {
      planKey,
      seats,
      prorationDate: Math.floor(Date.now() / 1000),
      ...extra,
    });

  it("T06B attack: billing.change to a retired plan is refused; B's subscription and A's unchanged", async () => {
    await nothingMoves(async () => {
      const res = await change(plans.retired, SEATS);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'planKey', code: 'plan_not_available' }]);
    });
  });

  it("T06B attack: billing.change to a non-public plan is refused; B's subscription and A's unchanged", async () => {
    await nothingMoves(async () => {
      const res = await change(plans.hidden, SEATS);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'planKey', code: 'plan_not_available' }]);
    });
  });

  it("T06B attack: billing.change to seats below the members in use is refused; B's subscription and A's unchanged", async () => {
    await nothingMoves(async () => {
      // A has four members (owner, member, spare, the dual user) and one open invitation.
      const res = await change(plans.open, 2);
      expect(res.status, JSON.stringify(res.data)).toBe(402);
      expect(res.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: 5, limit: 2 } });
    });
  });

  it("T06B attack: billing.change with a forged body naming tenant B's subscription id is refused; B's subscription and A's unchanged", async () => {
    await nothingMoves(async () => {
      for (const forged of [
        { subscriptionId: w.b.ids.subscriptionId },
        { subscription: w.b.ids.subscriptionId },
        { tenantId: w.b.ids.tenantId, subscriptionId: w.b.ids.subscriptionId },
      ]) {
        const res = await change(plans.open, SEATS, forged);
        expect(res.status, JSON.stringify(res.data)).toBe(400);
        expect(codeOf(res.data)).toBe('BAD_REQUEST');
      }
    });
  });
});

describe('T06B attack cases: the signup without payment (design part 6, 5.3)', () => {
  const app = () => testApp().as(w.a.ownerApp, APP_HOST);
  /** A started signup of A's owner (the user of `ownerApp`). */
  const startedSignup = async (planKey = 'standard') =>
    platformApi().signup_create({
      id: newId(),
      email: w.a.ownerEmail,
      userId: w.a.ids.ownerId,
      companyName: 'K1 signup',
      subdomain: `k1v${newId().replaceAll('-', '').slice(-12)}`,
      planKey,
      seats: 1,
    });
  /** The code `sendSignupCode` makes for the signup, as the signup's mail would carry it. */
  const codeFor = async (signupId: string): Promise<string> => {
    let code = '';
    const sent = await sendSignupCode(signupId, w.a.ownerEmail, {
      sendCode: async (_to, made) => {
        code = made;
      },
    });
    expect(sent).toBe('sent');
    return code;
  };
  const wrong = (code: string, n: number) =>
    String((Number(code) + 1 + n) % 1_000_000).padStart(6, '0');

  it('the right code at once is accepted (the control of the next case)', async () => {
    const signup = await startedSignup();
    const res = await app().call('signup.verify', {
      signupId: signup.id,
      code: await codeFor(signup.id),
    });
    expect(res.data).toEqual({ ok: true });
  });

  it('T06B attack: signup.verify with a wrong code five times ends the signup; the right code is then refused', async () => {
    const signup = await startedSignup();
    const code = await codeFor(signup.id);
    for (let n = 0; n < 5; n += 1) {
      const res = await app().call('signup.verify', { signupId: signup.id, code: wrong(code, n) });
      expect(res.data, `wrong code ${n + 1}`).toEqual({ ok: false });
    }
    const right = await app().call('signup.verify', { signupId: signup.id, code });
    expect(right.data).toEqual({ ok: false });
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
    // No new code is sent for it either: the person starts a new signup.
    expect(await sendSignupCode(signup.id, w.a.ownerEmail, { sendCode: async () => {} })).toBe(
      'ended',
    );
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('T06B attack: a signup whose offer needs a card cannot be marked trial', async () => {
    const offerId = newId();
    const offerCode = `k1card-${offerId.slice(-12)}`;
    await platformSql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, true, $3::uuid)`,
      [offerId, offerCode, newId()],
    );
    const started = await app().call('signup.start', {
      workspaceName: 'K1 card trial',
      subdomain: `k1c${newId().replaceAll('-', '').slice(-12)}`,
      offer: offerCode,
    });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    expect(started.data).toMatchObject({ trial: { cardRequired: true }, verify: false });
    const { signupId } = started.data as { signupId: string };
    // No code was sent: any code is refused.
    const guessed = await app().call('signup.verify', { signupId, code: '123456' });
    expect(guessed.data).toEqual({ ok: false });
    // Even a right code (as for a card-less offer) does not make it a trial.
    const proven = await app().call('signup.verify', { signupId, code: await codeFor(signupId) });
    expect(proven.data).toEqual({ ok: true });
    expect((await platformApi().signup_get(signupId))?.status).toBe('started');
    // Nor does the client role's own call of the function.
    expect(await platformApi('client').signup_mark_trial(signupId, `k1ip${newId()}`)).toBe(false);
    const [row] = await platformSql(
      'select status, tenant_id from platform.signups where id = $1',
      [signupId],
    );
    expect(row).toEqual({ status: 'started', tenant_id: null });
    const [offer] = await platformSql('select uses from platform.trial_offers where id = $1', [
      offerId,
    ]);
    expect(offer?.uses).toBe(0);
  });

  it('T06B attack: provision_tenant on a started signup raises SIGNUP_NOT_PAID', async () => {
    const signup = await startedSignup();
    const tenantId = newId();
    const host = `${signup.subdomain}.erp.test`;
    const error = await platformApi('client')
      .provision_tenant(signup.id, tenantId, w.a.ids.ownerId, host)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlatformApiError);
    expect((error as PlatformApiError).code).toBe('SIGNUP_NOT_PAID');
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
    expect(await platformSql('select id from platform.tenants where id = $1', [tenantId])).toEqual(
      [],
    );
  });
});

// Last in the file: A becomes a card-less trial (its subscription one Stripe never got paid for).
describe('T06B attack cases: a trialing tenant (design part 6, 5.3)', () => {
  const domainsRead = 'domains.list';

  beforeAll(async () => {
    // Reachable while A is active: the refusal below is the trial's.
    const active = await onA(w.a.owner, domainsRead);
    expect(active.status, JSON.stringify(active.data)).toBe(200);
    // An offer with the default `features_off` (`domains.custom`) and limits (`email.external` 0).
    const offerId = newId();
    await platformSql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
       values ($1::uuid, 'campaign', $2, 'isolation', 14, false, $3::uuid)`,
      [offerId, `k1trial-${offerId.slice(-12)}`, newId()],
    );
    await platformSql(`update auth.subscription set status = 'incomplete_expired' where id = $1`, [
      w.a.ids.subscriptionId,
    ]);
    await platformSql(
      `update platform.tenant_billing set trial_ends_at = $2, trial_offer_id = $3 where tenant_id = $1`,
      [w.a.ids.tenantId, new Date(Date.now() + 10 * DAY), offerId],
    );
    const billing = await platformApi().billing_state(w.a.ids.tenantId);
    expect(billing.state).toBe('trialing');
    expect(billing.trialFeaturesOff).toEqual(['domains.custom']);
    expect(billing.trialLimits).toMatchObject({ 'email.external': 0 });
  });

  it('T06B attack: a trialing tenant cannot reach a domains.custom procedure', async () => {
    const res = await onA(w.a.owner, domainsRead);
    expect(res.status).toBe(404);
    expect(codeOf(res.data)).toBe('NOT_FOUND');
    const me = (await onA(w.a.owner, 'me.get')).data as { features: string[]; state: string };
    expect(me.state).toBe('trialing');
    expect(me.features).not.toContain('domains.custom');
    expect(me.features).toContain('email.domains');
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("T06B attack: a trialing tenant has the offer's limits (F-37): emailDomains.add is refused trial_no_domain", async () => {
    // The plan has no `email.external`: only the offer's limit refuses the domain.
    const runtime = await platformApi().tenant_runtime(w.a.ids.tenantId);
    expect(runtime?.limits['email.external']).toBeUndefined();
    const add = await onA(w.a.owner, 'emailDomains.add', { domain: `k1-trial-${newId()}.test` });
    expect(add.status, JSON.stringify(add.data)).toBe(422);
    expect(issuesOf(add.data)).toEqual([{ path: 'domain', code: 'trial_no_domain' }]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("T06B attack: a trialing tenant has the offer's limits outside the request path too (F-37): its external mail is held", async () => {
    await freshEnv();
    try {
      const to = address();
      const result = await sendEmail({
        ...content(to),
        tenant: { id: w.a.ids.tenantId, audience: 'external', kind: 'invoice' },
      });
      expect(result).toEqual({ status: 'held', messageId: expect.any(String) });
      const rows = await messageRows(w.a.ids.tenantId);
      expect(rows.filter((r) => r.id === result.messageId)).toEqual([
        expect.objectContaining({ status: 'held', audience: 'external' }),
      ]);
      expect(await readFakeInbox(to)).toEqual([]);
    } finally {
      restoreEnv();
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
