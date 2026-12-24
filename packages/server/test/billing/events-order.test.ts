// TUI08S13b: a state from Stripe is never written over a newer one. Whatever the order in which the
// events of a subscription arrive, its row is at every moment what Stripe says last: an older event is
// recorded as `older` and changes nothing, an end is final, and for any other Stripe is asked once (the
// head comment of src/billing/events.ts, "The order"). The row is looked at after every delivery, not
// only after the last one. Stripe is the stand-in, no live call.
import { platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  everythingOf,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  sessionEvent,
  straySession,
  subscriptionAt,
  tenantOf,
} from './once-support.ts';
import { ensureStandardPlan, startSignup } from './support.ts';

let rig: OnceRig;

beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await rig?.close();
});

/** One time for all events of a test, so that no second ends between two of them. */
const base = Math.floor(Date.now() / 1000);
const at = (event: Stripe.Event, seconds: number): Stripe.Event => ({
  ...event,
  created: base + seconds,
});

/** A signup whose session was paid; no event was delivered yet, so there is no workspace. */
async function paid() {
  const signup = await startSignup(1);
  const session = await straySession(rig, signup);
  const sub = await paySession(rig, session);
  const attach = async () => {
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    return tenantOf(signup.id);
  };
  return { sub, attach };
}
/** A workspace whose subscription was read from Stripe at the attach, and from no event. */
async function attached() {
  const { sub, attach } = await paid();
  return { sub, tenantId: await attach() };
}

/** The seats change at Stripe; the event it makes, not delivered yet. */
async function seats(sub: string, quantity: number): Promise<Stripe.Event> {
  const [event] = await rig.hold(() => rig.mock.setQuantity(sub, quantity));
  if (event?.type !== 'customer.subscription.updated') throw new Error('no update was sent');
  return event;
}
/** The subscription is cancelled at Stripe; the event of it, not delivered yet. */
async function cancelled(sub: string): Promise<Stripe.Event> {
  const [event] = await rig.hold(() => rig.mock.cancel(sub));
  if (event?.type !== 'customer.subscription.deleted') throw new Error('no end was sent');
  return event;
}

const rowOf = async (tenantId: string) =>
  (await everythingOf(tenantId)).subscriptions.map((s) => [s.status, s.seats]);
/** What was recorded of an event: `applied`, `older`, or null when nothing was. */
async function outcomeOf(event: Stripe.Event): Promise<string | null> {
  const [row] = await platformSql(
    `select coalesce(outcome, 'applied') as outcome from platform.billing_events where event_id = $1`,
    [event.id],
  );
  return (row?.outcome as string | undefined) ?? null;
}
/** The last event applied to a subscription, as the platform keeps it. */
async function lastOf(sub: string) {
  const [row] = await platformSql(
    `select newest_event_id as id, extract(epoch from newest_event_at)::int as created
       from platform.billing_subscription_marks where stripe_subscription_id = $1`,
    [sub],
  );
  return row;
}
const named = ({ id, created }: Stripe.Event) => ({ id, created });
const asked = () => vi.spyOn(rig.stripe.subscriptions, 'retrieve');

