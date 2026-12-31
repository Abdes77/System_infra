// TUI26S03b: the end that was set on an older `unpaid` subscription with a debt fits what comes after it
// (autobuild/SPEC.md D18; migration 5995, src/billing/end-wish.ts and cancel.ts): another plan, a later last
// day, a payment of the debt, and an end at once that Stripe did not make. Through the whole app and the events
// of the stand-in, no live call; days pass by moving back every time known of the workspace.
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { stripeClient } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { holdSweep, platformSql } from './advance-support.ts';
import { atStripe, clockOf, DAY, endOf, holdOf, rowOf, stateOf } from './ended-support.ts';
import {
  forget,
  isOwed,
  lastPeriod,
  noAnswer,
  type Owing,
  owing as olderOwing,
  onStripe,
  quiet,
  requests,
  saysNo,
  silent,
  sweep,
} from './older-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  grantSelfService,
  paidTenant,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
let yearly: string;
let release: (() => Promise<void>) | undefined;
const all: string[] = [];
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  yearly = await testPlan(rig, 'yearly', { unitAmount: 90_000, interval: 'year' });
}, 60_000);
beforeAll(async () => {
  release = await holdSweep();
}, 120_000);
afterEach(() => {
  vi.restoreAllMocks();
  rig.held.splice(0);
  rig.mock.state.refuseUnpaidEnd = false;
});
afterAll(async () => {
  try {
    await forget(all);
  } finally {
    await release?.();
  }
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

const TEN_MINUTES = 11 / 1440;
const owing = (days = 0) => olderOwing(rig, all, days);
const periodEnd = (id: string) => atStripe(rig, id).items.data[0]?.current_period_end as number;
const noEnd = (ws: Owing) =>
  expect(atStripe(rig, ws.old)).toMatchObject({
    status: 'unpaid',
    cancel_at: null,
    cancel_at_period_end: false,
  });
const reasons = async (ws: Owing) =>
  (await ws.alerts()).map((a) => [(a.params as { reason: string }).reason, a.resolved]);
const pressed = (answer: { status: number; data: unknown }) =>
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
/** Why a press was refused. */
const refusal = ({ data }: { data: unknown }) =>
  (data as { data?: { issues?: { code: string }[] } }).data?.issues?.[0]?.code;

/** The older one ends an hour after `id`'s period at Stripe and in our row, or up to `more` seconds later. */
async function endsAfter(ws: Owing, id = ws.id, more = 5) {
  const { cancel_at: at, status } = atStripe(rig, ws.old);
  expect(status).toBe('unpaid');
  expect(at).toBeGreaterThanOrEqual(periodEnd(id) + 3600);
  expect(at).toBeLessThanOrEqual(periodEnd(id) + 3600 + more);
  expect((await rowOf(ws.old)).cancel_at).toEqual(new Date((at as number) * 1000));
}
/** Cancelled, the last day has come, and the older one has some time left. `untold`: that end is kept in `rig.held`. */
async function over(days = 0, untold = false): Promise<Owing> {
  const ws = await owing(days);
  pressed(await ws.cancel());
  await ws.passes((Date.parse(ws.day) - Date.now()) / DAY + 0.005);
  if (untold) await rig.hold(() => rig.mock.endPeriod(ws.id));
  else await rig.mock.endPeriod(ws.id);
  expect(atStripe(rig, ws.old).cancel_at).toBeGreaterThan(Date.now() / 1000);
  lastPeriod(rig, ws.old);
  await isOwed(ws);
  return ws;
}
/** The one that runs is renewed, and Stripe tells it: its period ends a month from now. */
async function renewed(ws: Owing) {
  await rig.mock.renew(ws.id, 'paid');
  await rig.mock.setQuantity(ws.id, 2);
}
/** The customer buys a plan again and pays; answers its subscription. */
async function buys(ws: Owing): Promise<string> {
  const res = await ws.call('billing.checkout', { planKey: 'standard', seats: 2 });
  pressed(res);
  const session = await rig.mock.pay((res.data as { url: string }).url.split('/').at(-1) as string);
  const id = session.subscription as string;
  expect(await rowOf(id)).toMatchObject({ status: 'active', reference_id: ws.tenantId });
  ws.ids.push(id);
  return id;
}
/** What Stripe does when a planned end of the older one comes; nothing where it has none. */
async function itsEndComes(ws: Owing) {
  const { cancel_at: at } = atStripe(rig, ws.old);
  if (at) await rig.mock.endPeriod(ws.old);
}
/** The debt stood all along; paying it opens the workspace. */
async function payingOpens(ws: Owing) {
  await isOwed(ws);
  await rig.mock.payOpen(ws.old);
  expect(await clockOf(ws.tenantId)).toBeNull();
  expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
  expect(await ws.status()).not.toHaveProperty('pastDueSince', expect.any(String));
}
/** Another run has nothing to ask. */
async function settled(ws: Owing) {
  await ws.passes(TEN_MINUTES);
  expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
}
describe('another plan is bought before the end of the older one', () => {
  it.each([
    ['an hour after the last day', 0],
    ['with its own longer period', 20],
  ])('its end, %s, is taken back once; the debt stays and paying it opens', async (_, days) => {
    const ws = await over(days);
    await buys(ws);
    await isOwed(ws);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    noEnd(ws);
    expect(await rowOf(ws.old)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
    expect(await ws.takenBack()).toEqual([ws.old]);
    expect(await ws.alerts()).toEqual([]);
    await settled(ws);
    await ws.passes(days + 0.05);
    await itsEndComes(ws);
    await payingOpens(ws);
  });

  it.each([
    ['it did it', true],
    ['it did nothing', false],
  ])('the answer is lost, %s: taken back once, on record once', async (_, did) => {
    const ws = await over(20);
    await buys(ws);
    const heard = silent(rig, ws, did);
    await ws.sweep();
    heard();
    expect(await reasons(ws)).toEqual([['back_no_answer', false]]);
    await ws.passes(TEN_MINUTES);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: did ? 0 : 1 });
    noEnd(ws);
    expect(await ws.takenBack()).toEqual([ws.old]);
    expect(await reasons(ws)).toEqual([['back_no_answer', true]]);
    await settled(ws);
    await ws.passes(21);
    await itsEndComes(ws);
    await payingOpens(ws);
  });

  it('Stripe refuses to take it back: staff see it once, and it is asked for again', async () => {
    const ws = await over(20);
    await buys(ws);
    quiet();
    const no = onStripe('update', () => Promise.reject(saysNo()));
    const report = vi.fn();
    for (let n = 0; n < 3; n += 1) {
      expect(await requests(ws.old, () => ws.sweep({ report }))).toEqual({
        retrieve: 1,
        update: 1,
      });
      expect(await reasons(ws)).toEqual([['back_refused', false]]);
      await ws.passes(TEN_MINUTES);
    }
    expect(report).not.toHaveBeenCalled();
    no.mockRestore();
    await ws.sweep();
    noEnd(ws);
    expect(await reasons(ws)).toEqual([['back_refused', true]]);
    expect(await ws.takenBack()).toEqual([ws.old]);
    await isOwed(ws);
  });

  it.each([
    ['before the sweep', false, false],
    ['after the sweep', true, false],
    ['after a sweep whose answer was lost', true, true],
  ])(
    'the new plan is cancelled again, %s: it ends after the new last day',
    async (_, swept, lost) => {
      const ws = await over(20);
      const next = await buys(ws);
      if (swept) {
        const heard = lost ? silent(rig, ws, true) : null;
        await ws.sweep();
        heard?.();
      }
      const { cancelEndsAt } = await ws.status();
      pressed(await ws.call('billing.cancel', { endsAt: cancelEndsAt }));
      await endsAfter(ws, next);
      expect(await ws.onRecord()).toEqual([ws.id, ws.old, ws.old, next].sort());
      expect((await reasons(ws)).every(([, resolved]) => resolved)).toBe(true);
      await settled(ws);
      // The old end would have come by now.
      await ws.passes(21);
      await isOwed(ws);
      await ws.passes(9.2);
      await rig.mock.endPeriod(next);
      await isOwed(ws);
      await rig.mock.endPeriod(ws.old);
      await payingOpens(ws);
    },
  );

  it('it is cancelled at Stripe by staff before the sweep: the end is set anew by the sweep', async () => {
    const ws = await over(20);
    const next = await buys(ws);
    await rig.stripe.subscriptions.update(next, { cancel_at_period_end: true });
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    await endsAfter(ws, next);
    expect(await ws.onRecord()).toEqual([ws.id, ws.old, ws.old].sort());
    await settled(ws);
  });

  it('a server from before migration 5995 set that end: it is taken back all the same', async () => {
    const ws = await owing();
    // It notes the wish, asks Stripe and says it is done; for which day it asked, it does not say.
    const api = platformApi();
    expect(await api.billing_end_wish(ws.tenantId, ws.old, new Date(ws.day))).toBe(false);
    await rig.stripe.subscriptions.update(ws.id, { cancel_at_period_end: true });
    expect(await api.billing_end_wish(ws.tenantId, ws.old, new Date(ws.day))).toBe(true);
    const day = Math.floor(Date.parse(ws.day) / 1000) + 3600;
    await rig.stripe.subscriptions.update(ws.old, { cancel_at: day });
    expect(await api.billing_end_wish_settled(ws.old, true)).toBe(true);
    await rig.stripe.subscriptions.update(ws.id, { cancel_at_period_end: false });
    await ws.passes(TEN_MINUTES);
    await ws.sweep();
    noEnd(ws);
    await isOwed(ws);
  });

  it('two runs at once, and a run beside the press: one end, one row for each change', async () => {
    const ws = await over(20);
    const next = await buys(ws);
    expect(await requests(ws.old, () => Promise.all([ws.sweep(), ws.sweep()]))).toEqual({
      retrieve: 1,
      update: 1,
    });
    noEnd(ws);
    expect(await ws.takenBack()).toEqual([ws.old]);
    const { cancelEndsAt } = await ws.status();
    const press = () => ws.call('billing.cancel', { endsAt: cancelEndsAt });
    const [, one, two] = await Promise.all([ws.sweep(), press(), press()]);
    for (const res of [one, two]) pressed(res);
    await ws.passes(TEN_MINUTES);
    await ws.sweep();
    await endsAfter(ws, next);
    expect(await ws.onRecord()).toEqual([ws.id, ws.old, ws.old, next].sort());
    await settled(ws);
  });

  const dies = async () => {
    throw new Error('the process died');
  };
  it.each<[string, Partial<PlatformApi>]>([
    ['before our row says it', { billing_subscription_save: dies }],
    ['before it is settled', { billing_end_wish_settled: dies }],
  ])('the run dies after Stripe took it back, %s: once on record', async (_, platform) => {
    const ws = await over(20);
    await buys(ws);
    quiet();
    await rig.hold(() => ws.sweep({ platform }));
    noEnd(ws);
    await ws.passes(TEN_MINUTES);
    expect((await requests(ws.old, () => ws.sweep())).update).toBe(0);
    expect(await ws.takenBack()).toEqual([ws.old]);
    await settled(ws);
    await isOwed(ws);
  });
});

describe('the debt is paid between the last paid day and the end of the older one', () => {
  type Told = 'paid' | 'again' | 'updated' | 'ended';
  const orders: Told[][] = [
    ['paid', 'updated', 'ended'],
    ['updated', 'paid', 'ended'],
    ['paid', 'ended', 'updated'],
    ['ended', 'paid', 'updated'],
    ['ended', 'updated', 'paid'],
    ['updated', 'ended', 'paid'],
  ];
  /** Paid at Stripe, its events kept: `invoice.paid`, that it runs again, and the end once it comes. */
  async function paidUnheard(days: number, untold = false) {
    const ws = await over(days, untold);
    const last = untold ? JSON.parse(rig.held.splice(0)[0] as string) : null;
    await rig.hold(() => rig.mock.payOpen(ws.old));
    const [paid, updated] = rig.held.splice(0).map((e) => JSON.parse(e));
    expect([paid.type, updated.type]).toEqual(['invoice.paid', 'customer.subscription.updated']);
    const invoice = paid.data.object.id as string;
    const at = Date.now();
    const events: Partial<Record<Told, () => unknown>> = {
      paid: () => paid,
      updated: () => updated,
    };
    const tell = async (what: Told) => {
      // Twice: the same event, and another one that says the same.
      const event = events[what]?.() as { id: string; type: string };
      const second =
        what === 'paid'
          ? buildEvent('invoice.paid', rig.mock.state.invoices.get(invoice))
          : { ...event, id: `${event.id}_2` };
      for (const one of [event, event, second]) expect((await rig.post(one)).status).toBe(200);
    };
    const ends = async () => {
      await rig.hold(() => rig.mock.endPeriod(ws.old));
      const [ended] = rig.held.splice(0).map((e) => JSON.parse(e));
      events.ended = () => ended;
    };
    return { ws, tell, ends, at, last };
  }
  /** Open until `until`, and then shut. */
  async function openUntil(ws: Owing, until: number) {
    expect(await clockOf(ws.tenantId)).toBeNull();
    const left = (until - Date.now()) / DAY;
    await ws.passes(left - 0.02);
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
    await ws.passes(0.04);
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut', restrictedAt: null });
  }

  describe.each(orders)('told %s, %s, %s, each twice', (...order) => {
    it.each([
      ['less than 14 days left', 0],
      ['more than 14 days left', 20],
    ])('%s, the end told in its turn', async (_, days) => {
      const { ws, tell, ends, at } = await paidUnheard(days);
      const before = order.indexOf('ended');
      for (const what of order.slice(0, before)) {
        await tell(what);
        if (what === 'paid') {
          expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
        }
      }
      // The end comes at Stripe on its day.
      const left = atStripe(rig, ws.old).cancel_at as number;
      const wait = left - Date.now() / 1000 + 60;
      await ws.passes(wait / 86_400);
      await ends();
      for (const what of order.slice(before)) await tell(what);
      // The 14 days count from when we heard of the payment; the paid period ended a minute ago.
      const heard = before > 0 ? at - wait * 1000 : Date.now();
      await openUntil(ws, Math.max(heard + 14 * DAY, days ? Date.now() - 60_000 : 0));
    });
  });

  it.each<[string, boolean, Told[]]>([
    ['runs again, paid', false, ['updated', 'paid']],
    ['paid, runs again', false, ['paid', 'updated']],
    ['runs again, paid, of one that staff made by hand', true, ['updated', 'paid']],
    ['paid, runs again, of one that staff made by hand', true, ['paid', 'updated']],
  ])(
    'the end of the one it ran on is told last, after %s: the 14 days all the same',
    async (_, byHand, order) => {
      const { ws, tell, ends, at, last } = await paidUnheard(0, true);
      if (byHand) atStripe(rig, ws.old).metadata = {};
      for (const what of order) await tell(what);
      expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
      expect((await rig.post(last)).status).toBe(200);
      const wait = (atStripe(rig, ws.old).cancel_at as number) - Date.now() / 1000 + 60;
      await ws.passes(wait / 86_400);
      await ends();
      await tell('ended');
      await openUntil(ws, at - wait * 1000 + 14 * DAY);
    },
  );

  it('its end is taken back afterwards: it runs on, and the 14 days are gone', async () => {
    const { ws, tell } = await paidUnheard(0);
    await tell('updated');
    await tell('paid');
    expect(await holdOf(ws.tenantId)).not.toBeNull();
    expect((await endOf(ws.tenantId)).openUntil?.getTime()).toBeGreaterThan(Date.now() + 13 * DAY);
    pressed(await ws.resume());
    expect(atStripe(rig, ws.old)).toMatchObject({ status: 'active', cancel_at: null });
    expect(await holdOf(ws.tenantId)).toBeNull();
  });
});

describe('the last day moves later', () => {
  it('by a change of plan after the cancellation: the end is set anew, once', async () => {
    const ws = await owing();
    await grantSelfService(ws.tenantId);
    pressed(await ws.cancel());
    const was = atStripe(rig, ws.old).cancel_at as number;
    const price = [...rig.mock.state.prices.values()].find((p) => p.lookup_key === yearly);
    const [item] = atStripe(rig, ws.id).items.data;
    await rig.stripe.subscriptions.update(ws.id, {
      items: [{ id: item?.id as string, price: price?.id as string }],
    });
    const { endsAt } = await ws.status();
    expect(Date.parse(endsAt as string)).toBeGreaterThan(was * 1000);
    await ws.passes(TEN_MINUTES);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    await endsAfter(ws);
    expect(await ws.onRecord()).toEqual([ws.id, ws.old, ws.old].sort());
    await settled(ws);
    await isOwed(ws);
  });

  it.each([
    ['refused', 'refused'],
    ['its answer lost, done', 'did'],
    ['its answer lost, not done', 'did_not'],
  ])('and setting it anew is %s: staff see it, then it is set, once on record', async (_, how) => {
    const ws = await owing();
    pressed(await ws.cancel());
    await ws.passes(2);
    await renewed(ws);
    await ws.passes(TEN_MINUTES);
    quiet();
    if (how === 'refused') {
      const no = onStripe('update', () => Promise.reject(saysNo()));
      await ws.sweep();
      no.mockRestore();
    } else {
      const heard = silent(rig, ws, how === 'did');
      await ws.sweep();
      heard();
    }
    expect(await reasons(ws)).toEqual([[how === 'refused' ? 'refused' : 'no_answer', false]]);
    await ws.passes(1.01);
    await ws.sweep();
    await ws.passes(TEN_MINUTES);
    await ws.sweep();
    await endsAfter(ws);
    expect(await ws.onRecord()).toEqual([ws.id, ws.old, ws.old].sort());
    expect((await reasons(ws)).map(([, resolved]) => resolved)).toEqual([true]);
    await isOwed(ws);
  });

  it('by a renewal during the press: the press sets it after the new day, and so does the next', async () => {
    const ws = await owing();
    await ws.passes(2);
    const { cancelEndsAt } = await ws.status();
    let first = true;
    onStripe('update', async (real, id) => {
      if (id === ws.id && first) {
        first = false;
        await rig.mock.renew(ws.id, 'paid');
      }
      return real();
    });
    const res = await ws.call('billing.cancel', { endsAt: cancelEndsAt });
    expect([res.status === 200, refusal(res)]).toEqual([false, 'changed_meanwhile']);
    await endsAfter(ws);
    const { endsAt } = await ws.status();
    pressed(await ws.call('billing.cancel', { endsAt }));
    await endsAfter(ws);
    await isOwed(ws);
    // One that was set for the day before is set anew by the next press, too.
    await ws.passes(2);
    await renewed(ws);
    pressed(await ws.call('billing.cancel', { endsAt: (await ws.status()).endsAt }));
    await endsAfter(ws);
    await settled(ws);
  });

  it('an end that staff set before the last day: left alone, staff see it, and it closes when it fits', async () => {
    const ws = await owing();
    const early = Math.floor(Date.now() / 1000) + 5 * 86_400;
    await rig.stripe.subscriptions.update(ws.old, { cancel_at: early });
    pressed(await ws.cancel());
    expect(atStripe(rig, ws.old).cancel_at).toBe(early);
    expect(await reasons(ws)).toEqual([['ends_too_early', false]]);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    expect(await reasons(ws)).toEqual([['ends_too_early', false]]);
    // The cancellation is taken back: an end of staff is not.
    pressed(await ws.resume());
    expect(atStripe(rig, ws.old).cancel_at).toBe(early - 86_400);
    pressed(await ws.call('billing.cancel', { endsAt: (await ws.status()).cancelEndsAt }));
    const later = periodEnd(ws.id) + 86_400;
    await rig.stripe.subscriptions.update(ws.old, { cancel_at: later });
    await ws.sweep();
    expect(await reasons(ws)).toEqual([['ends_too_early', true]]);
    expect(atStripe(rig, ws.old).cancel_at).toBe(later);
    // And again when the last day moves past it.
    await ws.passes(3);
    await renewed(ws);
    await ws.passes(TEN_MINUTES);
    await ws.sweep();
    expect((await reasons(ws)).at(-1)).toEqual(['ends_too_early', false]);
    expect(atStripe(rig, ws.old).cancel_at).toBe(later - 3 * 86_400 - 660);
    await isOwed(ws);
  });

  it('staff remove our end at Stripe, and the sweep is the first to hear of it: it is not set again', async () => {
    const ws = await owing();
    pressed(await ws.cancel());
    await ws.passes(2);
    await renewed(ws);
    await rig.hold(() => rig.stripe.subscriptions.update(ws.old, { cancel_at: '' }));
    await ws.passes(TEN_MINUTES);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 0 });
    expect(await ws.takenBack()).toEqual([ws.old]);
    await settled(ws);
    await ws.passes(1);
    await settled(ws);
    noEnd(ws);
    // The next press sets it.
    pressed(await ws.call('billing.cancel', { endsAt: (await ws.status()).endsAt }));
    await endsAfter(ws);
    await isOwed(ws);
  });
});

