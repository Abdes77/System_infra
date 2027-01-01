// TUI26S02c: Stripe gave up charging a subscription (`unpaid`) and the event of the failed payment was lost,
// beside a subscription that ended long ago (autobuild/SPEC.md D15). The day of the old one would shut the
// workspace in that moment, told by nobody: it is open for 14 days. Events go through the whole app; Stripe is the stand-in, no live call. Days pass by moving back every time that is known of the
// workspace (`ended-support.ts`).
// TUI26S02d: the same 14 days, once per debt and from the moment we first hear of it, where nothing older is
// there and Stripe ends the subscription; and the mails its customer gets.
// Since chain E's repairs 18 an event of Stripe that says it starts the debt clock. So these cases are about
// what our rows alone say (`heard`; through the sweep's own question: `swept`), and about what an event adds afterwards.
// TUI26S02e: from the end when no mail had named a day for that debt, once; and who pays behind the end has the
// whole period he paid for, in whatever order the payment and the end are told.
import { platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import { askAboutSubscription } from '../../src/billing/ask-end.ts';
import { subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { BILLING_NOTICE_JOB } from '../../src/jobs/billing-notice.ts';
import { unique } from '../request-path/support.ts';
import {
  dayOf,
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  platformSql,
  sweepClock,
  usePolicy,
} from './advance-support.ts';
import {
  atStripe,
  clockOf,
  daysPass,
  endOf,
  holdOf,
  inFourteenDays,
  rowOf,
  stateOf,
  subscriptionAged,
} from './ended-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  paidTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
}, 60_000);
afterAll(() => rig?.close());

async function told(event: unknown, processed = true) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed }]);
}

/**
 * A workspace whose renewal failed at Stripe, which then gave up: no event of it is told yet. `old`: it had
 * a subscription before, which ended 300 days ago.
 */
async function givenUp({ old = true } = {}) {
  const t = await paidTenant(rig);
  const ids = [t.subscriptionId];
  if (old) {
    const long = Math.floor(Date.now() / 1000) - 300 * 86_400;
    const ended = structuredClone(atStripe(rig, t.subscriptionId));
    Object.assign(ended, { id: `sub_${unique('old')}`, status: 'canceled', latest_invoice: null });
    Object.assign(ended, { canceled_at: long, ended_at: long });
    Object.assign(ended.items.data[0] ?? {}, { current_period_end: long });
    rig.mock.state.subscriptions.set(ended.id, ended);
    await saveSubscription(t.tenantId, 'standard', subscriptionFields(ended as never));
    ids.push(ended.id);
  }
  const invoice = await rig.hold(() => rig.mock.renew(t.subscriptionId, 'failed'));
  const failed = buildEvent('invoice.payment_failed', rig.mock.state.invoices.get(invoice.id));
  const sub = Object.assign(atStripe(rig, t.subscriptionId), { status: 'unpaid' });
  // Stripe tried again for three weeks before it gave up, so nine days of the unpaid period are left.
  Object.assign(sub.items.data[0] ?? {}, {
    current_period_end: Math.floor(Date.now() / 1000) + 9 * 86_400,
  });
  expect(await clockOf(t.tenantId)).toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  // The days pass for an event that is told later, or again, as well: Stripe repeats it with the times it
  // had. Unmoved, it would say that the subscription ended now.
  const made: ReturnType<typeof buildEvent>[] = [];
  const event = (type: string) => {
    const one = buildEvent(type, sub);
    made.push(one);
    return one;
  };
  return {
    tenantId: t.tenantId,
    email: t.ownerEmail,
    id: t.subscriptionId,
    invoice: invoice.id as string,
    failed,
    /** Stripe ends it now, asked by nobody or, with a mark, as its customer asked: the events to tell. */
    ends: (mark: { cancel_at_period_end?: boolean; cancel_at?: number } = {}) => {
      const at = Math.floor(Date.now() / 1000);
      Object.assign(sub, { status: 'canceled', canceled_at: at, ended_at: at, ...mark });
      return event('customer.subscription.deleted');
    },
    /**
     * What Stripe has is saved into our row, and nothing else: what is left when nobody was told and no event
     * came. It is the save alone, without the 14 days that the sweep gives before it (`swept`).
     */
    heard: () => saveSubscription(t.tenantId, 'standard', subscriptionFields(sub as never)),
    /** The billing sweep asks Stripe about it, as about one whose renewal is late. */
    swept: () =>
      askAboutSubscription(platformApi(), { stripe: rig.stripe }, t.subscriptionId).then((asked) =>
        expect(asked).toBe('ended'),
      ),
    /** The subscription at Stripe, changed there; nothing is told. */
    atStripe: (change: Record<string, unknown>) => void Object.assign(sub, change),
    /** `customer.subscription.updated`, an event of its own each time. */
    updated: () => event('customer.subscription.updated'),
    passes: async (days: number) => {
      await daysPass(rig, t.tenantId, ids, days);
      for (const one of made) subscriptionAged(one.data.object, days);
    },
  };
}

