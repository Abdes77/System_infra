// TUI08S12a: a workspace is never charged twice for one checkout.
//   1. Prevention (`createTenantCheckout`, src/billing/open-checkout.ts): at most one session of a
//      workspace can be paid at any time, however many tabs, requests and servers ask.
//   2. The net (`attachTenantCheckout`, src/billing/events.ts): a second paid subscription that
//      gets through all the same is cancelled once, with an audit row and a trace for staff.
// Stripe is the stand-in of tools/stripe-mock, no live call. The stand-in has no idempotency keys
// for sessions, so they are added on the rig's own client, as Stripe documents them: a key answers
// its first answer again, an error of the server too, and refuses other parameters.
import { AUDIT_LOG_SOURCE, type AuthDb, authDb, OUTBOX_SOURCE, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkoutParams,
  createTenantCheckout,
  onBillingEvent,
  priceOf,
  TenantCheckoutError,
  WorkspaceClosedError,
} from '../../src/billing/index.ts';
import {
  EVENT_OVERDUE_SECONDS,
  PAGE_LIFE_SECONDS,
  PAGE_STEP_SECONDS,
} from '../../src/billing/open-checkout.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  subscriptionsOf,
  type TrialTenant,
  testPlan,
  trialTenant,
} from './support.ts';

type Session = Stripe.Checkout.Session;

let rig: BillingRig;
let offerId = '';
const plans = { one: '', two: '' };
const tenants: string[] = [];

/** Keys of `sessions.create` and what each answered first; `withKeys` false: Stripe without keys. */
const keys = new Map<string, Promise<Session>>();
let withKeys = true;
/** Failures the next calls of `sessions.create` meet at Stripe, in order. */
const createFaults: Error[] = [];
const usedKeys: string[] = [];
/** What each key was first used with. */
const paramsOf = new Map<string, string>();

const allSessions = (): Session[] => [...rig.mock.state.sessions.values()] as unknown as Session[];
const stored = (id: string): Session => {
  const session = allSessions().find((s) => s.id === id);
  if (!session) throw new Error(`no session ${id}`);
  return session;
};
const serverError = () =>
  new rig.stripe.errors.StripeAPIError({
    type: 'api_error',
    message: 'stand-in: Stripe failed',
    statusCode: 500,
  } as never);

/** Gives the rig's client the keys of `sessions.create`, and watches `sessions.expire`. */
function completeTheStandIn(): void {
  const { sessions } = rig.stripe.checkout;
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
    if (key) usedKeys.push(key);
    if (!key || !withKeys) return answer();
    const asked = JSON.stringify(params);
    if ((paramsOf.get(key) ?? asked) !== asked) {
      return Promise.reject(
        new rig.stripe.errors.StripeIdempotencyError({
          type: 'idempotency_error',
          message: 'Keys for idempotent requests can only be used with the same parameters.',
          statusCode: 400,
        } as never),
      );
    }
    paramsOf.set(key, asked);
    const known = keys.get(key) ?? answer();
    keys.set(key, known);
    return known;
  }) as never);
  vi.spyOn(sessions, 'expire');
}

const expired = (): string[] =>
  vi.mocked(rig.stripe.checkout.sessions.expire).mock.calls.map((c) => String(c[0]));

async function tenant(): Promise<TrialTenant> {
  const t = await trialTenant(rig, offerId, 5);
  tenants.push(t.tenantId);
  return t;
}

/** `billing.checkout` of the workspace, as the procedure calls it. */
const checkout = (t: TrialTenant, seats = 1, planKey = plans.one, deps = {}) =>
  createTenantCheckout(
    {
      tenantId: t.tenantId,
      planKey,
      seats,
      email: t.ownerEmail,
      successUrl: `https://${t.host}/billing?checkout=done`,
      cancelUrl: `https://${t.host}/billing`,
      seatsInUse: async () => 1,
    },
    { stripe: rig.stripe, ...deps },
  );

/** The code a refused checkout answers with. */
async function refusal(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => new Error('it was not refused'),
    (e: unknown) => e,
  );
  if (!(error instanceof TenantCheckoutError)) throw error;
  return error.refusal.kind === 'validation' ? error.refusal.code : error.refusal.kind;
}

const sessionsOf = (tenantId: string): Session[] =>
  allSessions().filter((s) => s.metadata?.tenantId === tenantId);
/** The sessions of the workspace that a browser with their address could still pay. */
const payable = (tenantId: string): string[] =>
  sessionsOf(tenantId)
    .filter((s) => s.status === 'open')
    .map((s) => s.id);

/** Pays a session on the stand-in; its webhooks are held back unless `deliverAll`. */
async function pay(id: string, deliverAll = false): Promise<string> {
  expect(stored(id).status, 'only an open session can be paid').toBe('open');
  if (deliverAll) await rig.mock.pay(id);
  else await rig.hold(() => rig.mock.pay(id));
  return stored(id).subscription as string;
}

/** The event Stripe sends for a paid session (a new event id each time). */
async function completed(id: string): Promise<Stripe.Event> {
  const session = await rig.stripe.checkout.sessions.retrieve(id);
  return buildEvent('checkout.session.completed', session) as unknown as Stripe.Event;
}
const deliver = async (event: unknown): Promise<number> => (await rig.post(event)).status;

/** A session made past `billing.checkout`, as one handed out before this step was. */
async function strayCheckout(t: TrialTenant, customer?: string): Promise<string> {
  const session = await rig.stripe.checkout.sessions.create(
    checkoutParams({
      tenantId: t.tenantId,
      seats: 1,
      successUrl: 'https://x.erp.test/',
      cancelUrl: 'https://x.erp.test/',
      email: t.ownerEmail,
      priceId: await priceOf(rig.stripe, plans.one),
      ...(customer ? { customer } : {}),
    }),
  );
  return session.id;
}

const allSubscriptions = (): Stripe.Subscription[] =>
  [...rig.mock.state.subscriptions.values()] as unknown as Stripe.Subscription[];