describe('an older event', () => {
  it('after the newer one: recorded as older, nothing is changed and Stripe is not asked', async () => {
    const { sub, tenantId } = await attached();
    const older = at(await seats(sub, 3), -30);
    const newer = at(await seats(sub, 6), -20);
    expect(await rig.post(newer)).toBe(200);
    const before = await everythingOf(tenantId);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    const retrieve = asked();
    expect(await rig.post(older)).toBe(200);
    expect(await everythingOf(tenantId)).toEqual(before);
    expect(retrieve).not.toHaveBeenCalled();
    expect([await outcomeOf(newer), await outcomeOf(older)]).toEqual(['applied', 'older']);
    expect(await lastOf(sub)).toEqual(named(newer));
  });

  it('after the attach and before the newer one: it is not believed', async () => {
    const { sub, attach } = await paid();
    const older = at(await seats(sub, 3), -30);
    const newer = at(await seats(sub, 6), -20);
    const tenantId = await attach();
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    const retrieve = asked();
    expect(await rig.post(older)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(retrieve).toHaveBeenCalledTimes(1);
    expect(await rig.post(newer)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await lastOf(sub)).toEqual(named(newer));
  });

  it('after the attach and after the newer one, which came before the attach', async () => {
    const { sub, attach } = await paid();
    const older = at(await seats(sub, 3), -30);
    const newer = at(await seats(sub, 6), -20);
    const retrieve = asked();
    expect(await rig.post(newer)).toBe(200);
    // It is no workspace's yet: nothing to save, so nothing to ask.
    expect(retrieve).not.toHaveBeenCalled();
    const tenantId = await attach();
    expect(await rig.post(older)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await outcomeOf(older)).toBe('older');
  });

  it('delivered again: it stays marked and is not applied', async () => {
    const { sub, tenantId } = await attached();
    const older = at(await seats(sub, 3), -30);
    expect(await rig.post(at(await seats(sub, 6), -20))).toBe(200);
    expect(await rig.post(older)).toBe(200);
    const recordOf = () =>
      platformSql('select e.*, e.xmin::text from platform.billing_events e where event_id = $1', [
        older.id,
      ]);
    const [before, record] = [await everythingOf(tenantId), await recordOf()];
    expect(record).toEqual([expect.objectContaining({ outcome: 'older' })]);
    const retrieve = asked();
    expect(await rig.post(older)).toBe(200);
    expect(await everythingOf(tenantId)).toEqual(before);
    expect(await recordOf()).toEqual(record);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('while another writer changed the row: it is not taken for older, Stripe is asked', async () => {
    const { sub, tenantId } = await attached();
    const older = at(await seats(sub, 3), -30);
    expect(await rig.post(at(await seats(sub, 6), -20))).toBe(200);
    // `saveSubscription` writes no mark. What it wrote here is not what Stripe says.
    await saveSubscription(tenantId, 'standard', {
      ...subscriptionFields(subscriptionAt(rig, sub)),
      seats: 9,
    });
    const retrieve = asked();
    expect(await rig.post(older)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(retrieve).toHaveBeenCalledTimes(1);
    expect(await outcomeOf(older)).toBe('applied');
  });
});

describe('where the times do not decide', () => {
  it.each([
    ['the older state first', [0, 1]],
    ['the newer state first', [1, 0]],
  ])('equal times, %s: Stripe is asked once for each', async (_, order) => {
    const { sub, tenantId } = await attached();
    const events = [at(await seats(sub, 3), -20), at(await seats(sub, 6), -20)];
    const retrieve = asked();
    for (const [n, index] of order.entries()) {
      const event = events[index] as Stripe.Event;
      expect(await rig.post(event)).toBe(200);
      expect(await rowOf(tenantId)).toEqual([['active', 6]]);
      expect(retrieve).toHaveBeenCalledTimes(n + 1);
      expect(await lastOf(sub)).toEqual(named(event));
      expect(await outcomeOf(event)).toBe('applied');
    }
  });

  it.each([
    ['only its id', (sub: string) => ({ id: sub, object: 'subscription' })],
    ['its id in place of the object', (sub: string) => sub],
  ])('an event without the object (%s): Stripe is asked once', async (_, object) => {
    const { sub, tenantId } = await attached();
    const event = at(await seats(sub, 6), -20);
    const retrieve = asked();
    expect(await rig.post({ ...event, data: { object: object(sub) } })).toBe(200);
    expect(retrieve).toHaveBeenCalledTimes(1);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await outcomeOf(event)).toBe('applied');
  });

  it('an event without the object that names nothing: received, and nothing is changed', async () => {
    const { sub, tenantId } = await attached();
    const event = await seats(sub, 6);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await rig.post({ ...event, data: {} })).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 1]]);
    expect(await outcomeOf(event)).toBe('applied');
  });
});