type Given = Awaited<ReturnType<typeof givenUp>>;

describe('`unpaid` beside a subscription that ended 300 days ago', () => {
  it('the failed payment was lost: open for 14 days, then shut', async () => {
    const t = await givenUp();
    await t.heard();
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    const { openUntil } = await endOf(t.tenantId);
    expect(inFourteenDays(openUntil)).toBe(true);
    await t.passes(13.9);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    await t.passes(0.2);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', stage: 'shut' });
    expect((await endOf(t.tenantId)).goneAt).not.toBeNull();
  });

  it('the same event three times, and its news in another event: the same day', async () => {
    const t = await givenUp();
    const event = t.updated();
    await t.heard();
    const first = await holdOf(t.tenantId);
    expect(inFourteenDays(first)).toBe(true);
    await told(event);
    await told(event, false);
    await told(event, false);
    await told(t.updated());
    expect(await holdOf(t.tenantId)).toEqual(first);
    expect((await endOf(t.tenantId)).openUntil).toEqual(first);
    expect(await clockOf(t.tenantId)).toBeNull();
  });

  it('the failed payment comes an hour later: the stages of the debt decide', async () => {
    const t = await givenUp();
    await t.heard();
    await t.passes(1 / 24);
    await told(t.failed);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
    expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, cancelled: false });
    await t.passes(14.5);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'restricted' });
    await t.passes(16);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
  });

  it('the clock ran first: no hold, the stages of the debt as before', async () => {
    const t = await givenUp();
    await told(t.failed);
    const since = await clockOf(t.tenantId);
    expect(since).not.toBeNull();
    await told(t.updated());
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(await clockOf(t.tenantId)).toEqual(since);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });
});

it('`unpaid` alone, without an old one: no hold, open as before, until an event says it', async () => {
  const t = await givenUp({ old: false });
  await t.heard();
  expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
  expect(await holdOf(t.tenantId)).toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
  expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, openUntil: null });
  await t.passes(40);
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  // No day stands, so the first event that says it starts the clock of the debt.
  await told(t.updated());
  expect(await clockOf(t.tenantId)).not.toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
});

/** The same news in an event of its own. */
const again = <T extends { type: string; data: { object: unknown } }>(event: T) =>
  buildEvent(event.type, event.data.object);
