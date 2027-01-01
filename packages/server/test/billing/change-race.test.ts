// TUI08S13c: `billing.change` never overwrites what happened meanwhile (the order is the comment of
// `applyPlanChange` in src/billing/change.ts). Each case makes something happen at one exact moment of
// a change: before Stripe is asked for it, or after Stripe made it and before it is saved. After every
// case Stripe and the platform must say the same, Stripe was asked at most once for each change, and
// the customer hears what is true. Stripe is the stand-in, no live call.
import { type PlatformApi, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyPlanChange, checkPlanChange, stripeClient } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { auditOf, platformSql } from './once-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  paidTenant,
  planKeyOf,
  subscriptionsOf,
  testPlan,
} from './support.ts';

interface Terms {
  planKey: string;
  seats: number;
  prorationDate: number;
  dueNow: { amount: number; currency: string };
}
type Update = (...args: unknown[]) => Promise<Stripe.Subscription>;

let rig: BillingRig;
/** Dearer than `standard` (1500), so a change to it is invoiced at once. */
let dear = '';

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  dear = await testPlan(rig, 'racedear', { unitAmount: 3000 });
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

/** A workspace that pays for 2 seats of `standard`, and its billing user. */
async function workspace() {
  const { tenantId, subscriptionId, ownerEmail, host } = await paidTenant(rig, 2);
  await grantSelfService(tenantId);
  const owner = await signInAs(ownerEmail, host);
  const call = (procedure: string, input?: unknown) =>
    testApp().as(owner, host).call(procedure, input);
  /** The figures the customer sees and agrees to. */
  const agreed = async (seats = 2, planKey = dear): Promise<Terms> => {
    const res = await call('billing.preview', { planKey, seats });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { dueNow, prorationDate } = res.data as Terms;
    return { planKey, seats, prorationDate, dueNow };
  };
  return {
    tenantId,
    subscriptionId,
    agreed,
    change: (terms: Omit<Terms, 'dueNow'>) => call('billing.change', terms),
  };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

/** The answer: `changed`, or the refusal's code, or the status. */
function heard({ status, data }: { status: number; data: unknown }): string | number {
  if (status === 200) return 'changed';
  const issues = (data as { data?: { issues?: { code: string }[] } }).data?.issues;
  return issues?.[0]?.code ?? status;
}

/** What the platform holds of the subscription, and what Stripe does, in the same form. */
async function both(ws: Workspace) {
  const [row] = await subscriptionsOf(ws.tenantId);
  const sub = rig.mock.state.subscriptions.get(ws.subscriptionId) as Stripe.Subscription;
  const item = sub.items.data[0];
  return {
    platform: [row?.status, row?.seats, await planKeyOf(ws.tenantId)],
    stripe: [sub.status, item?.quantity, item?.price.lookup_key],
  };
}
/** Both say `state`: status, seats, plan. */
async function expectBoth(ws: Workspace, ...state: [string, number, string]) {
  expect(await both(ws)).toEqual({ platform: state, stripe: state });
}

/** The invoices of the subscription's changes: each is money taken from the customer. */
const charges = (ws: Workspace): number =>
  (
    [...rig.mock.state.invoices.values()] as {
      billing_reason: string;
      parent: { subscription_details: { subscription: string } };
    }[]
  ).filter(
    (invoice) =>
      invoice.billing_reason === 'subscription_update' &&
      invoice.parent.subscription_details.subscription === ws.subscriptionId,
  ).length;
const audited = async (ws: Workspace): Promise<unknown[]> =>
  (await auditOf(ws.tenantId))
    .filter((row) => row.action === 'billing.change')
    .map((row) => (row.detail as { after: unknown }).after);

/** Replaces the call by which `billing.change` asks Stripe; `ask` makes the real one. */
function onUpdate(instead: (ask: () => Promise<Stripe.Subscription>) => Promise<unknown>) {
  const { subscriptions } = stripeClient();
  const real = subscriptions.update.bind(subscriptions) as unknown as Update;
  return vi
    .spyOn(subscriptions, 'update')
    .mockImplementation(((...args: unknown[]) => instead(() => real(...args))) as never);
}
/** The previews Stripe is asked for the figures of an increase: the change itself, the next invoice. */
const PREVIEWS = 2;
/**
 * Runs `then` once, when a change has all its figures from Stripe and has not asked for the change
 * yet; `after` 1: between the two previews.
 */
function beforeAsking(then: () => Promise<unknown>, after = PREVIEWS) {
  const { invoices } = stripeClient();
  const real = invoices.createPreview.bind(invoices) as unknown as Update;
  let previews = 0;
  vi.spyOn(invoices, 'createPreview').mockImplementation((async (...args: unknown[]) => {
    const answer = await real(...args);
    previews += 1;
    if (previews === after) await then();
    return answer;
  }) as never);
}
/** Delivers the events the stand-in sent while they were held back. */
async function deliverHeld() {
  const events = rig.held.splice(0);
  for (const event of events) expect((await rig.post(JSON.parse(event))).status).toBe(200);
  return events.length;
}

describe('a cancellation and a change', () => {
  it('the cancellation first: nothing is asked of Stripe, and it stays cancelled', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate((ask) => ask());
    beforeAsking(() => rig.mock.cancel(ws.subscriptionId));
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).not.toHaveBeenCalled();
    expect(charges(ws)).toBe(0);
    expect(await audited(ws)).toEqual([]);
    await expectBoth(ws, 'canceled', 2, 'standard');
  });

  it('the cancellation first, its event still on its way: Stripe refuses, and is followed', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate((ask) => ask());
    beforeAsking(() => rig.hold(() => rig.mock.cancel(ws.subscriptionId)));
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(charges(ws)).toBe(0);
    expect(await audited(ws)).toEqual([]);
    await expectBoth(ws, 'canceled', 2, 'standard');
    expect(await deliverHeld()).toBe(1);
    await expectBoth(ws, 'canceled', 2, 'standard');
  });

  it.each([
    ['its event here', false],
    ['its event still on its way', true],
  ])(
    'the cancellation while the amount is asked for, %s: that is what the customer hears',
    async (_, late) => {
      const ws = await workspace();
      const terms = await ws.agreed();
      const asked = onUpdate((ask) => ask());
      const cancel = () => rig.mock.cancel(ws.subscriptionId);
      beforeAsking(() => (late ? rig.hold(cancel) : cancel()), 1);
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      // Stripe refuses the second preview: it computes nothing for an ended subscription.
      expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
      quiet.mockRestore();
      expect(asked).not.toHaveBeenCalled();
      expect(charges(ws)).toBe(0);
      expect(await audited(ws)).toEqual([]);
      await expectBoth(ws, 'canceled', 2, 'standard');
      expect(await deliverHeld()).toBe(late ? 1 : 0);
      await expectBoth(ws, 'canceled', 2, 'standard');
    },
  );

  it('the change first: the cancellation is not undone, and the change made is on record', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate(async (ask) => {
      const answer = await ask();
      await rig.mock.cancel(ws.subscriptionId);
      return answer;
    });
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(charges(ws)).toBe(1);
    expect(await audited(ws)).toEqual([{ planKey: dear, seats: 2 }]);
    await expectBoth(ws, 'canceled', 2, dear);
  });
});