const atStripe = (id: string): Stripe.Subscription => {
  const sub = allSubscriptions().find((s) => s.id === id);
  if (!sub) throw new Error(`no subscription ${id}`);
  return sub;
};
const customerAt = (id: string) => atStripe(id).customer as string;
/** Every subscription of the workspace that goes on charging at Stripe. */
const charging = (tenantId: string): string[] =>
  allSubscriptions()
    .filter((s) => s.metadata.tenantId === tenantId && s.status !== 'canceled')
    .map((s) => s.id);

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The traces of a workspace, as `alerts.list` reads them. */
const traces = (tenantId: string) =>
  platformSql(
    `select key, rule, code, severity, subject_kind, params, resolved_at is not null as resolved
       from platform.alerts where subject_id = $1 order by first_seen_at`,
    [tenantId],
  );
const audits = (tenantId: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select detail, object_kind, object_id, actor_user_id, actor_staff_id
         from ${AUDIT_LOG_SOURCE} a where action = 'billing.duplicate_cancelled'`,
    );
    await c.query('commit');
    return rows;
  });

const events = (tenantId: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select payload from ${OUTBOX_SOURCE} o where topic = 'billing.duplicate_cancelled'`,
    );
    await c.query('commit');
    return rows;
  });

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plans.one = await testPlan(rig, 'onceone', { unitAmount: 2000 });
  plans.two = await testPlan(rig, 'oncetwo', { unitAmount: 3000 });
  offerId = await cardlessOffer();
}, 60_000);
beforeEach(() => {
  vi.restoreAllMocks();
  keys.clear();
  paramsOf.clear();
  usedKeys.length = 0;
  createFaults.length = 0;
  withKeys = true;
  completeTheStandIn();
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [tenants]);
  await rig?.close();
});