const DAY_S = 86_400;
const nowS = () => Math.floor(Date.now() / 1000);
/** Open until `days` from now, but for the minutes a test takes. */
const opensFor = async (tenantId: string, days: number, label?: string) => {
  const { openUntil } = await endOf(tenantId);
  expect(openUntil).not.toBeNull();
  const off = (openUntil as Date).getTime() - (Date.now() + days * DAY_S * 1000);
  expect(Math.abs(off), label).toBeLessThan(5 * 60_000);
  expect(await stateOf(tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
};
const SHUT = { state: 'shut', stage: 'shut' };

describe('ended by Stripe, the failed payment lost and nothing older there (TUI26S02d)', () => {
  it('`unpaid`, then the end: 14 days from the end, each told twice; then shut', async () => {
    const t = await givenUp({ old: false });
    await t.heard();
    await t.heard();
    await t.passes(5);
    const end = t.ends();
    await t.heard();
    await told(end);
    await told(end, false);
    await told(t.ends());
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 14);
    // What was sent before the end comes after it: Stripe is asked, and nothing moves.
    await t.passes(5);
    await told(t.updated());
    await opensFor(t.tenantId, 9);
    await t.passes(8.9);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    await t.passes(0.2);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
    const over = await endOf(t.tenantId);
    expect(over).toMatchObject({ cancelled: false });
    expect(over.goneAt).not.toBeNull();
  });

  it('the end comes first, and `unpaid` after it: 14 days from the end', async () => {
    const t = await givenUp({ old: false });
    const late = t.updated();
    const end = t.ends();
    await t.heard();
    await told(end);
    await opensFor(t.tenantId, 14);
    const held = await holdOf(t.tenantId);
    // Made before the end, so older than what is known; one made after it asks Stripe.
    late.created = end.created - 60;
    await told(late, false);
    await told(t.updated());
    expect(await holdOf(t.tenantId)).toEqual(held);
    await t.passes(14.1);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  it('only the end is heard, from a row that said `active`: 14 days, then shut', async () => {
    const t = await givenUp({ old: false });
    expect(await rowOf(t.id)).toMatchObject({ status: 'active' });
    const end = t.ends();
    await t.heard();
    await told(end);
    await told(end, false);
    await opensFor(t.tenantId, 14);
    expect(await endOf(t.tenantId)).toMatchObject({ cancelled: false });
    await t.passes(13.9);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    await t.passes(0.2);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
    expect(await endOf(t.tenantId)).toMatchObject({ cancelled: false });
  });

  it('ended after those 14 days: 14 days from the end, for no mail had named a day; once', async () => {
    const t = await givenUp({ old: false });
    await t.heard();
    await t.passes(20);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    const end = t.ends();
    await t.heard();
    await told(end);
    await opensFor(t.tenantId, 14);
    await t.passes(6);
    await told(end, false);
    await told(t.ends());
    await told(t.updated());
    await opensFor(t.tenantId, 8);
    await t.passes(8.1);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
    await told(t.updated());
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  it.each([
    ['to the end of the period', () => ({ cancel_at_period_end: true })],
    ['to a date', () => ({ cancel_at: nowS() })],
  ])('an end that was asked for %s: no day more, `unpaid` before it or not', async (_, mark) => {
    for (const heard of [true, false]) {
      const t = await givenUp({ old: false });
      // By our row alone: an event of it would start the debt clock (the next cases).
      if (heard) await t.heard();
      await t.passes(0.01);
      // The end of what was paid is now, so nothing but a hold could keep it open.
      t.atStripe({ ...mark(), status: 'active' });
      Object.assign(atStripe(rig, t.id).items.data[0] ?? {}, { current_period_end: nowS() });
      await told(t.updated());
      await told(t.ends({ cancel_at_period_end: false, ...mark() }));
      expect(await holdOf(t.tenantId)).toBeNull();
      await t.passes(0.01);
      expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
      expect(await endOf(t.tenantId)).toMatchObject({ cancelled: true });
    }
  });

  it.each([
    ['still owed: the debt decides, with the days of a debt', false],
    ['paid meanwhile: 14 days from the payment', true],
  ])('the same end after an event had started the debt clock, %s', async (_, paid) => {
    const t = await givenUp({ old: false });
    await told(t.updated());
    // The end is later than the debt: in one second with it there would be none. A debt that stays has its
    // days from its own first day, so a whole day lies between the two.
    await t.passes(paid ? 0.01 : 1);
    if (paid) Object.assign(rig.mock.state.invoices.get(t.invoice) ?? {}, { status: 'paid' });
    t.atStripe({ cancel_at_period_end: true, status: 'active' });
    Object.assign(atStripe(rig, t.id).items.data[0] ?? {}, { current_period_end: nowS() });
    await told(t.updated());
    await told(t.ends({ cancel_at_period_end: true }));
    if (paid) await opensFor(t.tenantId, 14);
    await t.passes(0.01);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: paid ? 'active' : 'past_due' });
    await t.passes(paid ? 14 : 13.1);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: paid ? 'shut' : 'restricted' });
  });

  it('paid within the 14 days: open as before; given up again, a debt with 14 days of its own', async () => {
    const t = await givenUp({ old: false });
    await t.heard();
    await t.passes(6);
    t.atStripe({ status: 'active' });
    await told(t.updated());
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, openUntil: null });
    await t.passes(20);
    t.atStripe({ status: 'unpaid' });
    await t.heard();
    await t.passes(1);
    const end = t.ends();
    await t.heard();
    await told(end);
    await opensFor(t.tenantId, 14);
  });

  it('the invoice is paid after the end, within the 14 days: 14 days from the payment, once', async () => {
    const t = await givenUp({ old: false });
    const end = t.ends();
    await t.heard();
    await told(end);
    await t.passes(10);
    await opensFor(t.tenantId, 4);
    await rig.hold(() => rig.mock.payInvoice(t.invoice));
    const paid = buildEvent('invoice.paid', rig.mock.state.invoices.get(t.invoice));
    // (`passes` leaves the time of the clock at now, so an event of this second would count as older.)
    paid.created = nowS() + 2;
    await told(paid);
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 14);
    const held = await holdOf(t.tenantId);
    await told(paid, false);
    await told({ ...buildEvent('invoice.paid', paid.data.object), created: nowS() + 4 });
    expect(await holdOf(t.tenantId)).toEqual(held);
    await t.passes(14.1);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  it('beside an old one, paid within the 14 days: nothing is left of the hold', async () => {
    const t = await givenUp();
    await t.heard();
    expect(await holdOf(t.tenantId)).not.toBeNull();
    await t.passes(6);
    t.atStripe({ status: 'active' });
    await told(t.updated());
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    // Told late, that it was unpaid once: Stripe says what is true now.
    await told(t.updated());
    expect(await holdOf(t.tenantId)).toBeNull();
  });

  it('given up again and again without a payment between, no mail: from the end', async () => {
    const t = await givenUp({ old: false });
    for (const status of ['unpaid', 'past_due', 'paused', 'unpaid']) {
      t.atStripe({ status });
      await t.heard();
      await t.passes(1);
    }
    const end = t.ends();
    await t.heard();
    await told(end);
    await opensFor(t.tenantId, 14);
  });

  it('the failed payment comes after the end: the stages of the debt, from its first day', async () => {
    const t = await givenUp({ old: false });
    await t.heard();
    const end = t.ends();
    await t.heard();
    await told(end);
    await t.passes(2);
    t.failed.created = nowS() - 10 * DAY_S;
    await told(t.failed);
    expect(await clockOf(t.tenantId)).toEqual(new Date(t.failed.created * 1000));
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
    expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, cancelled: false });
    await t.passes(4.1);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'restricted' });
    // Paid: 14 days from the payment, as every debt that is paid after the end.
    await rig.mock.payInvoice(t.invoice);
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 14);
  });

  it('a debt we had heard of: its stages, no day more by the end', async () => {
    const t = await givenUp({ old: false });
    t.failed.created = nowS() - 3600;
    await told(t.failed);
    const since = await clockOf(t.tenantId);
    await told(t.updated());
    await told(t.ends());
    expect(await clockOf(t.tenantId)).toEqual(since);
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });
});

