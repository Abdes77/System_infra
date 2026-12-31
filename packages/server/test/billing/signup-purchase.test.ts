// TUI08S12c, second reading: a paid page makes the workspace of a signup only when our own metadata
// names that signup and what was paid is what it bought (`applySignupCheckout`, src/billing/events.ts;
// "The purchase" in its head comment). Everything else that was paid makes nothing and is told to staff
// (alert `billing_unmatched`), so that nobody who paid has neither a workspace nor an alert. Stripe is the
// stand-in, no live call.
import { platformApi, type Signup } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  checkoutParams,
  createCheckout,
  createStripeClient,
  onBillingEvent,
  priceOf,
} from '../../src/billing/index.ts';
import { EVENT_READ } from '../../src/billing/stripe.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  currentOf,
  everythingOf,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  sessionAt,
  sessionEvent,
  straySession,
  subscriptionAt,
  tenantOf,
  tracesOf,
  workspacesOf,
} from './once-support.ts';
import {
  ensureStandardPlan,
  planKeyOf,
  startSignup,
  subscriptionsOf,
  testPlan,
} from './support.ts';

let rig: OnceRig;
const keys: string[] = [];
beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await platformSql('delete from platform.alerts where key = any($1::text[])', [keys]);
  await rig?.close();
});

const PAGES = { successUrl: 'https://x.erp.test/', cancelUrl: 'https://x.erp.test/' };
const statusOf = async (id: string) => (await platformApi().signup_get(id))?.status;
/** A started signup of a plan of its own, sold at a price the stand-in has. */
async function signupOf(seats = 1, planKey?: string): Promise<Signup> {
  const signup = await startSignup(seats);
  if (!planKey) return signup;
  await platformSql('update platform.signups set plan_key = $2 where id = $1::uuid', [
    signup.id,
    planKey,
  ]);
  return { ...signup, planKey };
}
const ownPlan = () => testPlan(rig, 'purchase', { unitAmount: 1000 });

/** The session our server makes for the signup and stores. */
const ourSession = async (signup: Signup, trialDays?: number): Promise<string> => {
  const input = { signupId: signup.id, seats: signup.seats, ...PAGES };
  const made = await createCheckout(trialDays ? { ...input, trialDays } : input, {
    stripe: rig.stripe,
  });
  return made.id;
};
type Params = Stripe.Checkout.SessionCreateParams;
/** A session made past our server: as an old server made it, with `change`. */
async function anySession(signup: Signup, change: Params = {}, seats = signup.seats) {
  const params = checkoutParams({
    ...PAGES,
    signupId: signup.id,
    seats,
    email: signup.email,
    priceId: await priceOf(rig.stripe, signup.planKey),
  });
  return (await rig.stripe.checkout.sessions.create({ ...params, ...change })).id;
}
const alertsOf = async (session: string) => {
  const key = `billing_unmatched:${session}`;
  keys.push(key);
  return platformSql(
    `select severity, code, subject_id, params, resolved_at is not null as resolved
       from platform.alerts where key = $1 order by first_seen_at`,
    [key],
  );
};
/** The one alert of the session: ids and the reason, nothing the buyer wrote. */
const told = (session: string, reason: string, signupId: string | null) => [
  {
    severity: 'critical',
    code: 'billing_unmatched',
    subject_id: signupId,
    params: {
      sessionId: session,
      signupId: signupId ?? 'none',
      subscriptionId: sessionAt(rig, session).subscription,
      invoiceId: sessionAt(rig, session).invoice,
      reason,
    },
    resolved: false,
  },
];
/** The paid session is told to staff and makes nothing, also when its event comes twice. */
async function expectRefused(signup: Signup, session: string, reason: string, about = signup.id) {
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await paySession(rig, session);
  const mark = vi.fn(platformApi().signup_mark_paid);
  const deps = { ...rig.deps, platform: { ...platformApi(), signup_mark_paid: mark } };
  expect(await onBillingEvent(await sessionEvent(rig, session), deps)).toBe(true);
  expect(mark).not.toHaveBeenCalled();
  expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
  expect(await statusOf(signup.id)).toBe('started');
  expect(await workspacesOf(signup)).toBe(0);
  expect(await alertsOf(session)).toEqual(told(session, reason, about));
  expect(JSON.stringify(quiet.mock.calls)).not.toContain(signup.email);
}