describe('one open session per workspace', () => {
  it('two tabs, one after the other: the second gets the same session, and it is paid once', async () => {
    const t = await tenant();
    const first = await checkout(t);
    const second = await checkout(t);
    expect(second).toEqual(first);
    expect(payable(t.tenantId)).toEqual([first.id]);
    expect(sessionsOf(t.tenantId)).toHaveLength(1);

    const subscription = await pay(first.id, true);
    expect(await refusal(checkout(t))).toBe('has_subscription');
    expect(payable(t.tenantId)).toEqual([]);
    expect(charging(t.tenantId)).toEqual([subscription]);
  });

  it('two requests at the same moment make one session', async () => {
    const t = await tenant();
    const answers = await Promise.all([checkout(t), checkout(t), checkout(t)]);
    expect(new Set(answers.map((a) => a.url)).size).toBe(1);
    expect(payable(t.tenantId)).toEqual([answers[0]?.id]);
    expect(sessionsOf(t.tenantId)).toHaveLength(1);
  });

  it('two requests at the same moment, and Stripe makes two sessions: one is handed out, the other is dead', async () => {
    // The rule does not rest on the key: the stored session alone decides (two servers).
    withKeys = false;
    const t = await tenant();
    const answers = await Promise.all([checkout(t), checkout(t)]);
    expect(answers[1]).toEqual(answers[0]);
    expect(payable(t.tenantId)).toEqual([answers[0]?.id]);
  });

  it('the same request is still being answered at Stripe (409): asked again with the same key', async () => {
    const t = await tenant();
    const { sessions } = rig.stripe.checkout;
    vi.mocked(sessions.create).mockRejectedValueOnce(
      new rig.stripe.errors.StripeIdempotencyError({
        type: 'idempotency_error',
        code: 'idempotency_key_in_use',
        message: 'There is currently another in-progress request using this key.',
        statusCode: 409,
      } as never),
    );
    const { id } = await checkout(t);
    expect(payable(t.tenantId)).toEqual([id]);
    const asked = vi.mocked(sessions.create).mock.calls.map((c) => c[1]?.idempotencyKey);
    expect(asked).toHaveLength(2);
    expect(new Set(asked).size).toBe(1);
  });

  it('two requests at the same moment for other seats: one session can be paid', async () => {
    const t = await tenant();
    const answers = await Promise.all([checkout(t, 1), checkout(t, 2)]);
    const open = payable(t.tenantId);
    expect(open).toHaveLength(1);
    expect(answers.map((a) => a.id)).toContain(open[0]);
  });

  it('paid but the event is not here yet: refused with payment_processing, no second session', async () => {
    const t = await tenant();
    const { id } = await checkout(t);
    const subscription = await pay(id);
    expect(await subscriptionsOf(t.tenantId)).toEqual([]);
    expect(await refusal(checkout(t))).toBe('payment_processing');
    expect(await refusal(checkout(t, 2, plans.two))).toBe('payment_processing');
    expect(sessionsOf(t.tenantId)).toHaveLength(1);
    // The procedure answers the reason a page can show.
    const app = testApp().as(await signInAs(t.ownerEmail, t.host), t.host);
    const answer = await app.call('billing.checkout', { planKey: plans.one, seats: 1 });
    expect(answer.status).toBe(422);
    expect(answer.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'subscription', code: 'payment_processing' }] },
    });
    // The event arrives: the workspace has its subscription.
    expect(await deliver(await completed(id))).toBe(200);
    expect(await refusal(checkout(t))).toBe('has_subscription');
    expect(charging(t.tenantId)).toEqual([subscription]);
  });

  it('paid while the session is being expired: refused, no second session', async () => {
    const t = await tenant();
    const { id } = await checkout(t);
    vi.mocked(rig.stripe.checkout.sessions.expire).mockImplementationOnce((async () => {
      await pay(id);
      throw new rig.stripe.errors.StripeInvalidRequestError({
        type: 'invalid_request_error',
        message: 'Only Checkout Sessions with a status in ["open"] can be expired.',
        statusCode: 400,
      } as never);
    }) as never);
    expect(await refusal(checkout(t, 2))).toBe('payment_processing');
    expect(sessionsOf(t.tenantId)).toHaveLength(1);
  });

  it('paid and the event never comes: after ten minutes the payment is attached from here', async () => {
    const t = await tenant();
    const { id } = await checkout(t);
    const subscription = await pay(id);
    atStripe(subscription).created -= EVENT_OVERDUE_SECONDS + 60;
    expect(await refusal(checkout(t))).toBe('has_subscription');
    expect(await subscriptionsOf(t.tenantId)).toEqual([
      expect.objectContaining({ stripe_subscription_id: subscription, status: 'active' }),
    ]);
    // The event after all: nothing changes, nothing is cancelled.
    expect(await deliver(await completed(id))).toBe(200);
    expect(charging(t.tenantId)).toEqual([subscription]);
    expect(await traces(t.tenantId)).toEqual([]);
  });

  it('a delayed payment that has not arrived after ten minutes: nothing is attached for it', async () => {
    const t = await tenant();
    const { id } = await checkout(t);
    const subscription = await pay(id);
    stored(id).payment_status = 'unpaid';
    atStripe(subscription).created -= EVENT_OVERDUE_SECONDS + 60;
    expect(await refusal(checkout(t))).toBe('payment_processing');
    expect(await subscriptionsOf(t.tenantId)).toEqual([]);
  });

  it('pays again after a subscription that ended, by bank debit: while it is on its way nothing else is sold', async () => {
    const t = await tenant();
    const ended = await pay((await checkout(t)).id, true);
    await rig.stripe.subscriptions.cancel(ended);
    const { id } = await checkout(t);
    const subscription = await pay(id);
    stored(id).payment_status = 'unpaid';
    atStripe(subscription).status = 'incomplete';
    // The customer is known by now; still a subscription whose first payment has not come gets no row.
    const event = buildEvent('customer.subscription.updated', atStripe(subscription));
    expect(await deliver(event)).toBe(200);
    expect(await subscriptionsOf(t.tenantId)).toEqual([
      expect.objectContaining({ stripe_subscription_id: ended, status: 'canceled' }),
    ]);
    expect(await refusal(checkout(t))).toBe('payment_processing');
    expect(await refusal(checkout(t, 2))).toBe('payment_processing');
    expect(payable(t.tenantId)).toEqual([]);
    // The debit bounced for good: the workspace is not shut out.
    atStripe(subscription).status = 'incomplete_expired';
    expect((await checkout(t)).id).not.toBe(id);
  });

  it('Stripe does not know the stored session, or no longer the subscription bought with it: a new one is sold', async () => {
    const t = await tenant();
    await checkout(t);
    await platformSql(
      `update platform.tenant_billing set checkout_session_id = 'cs_test_gone' where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    const { id } = await checkout(t);
    const subscription = await pay(id, true);
    await rig.stripe.subscriptions.cancel(subscription);
    rig.mock.state.subscriptions.delete(subscription);
    const next = await checkout(t);
    expect(next.id).not.toBe(id);
    expect(stored(next.id).status).toBe('open');
  });

  it('an expired session: a new one is made under a new key, for the same plan and seats too', async () => {
    const t = await tenant();
    const first = await checkout(t);
    Object.assign(stored(first.id), { status: 'expired', url: null });
    const second = await checkout(t);
    expect(second.id).not.toBe(first.id);
    expect(payable(t.tenantId)).toEqual([second.id]);
    expect(new Set(usedKeys).size).toBe(2);
    // One about to run out is not handed out again: it is expired and replaced.
    stored(second.id).expires_at = Math.floor(Date.now() / 1000) + 10;
    const third = await checkout(t);
    expect(third.id).not.toBe(second.id);
    expect(payable(t.tenantId)).toEqual([third.id]);
  });

  it('a payment page lives an hour, not a day: its address stays the same, and when it ran out the next click makes a new one', async () => {
    const t = await tenant();
    const now = () => Math.floor(Date.now() / 1000);
    const asked = now();
    const first = await checkout(t);
    const end = Number(stored(first.id).expires_at);
    expect(end).toBeGreaterThanOrEqual(asked + PAGE_LIFE_SECONDS);
    expect(end).toBeLessThanOrEqual(now() + PAGE_LIFE_SECONDS + PAGE_STEP_SECONDS);
    // Asked again while there is time to pay: the same page. With a few minutes left: a new one.
    stored(first.id).expires_at = now() + 15 * 60;
    expect((await checkout(t)).id).toBe(first.id);
    stored(first.id).expires_at = now() + 5 * 60;
    const second = await checkout(t);
    expect(second.id).not.toBe(first.id);
    expect(payable(t.tenantId)).toEqual([second.id]);
    // It ran out by itself: Stripe says so on the page, nobody can pay it, and the way back works.
    stored(second.id).expires_at = now() - 1;
    const pageOf = (id: string, init?: RequestInit) =>
      fetch(`${rig.mock.url}/checkout/${id}`, init);
    expect(await (await pageOf(second.id)).text()).toContain('has expired');
    expect((await pageOf(`${second.id}/pay`, { method: 'POST' })).status).toBe(400);
    const third = await checkout(t);
    expect(payable(t.tenantId)).toEqual([third.id]);
    await pay(third.id, true);
    expect(await refusal(checkout(t))).toBe('has_subscription');
  });

  it('a page that was made but never stored, asked for again when the end has moved on: a new one, no refusal of the key', async () => {
    // Stripe refuses one key with two ends, so the end is part of the key.
    const t = await tenant();
    const step = PAGE_STEP_SECONDS * 1000;
    const edge = Math.ceil(Date.now() / step) * step;
    // The clock of this process, which the stand-in shares; the database keeps its own.
    let at = edge - 1;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => at);
    try {
      const api = platformApi();
      const platform = {
        ...api,
        billing_checkout_store: () => Promise.reject(new Error('the database is gone')),
      };
      await expect(checkout(t, 1, plans.one, { platform })).rejects.toThrow('the database is gone');
      at = edge + 1000;
      const { id } = await checkout(t);
      expect(new Set(usedKeys).size).toBe(2);
      expect((await checkout(t)).id).toBe(id);
    } finally {
      clock.mockRestore();
    }
  });

  it('a subscription is attached while the session is made: a later purchase never gets that dead session', async () => {
    // Stripe answers the first key with the session as it was, `open`, for a day.
    const t = await tenant();
    const api = platformApi();
    const subscription = `sub_${newId()}`;
    const attachedMeanwhile = {
      ...api,
      billing_checkout_store: async (...args: Parameters<typeof api.billing_checkout_store>) => {
        await platformSql(
          `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
           values ($1::uuid, 'standard', $2::uuid, $3, 'active', 1) on conflict do nothing`,
          [newId(), t.tenantId, subscription],
        );
        return api.billing_checkout_store(...args);
      },
    };
    expect(await refusal(checkout(t, 1, plans.one, { platform: attachedMeanwhile }))).toBe(
      'has_subscription',
    );
    expect(payable(t.tenantId)).toEqual([]);
    await platformSql(
      `update auth.subscription set status = 'canceled' where stripe_subscription_id = $1`,
      [subscription],
    );
    const next = await checkout(t);
    expect(payable(t.tenantId)).toEqual([next.id]);
  });

  it.each(['unpaid', 'paused'] as const)(
    'a first payment that failed later and left its subscription %s does not shut the workspace out',
    async (status) => {
      const t = await tenant();
      const first = await checkout(t);
      const lost = await pay(first.id);
      stored(first.id).payment_status = 'unpaid';
      expect(await refusal(checkout(t))).toBe('payment_processing');
      atStripe(lost).status = status;
      const next = await checkout(t);
      const kept = await pay(next.id, true);
      expect((await subscriptionsOf(t.tenantId)).map((r) => r.stripe_subscription_id)).toEqual([
        kept,
      ]);
      // It is paid after all: money for a second subscription, cancelled at once.
      await rig.mock.renew(lost, 'paid');
      expect(charging(t.tenantId)).toEqual([kept]);
      expect((await traces(t.tenantId)).map((r) => r.params)).toEqual([
        expect.objectContaining({
          keptSubscriptionId: kept,
          duplicateSubscriptionId: lost,
          kind: 'second_checkout',
          state: 'cancelled',
        }),
      ]);
    },
  );

  it('Stripe fails between expire and create: the next try works and one session can be paid', async () => {
    const t = await tenant();
    const first = await checkout(t);
    createFaults.push(serverError());
    await expect(checkout(t, 2)).rejects.toMatchObject({ statusCode: 500 });
    expect(stored(first.id).status).toBe('expired');
    expect(payable(t.tenantId)).toEqual([]);
    // The failed key answers its 500 again, as at Stripe: the next try has a new key.
    const second = await checkout(t, 2);
    expect(payable(t.tenantId)).toEqual([second.id]);
    expect(await checkout(t, 2)).toEqual(second);
  });

  it('the database fails between create and store: that session was given to nobody, the next try gets it', async () => {
    const t = await tenant();
    const failing = {
      ...platformApi(),
      billing_checkout_store: async () => {
        throw new Error('the database went away');
      },
    };
    await expect(checkout(t, 1, plans.one, { platform: failing })).rejects.toThrow('went away');
    const second = await checkout(t);
    expect(payable(t.tenantId)).toEqual([second.id]);
    expect(sessionsOf(t.tenantId)).toHaveLength(1);
  });

  it('another plan or other seats the second time: the session before is expired, one can be paid', async () => {
    const t = await tenant();
    const first = await checkout(t, 1);
    const seats = await checkout(t, 2);
    expect(stored(first.id).status).toBe('expired');
    expect(payable(t.tenantId)).toEqual([seats.id]);
    const plan = await checkout(t, 2, plans.two);
    expect(stored(seats.id).status).toBe('expired');
    expect(payable(t.tenantId)).toEqual([plan.id]);
    // Back to the first choice: a new session, never the expired one of that choice.
    const again = await checkout(t, 1);
    expect([first.id, seats.id, plan.id]).not.toContain(again.id);
    expect(payable(t.tenantId)).toEqual([again.id]);
  });

  it('a workspace without a customer, and the same one with a customer after its subscription ended', async () => {
    const t = await tenant();
    const first = await checkout(t);
    expect(stored(first.id).customer).toBeNull();
    expect(stored(first.id).customer_email).toBe(t.ownerEmail);
    expect(await checkout(t)).toEqual(first);
    const subscription = await pay(first.id, true);
    await rig.stripe.subscriptions.cancel(subscription);
    expect((await subscriptionsOf(t.tenantId))[0]).toMatchObject({ status: 'canceled' });

    // The stored session is complete and its purchase over: the workspace can buy again.
    const second = await checkout(t);
    expect(second.id).not.toBe(first.id);
    expect(stored(second.id).customer).toBe(customerAt(subscription));
    expect(stored(second.id).customer_email).toBeNull();
    expect(await checkout(t)).toEqual(second);
    const other = await checkout(t, 2);
    expect(payable(t.tenantId)).toEqual([other.id]);
  });

  it('a workspace of another tenant is never touched', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const theirs = await checkout(b);
    await checkout(a);
    await checkout(a, 2);
    expect(payable(b.tenantId)).toEqual([theirs.id]);
    // Even were B's session stored for A: it is neither handed to A nor expired.
    await platformSql(
      'update platform.tenant_billing set checkout_session_id = $2 where tenant_id = $1::uuid',
      [a.tenantId, theirs.id],
    );
    const mine = await checkout(a, 3);
    expect(mine.id).not.toBe(theirs.id);
    expect(stored(mine.id).metadata).toEqual({
      tenantId: a.tenantId,
      planKey: plans.one,
      priceId: await priceOf(rig.stripe, plans.one),
    });
    expect(expired()).not.toContain(theirs.id);
    expect(payable(b.tenantId)).toEqual([theirs.id]);
    expect(await checkout(b)).toEqual(theirs);
  });
});

describe('a workspace that is closed', () => {
  const setStatus = (t: TrialTenant, status: 'closed' | 'active') =>
    platformSql(
      `update platform.tenants set status = $2, closed_at = case when $2 = 'closed' then now() end
        where id = $1::uuid`,
      [t.tenantId, status],
    );

  it('gets no page, and not the stored one either: nobody is told that he paid', async () => {
    const t = await tenant();
    const { id } = await checkout(t);
    await setStatus(t, 'closed');
    const calls = vi.mocked(rig.stripe.checkout.sessions.create).mock.calls.length;
    await expect(checkout(t)).rejects.toThrow(WorkspaceClosedError);
    // Also one whose page was paid a moment ago.
    await pay(id);
    await expect(checkout(t)).rejects.toThrow(WorkspaceClosedError);
    expect(vi.mocked(rig.stripe.checkout.sessions.create).mock.calls).toHaveLength(calls);
    await setStatus(t, 'active');
    expect(await refusal(checkout(t))).toBe('payment_processing');
  });

  it('is answered as closed before anything else: also with a subscription, or a plan that is not there', async () => {
    const t = await tenant();
    await pay((await checkout(t)).id, true);
    expect(await refusal(checkout(t))).toBe('has_subscription');
    await setStatus(t, 'closed');
    await expect(checkout(t)).rejects.toThrow(WorkspaceClosedError);
    await expect(checkout(t, 1, 'no-such-plan')).rejects.toThrow(WorkspaceClosedError);
  });

  it('closed while its page is made: NOT_FOUND without an address, one page only, and that is expired', async () => {
    const t = await tenant();
    const app = testApp().as(await signInAs(t.ownerEmail, t.host), t.host);
    vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
    const made = await closedDuring(t, () =>
      app.call('billing.checkout', { planKey: plans.one, seats: 1 }),
    );
    expect(made.status).toBe(404);
    expect(made.data).toMatchObject({ code: 'NOT_FOUND' });
    expect(JSON.stringify(made.data)).not.toContain('http');
    expect(sessionsOf(t.tenantId).map((s) => s.status)).toEqual(['expired']);
    expect(payable(t.tenantId)).toEqual([]);
  });

  /** Runs `call`; the workspace is closed when Stripe has made the page and nobody stored it yet. */
  async function closedDuring<T>(t: TrialTenant, call: () => Promise<T>): Promise<T> {
    // The procedure has a client of its own, so the method of them all.
    const ofAll = Object.getPrototypeOf(rig.stripe.checkout.sessions);
    const create = ofAll.create;
    const spy = vi.spyOn(ofAll, 'create').mockImplementation(async function (
      this: unknown,
      ...args: unknown[]
    ) {
      const session = await create.apply(this, args);
      await setStatus(t, 'closed');
      return session;
    });
    try {
      return await call();
    } finally {
      spy.mockRestore();
    }
  }
});

describe('the net: a second paid subscription', () => {
  /** A workspace with a paid subscription, and a second session of it, paid; its events are held. */
  async function paidTwice(sameCustomer = false) {
    const t = await tenant();
    const early = sameCustomer ? null : await strayCheckout(t);
    const kept = await pay((await checkout(t)).id, true);
    const stray = early ?? (await strayCheckout(t, customerAt(kept)));
    const second = await pay(stray);
    return { t, kept, second, event: await completed(stray), invoice: stored(stray).invoice };
  }

  it.each([
    ['another', false],
    ['the same', true],
  ])(
    'of %s customer is cancelled once, with one audit row and one trace, however often its event comes',
    async (_, sameCustomer) => {
      const { t, kept, second, event, invoice } = await paidTwice(sameCustomer);
      const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
      expect(await deliver(event)).toBe(200);
      // The same event again, and another event of the same session.
      expect(await deliver(event)).toBe(200);
      expect(await deliver({ ...event, id: `evt_${newId()}` })).toBe(200);

      expect(cancel.mock.calls.map((c) => c[0])).toEqual([second]);
      expect(charging(t.tenantId)).toEqual([kept]);
      expect(await subscriptionsOf(t.tenantId)).toEqual([
        expect.objectContaining({ stripe_subscription_id: kept, status: 'active' }),
      ]);
      expect(await audits(t.tenantId)).toEqual([
        {
          detail: {
            keptSubscriptionId: kept,
            cancelledSubscriptionId: second,
            invoiceId: invoice,
            kind: 'second_checkout',
            outcome: 'cancelled',
          },
          object_kind: 'tenant',
          object_id: t.tenantId,
          actor_user_id: null,
          actor_staff_id: null,
        },
      ]);
      // Ids and a state, nothing else: no address, amount or card data.
      expect(await traces(t.tenantId)).toEqual([
        {
          key: `billing_duplicate:${second}`,
          rule: 'billing_duplicate',
          code: 'billing_duplicate',
          severity: 'warning',
          subject_kind: 'tenant',
          params: {
            tenantId: t.tenantId,
            keptSubscriptionId: kept,
            duplicateSubscriptionId: second,
            invoiceId: invoice,
            kind: 'second_checkout',
            state: 'cancelled',
          },
          resolved: false,
        },
      ]);
    },
  );

  it('the cancel fails: the trace says not cancelled yet, and the next delivery makes it good', async () => {
    const { t, kept, second, event } = await paidTwice();
    const cancel = vi
      .spyOn(rig.stripe.subscriptions, 'cancel')
      .mockRejectedValueOnce(serverError());
    // Stripe delivers an event again until the answer is a success.
    expect(await deliver(event)).toBeGreaterThanOrEqual(500);
    expect(charging(t.tenantId).sort()).toEqual([kept, second].sort());
    expect(await traces(t.tenantId)).toEqual([
      expect.objectContaining({
        severity: 'critical',
        resolved: false,
        code: 'billing_duplicate',
        params: expect.objectContaining({
          duplicateSubscriptionId: second,
          kind: 'second_checkout',
          state: 'not_cancelled_yet',
        }),
      }),
    ]);
    expect(await audits(t.tenantId)).toEqual([]);

    expect(await deliver(event)).toBe(200);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(charging(t.tenantId)).toEqual([kept]);
    expect((await audits(t.tenantId)).map((r) => r.detail)).toEqual([
      expect.objectContaining({ cancelledSubscriptionId: second, kind: 'second_checkout' }),
    ]);
    expect(await traces(t.tenantId)).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'billing_duplicate',
        params: expect.objectContaining({ kind: 'second_checkout', state: 'cancelled' }),
      }),
    ]);
  });

  it('two sessions paid and delivered at the same moment: one is kept, the other cancelled', async () => {
    const t = await tenant();
    const ids = [await strayCheckout(t), await strayCheckout(t)];
    const paid: string[] = [];
    for (const id of ids) paid.push(await pay(id));
    const events = await Promise.all(ids.map(completed));
    await Promise.all(events.map(deliver));
    // A delivery that lost a race is answered with a failure and comes again.
    for (const event of events) expect(await deliver(event)).toBe(200);
    const rows = await subscriptionsOf(t.tenantId);
    expect(rows).toHaveLength(1);
    const kept = rows[0]?.stripe_subscription_id as string;
    expect(charging(t.tenantId)).toEqual([kept]);
    expect(atStripe(kept).status).toBe('active');
    const other = paid.find((id) => id !== kept);
    expect((await traces(t.tenantId)).map((r) => r.key)).toEqual([`billing_duplicate:${other}`]);
  });

  it('the other session is attached right after the look for another subscription: this one is cancelled all the same', async () => {
    const t = await tenant();
    const ids = [await strayCheckout(t), await strayCheckout(t)];
    const [kept, second] = [await pay(ids[0] as string), await pay(ids[1] as string)];
    const [first, event] = [await completed(ids[0] as string), await completed(ids[1] as string)];
    const db = authDb();
    let attached = false;
    const slow: AuthDb = {
      ...db,
      query: async (text, params) => {
        const rows = await db.query(text, params);
        if (!attached && text.includes('auth_subscription_seats')) {
          attached = true;
          expect(await deliver(first)).toBe(200);
        }
        return rows as never;
      },
    };
    await onBillingEvent(event, { stripe: rig.stripe, db: slow });
    expect(attached).toBe(true);
    expect(charging(t.tenantId)).toEqual([kept]);
    expect((await traces(t.tenantId)).map((r) => r.key)).toEqual([`billing_duplicate:${second}`]);
  });

  // The claim of an event (migration 0647) lets one run through; two are at work only when the second
  // takes over from a slow one, or beside a server of before the claims.
  it('one event worked on twice at the same moment: one audit row and one trace', async () => {
    const { t, kept, second, event } = await paidTwice();
    // Both deliveries have asked Stripe to cancel before either goes on to its audit row.
    const { subscriptions } = rig.stripe;
    const real = subscriptions.cancel.bind(subscriptions);
    let asked = 0;
    let open = () => {};
    const both = new Promise<void>((go) => {
      open = go;
    });
    let entered = () => {};
    const inside = new Promise<void>((go) => {
      entered = go;
    });
    vi.spyOn(subscriptions, 'cancel').mockImplementation((async (id: string) => {
      asked += 1;
      if (asked === 1) entered();
      if (asked === 2) open();
      await both;
      return real(id);
    }) as never);
    const slow = deliver(event);
    await inside;
    // While the first holds the event, a second delivery is told to come again and does nothing.
    expect(await deliver(event)).toBe(409);
    expect(asked).toBe(1);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.billing_event_claims set claimed_at = now() - interval '301 seconds'
          where event_id = $1`,
        [event.id],
      ),
    );
    // The first lost the event: it cannot say that it is done, so it is told to come again too.
    expect(await Promise.all([slow, deliver(event)])).toEqual([409, 200]);
    expect(await deliver(event)).toBe(200);
    expect(asked).toBe(2);
    expect(charging(t.tenantId)).toEqual([kept]);
    expect(await audits(t.tenantId)).toHaveLength(1);
    expect(await events(t.tenantId)).toEqual([
      {
        payload: expect.objectContaining({
          keptSubscriptionId: kept,
          cancelledSubscriptionId: second,
        }),
      },
    ]);
    expect(await traces(t.tenantId)).toHaveLength(1);
  });

  it('it fails after the audit row: the next delivery ends the trace and writes no second row', async () => {
    const { t, event } = await paidTwice();
    const api = platformApi();
    const failing = {
      ...api,
      billing_duplicate_settle: async () => {
        throw new Error('the database went away');
      },
    };
    await expect(onBillingEvent(event, { stripe: rig.stripe, platform: failing })).rejects.toThrow(
      'went away',
    );
    expect(await audits(t.tenantId)).toHaveLength(1);
    expect(await deliver(event)).toBe(200);
    expect(await audits(t.tenantId)).toHaveLength(1);
    expect(await events(t.tenantId)).toHaveLength(1);
    expect(await traces(t.tenantId)).toEqual([
      expect.objectContaining({ params: expect.objectContaining({ state: 'cancelled' }) }),
    ]);
  });

  it('the first subscription is never cancelled, whichever event comes first', async () => {
    // The second one's own event comes before its session's: it does not make it the workspace's.
    const { t, kept, second, event } = await paidTwice(true);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    const updated = buildEvent('customer.subscription.updated', atStripe(second));
    expect(await deliver(updated)).toBe(200);
    expect((await subscriptionsOf(t.tenantId)).map((r) => r.stripe_subscription_id)).toEqual([
      kept,
    ]);
    expect(await deliver(event)).toBe(200);
    expect(cancel.mock.calls.map((c) => c[0])).toEqual([second]);
    expect(charging(t.tenantId)).toEqual([kept]);

    // The kept one's session delivered again and again: never cancelled.
    const other = await tenant();
    const { id } = await checkout(other);
    const only = await pay(id);
    cancel.mockClear();
    const own = await completed(id);
    expect(await deliver(buildEvent('customer.subscription.updated', atStripe(only)))).toBe(200);
    for (const again of [own, own, { ...own, id: `evt_${newId()}` }]) {
      expect(await deliver(again)).toBe(200);
    }
    expect(cancel).not.toHaveBeenCalled();
    expect(charging(other.tenantId)).toEqual([only]);
    expect(await traces(other.tenantId)).toEqual([]);
  });

  // What the kept one is at Stripe decides, not what its row says: the row is `active` each time.
  it.each([
    ['active', true],
    ['trialing', true],
    ['past_due', true],
    ['unpaid', false],
    ['paused', false],
    ['incomplete_expired', false],
    ['canceled', false],
  ])('the kept subscription is %s at Stripe: the second is cancelled: %s', async (status, dead) => {
    const { t, kept, second, event } = await paidTwice(true);
    atStripe(kept).status = status as Stripe.Subscription.Status;
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    for (const again of [event, event, { ...event, id: `evt_${newId()}` }]) {
      expect(await deliver(again)).toBe(200);
    }
    // The kept one is never cancelled, whatever it is; one of the two charges, never both.
    expect(cancel.mock.calls.map((c) => c[0])).toEqual(dead ? [second] : []);
    expect(atStripe(kept).status).toBe(status);
    const current = (await subscriptionsOf(t.tenantId))
      .filter((r) => ['active', 'trialing', 'past_due'].includes(String(r.status)))
      .map((r) => r.stripe_subscription_id);
    expect(current).toEqual([dead ? kept : second]);
  });

  /** The subscription of `t` went unpaid, the workspace bought another, and its events came. */
  async function boughtAfterUnpaid() {
    const t = await tenant();
    const old = await pay((await checkout(t)).id, true);
    atStripe(old).status = 'unpaid';
    expect(await deliver(buildEvent('customer.subscription.updated', atStripe(old)))).toBe(200);
    const kept = await pay((await checkout(t)).id, true);
    expect(charging(t.tenantId).sort()).toEqual([old, kept].sort());
    return { t, old, kept };
  }
  const currentOf = async (tenantId: string) =>
    (await subscriptionsOf(tenantId))
      .filter((r) => ['active', 'trialing', 'past_due'].includes(String(r.status)))
      .map((r) => r.stripe_subscription_id);

  it.each(['customer.subscription.updated', 'invoice.paid'] as const)(
    'an unpaid subscription is paid after another was bought (%s): it is cancelled once, with a trace',
    async (type) => {
      const { t, old, kept } = await boughtAfterUnpaid();
      const sent = rig.held.length;
      await rig.hold(() => rig.mock.renew(old, 'paid'));
      const held = rig.held.slice(sent).map((p) => JSON.parse(p) as Stripe.Event);
      const event = held.find((e) => e.type === type);
      if (!event) throw new Error(`the stand-in sent no ${type}`);
      const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
      // The cancel fails: the event is delivered again, and not taken for done.
      cancel.mockRejectedValueOnce(serverError());
      expect(await deliver(event)).toBeGreaterThanOrEqual(500);
      expect((await traces(t.tenantId))[0]).toMatchObject({
        severity: 'critical',
        code: 'billing_duplicate_late',
        params: { kind: 'late_payment', state: 'not_cancelled_yet' },
      });
      for (const again of [event, event, ...held]) expect(await deliver(again)).toBe(200);
      expect(cancel.mock.calls.map((c) => c[0])).toEqual([old, old]);
      expect(charging(t.tenantId)).toEqual([kept]);
      expect(await currentOf(t.tenantId)).toEqual([kept]);
      expect((await audits(t.tenantId)).map((r) => r.detail)).toEqual([
        expect.objectContaining({ cancelledSubscriptionId: old, kind: 'late_payment' }),
      ]);
      expect(await traces(t.tenantId)).toEqual([
        expect.objectContaining({
          key: `billing_duplicate:${old}`,
          rule: 'billing_duplicate',
          code: 'billing_duplicate_late',
          severity: 'warning',
          resolved: false,
          params: expect.objectContaining({
            keptSubscriptionId: kept,
            duplicateSubscriptionId: old,
            kind: 'late_payment',
            state: 'cancelled',
          }),
        }),
      ]);
    },
  );

  it('an old event of a subscription that ended revives nothing and cancels nothing', async () => {
    const { t, old, kept } = await boughtAfterUnpaid();
    const stale = buildEvent('customer.subscription.updated', {
      ...atStripe(old),
      status: 'active',
    });
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    expect(await deliver(stale)).toBe(200);
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(t.tenantId)).toEqual([kept]);
    expect(await traces(t.tenantId)).toEqual([]);
  });

  it('an unpaid subscription is paid when the other one has ended at Stripe: it is the one again', async () => {
    const { t, old, kept } = await boughtAfterUnpaid();
    await rig.hold(() => rig.stripe.subscriptions.cancel(kept));
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    await rig.mock.renew(old, 'paid');
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(t.tenantId)).toEqual([old]);
    expect(await traces(t.tenantId)).toEqual([
      expect.objectContaining({
        resolved: true,
        params: expect.objectContaining({ state: 'kept' }),
      }),
    ]);
  });

  it('a paid subscription of another customer, when the first ended: staff are told, and its next payment beside a new one ends it', async () => {
    const { t, kept, second, event, invoice } = await paidTwice();
    await rig.stripe.subscriptions.cancel(kept);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    for (const again of [event, { ...event, id: `evt_${newId()}` }]) {
      expect(await deliver(again)).toBe(200);
    }
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(t.tenantId)).toEqual([]);
    expect(await traces(t.tenantId)).toEqual([
      {
        key: `billing_unattached:${second}`,
        rule: 'billing_unattached',
        code: 'billing_unattached',
        severity: 'critical',
        subject_kind: 'tenant',
        params: {
          tenantId: t.tenantId,
          subscriptionId: second,
          invoiceId: invoice,
          reason: 'other_customer',
        },
        resolved: false,
      },
    ]);
    // The workspace buys anew; the one nobody got charges again beside it, and is cancelled.
    const bought = await pay((await checkout(t)).id, true);
    await rig.mock.renew(second, 'paid');
    expect(cancel.mock.calls.map((c) => c[0])).toEqual([second]);
    expect(charging(t.tenantId)).toEqual([bought]);
    const ended = (await traces(t.tenantId)).map((r) => [r.code, r.resolved]);
    expect(ended).toEqual([
      ['billing_unattached', true],
      ['billing_duplicate', false],
    ]);
  });

  it('the kept subscription ended at Stripe and its event is not here: the paid one is attached, not cancelled', async () => {
    const { t, kept, second, event } = await paidTwice(true);
    await rig.hold(() => rig.stripe.subscriptions.cancel(kept));
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    expect(await deliver(event)).toBe(200);
    expect(cancel).not.toHaveBeenCalled();
    expect(charging(t.tenantId)).toEqual([second]);
    const rows = await subscriptionsOf(t.tenantId);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stripe_subscription_id: kept, status: 'canceled' }),
        expect.objectContaining({ stripe_subscription_id: second, status: 'active' }),
      ]),
    );
    expect(await traces(t.tenantId)).toEqual([
      expect.objectContaining({
        resolved: true,
        params: expect.objectContaining({ state: 'kept' }),
      }),
    ]);
  });

  it.each(['invoice.paid', 'customer.subscription.updated'] as const)(
    'the same, told by %s before its Checkout: it gets the row, and the alert is over',
    async (type) => {
      const { t, kept, second, invoice } = await paidTwice(true);
      await rig.hold(() => rig.stripe.subscriptions.cancel(kept));
      const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
      const paid = [...rig.mock.state.invoices.values()].find((one) => one.id === invoice);
      const { metadata } = atStripe(second);
      const details = { subscription: second, metadata };
      const parent = { type: 'subscription_details', subscription_details: details };
      expect(await deliver(buildEvent('invoice.paid', { ...paid, parent }))).toBe(200);
      if (type !== 'invoice.paid') {
        expect(await deliver(buildEvent(type, atStripe(second)))).toBe(200);
      }
      expect(cancel).not.toHaveBeenCalled();
      expect(charging(t.tenantId)).toEqual([second]);
      expect(await currentOf(t.tenantId)).toEqual([second]);
      expect(await traces(t.tenantId)).toEqual([
        expect.objectContaining({
          resolved: true,
          params: expect.objectContaining({ state: 'kept' }),
        }),
      ]);
    },
  );

  it('the kept subscription is paid while it is looked up: the older answer does not end it, and the other is cancelled', async () => {
    const { t, kept, second, event } = await paidTwice(true);
    atStripe(kept).status = 'unpaid';
    const { subscriptions } = rig.stripe;
    const retrieve = subscriptions.retrieve.bind(subscriptions);
    let paid = false;
    vi.spyOn(subscriptions, 'retrieve').mockImplementation((async (id: string) => {
      const answer = await retrieve(id);
      if (id === kept && !paid) {
        paid = true;
        atStripe(kept).status = 'active';
        const changed = buildEvent('customer.subscription.updated', atStripe(kept));
        expect(await deliver(changed)).toBe(200);
      }
      return answer;
    }) as never);
    expect(await deliver(event)).toBe(200);
    expect(paid).toBe(true);
    expect(charging(t.tenantId)).toEqual([kept]);
    expect(await currentOf(t.tenantId)).toEqual([kept]);
    expect((await traces(t.tenantId)).map((r) => r.params)).toEqual([
      expect.objectContaining({ duplicateSubscriptionId: second, state: 'cancelled' }),
    ]);
  });

  it('every other reason to ignore a session cancels nothing, and staff hear of one that charges', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const stray = await strayCheckout(a);
    const subA = await pay((await checkout(a)).id, true);
    const subB = await pay((await checkout(b)).id, true);
    const paidA = await pay(stray);
    const session = await rig.stripe.checkout.sessions.retrieve(stray);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    /** Applies the event of the session with `change` and answers why it was ignored. */
    const reasonOf = async (change: Partial<Session> = {}) => {
      warn.mockClear();
      const object = { ...session, ...change };
      const event = buildEvent('checkout.session.completed', object) as unknown as Stripe.Event;
      await onBillingEvent(event, { stripe: rig.stripe });
      return String(warn.mock.calls[0]?.[0] ?? '').split('not attached: ')[1] ?? null;
    };

    expect(await reasonOf({ payment_status: 'unpaid' })).toBeNull();
    expect(await reasonOf({ metadata: { tenantId: 'not-an-id' } })).toBe(
      'no tenant in its metadata',
    );
    expect(await reasonOf({ metadata: { tenantId: newId() } })).toBe('no open tenant');
    expect(await reasonOf({ subscription: null })).toBe('no subscription');
    expect(await reasonOf({ metadata: { tenantId: b.tenantId } })).toBe(
      'the subscription names another owner',
    );
    // B's row, though the subscription names A.
    const metadataB = atStripe(subB).metadata;
    atStripe(subB).metadata = { tenantId: a.tenantId };
    expect(await reasonOf({ subscription: subB })).toBe("another tenant's subscription");
    atStripe(subB).metadata = metadataB;
    // Nothing of A's charges so far.
    expect([...(await traces(a.tenantId)), ...(await traces(b.tenantId))]).toEqual([]);
    /** The one alert of A: about its paid subscription that nobody gets. */
    const told = async () =>
      (await traces(a.tenantId)).map((r) => [r.key, (r.params as { reason?: string }).reason]);
    // B's customer, while A has a current subscription of its own: still not ours to cancel.
    const customerA = customerAt(paidA);
    atStripe(paidA).customer = customerAt(subB);
    expect(await reasonOf()).toBe("another tenant's customer");
    const key = `billing_unattached:${paidA}`;
    expect(await told()).toEqual([[key, 'customer_of_another_workspace']]);
    atStripe(paidA).customer = customerA;
    const setStatus = (status: string) =>
      platformSql('update platform.tenants set status = $2 where id = $1::uuid', [
        a.tenantId,
        status,
      ]);
    await setStatus('closed');
    expect(await reasonOf()).toBe('no open tenant');
    expect(await told()).toEqual([[key, 'workspace_closed']]);
    await setStatus('active');
    // A's own subscription ended, so this one is no second subscription, but of another customer.
    await rig.stripe.subscriptions.cancel(subA);
    expect(await reasonOf()).toBe("not the tenant's customer");
    expect(await told()).toEqual([[key, 'other_customer']]);

    expect(cancel.mock.calls.map((c) => c[0])).toEqual([subA]);
    expect([atStripe(paidA).status, atStripe(subB).status]).toEqual(['active', 'active']);
    expect(await traces(b.tenantId)).toEqual([]);
    for (const t of [a, b]) expect(await audits(t.tenantId)).toEqual([]);
  });

  it('writes ids only to the log, the audit row and the trace', async () => {
    const lines: string[] = [];
    const { t, event } = await paidTwice();
    for (const method of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(JSON.stringify(args));
      });
    }
    expect(await deliver(event)).toBe(200);
    const text = [
      ...lines,
      JSON.stringify(await traces(t.tenantId)),
      JSON.stringify(await audits(t.tenantId)),
    ].join('\n');
    expect(text).toContain('not attached');
    expect(text).not.toContain(t.ownerEmail);
    expect(text).not.toMatch(/https?:|sk_test|whsec|card|cus_/);
  });
});
