// TUI08S12c, part 2: a payment event that could not be applied is applied when Stripe delivers it
// again, and an event applied twice changes what it changes once. For every kind of event of the
// table in src/billing/events.ts:
//   - delivered twice, one after the other and at the same moment: one effect;
//   - the server dies at any step, before or after it: the deliveries after it make it good, once;
//   - recorded before this release: it counts as applied.
// Then the events that come late or out of order, and the writes of an old server beside a new one.
// Stripe is the stand-in, no live call.
import { type AuthDb, authDb, type PlatformApi, platformApi, type Signup } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HANDLED_EVENTS } from '../../src/billing/events.ts';
import { onBillingEvent, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import type { BillingDeps } from '../../src/billing/types.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  currentOf,
  everythingOf,
  freeWorkspace,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  sessionEvent,
  straySession,
  subscriptionAt,
  tenantOf,
  tracesOf,
  type Workspace,
  workspaceSession,
} from './once-support.ts';
import { buildEvent, ensureStandardPlan, recorded, startSignup } from './support.ts';

let rig: OnceRig;
const workspaces: string[] = [];

beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [workspaces]);
  await rig?.close();
});

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** The event with another time (seconds from now). */
const at = (event: Stripe.Event, seconds: number): Stripe.Event => ({
  ...event,
  created: nowSeconds() + seconds,
});
const ofType = (events: Stripe.Event[], type: string): Stripe.Event => {
  const event = events.find((e) => e.type === type);
  if (!event) throw new Error(`the stand-in sent no ${type}`);
  return event;
};

interface Paid extends Workspace {
  signup: Signup;
  sub: string;
}

/** A workspace whose signup was paid for; only the event of its session was delivered. */
async function paidWorkspace(): Promise<Paid> {
  const signup = await startSignup(1);
  const session = await straySession(rig, signup);
  const sub = await paySession(rig, session);
  expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
  const tenantId = await tenantOf(signup.id);
  workspaces.push(tenantId);
  expect(await currentOf(tenantId)).toEqual([sub]);
  return { signup, sub, tenantId, email: signup.email };
}

/** What Stripe sends when a renewal of the subscription is paid, or fails. */
const renewal = async (sub: string, outcome: 'paid' | 'failed'): Promise<Stripe.Event> => {
  // As at Stripe, a paid renewal pays its own invoice only: what failed before it is paid by itself
  // here (the customer pays everything), and the events of that are not delivered.
  if (outcome === 'paid') await rig.hold(() => rig.mock.payOpen(sub));
  const events = await rig.hold(() => rig.mock.renew(sub, outcome));
  return ofType(events, outcome === 'paid' ? 'invoice.paid' : 'invoice.payment_failed');
};
const seatsChanged = async (sub: string, seats: number): Promise<Stripe.Event> =>
  ofType(await rig.hold(() => rig.mock.setQuantity(sub, seats)), 'customer.subscription.updated');

/** An event ready to be delivered, and the workspace it is about once it was applied. */
interface Made {
  event: Stripe.Event;
  tenantId(): Promise<string>;
}

interface Kind {
  name: string;
  type: string;
  make(): Promise<Made>;
  /** The effect, by `shapeOf`. */
  effect: Record<string, unknown>;
  /** Where the stored revenue comes from, for an event that stores only that. */
  revenue?: string[];
}

const known = (event: Stripe.Event, tenantId: string): Made => ({
  event,
  tenantId: async () => tenantId,
});

/** The event of a paid session of a signup, a workspace without one, or one that has another. */
const session =
  (of: 'signup' | 'workspace' | 'second', type: string) => async (): Promise<Made> => {
    if (of === 'signup') {
      const signup = await startSignup(1);
      const id = await straySession(rig, signup);
      await paySession(rig, id);
      const tenantId = async () => {
        const made = await tenantOf(signup.id);
        workspaces.push(made);
        return made;
      };
      return { event: await sessionEvent(rig, id, type), tenantId };
    }
    const workspace = of === 'second' ? await paidWorkspace() : await freeWorkspace(rig);
    workspaces.push(workspace.tenantId);
    const id = await workspaceSession(rig, workspace);
    await paySession(rig, id);
    return known(await sessionEvent(rig, id, type), workspace.tenantId);
  };