describe('paid after Stripe ended it, told in every order (TUI26S02e)', () => {
  /** `days` of the period that nobody had paid are left, in the row, at Stripe and on its invoice. */
  async function endedWith(days: number, clocked: boolean) {
    const t = await givenUp({ old: false });
    const [line] = rig.mock.state.invoices.get(t.invoice)?.lines.data ?? [];
    Object.assign(line?.period ?? {}, { start: nowS() - 60, end: nowS() + days * DAY_S });
    Object.assign(atStripe(rig, t.id).items.data[0] ?? {}, {
      current_period_start: nowS() - 60,
      current_period_end: nowS() + days * DAY_S,
    });
    if (clocked) await told(t.failed);
    await told(t.updated());
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    const end = t.ends();
    await rig.hold(() => rig.mock.payInvoice(t.invoice));
    const paid = () => ({
      ...buildEvent('invoice.paid', rig.mock.state.invoices.get(t.invoice)),
      created: nowS() + 2,
    });
    return { ...t, end, paid };
  }

  it.each([
    ['a month', 25],
    ['a year', 300],
  ])(
    '%s: open to its last day, by the end first or the payment, each told twice',
    async (_, days) => {
      for (const clocked of [false, true]) {
        for (const order of [
          'end paid',
          'paid end',
          'paid paid end end paid',
          'end end paid paid',
        ]) {
          const t = await endedWith(days, clocked);
          for (const what of order.split(' ')) await told(what === 'end' ? again(t.end) : t.paid());
          expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
          expect(await clockOf(t.tenantId)).toBeNull();
          await opensFor(t.tenantId, days, `${clocked}, ${order}`);
          await t.passes(days - 0.1);
          expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
          await t.passes(0.2);
          expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
          // He paid; nobody asked for that end.
          expect(await endOf(t.tenantId), order).toMatchObject({ cancelled: false });
        }
      }
    },
    60_000,
  );

  it('a period of a few days: 14 days, as before, in either order', async () => {
    for (const order of ['end paid', 'paid end']) {
      const t = await endedWith(5, false);
      for (const what of order.split(' ')) await told(what === 'end' ? t.end : t.paid());
      await opensFor(t.tenantId, 14);
      expect(await endOf(t.tenantId), order).toMatchObject({ cancelled: false });
    }
  });
});

