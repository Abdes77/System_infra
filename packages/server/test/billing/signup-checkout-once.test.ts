// TUI08S12c, part 1: one signup pays for one subscription, whatever is clicked and however often.
//   1. Prevention (`createCheckout`, `signup.status`; src/billing/open-checkout.ts): at most one
//      session of a signup can be paid at any time.
//   2. The net (`applySignupCheckout`, src/billing/events.ts): of two paid sessions one is kept, the
//      other cancelled once, with an audit row and a trace of the workspace; nothing is made twice.
// Stripe is the stand-in, no live call. It has no idempotency keys for sessions, so they are added to
// the clients as Stripe documents them: a key answers its first answer again.
import { platformApi, type Signup } from '@erp/db';
import { createTestTenant } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteTrialRefused } from '../../src/auth/index.ts';
import { createCheckout, onBillingEvent, stripeClient } from '../../src/billing/index.ts';
import { EVENT_OVERDUE_SECONDS, PAGE_LIFE_SECONDS } from '../../src/billing/open-checkout.ts';
import { PAYMENT_CHECK_MS, STRIPE_ASKS_PER_MINUTE } from '../../src/procedures/signup.ts';
import { RESUME_AFTER_MS } from '../../src/provision.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { APP_HOST } from '../request-path/support.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  allSessions,
  auditOf,
  currentOf,
  everythingOf,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  type Session,
  sessionAt,
  sessionEvent,
  straySession,
  subscriptionAt,
  tenantOf,
  tracesOf,
  workspacesOf,
} from './once-support.ts';
import { ensureStandardPlan, startSignup, subscriptionsOf } from './support.ts';

let rig: OnceRig;
/** The client `signup.status` uses: the shared one of the process, at the same stand-in. */
let shared: Stripe;
const workspaces: string[] = [];

const keys = new Map<string, Promise<Session>>();
let withKeys = true;
const createFaults: Error[] = [];

const serverError = () =>
  new rig.stripe.errors.StripeAPIError({
    type: 'api_error',
    message: 'stand-in: Stripe failed',
    statusCode: 500,
  } as never);

/** Gives a client the keys of `sessions.create`. */
function completeTheStandIn(stripe: Stripe): void {
  const { sessions } = stripe.checkout;
  const create = sessions.create.bind(sessions);
  vi.spyOn(sessions, 'create').mockImplementation(((
    params: Stripe.Checkout.SessionCreateParams,
    options?: Stripe.RequestOptions,
  ) => {
    const answer = async () => {
      const fault = createFaults.shift();
      if (fault) throw fault;
      return create(params);
    };
    const key = options?.idempotencyKey;
    if (!key || !withKeys) return answer();
    const known = keys.get(key) ?? answer();
    keys.set(key, known);
    return known;
  }) as never);
}

interface Visitor {
  signup: Signup;
  status(): Promise<Record<string, unknown>>;
}