/** An event of money that came back: a refund (`moved` to a status), or a dispute with its outcomes. */
const returned = (
  type: string,
  revenue: string[],
  what: { moved?: string } | { outcomes: string[] },
): Kind => ({
  name: type,
  type,
  effect: KEPT,
  revenue,
  make: async () => {
    const { sub, tenantId } = await paidWorkspace();
    const paid = (await renewal(sub, 'paid')).data.object as Stripe.Invoice;
    const at = async (path: string, body: Record<string, unknown>) => {
      const res = await fetch(`${rig.mock.url}/mock/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, notify: false }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as Stripe.Refund;
    };
    if ('outcomes' in what) {
      let dispute = {};
      for (const outcome of what.outcomes) {
        dispute = await at('disputes', { invoice: paid.id, outcome });
      }
      return known(buildEvent(type, dispute), tenantId);
    }
    let refund = await at('refunds', { invoice: paid.id });
    if (what.moved) refund = await at(`refunds/${refund.id}`, { status: what.moved });
    const charge = rig.mock.state.charges.get(refund.charge as string);
    if (type === 'charge.refunded') return known(buildEvent(type, charge), tenantId);
    // No event of `refund.created` was recorded; it carries the refund as `refund.updated` does.
    const event = { ...buildEvent('refund.updated', refund), type };
    return known(event as unknown as Stripe.Event, tenantId);
  },
});

const COMPLETED = 'checkout.session.completed';
const DELAYED = 'checkout.session.async_payment_succeeded';
const active = { status: 'active', seats: 1 };
const KEPT = { pastDue: null, subscriptions: [active], traces: [], cancelled: 0 };

const KINDS: Kind[] = [
  ...[COMPLETED, DELAYED].flatMap((type): Kind[] => [
    { name: `${type} of a signup`, type, make: session('signup', type), effect: KEPT },
    { name: `${type} of a workspace`, type, make: session('workspace', type), effect: KEPT },
    {
      name: `${type} of a workspace that has another subscription`,
      type,
      make: session('second', type),
      effect: { ...KEPT, traces: ['cancelled'], cancelled: 1 },
    },
  ]),
  {
    name: 'customer.subscription.updated',
    type: 'customer.subscription.updated',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      return known(await seatsChanged(sub, 4), tenantId);
    },
    effect: { ...KEPT, subscriptions: [{ ...active, seats: 4 }] },
  },
  {
    name: 'customer.subscription.deleted',
    type: 'customer.subscription.deleted',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      const events = await rig.hold(() => rig.mock.cancel(sub));
      return known(ofType(events, 'customer.subscription.deleted'), tenantId);
    },
    effect: { ...KEPT, subscriptions: [{ ...active, status: 'canceled' }] },
  },
  {
    name: 'invoice.payment_failed',
    type: 'invoice.payment_failed',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      return known(await renewal(sub, 'failed'), tenantId);
    },
    effect: { ...KEPT, pastDue: 'since the event' },
  },
  {
    name: 'invoice.paid',
    type: 'invoice.paid',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      expect(await rig.post(at(await renewal(sub, 'failed'), -60))).toBe(200);
      expect((await everythingOf(tenantId)).past_due_since).not.toBeNull();
      return known(await renewal(sub, 'paid'), tenantId);
    },
    effect: KEPT,
  },
  {
    name: 'invoice.voided',
    type: 'invoice.voided',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      const failed = await renewal(sub, 'failed');
      expect(await rig.post(at(failed, -60))).toBe(200);
      // The invoice of the event is a copy: the void is made on the one at the stand-in.
      const voided = failed.data.object as Stripe.Invoice;
      const invoices = [...rig.mock.state.invoices.values()] as unknown as Stripe.Invoice[];
      Object.assign(invoices.find((one) => one.id === voided.id) as object, { status: 'void' });
      Object.assign(subscriptionAt(rig, sub), { status: 'active' });
      const event = { ...at(failed, 0), id: `${failed.id}_voided`, type: 'invoice.voided' };
      return known(event as unknown as Stripe.Event, tenantId);
    },
    effect: KEPT,
  },
  {
    name: 'invoice.marked_uncollectible',
    type: 'invoice.marked_uncollectible',
    make: async () => {
      const { sub, tenantId } = await paidWorkspace();
      const failed = await renewal(sub, 'failed');
      expect(await rig.post(at(failed, -60))).toBe(200);
      // Staff forgive the debt by hand: written off at the stand-in, with Stripe's reason for that.
      const forgiven = failed.data.object as Stripe.Invoice;
      const invoices = [...rig.mock.state.invoices.values()] as unknown as Stripe.Invoice[];
      Object.assign(invoices.find((one) => one.id === forgiven.id) as object, {
        status: 'uncollectible',
        status_details: { uncollectible: { reason: 'user_forgiven' } },
        status_transitions: { marked_uncollectible_at: nowSeconds() },
      });
      Object.assign(subscriptionAt(rig, sub), { status: 'active' });
      const event = {
        ...at(failed, 0),
        id: `${failed.id}_forgiven`,
        type: 'invoice.marked_uncollectible',
      };
      return known(event as unknown as Stripe.Event, tenantId);
    },
    effect: KEPT,
  },
  returned('charge.refunded', ['invoice', 'refund'], {}),
  returned('refund.created', ['invoice', 'refund'], {}),
  returned('refund.updated', ['invoice', 'refund'], { moved: 'succeeded' }),
  returned('refund.failed', ['invoice', 'refund', 'refund_failed'], { moved: 'failed' }),
  returned('charge.dispute.funds_withdrawn', ['dispute', 'invoice'], { outcomes: ['withdrawn'] }),
  returned('charge.dispute.funds_reinstated', ['dispute', 'dispute_won', 'invoice'], {
    outcomes: ['withdrawn', 'reinstated'],
  }),
];

/** What is stored of the money the company paid and got back: the sources and the amounts. */
const revenueOf = async (tenantId: string) =>
  (
    await platformSql(
      `select source, amount_minor::int8::text as amount from platform.revenue_entries
        where tenant_id = $1::uuid order by source, amount_minor`,
      [tenantId],
    )
  ).map((row) => [row.source, row.amount]);

type Everything = Awaited<ReturnType<typeof everythingOf>> & Record<string, unknown>;

/** What an event left, without ids, so that two workspaces can be compared. */
async function shapeOf({ event, tenantId }: Made) {
  const all = (await everythingOf(await tenantId())) as Everything;
  const since = all.past_due_since as Date | null;
  return {
    effect: {
      pastDue:
        since &&
        (since.getTime() === event.created * 1000 ? 'since the event' : since.toISOString()),
      subscriptions: all.subscriptions.map((s) => ({ status: s.status, seats: s.seats })),
      traces: all.traces.map((t) => (t.params as { state: string }).state),
      cancelled: all.audit.filter((r) => r.action === 'billing.duplicate_cancelled').length,
    },
    plan: all.plan_key,
    status: all.status,
    funnel: all.funnel,
    members: all.members,
    audit: all.audit.map((r) => r.action),
    revenue: await revenueOf(await tenantId()),
  };
}

/** The server that applies the event dies at its step `at`: before the step, or right after it. */
function dying(step: number, after: boolean): { deps: BillingDeps; died: () => boolean } {
  let steps = 0;
  let died = false;
  const watched = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(from, name) {
        const value = Reflect.get(from, name);
        if (typeof value !== 'function') return value;
        return async (...args: unknown[]) => {
          steps += 1;
          if (steps !== step) return value.apply(from, args);
          died = true;
          if (after) await value.apply(from, args);
          throw new Error('the server died here');
        };
      },
    });
  const watchedReads = {
    subscriptions: watched(rig.stripe.subscriptions),
    invoices: watched(rig.stripe.invoices),
  };
  const stripe = new Proxy(rig.stripe, {
    get: (from, name) => Reflect.get(name in watchedReads ? watchedReads : from, name),
  });
  const { onPaid } = watched({ onPaid: rig.deps.onPaid as (id: string) => Promise<void> });
  const platform: PlatformApi = watched(platformApi());
  const db: AuthDb = watched(authDb());
  return { deps: { ...rig.deps, stripe, platform, db, onPaid }, died: () => died };
}

describe('every kind of event', () => {
  it('is in this list', () => {
    expect([...new Set(KINDS.map((k) => k.type))].sort()).toEqual([...HANDLED_EVENTS].sort());
  });

  describe.each(KINDS)('$name', ({ make, effect, revenue }) => {
    let clean: ReturnType<typeof shapeOf> | undefined;
    /** What one delivery, applied without a failure, leaves. */
    const once = () => {
      clean ??= make().then(async (made) => {
        expect(await rig.post(made.event)).toBe(200);
        return shapeOf(made);
      });
      return clean;
    };

    it('delivered twice: one effect', async () => {
      const made = await make();
      expect(await recorded(made.event.id)).toBe(false);
      expect(await rig.post(made.event)).toBe(200);
      const shape = await shapeOf(made);
      expect(shape.effect).toEqual(effect);
      if (revenue) expect(shape.revenue.map(([source]) => source)).toEqual(revenue);
      expect(await recorded(made.event.id)).toBe(true);
      const before = await everythingOf(await made.tenantId());
      expect(await rig.post(made.event)).toBe(200);
      expect(await everythingOf(await made.tenantId())).toEqual(before);
      // Applied again all the same, as after a crash just before the record.
      await platformSql('delete from platform.billing_events where event_id = $1', [made.event.id]);
      expect(await rig.post(made.event)).toBe(200);
      expect(await everythingOf(await made.tenantId())).toEqual(before);
    });

    it.each([
      ['before', false],
      ['right after', true],
    ])('the server dies %s any step: delivered again, it is applied, once', async (_, after) => {
      let made = await make();
      let step = 1;
      for (; ; step += 1) {
        expect(step, 'the event is never applied').toBeLessThan(80);
        const { deps, died } = dying(step, after);
        const done = await onBillingEvent(made.event, deps).then(
          () => true,
          () => false,
        );
        if (!died()) {
          expect(done, 'applied without a failure').toBe(true);
          break;
        }
        // Storing the revenue never keeps an event from its work (`keepRevenue`), so a death there ends
        // it as done, without the rows: the steps after it are tried on another event.
        if (done && (await recorded(made.event.id))) {
          expect((await shapeOf(made)).effect).toEqual(effect);
          made = await make();
        }
      }
      // The effect first: an event that was recorded and never applied fails here, not on a count.
      const shape = await shapeOf(made);
      expect(shape.effect).toEqual(effect);
      expect(shape).toEqual(await once());
      expect(await recorded(made.event.id)).toBe(true);
      // And no later delivery applies it a second time.
      const before = await everythingOf(await made.tenantId());
      expect(await rig.post(made.event)).toBe(200);
      expect(await everythingOf(await made.tenantId())).toEqual(before);
      expect(step, 'the server died at several steps, not only at the first').toBeGreaterThan(3);
    });

    it('delivered twice at the same moment: one effect', async () => {
      const made = await make();
      await Promise.all([rig.post(made.event), rig.post(made.event)]);
      // One that lost a race may have been answered with a failure: it comes again.
      expect(await rig.post(made.event)).toBe(200);
      expect(await shapeOf(made)).toEqual(await once());
    });

    it('recorded before this release: it counts as applied', async () => {
      const made = await make();
      await platformApi().billing_event_once(made.event.id);
      const before = await made.tenantId().then(everythingOf, () => 'no workspace');
      expect(await rig.post(made.event)).toBe(200);
      expect(await made.tenantId().then(everythingOf, () => 'no workspace')).toEqual(before);
    });
  });

  it('the webhook answers a failure with an error, so that Stripe delivers the event again', async () => {
    const { event, tenantId } = await session('signup', COMPLETED)();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(rig.stripe.subscriptions, 'retrieve').mockRejectedValueOnce(
      new Error('Stripe is away'),
    );
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    expect(await recorded(event.id)).toBe(false);
    expect(await rig.post(event)).toBe(200);
    expect(await currentOf(await tenantId())).toHaveLength(1);
  });
});

describe('an old event that comes late', () => {
  const seatsOf = async (tenantId: string) =>
    (await everythingOf(tenantId)).subscriptions.map((s) => s.seats);
  const pastDueOf = async (tenantId: string) =>
    ((await everythingOf(tenantId)) as Everything).past_due_since;

  it.each([
    ['older', -30],
    ['of the same second', 0],
  ])('customer.subscription.updated, %s: the newer seats stay', async (_, seconds) => {
    const { sub, tenantId } = await paidWorkspace();
    const old = await seatsChanged(sub, 3);
    const newer = at(await seatsChanged(sub, 6), 0);
    expect(await rig.post(newer)).toBe(200);
    expect(await rig.post({ ...old, created: newer.created + seconds })).toBe(200);
    expect(await seatsOf(tenantId)).toEqual([6]);
  });

  it.each([
    ['came before the session', true],
    ['comes last', false],
  ])(
    'customer.subscription.updated from before the session was applied, the newer one %s: the newer seats stay',
    async (_, before) => {
      const signup = await startSignup(1);
      const session = await straySession(rig, signup);
      const sub = await paySession(rig, session);
      const old = await seatsChanged(sub, 3);
      const newer = at(await seatsChanged(sub, 6), -20);
      if (before) expect(await rig.post(newer)).toBe(200);
      expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
      const tenantId = await tenantOf(signup.id);
      expect(await seatsOf(tenantId)).toEqual([6]);
      expect(await rig.post(at(old, -30))).toBe(200);
      // Made before the event that attached it, so older (test/billing/events-order.test.ts).
      expect(await seatsOf(tenantId)).toEqual([6]);
      if (!before) expect(await rig.post(newer)).toBe(200);
      expect(await seatsOf(tenantId)).toEqual([6]);
    },
  );

  it('customer.subscription.updated after the subscription ended: it stays ended', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const old = await seatsChanged(sub, 3);
    const events = await rig.hold(() => rig.mock.cancel(sub));
    expect(await rig.post(at(ofType(events, 'customer.subscription.deleted'), 0))).toBe(200);
    // Also when its time says it is newer: Stripe never undoes the end of a subscription.
    for (const seconds of [-30, 30]) {
      expect(await rig.post({ ...at(old, seconds), id: `${old.id}_${seconds}` })).toBe(200);
      expect(await currentOf(tenantId)).toEqual([]);
    }
  });

  it('invoice.payment_failed after the payment: the workspace is not taken for unpaid', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const failed = await renewal(sub, 'failed');
    const paid = await renewal(sub, 'paid');
    expect(await rig.post(at(paid, 0))).toBe(200);
    expect(await rig.post(at(failed, -30))).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('invoice.payment_failed of the same second as the payment: Stripe says which is true', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const failed = await renewal(sub, 'failed');
    const paid = at(await renewal(sub, 'paid'), 0);
    expect(await rig.post(paid)).toBe(200);
    expect(await rig.post({ ...failed, created: paid.created })).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('invoice.payment_failed of an invoice that is paid: nothing, whatever the times say', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const failed = await renewal(sub, 'failed');
    const paid = buildEvent('invoice.paid', failed.data.object) as unknown as Stripe.Event;
    expect(await rig.post(at(paid, 0))).toBe(200);
    expect(await rig.post(at(failed, 30))).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('invoice.paid of the month before after a payment failed: the clock runs on', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const paid = await renewal(sub, 'paid');
    const failed = at(await renewal(sub, 'failed'), -5);
    expect(await rig.post(failed)).toBe(200);
    expect(await rig.post(at(paid, -3600))).toBe(200);
    expect(await pastDueOf(tenantId)).toEqual(new Date(failed.created * 1000));
  });

  it('invoice.payment_failed of a subscription that ended says nothing about the one that is kept', async () => {
    const first = await paidWorkspace();
    const failed = await renewal(first.sub, 'failed');
    const ended = await rig.hold(() => rig.mock.cancel(first.sub));
    expect(await rig.post(ofType(ended, 'customer.subscription.deleted'))).toBe(200);
    const customer = subscriptionAt(rig, first.sub).customer as string;
    const second = await workspaceSession(rig, first, customer);
    const kept = await paySession(rig, second);
    expect(await rig.post(await sessionEvent(rig, second))).toBe(200);
    expect(await currentOf(first.tenantId)).toEqual([kept]);
    expect(await rig.post(at(failed, 30))).toBe(200);
    expect(await pastDueOf(first.tenantId)).toBeNull();
  });
});

describe('an old server beside a new one', () => {
  it('wrote the subscription: an event from before that turns nothing back', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const old = await seatsChanged(sub, 3);
    await seatsChanged(sub, 7);
    // As `saveSubscription` of the release before leaves it: the row, and no mark.
    await saveSubscription(tenantId, 'standard', {
      stripeSubscriptionId: sub,
      stripeCustomerId: subscriptionAt(rig, sub).customer as string,
      status: 'active',
      seats: 7,
      periodStart: new Date(),
      periodEnd: new Date(Date.now() + 86_400_000),
      trialStart: null,
      trialEnd: null,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      endedAt: null,
      billingInterval: 'month',
    });
    expect(await rig.post(at(old, 0))).toBe(200);
    expect((await everythingOf(tenantId)).subscriptions.map((s) => s.seats)).toEqual([7]);
  });

  it('stopped the clock: a failure from before that does not start it again', async () => {
    const { sub, tenantId } = await paidWorkspace();
    const failed = await renewal(sub, 'failed');
    await renewal(sub, 'paid');
    await platformApi().billing_set_past_due(tenantId, null);
    expect(await rig.post(at(failed, -5))).toBe(200);
    expect(((await everythingOf(tenantId)) as Everything).past_due_since).toBeNull();
  });
});

describe('the kept subscription, looked up before a second one is cancelled', () => {
  it('is paid in that moment: the older answer does not end it, and one subscription charges', async () => {
    const paid = await paidWorkspace();
    const { tenantId, sub: kept } = paid;
    const customer = subscriptionAt(rig, kept).customer as string;
    const other = await workspaceSession(rig, paid, customer);
    const second = await paySession(rig, other);
    subscriptionAt(rig, kept).status = 'unpaid';
    const { subscriptions } = rig.stripe;
    const retrieve = subscriptions.retrieve.bind(subscriptions);
    let first = true;
    vi.spyOn(subscriptions, 'retrieve').mockImplementation((async (id: string) => {
      const answer = await retrieve(id);
      if (id === kept && first) {
        first = false;
        subscriptionAt(rig, kept).status = 'active';
        const event = buildEvent('customer.subscription.updated', subscriptionAt(rig, kept));
        expect(await rig.post(event)).toBe(200);
      }
      return answer;
    }) as never);
    expect(await rig.post(await sessionEvent(rig, other))).toBe(200);
    expect(first).toBe(false);
    expect(await currentOf(tenantId)).toEqual([kept]);
    expect(subscriptionAt(rig, kept).status).toBe('active');
    expect(subscriptionAt(rig, second).status).toBe('canceled');
  });
});

describe('a subscription that changes while its session is applied', () => {
  it('the older answer of Stripe is not written over the newer event', async () => {
    const signup = await startSignup(1);
    const session = await straySession(rig, signup);
    const sub = await paySession(rig, session);
    const { subscriptions } = rig.stripe;
    const retrieve = subscriptions.retrieve.bind(subscriptions);
    let changed = false;
    vi.spyOn(subscriptions, 'retrieve').mockImplementation((async (id: string) => {
      const answer = await retrieve(id);
      if (id === sub && !changed) {
        changed = true;
        expect(await rig.post(await seatsChanged(sub, 6))).toBe(200);
      }
      return answer;
    }) as never);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(changed).toBe(true);
    const { subscriptions: rows } = await everythingOf(await tenantOf(signup.id));
    expect(rows.map((r) => r.seats)).toEqual([6]);
  });
});

describe('two unpaid subscriptions of one workspace', () => {
  it('are paid at the same moment: one becomes current, the other is cancelled with a trace', async () => {
    const paid = await paidWorkspace();
    const { tenantId, sub: a } = paid;
    const unpaid = async (id: string) => {
      subscriptionAt(rig, id).status = 'unpaid';
      const event = buildEvent('customer.subscription.updated', subscriptionAt(rig, id));
      expect(await rig.post(event)).toBe(200);
    };
    await unpaid(a);
    const customer = subscriptionAt(rig, a).customer as string;
    const other = await workspaceSession(rig, paid, customer);
    const b = await paySession(rig, other);
    expect(await rig.post(await sessionEvent(rig, other))).toBe(200);
    await unpaid(b);
    expect(await currentOf(tenantId)).toEqual([]);

    const events: Stripe.Event[] = [];
    for (const id of [a, b]) {
      const sent = await rig.hold(() => rig.mock.renew(id, 'paid'));
      events.push(ofType(sent, 'customer.subscription.updated'));
    }
    await Promise.all(events.map((event) => rig.post(event)));
    for (const event of events) expect(await rig.post(event)).toBe(200);

    const current = await currentOf(tenantId);
    expect(current).toHaveLength(1);
    const cancelled = [a, b].filter((id) => subscriptionAt(rig, id).status === 'canceled');
    expect([...current, ...cancelled].sort()).toEqual([a, b].sort());
    expect((await tracesOf(tenantId)).map((t) => t.params)).toEqual([
      expect.objectContaining({
        keptSubscriptionId: current[0],
        duplicateSubscriptionId: cancelled[0],
        kind: 'late_payment',
        state: 'cancelled',
      }),
    ]);
  });
});

describe('a subscription that is not current any more is paid beside the one the workspace keeps', () => {
  /** The workspace's own one, and another of the same customer whose row is `unpaid`. */
  async function besideUnpaid(change: (sub: Stripe.Subscription) => void = () => {}) {
    const paid = await paidWorkspace();
    const customer = subscriptionAt(rig, paid.sub).customer as string;
    const other = await paySession(rig, await workspaceSession(rig, paid, customer));
    change(subscriptionAt(rig, other));
    subscriptionAt(rig, other).status = 'unpaid';
    const updated = () => buildEvent('customer.subscription.updated', subscriptionAt(rig, other));
    await saveSubscription(paid.tenantId, 'standard', {
      ...subscriptionFields(subscriptionAt(rig, other)),
    });
    const pay = async (type: string) => {
      const sent = await rig.hold(() => rig.mock.renew(other, 'paid'));
      return ofType(sent, type);
    };
    return { ...paid, other, updated, pay };
  }

  it.each(['customer.subscription.updated', 'invoice.paid'])(
    'made by staff at Stripe, for no signup and no workspace (%s): it is never cancelled',
    async (type) => {
      const { tenantId, sub, other, updated, pay } = await besideUnpaid((made) => {
        made.metadata = {};
      });
      const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
      expect(await rig.post(await pay(type))).toBe(200);
      expect(await rig.post(updated())).toBe(200);
      expect(cancel).not.toHaveBeenCalled();
      expect(subscriptionAt(rig, other).status).toBe('active');
      expect((await currentOf(tenantId)).sort()).toEqual([sub, other].sort());
      expect(await tracesOf(tenantId)).toEqual([]);
    },
  );

  it('or so an event says, and at Stripe it is unpaid again: nothing is cancelled or revived', async () => {
    const { tenantId, sub, other, updated } = await besideUnpaid();
    // The row as the events leave it, so that a newer event is believed.
    expect(await rig.post(at(updated() as unknown as Stripe.Event, 0))).toBe(200);
    const paid = buildEvent('customer.subscription.updated', {
      ...subscriptionAt(rig, other),
      status: 'active',
    }) as unknown as Stripe.Event;
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    expect(await rig.post(at(paid, 30))).toBe(200);
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(tenantId)).toEqual([sub]);
    expect(await tracesOf(tenantId)).toEqual([]);
  });

  it.each([
    ['names another workspace itself', 'metadata'],
    ['belongs to the customer of another workspace', 'customer'],
  ])('and %s: it is not ours to cancel', async (_, by) => {
    const [mine, theirs] = [await paidWorkspace(), await paidWorkspace()];
    const customer = subscriptionAt(rig, mine.sub).customer as string;
    const stray = await paySession(rig, await workspaceSession(rig, mine, customer));
    // The invoice names this workspace; the subscription at Stripe says who bought it.
    const event = await renewal(stray, 'paid');
    if (by === 'metadata') subscriptionAt(rig, stray).metadata = { tenantId: theirs.tenantId };
    else subscriptionAt(rig, stray).customer = subscriptionAt(rig, theirs.sub).customer;
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    expect(await rig.post(event)).toBe(200);
    expect(cancel).not.toHaveBeenCalled();
    for (const { tenantId, sub } of [mine, theirs]) {
      expect(await currentOf(tenantId)).toEqual([sub]);
      expect(await tracesOf(tenantId)).toEqual([]);
    }
  });

  it('while the kept one is overdue: that payment does not stop its clock', async () => {
    const { tenantId, sub, other, pay } = await besideUnpaid();
    const failed = at(await renewal(sub, 'failed'), -5);
    expect(await rig.post(failed)).toBe(200);
    expect(await rig.post(await pay('invoice.paid'))).toBe(200);
    expect(subscriptionAt(rig, other).status).toBe('canceled');
    const { past_due_since } = (await everythingOf(tenantId)) as Everything;
    expect(past_due_since).toEqual(new Date(failed.created * 1000));
  });

  it('of a workspace that is closed: it is cancelled like any second one, and the event ends', async () => {
    const { tenantId, sub, other, pay } = await besideUnpaid();
    await platformSql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
      tenantId,
    ]);
    expect(await rig.post(await pay('customer.subscription.updated'))).toBe(200);
    expect(subscriptionAt(rig, other).status).toBe('canceled');
    expect(subscriptionAt(rig, sub).status).toBe('active');
    expect((await tracesOf(tenantId)).map((t) => t.params)).toEqual([
      expect.objectContaining({ duplicateSubscriptionId: other, state: 'cancelled' }),
    ]);
  });
});

describe('a second subscription that a closed workspace never got', () => {
  it('its paid invoice cancels nothing and writes nothing: its session tells staff', async () => {
    const workspace = await paidWorkspace();
    const { tenantId, sub } = workspace;
    const id = await workspaceSession(rig, workspace);
    const sent = await rig.hold(() => rig.mock.pay(id));
    await platformSql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
      tenantId,
    ]);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    expect(await rig.post(ofType(sent, 'invoice.paid'))).toBe(200);
    expect(await tracesOf(tenantId)).toEqual([]);
    expect(await rig.post(ofType(sent, COMPLETED))).toBe(200);
    expect(await tracesOf(tenantId)).toMatchObject([
      { code: 'billing_unattached', params: { reason: 'workspace_closed' }, resolved: false },
    ]);
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(tenantId)).toEqual([sub]);
  });
});

describe('a second subscription whose alert staff closed by hand', () => {
  it('its late events open no alert, write nothing and cancel nothing', async () => {
    const workspace = await paidWorkspace();
    const { tenantId, sub } = workspace;
    const id = await workspaceSession(rig, workspace);
    const sent = await rig.hold(() => rig.mock.pay(id));
    expect(await rig.post(ofType(sent, COMPLETED))).toBe(200);
    const [trace] = await tracesOf(tenantId);
    expect(trace).toMatchObject({ params: { state: 'cancelled' }, resolved: false });
    // As `alerts.resolve` leaves it (packages/server-admin, which this package never imports).
    await platformSql(
      `update platform.alerts set resolved_at = now(),
              params = params || '{"resolvedBy": "staff"}'::jsonb where key = $1`,
      [trace?.key],
    );
    // `xmin` changes with any write of the row, also one that leaves every value as it was.
    const alertRows = () =>
      platformSql('select xmin::text as version, a.* from platform.alerts a where key = $1', [
        trace?.key,
      ]);
    const [everything, rows] = [await everythingOf(tenantId), await alertRows()];
    expect(rows).toHaveLength(1);
    const cancelled = everything.audit.filter((r) => r.action === 'billing.duplicate_cancelled');
    expect(cancelled).toHaveLength(1);
    const cancel = vi.spyOn(rig.stripe.subscriptions, 'cancel');
    // Its session under two new event ids, and its paid invoice, which was not delivered before.
    for (const event of [
      await sessionEvent(rig, id),
      await sessionEvent(rig, id, DELAYED),
      ofType(sent, 'invoice.paid'),
    ]) {
      expect(await rig.post(event), event.type).toBe(200);
      expect(await recorded(event.id), event.type).toBe(true);
      expect(await alertRows(), event.type).toEqual(rows);
      expect(await everythingOf(tenantId), event.type).toEqual(everything);
    }
    expect(cancel).not.toHaveBeenCalled();
    expect(await currentOf(tenantId)).toEqual([sub]);
  });
});