describe('an event says first that he owes (chain E, repairs 18, beside D15)', () => {
  const STAGES = [
    [13.9, 'past_due'],
    [0.2, 'restricted'],
    [15.8, 'restricted'],
    [0.2, 'shut'],
  ] as const;
  it.each([
    ['`unpaid`', true, (t: Given) => t.updated()],
    ['`unpaid`, nothing older there', false, (t: Given) => t.updated()],
    ['the end', true, (t: Given) => t.ends()],
    ['the end, nothing older there', false, (t: Given) => t.ends()],
  ])('%s: the stages of every debt, never fewer than the 14 days', async (_, old, say) => {
    const t = await givenUp({ old });
    await told(say(t));
    const since = await clockOf(t.tenantId);
    expect(since).not.toBeNull();
    expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, goneAt: null });
    // Said again in other events, and the failure itself at last: its first day stands.
    await told(t.updated());
    await told(t.ends());
    await told(t.failed);
    expect(await clockOf(t.tenantId)).toEqual(since);
    for (const [days, state] of STAGES) {
      await t.passes(days);
      expect(await stateOf(t.tenantId)).toMatchObject({ state });
    }
    // A debt never counts days, so nothing of it is deleted for that.
    expect((await endOf(t.tenantId)).goneAt).toBeNull();
  });

  it('a day that the sweep heard of first stands: no clock before it, and none that opens it again', async () => {
    const t = await givenUp({ old: false });
    const end = t.ends();
    await t.heard();
    await t.passes(2);
    await told(end);
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 12);
    await t.passes(12.1);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
    await told(again(end));
    await told(t.updated());
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  it('Stripe is silent after the end was saved, and sends it again: the 14 days, then shut', async () => {
    const t = await givenUp({ old: false });
    const end = t.ends();
    const silent = vi
      .spyOn(rig.stripe.invoices, 'retrieve')
      .mockRejectedValueOnce(new Error('no answer'));
    expect((await rig.post(end)).status).toBeGreaterThanOrEqual(500);
    silent.mockRestore();
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    await told(end);
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 14);
    await t.passes(14.1);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  /** The period that nobody paid lasts `days` more: of a yearly plan, say. */
  const unpaidFor = (t: Given, days: number) =>
    Object.assign(atStripe(rig, t.id).items.data[0] ?? {}, {
      current_period_end: nowS() + days * DAY_S,
    });
  const silentOnce = () =>
    vi.spyOn(rig.stripe.invoices, 'retrieve').mockRejectedValueOnce(new Error('no answer'));

  it('a year that nobody paid, and Stripe silent after the end was saved: the clock, when it is told again', async () => {
    const t = await givenUp({ old: false });
    unpaidFor(t, 340);
    t.atStripe({ status: 'past_due' });
    await t.heard();
    const end = t.ends();
    const silent = silentOnce();
    expect((await rig.post(end)).status).toBeGreaterThanOrEqual(500);
    silent.mockRestore();
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    await told(end);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
    await t.passes(14.5);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'restricted' });
  });

  it('a year that nobody paid, its end heard by the sweep first: the clock, when an event tells it', async () => {
    const t = await givenUp({ old: false });
    unpaidFor(t, 340);
    const end = t.ends();
    await t.swept();
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect((await endOf(t.tenantId)).openUntil).not.toBeNull();
    await told(end);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });

  it('a day that another subscription was paid for stands beside the debt, also while staff keep it closed', async () => {
    for (const closed of [false, true]) {
      const t = await givenUp({ old: false });
      const paid = structuredClone(atStripe(rig, t.id));
      Object.assign(paid, { id: `sub_${unique('paid')}`, latest_invoice: null });
      Object.assign(paid, { status: 'active', cancel_at_period_end: true });
      Object.assign(paid.items.data[0] ?? {}, { current_period_end: nowS() + 200 * DAY_S });
      const save = () =>
        saveSubscription(t.tenantId, 'standard', subscriptionFields(paid as never));
      await save();
      Object.assign(paid, { status: 'canceled', canceled_at: nowS(), ended_at: nowS() });
      rig.mock.state.subscriptions.set(paid.id, paid);
      await save();
      const end = t.ends();
      await t.heard();
      await opensFor(t.tenantId, 200);
      const status = (to: string) =>
        platformSql(
          `update platform.tenants set status = $2, closed_at = case when $2 = 'closed' then now() end
            where id = $1::uuid`,
          [t.tenantId, to],
        );
      if (closed) await status('closed');
      await told(end);
      await told(t.updated());
      if (closed) await status('active');
      expect(await clockOf(t.tenantId)).toBeNull();
      await opensFor(t.tenantId, 200);
    }
  });

  it('the sweep heard that it was given up, and an event tells the end: 14 days where a day stands, else the clock', async () => {
    for (const old of [true, false]) {
      const t = await givenUp({ old });
      await t.swept();
      expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
      expect(await clockOf(t.tenantId)).toBeNull();
      await told(t.ends());
      if (old) {
        expect(await clockOf(t.tenantId)).toBeNull();
        await opensFor(t.tenantId, 14);
      } else {
        expect(await clockOf(t.tenantId)).not.toBeNull();
        expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
      }
    }
  });

  it('an older one that was given up, and the newer one he left is over: shut, and not opened by the older', async () => {
    const t = await givenUp({ old: false });
    // (What it was paid for is over too: the first month of this stand-in would keep the workspace open.)
    unpaidFor(t, -1);
    await t.heard();
    const newer = structuredClone(atStripe(rig, t.id));
    Object.assign(newer, { id: `sub_${unique('newer')}`, status: 'active', latest_invoice: null });
    rig.mock.state.subscriptions.set(newer.id, newer);
    const save = () => saveSubscription(t.tenantId, 'standard', subscriptionFields(newer as never));
    await save();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    // He cancels first: an end that comes unannounced is given 14 days while Stripe's list was not read once.
    Object.assign(newer, { cancel_at_period_end: true });
    await save();
    const at = nowS() - 60;
    Object.assign(newer, { status: 'canceled' });
    Object.assign(newer, { canceled_at: at, ended_at: at });
    Object.assign(newer.items.data[0] ?? {}, { current_period_end: at });
    await save();
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
    await told(t.updated());
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  });

  it('Stripe charges one again that was given up: it runs, so the debt has its clock', async () => {
    const t = await givenUp();
    await t.heard();
    expect((await endOf(t.tenantId)).openUntil).not.toBeNull();
    t.atStripe({ status: 'past_due' });
    await told(t.updated());
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });

  it('cancelled to a day, and then he owes: the clock, for that day stops no debt', async () => {
    const t = await givenUp({ old: false });
    t.atStripe({ status: 'past_due', cancel_at_period_end: true });
    await t.heard();
    expect((await endOf(t.tenantId)).endsAt).not.toBeNull();
    await told(t.updated());
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });
});