/** A started signup, its owner signed in; `refused`: its card-less trial was refused. */
async function visitor(refused = true): Promise<Visitor> {
  const signup = await startSignup(1);
  if (refused) await noteTrialRefused(signup.id);
  const session = await signInAs(signup.email, APP_HOST);
  return {
    signup,
    status: async () => {
      const res = await testApp()
        .as(session, APP_HOST)
        .call('signup.status', { signupId: signup.id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Record<string, unknown>;
    },
  };
}
const sessionsOf = (signupId: string): Session[] =>
  allSessions(rig).filter((s) => s.client_reference_id === signupId);
const payable = (signupId: string): string[] =>
  sessionsOf(signupId)
    .filter((s) => s.status === 'open')
    .map((s) => s.id);
const idIn = (status: Record<string, unknown>): string =>
  String(status.checkoutUrl).split('/').at(-1) as string;

const checkout = (signup: Signup, seats = 1) =>
  createCheckout(
    {
      signupId: signup.id,
      seats,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/no',
    },
    { stripe: rig.stripe },
  );

const WAITING = { status: 'started', host: null, handoffUrl: null };
const PROCESSING = { ...WAITING, payment: 'processing' };

beforeAll(async () => {
  rig = await onceRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  shared = stripeClient();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
beforeEach(() => {
  vi.restoreAllMocks();
  keys.clear();
  createFaults.length = 0;
  withKeys = true;
  completeTheStandIn(rig.stripe);
  completeTheStandIn(shared);
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [workspaces]);
  await rig?.close();
});

describe('one open session per signup', () => {
  it('status asked twice, one after the other: the same session', async () => {
    const { signup, status } = await visitor();
    const first = await status();
    expect(first).toEqual({ ...WAITING, checkoutUrl: expect.stringContaining('/checkout/') });
    expect(await status()).toEqual(first);
    expect(sessionsOf(signup.id)).toHaveLength(1);
  });

  it.each([
    ['with the key of the create call', true],
    ['were Stripe to make two sessions all the same', false],
  ])('status asked at the same moment, %s: one session can be paid', async (_, keyed) => {
    withKeys = keyed;
    const { signup, status } = await visitor();
    const answers = await Promise.all([status(), status()]);
    expect(answers[1]).toEqual(answers[0]);
    expect(payable(signup.id)).toEqual([idIn(answers[0] as Record<string, unknown>)]);
  });

  it('the payment page of a signup lives an hour; when it ran out the page that waits gives a new one', async () => {
    const { signup, status } = await visitor();
    const real = Date.now.bind(Date);
    const now = () => Math.floor(real() / 1000);
    const first = sessionAt(rig, idIn(await status()));
    expect(Number(first.expires_at)).toBeGreaterThanOrEqual(now() + PAGE_LIFE_SECONDS - 60);
    expect(Number(first.expires_at)).toBeLessThan(now() + 2 * PAGE_LIFE_SECONDS);
    Object.assign(first, { expires_at: now() - 1 });
    const next = idIn(await status());
    expect(next).not.toBe(first.id);
    expect(first.status).toBe('expired');
    expect(payable(signup.id)).toEqual([next]);
  });

  it('paid but no event yet: no new session, and status says that it is being processed', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    expect(await status()).toEqual(PROCESSING);
    expect(await status()).toEqual(PROCESSING);
    expect(sessionsOf(signup.id)).toHaveLength(1);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
    // The event arrives: the workspace, and no Checkout any more.
    expect(await rig.post(await sessionEvent(rig, id))).toBe(200);
    expect(await status()).toMatchObject({ status: 'provisioned' });
    const tenantId = await tenantOf(signup.id);
    expect(await currentOf(tenantId)).toEqual([subscription]);
    await expect(checkout(signup)).rejects.toMatchObject({ reason: 'already_paid' });
    expect(sessionsOf(signup.id)).toHaveLength(1);
  });

  it('paid but no event yet, for a signup that went to the payment page at once', async () => {
    const { signup, status } = await visitor(false);
    const { id } = await checkout(signup);
    const asked = vi.spyOn(shared.checkout.sessions, 'retrieve');
    expect(await status()).toEqual(WAITING);
    // The page asks twice a second: Stripe is not asked each time.
    expect(await status()).toEqual(WAITING);
    expect(asked).toHaveBeenCalledTimes(1);
    await paySession(rig, id);
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + PAYMENT_CHECK_MS + 1);
    expect(await status()).toEqual(PROCESSING);
  });

  it('Stripe cannot be asked while the page waits: it goes on waiting', async () => {
    const { signup, status } = await visitor(false);
    await checkout(signup);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(shared.checkout.sessions, 'retrieve').mockRejectedValue(serverError());
    expect(await status()).toEqual(WAITING);
    expect(JSON.stringify(quiet.mock.calls)).not.toContain(signup.email);
  });

  it.each([
    ['of a refused trial', true],
    ['that went to the payment page at once', false],
  ])(
    'the event of a signup %s never comes: after ten minutes status makes the workspace',
    async (_, refused) => {
      const { signup, status } = await visitor(refused);
      const { id } = await checkout(signup);
      const subscription = await paySession(rig, id);
      subscriptionAt(rig, subscription).created -= EVENT_OVERDUE_SECONDS + 60;
      expect(await status()).toMatchObject({ status: 'provisioned' });
      const tenantId = await tenantOf(signup.id);
      expect(await currentOf(tenantId)).toEqual([subscription]);
      // The event after all: nothing changes.
      const before = await everythingOf(tenantId);
      expect(await rig.post(await sessionEvent(rig, id))).toBe(200);
      expect(await everythingOf(tenantId)).toEqual(before);
      expect(await workspacesOf(signup)).toBe(1);
    },
  );

  it('an expired session: a new one, and only that can be paid', async () => {
    const { signup, status } = await visitor();
    const first = idIn(await status());
    Object.assign(sessionAt(rig, first), { status: 'expired', url: null });
    const second = idIn(await status());
    expect(second).not.toBe(first);
    expect(payable(signup.id)).toEqual([second]);
    expect(idIn(await status())).toBe(second);
  });

  it('other terms expire the session before', async () => {
    const { signup } = await visitor();
    const first = await checkout(signup, 1);
    const second = await checkout(signup, 2);
    expect(sessionAt(rig, first.id).status).toBe('expired');
    expect(payable(signup.id)).toEqual([second.id]);
  });

  it('Stripe fails between expire and create: the next try works and one session can be paid', async () => {
    const { signup } = await visitor();
    const first = await checkout(signup, 1);
    createFaults.push(serverError());
    await expect(checkout(signup, 2)).rejects.toMatchObject({ statusCode: 500 });
    expect(sessionAt(rig, first.id).status).toBe('expired');
    expect(payable(signup.id)).toEqual([]);
    const second = await checkout(signup, 2);
    expect(payable(signup.id)).toEqual([second.id]);
  });

  it('another signup is never touched', async () => {
    const [a, b] = [(await visitor()).signup, (await visitor()).signup];
    const theirs = await checkout(b);
    await checkout(a);
    await checkout(a, 2);
    expect(payable(b.id)).toEqual([theirs.id]);
    // Even were B's session stored for A: it is neither handed to A nor expired.
    await platformSql(
      'update platform.signup_checkouts set session_id = $2 where signup_id = $1::uuid',
      [a.id, theirs.id],
    );
    const mine = await checkout(a, 3);
    expect(sessionAt(rig, mine.id).client_reference_id).toBe(a.id);
    expect(payable(b.id)).toEqual([theirs.id]);
    expect(await checkout(b)).toEqual(theirs);
    // A paid: B is still a started signup with its own session.
    await paySession(rig, mine.id);
    expect(await rig.post(await sessionEvent(rig, mine.id))).toBe(200);
    expect((await platformApi().signup_get(b.id))?.status).toBe('started');
    expect(payable(b.id)).toEqual([theirs.id]);
  });
});

describe('how often status asks Stripe', () => {
  it('a payment that is being processed: not again for three seconds', async () => {
    const { status } = await visitor();
    await paySession(rig, idIn(await status()));
    const asked = vi.spyOn(shared.checkout.sessions, 'retrieve');
    for (let i = 0; i < 4; i += 1) expect(await status()).toEqual(PROCESSING);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('a user who asks without end: Stripe is not asked above the limit, and no session is made', async () => {
    const { signup, status } = await visitor();
    await status();
    const asked = vi.spyOn(shared.checkout.sessions, 'retrieve');
    const answers: Record<string, unknown>[] = [];
    for (let i = 0; i < STRIPE_ASKS_PER_MINUTE + 5; i += 1) answers.push(await status());
    expect(asked.mock.calls.length).toBeLessThan(STRIPE_ASKS_PER_MINUTE);
    expect(answers.at(-1)).toEqual(WAITING);
    expect(sessionsOf(signup.id)).toHaveLength(1);
    // Another user is not held up.
    expect(await (await visitor()).status()).toHaveProperty('checkoutUrl');
  }, 60_000);
});

describe('a paid signup whose workspace cannot be made', () => {
  const told = (signupId: string) =>
    platformSql(
      `select params, resolved_at is not null as resolved from platform.alerts
        where key = $1 order by first_seen_at`,
      [`billing_unprovisioned:${signupId}`],
    );
  const forget = (signupId: string) =>
    platformSql('delete from platform.alerts where subject_id = $1', [signupId]);

  it('another workspace took its address: staff are told, and it is made once that is free', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    const other = await createTestTenant({ subdomain: signup.subdomain });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const event = await sessionEvent(rig, id);
    // However often it fails: one alert.
    for (let i = 0; i < 2; i += 1) expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    const params = {
      signupId: signup.id,
      subscriptionId: subscription,
      invoiceId: sessionAt(rig, id).invoice ?? 'none',
      reason: 'address_taken',
    };
    expect(await told(signup.id)).toEqual([{ params, resolved: false }]);
    expect(JSON.stringify(quiet.mock.calls)).not.toContain(signup.email);
    expect(await status()).toEqual({ ...WAITING, status: 'paid' });
    await platformSql('update platform.tenants set subdomain = $2 where id = $1::uuid', [
      other.tenantId,
      `${signup.subdomain}x`,
    ]);
    await platformSql('delete from platform.tenant_domains where tenant_id = $1::uuid', [
      other.tenantId,
    ]);
    expect(await rig.post(event)).toBe(200);
    expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
    expect(await told(signup.id)).toEqual([{ params, resolved: true }]);
    await forget(signup.id);
  });

  it('nothing failed and it is not there all the same: the event is not done, and staff are told', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    const event = await sessionEvent(rig, id);
    await expect(onBillingEvent(event, { ...rig.deps, onPaid: async () => {} })).rejects.toThrow(
      'is not made yet',
    );
    expect(await told(signup.id)).toMatchObject([
      { params: { reason: 'failed' }, resolved: false },
    ]);
    expect(await rig.post(event)).toBe(200);
    expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
    expect(await told(signup.id)).toMatchObject([{ resolved: true }]);
    await forget(signup.id);
  });

  it('another delivery makes it just before staff are told: no alert stays open', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    await paySession(rig, id);
    const [failed, good] = [await sessionEvent(rig, id), await sessionEvent(rig, id)];
    const api = platformApi();
    const platform: typeof api = {
      ...api,
      billing_unprovisioned: async (...args) => {
        if (args[1]) expect(await rig.post(good)).toBe(200);
        return api.billing_unprovisioned(...args);
      },
    };
    const onPaid = () => Promise.reject(new Error('no workspace'));
    await expect(onBillingEvent(failed, { ...rig.deps, platform, onPaid })).rejects.toThrow(
      'no workspace',
    );
    expect(await tenantOf(signup.id)).toBeTruthy();
    expect(await told(signup.id)).toMatchObject([{ resolved: true }]);
    // Stripe sends the failed one again: it is done, and stays open for no alert rule to find.
    expect(await rig.post(failed)).toBe(200);
    await forget(signup.id);
  });

  it('status makes it while its payment is still on its way: nothing is attached before that', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    Object.assign(sessionAt(rig, id), { payment_status: 'unpaid' });
    // Marked paid without it, by hand say.
    await platformApi().signup_mark_paid(signup.id);
    expect(await status()).toEqual({ ...WAITING, status: 'paid' });
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
    expect(await status()).toMatchObject({ status: 'provisioned' });
    const tenantId = await tenantOf(signup.id);
    expect(await currentOf(tenantId)).toEqual([]);
    Object.assign(sessionAt(rig, id), { payment_status: 'paid' });
    const arrived = 'checkout.session.async_payment_succeeded';
    expect(await rig.post(await sessionEvent(rig, id, arrived))).toBe(200);
    expect(await currentOf(tenantId)).toEqual([subscription]);
  });

  it('status makes it, and no event comes any more: the subscription is attached all the same', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { ...rig.deps, onPaid: () => Promise.reject(new Error('no workspace')) };
    const event = await sessionEvent(rig, id);
    await expect(onBillingEvent(event, failing)).rejects.toThrow('no workspace');
    expect(await told(signup.id)).toMatchObject([
      { params: { reason: 'failed' }, resolved: false },
    ]);
    expect(await status()).toEqual({ ...WAITING, status: 'paid' });
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
    expect(await status()).toMatchObject({ status: 'provisioned' });
    expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
    expect(await told(signup.id)).toMatchObject([{ resolved: true }]);
    // The event after all: done, and nothing is attached twice.
    expect(await rig.post(event)).toBe(200);
    expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
    await forget(signup.id);
  });

  it('status makes it and Stripe cannot be asked for the subscription: staff go on being told', async () => {
    const { signup, status } = await visitor();
    const id = idIn(await status());
    const subscription = await paySession(rig, id);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { ...rig.deps, onPaid: () => Promise.reject(new Error('no workspace')) };
    const event = await sessionEvent(rig, id);
    await expect(onBillingEvent(event, failing)).rejects.toThrow('no workspace');
    await status();
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
    vi.spyOn(shared.subscriptions, 'retrieve').mockRejectedValueOnce(serverError());
    expect(await status()).toMatchObject({ status: 'provisioned' });
    const tenantId = await tenantOf(signup.id);
    // Paid for, and no subscription here: nobody else would say so.
    expect(await currentOf(tenantId)).toEqual([]);
    expect(await told(signup.id)).toMatchObject([{ resolved: false }]);
    expect(await rig.post(event)).toBe(200);
    expect(await currentOf(tenantId)).toEqual([subscription]);
    expect(await told(signup.id)).toMatchObject([{ resolved: true }]);
    await forget(signup.id);
  });
});