describe('several events', () => {
  it.each([
    ['the older one first', false],
    ['the newer one first', true],
  ])('two at the same moment, %s', async (_, reversed) => {
    const { sub, tenantId } = await attached();
    const older = at(await seats(sub, 3), -30);
    const newer = at(await seats(sub, 6), -20);
    const both = reversed ? [newer, older] : [older, newer];
    expect(await Promise.all(both.map((event) => rig.post(event)))).toEqual([200, 200]);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await lastOf(sub)).toEqual(named(newer));
    expect(await outcomeOf(newer)).toBe('applied');
    // Asked for, or already known to be older: it depends on which was first.
    expect(['applied', 'older']).toContain(await outcomeOf(older));
  });

  it.each([
    [[0, 1, 2]],
    [[0, 2, 1]],
    [[1, 0, 2]],
    [[1, 2, 0]],
    [[2, 0, 1]],
    [[2, 1, 0]],
  ])('three in the order %j: the row says the newest state after each', async (order) => {
    const { sub, tenantId } = await attached();
    const events = [
      at(await seats(sub, 3), -30),
      at(await seats(sub, 5), -20),
      at(await seats(sub, 6), -10),
    ];
    for (const index of order) {
      expect(await rig.post(events[index])).toBe(200);
      expect(await rowOf(tenantId), `after event ${index}`).toEqual([['active', 6]]);
    }
    expect(await lastOf(sub)).toEqual(named(events[2] as Stripe.Event));
  });

  it('one is applied while Stripe answers for another, and leaves the row as it was: the older answer is not written over it', async () => {
    const { sub, tenantId } = await attached();
    const { subscriptions } = rig.stripe;
    const retrieve = subscriptions.retrieve.bind(subscriptions);
    const first = at(await seats(sub, 5), -20);
    let raced = false;
    asked().mockImplementation((async (id: string) => {
      const answer = await retrieve(id);
      if (!raced) {
        raced = true;
        // Back to the seats the row has had all along.
        expect(await rig.post(at(await seats(sub, 1), -20))).toBe(200);
        expect(await rowOf(tenantId)).toEqual([['active', 1]]);
      }
      return answer;
    }) as never);
    expect(await rig.post(first)).toBe(200);
    expect(raced).toBe(true);
    expect(await rowOf(tenantId)).toEqual([['active', 1]]);
  });

  it('a Checkout attaches the subscription, as it was before the event, while the event finds it nobody’s: the event is applied', async () => {
    const { sub, attach } = await paid();
    const item = subscriptionAt(rig, sub).items.data[0] as Stripe.SubscriptionItem;
    const event = at(await seats(sub, 6), -20);
    const platform = platformApi();
    let tenantId = '';
    const racing = {
      ...platform,
      billing_event_applied: async (...args: Parameters<typeof platform.billing_event_applied>) => {
        if (!tenantId) {
          item.quantity = 1;
          tenantId = await attach();
          expect(await rowOf(tenantId)).toEqual([['active', 1]]);
          item.quantity = 6;
        }
        return platform.billing_event_applied(...args);
      },
    };
    expect(await onBillingEvent(event, { ...rig.deps, platform: racing })).toBe(true);
    expect(tenantId).not.toBe('');
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await lastOf(sub)).toEqual(named(event));
  });
});

describe('an ended subscription', () => {
  it('stays ended, whatever comes after and whatever its time says', async () => {
    const { sub, tenantId } = await attached();
    const change = await seats(sub, 3);
    const end = at(await cancelled(sub), -10);
    expect(await rig.post(end)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['canceled', 3]]);
    for (const [seconds, outcome] of [
      [-30, 'older'],
      [-10, 'applied'],
      [30, 'applied'],
    ] as const) {
      const late = { ...at(change, seconds), id: `${change.id}_${seconds}` };
      expect(await rig.post(late)).toBe(200);
      expect(await rowOf(tenantId), `the event at ${seconds}`).toEqual([['canceled', 3]]);
      expect(await outcomeOf(late), `the event at ${seconds}`).toBe(outcome);
    }
  });

  it('is ended by its event also when Stripe cannot be asked', async () => {
    const { sub, tenantId } = await attached();
    const end = await cancelled(sub);
    const retrieve = asked().mockRejectedValue(new Error('Stripe is away'));
    expect(await rig.post(end)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['canceled', 1]]);
    expect(retrieve).not.toHaveBeenCalled();
  });
});