describe('the mails of who never heard of his debt (TUI26S02d)', () => {
  const envBefore = { ...process.env };
  const realFetch = globalThis.fetch;
  const mails: { to: string; subject: string; text: string }[] = [];
  const own: string[] = [];
  let clock: Awaited<ReturnType<typeof sweepClock>>;
  let release: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    process.env.RESEND_API_KEY = 're_stand_in';
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith('https://api.resend.com/')) return realFetch(input, init);
      const { to, subject, text } = JSON.parse(String(init?.body));
      mails.push({ to: String(to[0]), subject, text });
      return new Response(JSON.stringify({ id: `mail_${mails.length}` }), { status: 200 });
    }) as typeof fetch;
    release = await holdSweep();
    clock = await sweepClock();
  }, 120_000);
  afterAll(async () => {
    try {
      await closeJobsHarness();
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [own]);
        await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [own]);
      });
      await platformSql('delete from auth.subscription where reference_id = any($1::uuid[])', [
        own,
      ]);
      resetJobs();
    } finally {
      await release?.();
      globalThis.fetch = realFetch;
      restoreProcessEnv(envBefore);
    }
  }, 60_000);

  type Customer = Awaited<ReturnType<typeof givenUp>>;
  async function customer(old: boolean): Promise<Customer> {
    const t = await givenUp({ old });
    own.push(t.tenantId);
    await usePolicy([t.tenantId]);
    return t;
  }
  /** Two runs of the sweep with the jobs of what they claimed: the mails of `t` they sent. */
  async function sweeps(t: Customer) {
    const before = mails.length;
    for (const _ of [1, 2]) {
      const result = await runBillingAdvance(FULL_BUDGET, {
        now: () => clock.next(),
        platform: narrowedPlatform([t.tenantId]),
        memory: billingAdvanceMemory(),
        stripe: rig.stripe,
        report: () => {},
      });
      expect(result?.failed).toBe(0);
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      for (const r of ran.filter((x) => x.job === BILLING_NOTICE_JOB))
        expect(r.outcome).toBe('done');
    }
    return mails.slice(before).filter((m) => m.to === t.email);
  }
  const untilOf = async (t: Customer) => dayOf((await endOf(t.tenantId)).openUntil as Date);
  /** The day a notice's key says it is open until does not move with the days that pass here. */
  const keyMoves = (t: Customer, days: number) =>
    platformSql(
      `update platform.billing_notices
          set key = regexp_replace(key, '[0-9-]{10}$', to_char(right(key, 10)::date + $2::int, 'YYYY-MM-DD'))
        where tenant_id = $1::uuid`,
      [t.tenantId, days],
    );
  /** The one mail that names the day it is open until, then the one that access ended. */
  async function toldBoth(t: Customer, days: number) {
    const [mail, ...more] = await sweeps(t);
    expect(more).toEqual([]);
    expect(mail?.subject).toMatch(/^The subscription of .* is over$/);
    expect(mail?.text).toContain(`stays open until ${await untilOf(t)} (UTC)`);
    expect(mail?.text).not.toMatch(/cancel/i);
    await t.passes(days);
    const [ended, ...rest] = await sweeps(t);
    expect(rest).toEqual([]);
    expect(ended?.subject).toMatch(/^Access to .* has ended$/);
    expect(ended?.text).not.toMatch(/cancel/i);
  }

  it('`unpaid`, then the end: one that names the day, one when access ended; none says he cancelled', async () => {
    const t = await customer(false);
    await t.heard();
    // Alone it has no day yet, so there is none to name.
    expect(await sweeps(t)).toEqual([]);
    await t.passes(3);
    const end = t.ends();
    await t.heard();
    await told(end);
    await toldBoth(t, 14.1);
  }, 60_000);

  it('only the end: the same two', async () => {
    const t = await customer(false);
    const end = t.ends();
    await t.heard();
    await told(end);
    await toldBoth(t, 14.1);
  }, 60_000);

  it('beside an old one: told at `unpaid`, and not again when Stripe ends it', async () => {
    const t = await customer(true);
    await t.heard();
    const [mail, ...more] = await sweeps(t);
    expect(more).toEqual([]);
    expect(mail?.text).toContain(`stays open until ${await untilOf(t)} (UTC)`);
    expect(mail?.text).not.toMatch(/cancel/i);
    await t.passes(2);
    await told(t.ends());
    await keyMoves(t, -2);
    expect(await sweeps(t)).toEqual([]);
    await t.passes(12.1);
    expect((await sweeps(t)).map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Access to .* has ended$/),
    ]);
  }, 60_000);

  it('ended later than the 14 days: the same two, and nothing more by the end told again', async () => {
    const t = await customer(false);
    await t.heard();
    expect(await sweeps(t)).toEqual([]);
    await t.passes(20);
    expect(await sweeps(t)).toEqual([]);
    const end = t.ends();
    await t.heard();
    await told(end);
    await opensFor(t.tenantId, 14);
    await toldBoth(t, 14.1);
    await told(again(end));
    expect(await sweeps(t)).toEqual([]);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  }, 60_000);

  it('the event of the end is lost: 14 days from when the sweep hears of it; the event later adds none', async () => {
    const t = await customer(false);
    await t.heard();
    // Charged once more, without a payment; then Stripe ends it.
    t.atStripe({ status: 'past_due' });
    await t.heard();
    await t.passes(20);
    const end = t.ends();
    const [mail, ...more] = await sweeps(t);
    expect(more).toEqual([]);
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    await opensFor(t.tenantId, 14);
    expect(mail?.text).toContain(`stays open until ${await untilOf(t)} (UTC)`);
    await t.passes(4);
    await told(end);
    await opensFor(t.tenantId, 10);
    expect(await clockOf(t.tenantId)).toBeNull();
    await t.passes(10.1);
    expect((await sweeps(t)).map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Access to .* has ended$/),
    ]);
    await told(again(end));
    expect(await sweeps(t)).toEqual([]);
    expect(await stateOf(t.tenantId)).toMatchObject(SHUT);
  }, 60_000);

  it('beside an old one, and its notice went out to nobody: from the end, and told then', async () => {
    const t = await customer(true);
    await t.heard();
    // Claimed, and marked as sent without a mail, as the job does when what it says no longer holds.
    for (const n of await narrowedPlatform([t.tenantId]).billing_notices_claim(200)) {
      await platformSql('select platform_api.billing_notice_sent($1::uuid, $2)', [
        t.tenantId,
        n.key,
      ]);
    }
    expect(await sweeps(t)).toEqual([]);
    await t.passes(5);
    await keyMoves(t, -5);
    await told(t.ends());
    await opensFor(t.tenantId, 14);
    await toldBoth(t, 14.1);
  }, 60_000);
});