describe('an end at once that Stripe did not make', () => {
  it.each([
    ['the press fails twice', 2],
    ['the press fails, and Stripe cannot be read', 1],
  ])(
    '%s: that passes for no end, and one that is wished later is asked for',
    async (_, presses) => {
      const ws = await owing();
      const since = await clockOf(ws.tenantId);
      const setClock = (at: Date | null) =>
        platformSql(
          'update platform.tenant_billing set past_due_since = $2 where tenant_id = $1::uuid',
          [ws.tenantId, at],
        );
      // No debt was heard of yet, so it is ended at once.
      await setClock(null);
      quiet();
      let away = false;
      const spies = [
        onStripe('cancel', () => {
          away = presses === 1;
          return Promise.reject(noAnswer());
        }),
        onStripe('retrieve', (real) => (away ? Promise.reject(noAnswer()) : real())),
      ];
      for (let n = 0; n < presses; n += 1) expect((await ws.cancel()).status).toBe(500);
      for (const spy of spies) spy.mockRestore();
      noEnd(ws);
      // Now the debt is heard of. He presses again, and the answers about the older one are lost.
      await setClock(since);
      const heard = silent(rig, ws, false);
      pressed(await ws.cancel());
      heard();
      expect(await reasons(ws)).toEqual([['no_answer', false]]);
      await ws.passes(TEN_MINUTES);
      await ws.sweep();
      expect(await reasons(ws)).toEqual([['no_answer', false]]);
      noEnd(ws);
      await ws.passes(1);
      await ws.sweep();
      await endsAfter(ws);
      expect(await reasons(ws)).toEqual([['no_answer', true]]);
      expect(await ws.onRecord()).toEqual([ws.id, ws.old].sort());
      await isOwed(ws);
    },
  );
});

