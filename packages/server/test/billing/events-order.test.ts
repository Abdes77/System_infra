// TUI08S13b: a state from Stripe is never written over a newer one. Whatever the order in which the
// events of a subscription arrive, its row is at every moment what Stripe says last: an older event is
// recorded as `older` and changes nothing, an end is final, and for any other Stripe is asked (the
// head comment of src/billing/events.ts, "The order"). When Stripe gives no answer the event is not
// applied and comes again. The row is looked at after every delivery, not
// only after the last one. Stripe is the stand-in, no live call.
import { platformApi } from '@erp/db';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent, subscriptionFields, subscriptionSeats } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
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
  workspaceSession,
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

/** One time for all events, so that no second ends between two of them. The attach is at -60. */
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
    expect(await rig.post(at(await sessionEvent(rig, session), -60))).toBe(200);
    return tenantOf(signup.id);
  };
  return { sub, attach, email: signup.email };
}
/** A workspace whose subscription was read from Stripe at the attach, and from no event. */
async function attached() {
  const { sub, attach, email } = await paid();
  return { sub, email, tenantId: await attach() };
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
/** What was recorded of an event: `applied`, `older`, `missing`, or null while it is not done. */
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
/** The failed deliveries of an event. */
async function failuresOf(event: Stripe.Event) {
  const [row] = await platformSql(
    'select tries from platform.billing_event_failures where event_id = $1',
    [event.id],
  );
  return (row?.tries as number | undefined) ?? 0;
}
const named = ({ id, created }: Stripe.Event) => ({ id, created });
/** A promise the test resolves itself. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((done) => {
    open = done;
  });
  return { opened, open };
}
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

  it('made before the event that attached the subscription: the row was read after it', async () => {
    const { sub, tenantId } = await attached();
    // It contradicts Stripe, and would be saved were it believed or taken for news.
    const older = at(await seats(sub, 3), -61);
    const retrieve = asked();
    expect(await rig.post(older)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 1]]);
    expect(retrieve).not.toHaveBeenCalled();
    expect(await outcomeOf(older)).toBe('older');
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

  it.each([[[0, 1, 2]], [[0, 2, 1]], [[1, 0, 2]], [[1, 2, 0]], [[2, 0, 1]], [[2, 1, 0]]])(
    'three in the order %j: the row says the newest state after each',
    async (order) => {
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
    },
  );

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

  it.each([
    ['after the other was attached', false],
    ['before the other was attached', true],
  ])('its end, %s, leaves the seats of the subscription bought since', async (_, endFirst) => {
    const { sub: a, tenantId, email } = await attached();
    const change = at(await seats(a, 2), -30);
    const end = await cancelled(a);
    const customer = subscriptionAt(rig, a).customer as string;
    const session = await workspaceSession(rig, { tenantId, email }, customer);
    const b = await paySession(rig, session);
    await seats(b, 4);
    const bought = await sessionEvent(rig, session);
    const isB = async () => {
      expect(await currentOf(tenantId)).toEqual([b]);
      expect(await subscriptionSeats(tenantId)).toBe(4);
    };
    if (endFirst) {
      expect(await rig.post(end)).toBe(200);
      expect(await subscriptionSeats(tenantId)).toBeNull();
    }
    expect(await rig.post(bought)).toBe(200);
    await isB();
    // The end again too, as another event: it is about A alone, whenever it comes.
    for (const late of [end, { ...end, id: `${end.id}_again` }, change]) {
      expect(await rig.post(late)).toBe(200);
      await isB();
    }
    expect(subscriptionAt(rig, b).status).toBe('active');
    expect((await everythingOf(tenantId)).plan_key).toBe('standard');
  });
});

describe('the read at Stripe', () => {
  const { errors } = Stripe;
  type Raw = ConstructorParameters<typeof errors.StripeError>[0];
  const connection = (message: string) => new errors.StripeConnectionError({ message } as Raw);

  /** An event whose read fails is not applied; delivered again it is. */
  async function failsThenApplies(fail: () => void, mend: () => void) {
    const { sub, tenantId } = await attached();
    const event = at(await seats(sub, 6), -20);
    const before = await everythingOf(tenantId);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fail();
    for (const tries of [1, 2]) {
      expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
      expect(await everythingOf(tenantId)).toEqual(before);
      expect(await outcomeOf(event)).toBeNull();
      expect(await failuresOf(event)).toBe(tries);
    }
    mend();
    expect(await rig.post(event)).toBe(200);
    expect(await rowOf(tenantId)).toEqual([['active', 6]]);
    expect(await outcomeOf(event)).toBe('applied');
    expect(await lastOf(sub)).toEqual(named(event));
  }

  it.each([
    ['times out', connection('Request aborted due to timeout being reached (10000ms)')],
    ['finds no network', connection('connect ECONNREFUSED')],
    ['meets a failure of Stripe', new errors.StripeAPIError({ statusCode: 500 } as Raw)],
    [
      'has a wrong key',
      new errors.StripeAuthenticationError({ statusCode: 401, message: 'Invalid API Key' } as Raw),
    ],
    [
      'has a key that may not read it',
      new errors.StripePermissionError({ statusCode: 403, code: 'resource_missing' } as Raw),
    ],
  ])('%s: the event is noted, not applied, and applied when it comes again', async (_, error) => {
    const { subscriptions } = rig.stripe;
    let retrieve = vi.spyOn(subscriptions, 'retrieve');
    await failsThenApplies(
      () => {
        retrieve.mockRejectedValue(error);
      },
      () => {
        retrieve.mockRestore();
        retrieve = asked();
      },
    );
    // Bounded, so that the event fails while Stripe still waits for our answer.
    expect(retrieve).toHaveBeenCalledWith(expect.any(String), {}, EVENT_READ);
  });

  it('is bounded for every other kind of event too', async () => {
    const { sub, attach, email } = await paid();
    const retrieve = asked();
    /** The subscriptions Stripe was asked for since the last look, each within the bound. */
    const reads = () => {
      const calls = retrieve.mock.calls.splice(0) as unknown[][];
      for (const call of calls) expect(call).toEqual([expect.any(String), {}, EVENT_READ]);
      return calls.map((call) => call[0]);
    };
    const invoiceOf = async (work: () => Promise<unknown>) => {
      const event = (await rig.hold(work)).find((e) => e.type.startsWith('invoice.'));
      if (!event) throw new Error('no invoice was sent');
      return event;
    };
    const tenantId = await attach();
    expect(reads()).toEqual([sub]);
    // The invoice of a second one: it is looked up, then the one the workspace keeps.
    const customer = subscriptionAt(rig, sub).customer as string;
    const session = await workspaceSession(rig, { tenantId, email }, customer);
    const second = await invoiceOf(() => rig.mock.pay(session));
    expect(await rig.post(second)).toBe(200);
    expect(reads()).toEqual([sessionAt(rig, session).subscription, sub]);
    // A payment from before the failure that started the clock.
    const early = await invoiceOf(() => rig.mock.renew(sub, 'paid'));
    expect(await rig.post(await invoiceOf(() => rig.mock.renew(sub, 'failed')))).toBe(200);
    reads();
    expect(await rig.post(at(early, -3600))).toBe(200);
    expect(reads()).toEqual([sub]);
  });

  it('with a key of another account or mode, which knows neither the subscription nor its customer: not ended', async () => {
    const { mock } = rig;
    const maps = [mock.state.subscriptions, mock.state.customers];
    const all = maps.map((map) => new Map(map));
    await failsThenApplies(
      () => {
        for (const [n, map] of maps.entries()) {
          all[n] = new Map(map);
          map.clear();
        }
      },
      () => {
        for (const [n, map] of maps.entries()) {
          for (const [id, value] of all[n] ?? []) map.set(id, value);
        }
      },
    );
  });

  it.each([
    ['', (event: Stripe.Event) => event],
    [
      ' and the event carries only its id',
      (event: Stripe.Event) =>
        ({ ...event, data: { object: { id: (event.data.object as { id: string }).id } } }) as never,
    ],
  ])(
    'says there is no such subscription, with a key that knows the customer%s: it is ended, and the record says so',
    async (_, shape) => {
      const { sub, tenantId } = await attached();
      const event = shape(at(await seats(sub, 6), -20));
      rig.mock.state.subscriptions.delete(sub);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await rig.post(event)).toBe(200);
      // Ended as it was: nothing of the event is saved.
      expect(await rowOf(tenantId)).toEqual([['canceled', 1]]);
      expect(await subscriptionSeats(tenantId)).toBeNull();
      expect(await outcomeOf(event)).toBe('missing');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(sub));
      const before = await everythingOf(tenantId);
      expect(await rig.post(event)).toBe(200);
      expect(await everythingOf(tenantId)).toEqual(before);
    },
  );

  it.each([
    ['the older answer is saved first', [0, 1]],
    ['the newer answer is saved first', [1, 0]],
  ])(
    'two events of the same second ask at the same moment, %s: the newer answer stays',
    async (_, order) => {
      const { sub, tenantId } = await attached();
      const events = [at(await seats(sub, 5), -20), at(await seats(sub, 6), -20)];
      const item = subscriptionAt(rig, sub).items.data[0] as Stripe.SubscriptionItem;
      const { subscriptions } = rig.stripe;
      const retrieve = subscriptions.retrieve.bind(subscriptions);
      const gates = [gate(), gate()];
      const answered = [gate(), gate()];
      let calls = 0;
      asked().mockImplementation((async (id: string) => {
        const n = calls;
        calls += 1;
        const answer = await retrieve(id);
        answered[n]?.open();
        await gates[n]?.opened;
        return answer;
      }) as never);
      // Both read the state before either saves; the first is answered 5, the second 6.
      const posts: Promise<number>[] = [];
      for (const [n, quantity] of [5, 6].entries()) {
        item.quantity = quantity;
        posts.push(rig.post(events[n]));
        await answered[n]?.opened;
      }
      const seen: unknown[] = [];
      for (const n of order) {
        gates[n]?.open();
        expect(await posts[n]).toBe(200);
        seen.push((await rowOf(tenantId))[0]?.[1]);
      }
      // The one that comes second is refused under the lock, whichever it is, and asks again.
      expect(seen).toEqual(order[0] === 0 ? [5, 6] : [6, 6]);
      expect(calls).toBe(3);
    },
  );
});