describe('a payment that is not what the signup bought', () => {
  it('names the signup by client_reference_id only (a payment link): refused, staff are told', async () => {
    const signup = await signupOf(50);
    const session = await anySession(signup, { metadata: {}, subscription_data: {} }, 1);
    expect(sessionAt(rig, session).client_reference_id).toBe(signup.id);
    await expectRefused(signup, session, 'other_reference');
    // The signup itself is not harmed: it pays its own page, and the alert stays for the refund.
    const own = await ourSession(signup);
    const subscription = await paySession(rig, own);
    expect(await rig.post(await sessionEvent(rig, own))).toBe(200);
    expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
    expect(await alertsOf(session)).toEqual(told(session, 'other_reference', signup.id));
  });

  it('the same with the right price and seats, and with the seller having put it on the subscription', async () => {
    const signup = await signupOf();
    const session = await anySession(signup, { metadata: {} });
    await expectRefused(signup, session, 'other_reference');
  });

  it.each([
    ['of the right price and seats', {}],
    ['that costs nothing', { payment_status: 'no_payment_required', amount_total: 0 }],
  ])('a payment link %s on which the seller copied our metadata: refused', async (_, change) => {
    const signup = await signupOf();
    const session = await anySession(signup);
    // Only Stripe writes this field: a page made with our key has null there.
    Object.assign(sessionAt(rig, session), { payment_link: 'plink_copied' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await paySession(rig, session);
    Object.assign(sessionAt(rig, session), change);
    for (const _ of [1, 2]) expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await statusOf(signup.id)).toBe('started');
    expect(await alertsOf(session)).toEqual(told(session, 'other_reference', signup.id));
  });

  it('metadata of one signup and the reference of another: neither gets a workspace', async () => {
    const [mine, theirs] = [await signupOf(), await signupOf()];
    const session = await anySession(mine, { client_reference_id: theirs.id });
    await expectRefused(theirs, session, 'other_reference', mine.id);
    expect(await statusOf(mine.id)).toBe('started');
  });

  it('a reference that is no id at all is written nowhere', async () => {
    const signup = await signupOf();
    const change = {
      client_reference_id: 'call me <b>+46</b>',
      metadata: {},
      subscription_data: {},
    };
    const session = await anySession(signup, change);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await paySession(rig, session);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await alertsOf(session)).toEqual(told(session, 'other_reference', null));
  });

  it.each(['0190f300-0000-7000-8000-00000000dead', 'no-id'])(
    'our metadata names a signup that is not there (%s): staff are told',
    async (id) => {
      const signup = await signupOf();
      const metadata = { signupId: id };
      const change = { client_reference_id: id, metadata, subscription_data: { metadata } };
      const session = await anySession(signup, change);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await paySession(rig, session);
      expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
      const about = id === 'no-id' ? null : id;
      expect(await alertsOf(session)).toEqual(told(session, 'unknown_signup', about));
    },
  );

  it('its subscription names another signup', async () => {
    const signup = await signupOf();
    const metadata = { signupId: (await signupOf()).id };
    const session = await anySession(signup, { subscription_data: { metadata } });
    await expectRefused(signup, session, 'other_subscription');
  });

  it.each([1, 51])('%s seats paid of a signup of 50', async (seats) => {
    const signup = await signupOf(50);
    await expectRefused(signup, await anySession(signup, {}, seats), 'other_purchase');
  });

  it.each([
    ['of another plan', 'other'],
    ['without a lookup key, of another product', null],
  ])('the price %s', async (_, key) => {
    const signup = await signupOf(1, await ownPlan());
    const price = await priceOf(rig.stripe, await ownPlan());
    const session = await anySession(signup, { line_items: [{ price, quantity: 1 }] });
    if (!key) Object.assign(rig.mock.state.prices.get(price) as object, { lookup_key: null });
    await expectRefused(signup, session, 'other_purchase');
  });

  it('the page sold something else beside it', async () => {
    const signup = await signupOf();
    const session = await anySession(signup);
    const lines = (sessionAt(rig, session) as unknown as { _line_items: unknown[] })._line_items;
    lines.push({ price: await priceOf(rig.stripe, await ownPlan()), quantity: 1 });
    await expectRefused(signup, session, 'other_purchase');
  });

  it('the alert cannot be written: the event fails and comes again', async () => {
    const signup = await signupOf();
    const session = await anySession(signup, { metadata: {}, subscription_data: {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await paySession(rig, session);
    const event = await sessionEvent(rig, session);
    const platform = {
      ...platformApi(),
      billing_unmatched_open: () => Promise.reject(new Error('no database')),
    };
    await expect(onBillingEvent(event, { ...rig.deps, platform })).rejects.toThrow('no database');
    expect(await alertsOf(session)).toEqual([]);
    expect(await rig.post(event)).toBe(200);
    expect(await alertsOf(session)).toEqual(told(session, 'other_reference', signup.id));
  });
});

describe('nothing of ours', () => {
  it('a payment that names no signup and no workspace: no alert, no workspace', async () => {
    const signup = await signupOf();
    const none = { client_reference_id: undefined, metadata: {}, subscription_data: {} };
    const session = await anySession(signup, none);
    await paySession(rig, session);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await alertsOf(session)).toEqual([]);
    expect(await statusOf(signup.id)).toBe('started');
  });
});

describe('a payment that is what the signup bought', () => {
  /** The payment makes the workspace, with what was paid, and nobody is told anything. */
  async function expectMade(signup: Signup, session: string, status = 'active') {
    const subscription = await paySession(rig, session);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    const tenantId = await tenantOf(signup.id);
    expect(await subscriptionsOf(tenantId)).toMatchObject([
      { stripe_subscription_id: subscription, status, seats: signup.seats },
    ]);
    expect(await planKeyOf(tenantId)).toBe(signup.planKey);
    expect(await alertsOf(session)).toEqual([]);
    return tenantId;
  }
  /** A new price of the plan at Stripe, of the same product; the lookup key goes to it. */
  async function newPrice(planKey: string): Promise<void> {
    const before = rig.mock.state.prices.get(await priceOf(rig.stripe, planKey)) as object;
    const { product } = before as { product: string };
    Object.assign(before, { lookup_key: null, active: false });
    const res = await fetch(`${rig.mock.url}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lookup_key: planKey, unit_amount: 1700 }),
    });
    const { id } = (await res.json()) as { id: string };
    Object.assign(rig.mock.state.prices.get(id) as object, { product });
  }

  it('a page of the server before the release, which is stored nowhere', async () => {
    const signup = await signupOf(3);
    const session = await anySession(signup);
    expect((await platformApi().signup_checkout_session(signup.id)).sessionId).toBeNull();
    await expectMade(signup, session);
  });

  it.each([
    ['of the server before the release', anySession],
    ['of this server', ourSession],
  ])('a page %s, of the price before a new one: it says what it says', async (_, open) => {
    const signup = await signupOf(2, await ownPlan());
    const session = await open(signup);
    await newPrice(signup.planKey);
    await expectMade(signup, session);
  });

  it('a page of this server, whose plan has a price of another product since: we made and stored it', async () => {
    const signup = await signupOf(2, await ownPlan());
    const session = await ourSession(signup);
    await newPrice(signup.planKey);
    const now = await priceOf(createStripeClient({ mockUrl: rig.mock.url }), signup.planKey);
    Object.assign(rig.mock.state.prices.get(now) as object, { product: 'prod_new' });
    await expectMade(signup, session);
  });

  it('a page of the price before, which Stripe only archived', async () => {
    const signup = await signupOf(1, await ownPlan());
    const session = await anySession(signup);
    const price = rig.mock.state.prices.get(await priceOf(rig.stripe, signup.planKey));
    Object.assign(price as object, { active: false });
    await expectMade(signup, session);
  });

  it.each([
    ['of this server', (signup: Signup) => ourSession(signup, 14)],
    [
      'of the server before the release',
      (signup: Signup) =>
        anySession(signup, {
          subscription_data: { metadata: { signupId: signup.id }, trial_period_days: 14 },
        }),
    ],
  ])('a trial with card, of which nothing is paid yet: a page %s', async (_, open) => {
    const signup = await signupOf(2);
    const session = await open(signup);
    await expectMade(signup, session, 'trialing');
    expect(sessionAt(rig, session)).toMatchObject({ payment_status: 'no_payment_required' });
  });

  it.each([true, false])(
    'a bank debit: nothing before it has arrived, then as any payment (what the signup bought: %s)',
    async (right) => {
      const signup = await signupOf(2);
      const session = await anySession(signup, {}, right ? 2 : 1);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const subscription = await paySession(rig, session);
      Object.assign(sessionAt(rig, session), { payment_status: 'unpaid' });
      expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
      expect(await statusOf(signup.id)).toBe('started');
      expect(await alertsOf(session)).toEqual([]);
      Object.assign(sessionAt(rig, session), { payment_status: 'paid' });
      const arrived = await sessionEvent(rig, session, 'checkout.session.async_payment_succeeded');
      for (const _ of [1, 2]) expect(await rig.post(arrived)).toBe(200);
      if (right) expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
      else {
        expect(await statusOf(signup.id)).toBe('started');
        expect(await alertsOf(session)).toEqual(told(session, 'other_purchase', signup.id));
      }
    },
  );

  it('the seats changed at Stripe before the late event: what the page sold counts', async () => {
    const signup = await signupOf(2);
    const session = await anySession(signup);
    const subscription = await paySession(rig, session);
    await rig.hold(() => rig.mock.setQuantity(subscription, 5));
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await subscriptionsOf(await tenantOf(signup.id))).toMatchObject([{ seats: 5 }]);
    expect(await alertsOf(session)).toEqual([]);
  });

  it('Stripe does not answer: nothing is made and nobody is told yet, and it comes again', async () => {
    const signup = await signupOf(2);
    const session = await anySession(signup);
    await paySession(rig, session);
    const event = await sessionEvent(rig, session);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const read = vi.spyOn(rig.stripe.checkout.sessions, 'retrieve');
    read.mockRejectedValueOnce(new Error('no answer'));
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    expect(read).toHaveBeenCalledWith(session, expect.anything(), EVENT_READ);
    expect(await statusOf(signup.id)).toBe('started');
    expect(await alertsOf(session)).toEqual([]);
    expect(await rig.post(event)).toBe(200);
    expect(await workspacesOf(signup)).toBe(1);
  });

  it('the event comes twice, and once more after the workspace changed its seats: nothing changes', async () => {
    const signup = await signupOf(2);
    const session = await anySession(signup);
    const tenantId = await expectMade(signup, session);
    await rig.mock.setQuantity(sessionAt(rig, session).subscription as string, 5);
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ seats: 5 }]);
    const before = await everythingOf(tenantId);
    for (const _ of [1, 2]) expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await everythingOf(tenantId)).toEqual(before);
    expect(await alertsOf(session)).toEqual([]);
    expect(await workspacesOf(signup)).toBe(1);
  });

  it.each([
    ['the same again', 2],
    ['with other seats', 1],
  ])('a second page of the signup is paid (%s): cancelled, with its trace', async (_, seats) => {
    const signup = await signupOf(2);
    const tenantId = await expectMade(signup, await ourSession(signup));
    const second = await straySession(rig, signup, seats);
    const subscription = await paySession(rig, second);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await rig.post(await sessionEvent(rig, second))).toBe(200);
    expect(subscriptionAt(rig, subscription).status).toBe('canceled');
    expect(await tracesOf(tenantId)).toMatchObject([
      { key: `billing_duplicate:${subscription}`, params: { state: 'cancelled' } },
    ]);
    keys.push(`billing_duplicate:${subscription}`);
    expect(await alertsOf(second)).toEqual([]);
    expect(await workspacesOf(signup)).toBe(1);
  });
});