describe('what it costs', () => {
  it('an end that fits is asked about no more, through the last day and after it', async () => {
    const ws = await owing();
    pressed(await ws.cancel());
    const asks = async () =>
      expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    for (const days of [1, 20, 5]) {
      await ws.passes(days);
      await asks();
    }
    await ws.passes((periodEnd(ws.id) - Date.now() / 1000) / 86_400 + 0.005);
    await asks();
    await rig.mock.endPeriod(ws.id);
    await asks();
    await rig.mock.endPeriod(ws.old);
    await asks();
    await payingOpens(ws);
  });

  it('a workspace without an older debt: each press asks Stripe as before, the sweep asks nothing', async () => {
    const t = await paidTenant(rig, 2);
    all.push(t.tenantId);
    const owner = await signInAs(t.ownerEmail, t.host);
    const call = (name: string, input?: unknown) => testApp().as(owner, t.host).call(name, input);
    const { subscriptions } = stripeClient();
    const spies = (['retrieve', 'update', 'cancel', 'list'] as const).map((name) =>
      vi.spyOn(subscriptions, name),
    );
    const asked = async (work: () => Promise<unknown>) => {
      for (const spy of spies) spy.mockClear();
      await work();
      return spies.map((spy) => spy.mock.calls.length);
    };
    const status = (await call('billing.status')).data as { cancelEndsAt: string };
    const press = async () =>
      pressed(await call('billing.cancel', { endsAt: status.cancelEndsAt }));
    const none = () => asked(() => sweep([t.tenantId]));
    expect(await none()).toEqual([0, 0, 0, 0]);
    expect(await asked(press)).toEqual([2, 1, 0, 0]);
    expect(await none()).toEqual([0, 0, 0, 0]);
    expect(await asked(async () => pressed(await call('billing.resume')))).toEqual([2, 1, 0, 0]);
    expect(await none()).toEqual([0, 0, 0, 0]);
  });
});