describe('two changes at once', () => {
  it('to different seats: Stripe makes one, and the other one is told', async () => {
    const ws = await workspace();
    const [first, second] = [await ws.agreed(3), await ws.agreed(5)];
    let nested: string | number | undefined;
    let outer = true;
    // The second one runs from start to end while the first one is about to ask Stripe.
    const asked = onUpdate(async (ask) => {
      if (outer) {
        outer = false;
        nested = heard(await ws.change(second));
      }
      return ask();
    });
    expect(heard(await ws.change(first))).toBe('changed_meanwhile');
    expect(nested).toBe('changed');
    expect(asked).toHaveBeenCalledTimes(2);
    expect(charges(ws)).toBe(1);
    expect(await audited(ws)).toEqual([{ planKey: dear, seats: 5 }]);
    await expectBoth(ws, 'active', 5, dear);
    // Looked at again, the same wish is a new change of its own.
    expect(heard(await ws.change(await ws.agreed(6)))).toBe('changed');
    expect(charges(ws)).toBe(2);
    await expectBoth(ws, 'active', 6, dear);
  });

  it('the same change twice: both are told it is done, and it is charged once', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    let nested: string | number | undefined;
    let outer = true;
    onUpdate(async (ask) => {
      if (outer) {
        outer = false;
        nested = heard(await ws.change(terms));
      }
      return ask();
    });
    expect(heard(await ws.change(terms))).toBe('changed');
    expect(nested).toBe('changed');
    expect(charges(ws)).toBe(1);
    await expectBoth(ws, 'active', 3, dear);
  });

  it('while Stripe is still making the other: refused, nothing is written, and it can be sent again', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    const tokenNow = async () =>
      (await platformApi().billing_event_state('', ws.subscriptionId, new Date())).token;
    const before = await tokenNow();
    const { subscriptions } = stripeClient();
    const real = subscriptions.update.bind(subscriptions) as unknown as Update;
    const { idempotency } = rig.mock.state;
    let key = '';
    vi.spyOn(subscriptions, 'update').mockImplementationOnce((async (...args: unknown[]) => {
      key = (args[2] as { idempotencyKey: string }).idempotencyKey;
      // The other one, sent with the same state, has no answer yet.
      idempotency.set(key, { fingerprint: 'the other change' });
      return real(...args);
    }) as never);
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(charges(ws)).toBe(0);
    expect(await tokenNow()).toBe(before);
    idempotency.delete(key);
    expect(heard(await ws.change(terms))).toBe('changed');
    expect(charges(ws)).toBe(1);
    await expectBoth(ws, 'active', 3, dear);
  });
});