describe('two paid sessions of one signup', () => {
  /** Two sessions, as the server before made them, both paid; no event delivered. */
  async function paidTwice() {
    const { signup } = await visitor();
    const ids = [await straySession(rig, signup), await straySession(rig, signup)];
    const subs = [await paySession(rig, ids[0] as string), await paySession(rig, ids[1] as string)];
    return { signup, ids, subs };
  }

  it.each([
    ['the first one', 0],
    ['the second one', 1],
  ])(
    'the event of %s comes first: that one is kept, the other cancelled once',
    async (_, first) => {
      const { signup, ids, subs } = await paidTwice();
      const other = 1 - first;
      const events = [
        await sessionEvent(rig, ids[first] as string),
        await sessionEvent(rig, ids[other] as string),
      ];
      const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
      const lines: string[] = [];
      for (const method of ['log', 'info', 'warn', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          lines.push(JSON.stringify(args));
        });
      }
      for (const event of events) expect(await rig.post(event)).toBe(200);
      const tenantId = await tenantOf(signup.id);
      workspaces.push(tenantId);
      const [kept, second] = [subs[first] as string, subs[other] as string];
      expect(await currentOf(tenantId)).toEqual([kept]);
      expect((await subscriptionsOf(tenantId)).map((r) => r.stripe_subscription_id)).toEqual([
        kept,
      ]);
      expect(cancel.mock.calls.map((c) => c[0])).toEqual([second]);
      expect(subscriptionAt(rig, second).status).toBe('canceled');
      expect(subscriptionAt(rig, kept).status).toBe('active');
      // The trace names the workspace the signup became; ids and a state, nothing else.
      const traces = await tracesOf(tenantId);
      expect(traces).toEqual([
        {
          key: `billing_duplicate:${second}`,
          code: 'billing_duplicate',
          subject_kind: 'tenant',
          subject_id: tenantId,
          params: {
            tenantId,
            keptSubscriptionId: kept,
            duplicateSubscriptionId: second,
            invoiceId: sessionAt(rig, ids[other] as string).invoice,
            kind: 'second_checkout',
            state: 'cancelled',
          },
          resolved: false,
        },
      ]);
      const audit = await auditOf(tenantId);
      const cancelled = audit.filter((r) => r.action === 'billing.duplicate_cancelled');
      expect(cancelled).toHaveLength(1);
      expect(await workspacesOf(signup)).toBe(1);

      // Both again, and in events of their own: nothing more.
      const before = await everythingOf(tenantId);
      for (const event of events) {
        expect(await rig.post(event)).toBe(200);
        expect(await rig.post({ ...event, id: `${event.id}_again` })).toBe(200);
      }
      expect(await everythingOf(tenantId)).toEqual(before);
      expect(cancel).toHaveBeenCalledTimes(1);
      const text = [...lines, JSON.stringify(traces), JSON.stringify(cancelled)].join('\n');
      expect(text).not.toContain(signup.email);
      expect(text).not.toMatch(/sk_test|whsec|card|cus_/);
    },
  );

  it('both events at the same moment: one workspace, one subscription', async () => {
    const { signup, ids, subs } = await paidTwice();
    const events = await Promise.all(ids.map((id) => sessionEvent(rig, id)));
    await Promise.all(events.map((event) => rig.post(event)));
    // One that lost a race is answered with a failure and comes again.
    for (const event of events) expect(await rig.post(event)).toBe(200);
    const tenantId = await tenantOf(signup.id);
    workspaces.push(tenantId);
    const current = await currentOf(tenantId);
    expect(current).toHaveLength(1);
    expect(subs.filter((id) => subscriptionAt(rig, id).status !== 'canceled')).toEqual(current);
    expect(await tracesOf(tenantId)).toHaveLength(1);
    expect(await workspacesOf(signup)).toBe(1);
  });

  it('the cancel fails: the event is delivered again and makes it good', async () => {
    const { signup, ids, subs } = await paidTwice();
    expect(await rig.post(await sessionEvent(rig, ids[0] as string))).toBe(200);
    const tenantId = await tenantOf(signup.id);
    workspaces.push(tenantId);
    vi.spyOn(rig.stripe.subscriptions, 'cancel').mockRejectedValueOnce(serverError());
    const event = await sessionEvent(rig, ids[1] as string);
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    expect((await tracesOf(tenantId))[0]?.params).toMatchObject({ state: 'not_cancelled_yet' });
    expect(await rig.post(event)).toBe(200);
    expect(subscriptionAt(rig, subs[1] as string).status).toBe('canceled');
    expect((await tracesOf(tenantId)).map((r) => r.params)).toEqual([
      expect.objectContaining({ state: 'cancelled' }),
    ]);
  });

  it('the paid invoice of the second one comes before its session: cancelled once all the same', async () => {
    const { signup } = await visitor();
    const first = await straySession(rig, signup);
    const second = await straySession(rig, signup);
    const kept = await paySession(rig, first);
    expect(await rig.post(await sessionEvent(rig, first))).toBe(200);
    const tenantId = await tenantOf(signup.id);
    workspaces.push(tenantId);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    // The stand-in delivers in Stripe's order: subscription created, invoice paid, session completed.
    await rig.mock.pay(second);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await currentOf(tenantId)).toEqual([kept]);
    expect(await tracesOf(tenantId)).toHaveLength(1);
    const audit = await auditOf(tenantId);
    expect(audit.filter((r) => r.action === 'billing.duplicate_cancelled')).toHaveLength(1);
  });
});