describe('the row changed between the reading and the save', () => {
  it('before Stripe was asked: it is not asked, and the next try goes through', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate((ask) => ask());
    beforeAsking(() => rig.mock.setQuantity(ws.subscriptionId, 4));
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).not.toHaveBeenCalled();
    await expectBoth(ws, 'active', 4, 'standard');
    expect(heard(await ws.change(await ws.agreed(4)))).toBe('changed');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(charges(ws)).toBe(1);
    await expectBoth(ws, 'active', 4, dear);
  });

  it('at Stripe only, after the change was checked: it is not asked, and its state is saved', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate((ask) => ask());
    const { subscriptions } = stripeClient();
    const list = subscriptions.list.bind(subscriptions) as unknown as Update;
    vi.spyOn(subscriptions, 'list').mockImplementationOnce((async (...args: unknown[]) => {
      const { data } = (await list(...args)) as unknown as { data: unknown[] };
      await rig.hold(() => rig.mock.setQuantity(ws.subscriptionId, 4));
      return { data };
    }) as never);
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).not.toHaveBeenCalled();
    await expectBoth(ws, 'active', 4, 'standard');
    expect(await deliverHeld()).toBe(1);
    await expectBoth(ws, 'active', 4, 'standard');
  });

  it('after Stripe made the change: the later state stays, and the change made is on record', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const asked = onUpdate(async (ask) => {
      const answer = await ask();
      await rig.mock.setQuantity(ws.subscriptionId, 7);
      return answer;
    });
    expect(heard(await ws.change(terms))).toBe('changed_meanwhile');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await audited(ws)).toEqual([{ planKey: dear, seats: 2 }]);
    await expectBoth(ws, 'active', 7, dear);
  });

  it('by the event of the change itself, before the answer: the change is done', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    let then: unknown;
    const asked = onUpdate(async (ask) => {
      const answer = await ask();
      then = (await both(ws)).platform;
      return answer;
    });
    expect(heard(await ws.change(terms))).toBe('changed');
    // The event had been applied when the answer came: the save lost against it and was made anew.
    expect(then).toEqual(['active', 3, dear]);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(charges(ws)).toBe(1);
    expect(await audited(ws)).toEqual([{ planKey: dear, seats: 3 }]);
    await expectBoth(ws, 'active', 3, dear);
  });

  it('a cancellation at the end of the period is kept, and the change is done', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    onUpdate(async (ask) => {
      const answer = await ask();
      const sub = rig.mock.state.subscriptions.get(ws.subscriptionId);
      sub.cancel_at_period_end = true;
      await rig.mock.send('customer.subscription.updated', sub);
      return answer;
    });
    expect(heard(await ws.change(terms))).toBe('changed');
    const rows = await platformSql(
      'select cancel_at_period_end as ends from auth.subscription where stripe_subscription_id = $1',
      [ws.subscriptionId],
    );
    expect(rows).toEqual([{ ends: true }]);
    await expectBoth(ws, 'active', 2, dear);
  });
});

describe('Stripe refuses, or does not answer', () => {
  const refusedBy = (message: string, param?: string) =>
    new (stripeClient().errors.StripeInvalidRequestError)({
      type: 'invalid_request_error',
      message,
      ...(param ? { param } : {}),
    });

  it('a refusal: nothing is changed, Stripe is not asked again, and the next try goes through', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    let refuse = true;
    const asked = onUpdate((ask) => (refuse ? Promise.reject(refusedBy('No.')) : ask()));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(heard(await ws.change(terms))).toBe(500);
    quiet.mockRestore();
    expect(asked).toHaveBeenCalledTimes(1);
    await expectBoth(ws, 'active', 2, 'standard');
    expect(await audited(ws)).toEqual([]);
    refuse = false;
    expect(heard(await ws.change(terms))).toBe('changed');
    expect(charges(ws)).toBe(1);
    await expectBoth(ws, 'active', 2, dear);
  });

  it('a refused date: the next try has a key of its own, also when Stripe kept the first one', async () => {
    const ws = await workspace();
    const terms = await ws.agreed();
    const keys: unknown[] = [];
    const { subscriptions } = stripeClient();
    const real = subscriptions.update.bind(subscriptions) as unknown as Update;
    vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
      keys.push((args[2] as { idempotencyKey?: string }).idempotencyKey);
      if (keys.length === 1) throw refusedBy('Invalid.', 'proration_date');
      return real(...args);
    }) as never);
    expect(heard(await ws.change(terms))).toBe('invalid_proration_date');
    expect(heard(await ws.change(await ws.agreed()))).toBe('changed');
    expect(keys).toEqual([expect.any(String), expect.any(String)]);
    expect(new Set(keys).size).toBe(2);
  });

  it('the answer is lost and the change was made: it is done, and charged once', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    const lost = new (stripeClient().errors.StripeConnectionError)({
      type: 'api_error',
      message: 'lost',
    });
    const asked = onUpdate(async (ask) => {
      await rig.hold(ask);
      throw lost;
    });
    expect(heard(await ws.change(terms))).toBe('changed');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(charges(ws)).toBe(1);
    expect(await audited(ws)).toEqual([{ planKey: dear, seats: 3 }]);
    await expectBoth(ws, 'active', 3, dear);
    expect(await deliverHeld()).toBe(2);
    await expectBoth(ws, 'active', 3, dear);
  });
});

describe('the server dies between Stripe and the save', () => {
  it('the event brings the platform to it; a try before the event is not charged again', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    let dies = true;
    onUpdate(async (ask) => {
      if (!dies) return ask();
      await rig.hold(ask);
      throw new Error('the server died');
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(heard(await ws.change(terms))).toBe(500);
    quiet.mockRestore();
    dies = false;
    expect(await both(ws)).toEqual({
      platform: ['active', 2, 'standard'],
      stripe: ['active', 3, dear],
    });
    // The customer confirms the same figures again, as this page does and as an older one does.
    expect(heard(await ws.change(terms))).toBe('amount_changed');
    const { planKey, seats, prorationDate } = terms;
    expect(heard(await ws.change({ planKey, seats, prorationDate }))).toBe('changed_meanwhile');
    expect(charges(ws)).toBe(1);
    await expectBoth(ws, 'active', 3, dear);
    expect(await deliverHeld()).toBe(2);
    await expectBoth(ws, 'active', 3, dear);
    expect(charges(ws)).toBe(1);
  });

  it('and the seats changed at Stripe since: the used key answers the old state, which is not believed', async () => {
    const ws = await workspace();
    // Seats only, on the plan it has: a change of plan would name its price the first time and not the
    // second time, when the subscription has it, and so not be the same request.
    const { planKey, seats, prorationDate } = await ws.agreed(3, 'standard');
    let dies = true;
    let answered: number | undefined;
    onUpdate(async (ask) => {
      if (!dies) {
        const sub = await ask();
        answered = sub.items.data[0]?.quantity;
        return sub;
      }
      await rig.hold(ask);
      throw new Error('the server died');
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(heard(await ws.change({ planKey, seats, prorationDate }))).toBe(500);
    quiet.mockRestore();
    dies = false;
    await rig.hold(() => rig.mock.setQuantity(ws.subscriptionId, 2));
    // The same request word for word, so Stripe answers it as the first time, with three seats.
    expect(heard(await ws.change({ planKey, seats, prorationDate }))).toBe('changed_meanwhile');
    expect(answered).toBe(3);
    await expectBoth(ws, 'active', 2, 'standard');
    expect(charges(ws)).toBe(1);
    expect(await deliverHeld()).toBe(3);
    await expectBoth(ws, 'active', 2, 'standard');
  });

  it('seats and plan are one write: neither stands without the other', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    const died = () => Promise.reject(new Error('the server died'));
    // Dies at the write of the plan, were there one of its own.
    const platform: PlatformApi = { ...platformApi(), tenant_set_plan: died };
    const change = await checkPlanChange({
      tenantId: ws.tenantId,
      planKey: dear,
      seats: 3,
      seatsInUse: async () => 1,
    });
    await rig.hold(async () => {
      await applyPlanChange(ws.tenantId, 'standard', change, terms.prorationDate, { platform });
    });
    await expectBoth(ws, 'active', 3, dear);
    await deliverHeld();
    await expectBoth(ws, 'active', 3, dear);
  });

  it('at the save: nothing of it is written, and the event brings both', async () => {
    const ws = await workspace();
    const terms = await ws.agreed(3);
    const died = () => Promise.reject(new Error('the server died'));
    const platform: PlatformApi = { ...platformApi(), billing_subscription_save: died };
    const change = await checkPlanChange({
      tenantId: ws.tenantId,
      planKey: dear,
      seats: 3,
      seatsInUse: async () => 1,
    });
    await rig.hold(async () => {
      await expect(
        applyPlanChange(ws.tenantId, 'standard', change, terms.prorationDate, { platform }),
      ).rejects.toThrow('the server died');
    });
    expect((await both(ws)).platform).toEqual(['active', 2, 'standard']);
    expect(await deliverHeld()).toBe(2);
    await expectBoth(ws, 'active', 3, dear);
    expect(charges(ws)).toBe(1);
  });
});
