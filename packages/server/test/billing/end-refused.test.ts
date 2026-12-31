// TUI26S03a: a customer cancels while an older `unpaid` subscription holds a debt, and Stripe does not set the
// end of that one (autobuild/SPEC.md D17; src/billing/end-wish.ts, migration 5994). The press reads as done,
// staff see one alert, and the billing sweep asks again once a day until it is done, taken back, paid or over.
// Through the whole app and the events of the stand-in, no live call; days pass by moving back every time known
// of the workspace (`ended-support.ts`). The sweep is narrowed to the workspaces of a test.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askAboutEnds, END_QUESTIONS } from '../../src/billing/ask-end.ts';
import { createStripeClient, stripeClient, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import type { Budget } from '../../src/cron.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { FULL_BUDGET, holdSweep, narrowedPlatform, platformSql } from './advance-support.ts';
import { atStripe, clockOf, DAY, daysPass, rowOf, stateOf } from './ended-support.ts';
import { auditOf } from './once-support.ts';
import { type BillingRig, billingRig, ensureStandardPlan, paidTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
let release: (() => Promise<void>) | undefined;
const all: string[] = [];
beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by the procedures, and here by the sweep) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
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
    const ids = [JSON.stringify(all)];
    const mine = 'any(array(select jsonb_array_elements_text($1::text::jsonb)))';
    await platformSql(`delete from platform.alerts where subject_id = ${mine}`, ids);
    await platformSql(
      `delete from platform.billing_end_wishes w using auth.subscription s
        where s.stripe_subscription_id = w.stripe_subscription_id and s.reference_id::text = ${mine}`,
      ids,
    );
    await platformSql(`delete from auth.subscription where reference_id::text = ${mine}`, ids);
  } finally {
    await release?.();
  }
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
const noAnswer = () =>
  new (stripeClient().errors.StripeConnectionError)({
    message: 'no answer',
    type: 'api_error',
  } as never);

type Call = 'update' | 'retrieve';
/** Replaces one call of the shared Stripe client; `real` makes it. */
function onStripe(which: Call, instead: (real: () => Promise<unknown>, id: string) => unknown) {
  const { subscriptions } = stripeClient();
  const real = (subscriptions[which] as (...args: unknown[]) => Promise<unknown>).bind(
    subscriptions,
  );
  return vi
    .spyOn(subscriptions, which)
    .mockImplementation(((...args: unknown[]) =>
      instead(() => real(...args), String(args[0]))) as never);
}
/** The requests about one subscription that Stripe gets while `work` runs. */
async function requests(id: string, work: () => Promise<unknown>) {
  const { subscriptions } = stripeClient();
  const spies = [vi.spyOn(subscriptions, 'retrieve'), vi.spyOn(subscriptions, 'update')];
  const counts = () => spies.map((s) => s.mock.calls.filter(([of]) => of === id).length);
  const before = counts();
  await work();
  const [retrieve = 0, update = 0] = counts().map((n, i) => n - (before[i] ?? 0));
  return { retrieve, update };
}

interface Sweep {
  platform?: Partial<PlatformApi>;
  stripe?: Stripe;
  budget?: Budget;
  report?: (error: unknown) => void;
}
const sweep = (own: string[], how: Sweep = {}) =>
  askAboutEnds(how.budget ?? FULL_BUDGET, {
    api: { ...narrowedPlatform(own), job_cursor_get: async () => null, ...how.platform },
    deps: { stripe: how.stripe ?? stripeClient(), report: how.report ?? (() => {}) },
    now: () => new Date(),
  });

/**
 * A workspace that pays for one subscription and is shut for the debt of an older `unpaid` one, whose payment
 * failed 40 days ago.
 */
async function owing() {
  const t = await paidTenant(rig, 2);
  all.push(t.tenantId);
  const owner = await signInAs(t.ownerEmail, t.host);
  const id = t.subscriptionId;
  const old = `sub_${unique('older')}`;
  const sub = structuredClone(atStripe(rig, id));
  Object.assign(sub, { id: old, latest_invoice: null });
  Object.assign(sub.items.data[0] ?? {}, { id: `si_${old}` });
  rig.mock.state.subscriptions.set(old, sub);
  await rig.hold(() => rig.mock.renew(old, 'failed'));
  rig.held.splice(0);
  sub.status = 'unpaid';
  await saveSubscription(t.tenantId, 'standard', subscriptionFields(sub as never));
  await platformApi('migrator').billing_set_past_due(t.tenantId, new Date(Date.now() - 40 * DAY));
  const call = (procedure: string, input?: unknown) =>
    testApp().as(owner, t.host).call(procedure, input);
  const status = async () => (await call('billing.status')).data as Record<string, unknown>;
  const day = (await status()).cancelEndsAt as string;
  const own = [t.tenantId];
  return {
    ...t,
    id,
    old,
    day,
    call,
    status,
    cancel: () => call('billing.cancel', { endsAt: day }),
    resume: () => call('billing.resume'),
    passes: (days: number) => daysPass(rig, t.tenantId, [id, old], days),
    sweep: (how?: Sweep) => sweep(own, how),
    alerts: () =>
      platformSql(
        `select id::text as id, code, severity, subject_id, params, resolved_at is not null as resolved
           from platform.alerts where key = $1 order by first_seen_at`,
        [`billing_end_refused:${old}`],
      ),
    wish: async () =>
      (
        await platformSql(
          'select last_day, under_way from platform.billing_end_wishes where stripe_subscription_id = $1',
          [old],
        )
      )[0] ?? null,
    /** The subscriptions each audit row of a cancellation names. */
    onRecord: async () =>
      (await auditOf(t.tenantId))
        .filter((r) => r.action === 'billing.cancel')
        .map((r) => (r.detail as { subscriptionIds: string[] }).subscriptionIds.join())
        .sort(),
  };
}
type Owing = Awaited<ReturnType<typeof owing>>;

/** The older one ends after the last day, once on record; nothing is wished and no alert is open. */
async function isDone(ws: Owing, alerts = 1) {
  expect(await ws.wish()).toBeNull();
  expect((await ws.alerts()).map((a) => a.resolved)).toEqual(Array(alerts).fill(true));
  const { cancel_at: at, status } = atStripe(rig, ws.old);
  expect(status).toBe('unpaid');
  const lastDay = ((await rowOf(ws.id)).period_end as Date).getTime() / 1000;
  expect(at).toBeGreaterThanOrEqual(Math.floor(lastDay) + 3600);
  expect(at).toBeLessThanOrEqual(Math.ceil(lastDay) + 3602);
  expect((await rowOf(ws.old)).cancel_at).toEqual(new Date((at as number) * 1000));
  expect(await ws.onRecord()).toEqual([ws.id, ws.old].sort());
}
/** The debt is owed as before. */
async function isOwed(ws: Owing) {
  expect(await clockOf(ws.tenantId)).not.toBeNull();
  expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
  expect(await ws.status()).toMatchObject({ pastDueSince: expect.any(String) });
}
const noEnd = (ws: Owing) =>
  expect(atStripe(rig, ws.old)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
/** Cancelled, and the older one refused: the press reads as done, one alert is open. */
async function refused(): Promise<Owing> {
  const ws = await owing();
  rig.mock.state.refuseUnpaidEnd = true;
  quiet();
  const answer = await ws.cancel();
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  expect(answer.data).toMatchObject({ endsAt: ws.day });
  expect((await ws.alerts()).map((a) => a.resolved)).toEqual([false]);
  noEnd(ws);
  return ws;
}

describe('Stripe refuses it', () => {
  it('the press is done, one alert, asked once a day, and then it is set once and on record once', async () => {
    const ws = await refused();
    expect(atStripe(rig, ws.id)).toMatchObject({ cancel_at_period_end: true });
    expect((await ws.status()).endsAt).toBe(ws.day);
    expect(await ws.onRecord()).toEqual([ws.id]);
    const [alert] = await ws.alerts();
    expect(alert).toMatchObject({
      code: 'billing_end_refused',
      severity: 'warning',
      subject_id: ws.tenantId,
      params: {
        tenantId: ws.tenantId,
        subscriptionId: ws.old,
        reason: 'refused',
        code: 'invalid_request_error',
      },
    });
    expect(await ws.wish()).toEqual({ last_day: new Date(ws.day), under_way: false });
    await isOwed(ws);

    // Not on the same day.
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    for (let day = 0; day < 2; day += 1) {
      await ws.passes(1);
      expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
      expect(await ws.alerts()).toEqual([alert]);
      noEnd(ws);
      await isOwed(ws);
    }
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    await isDone(ws);
    await isOwed(ws);
    await ws.passes(2);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    await isDone(ws);

    // The last day comes, then the end of the older one: its debt is still owed.
    const left = ((await rowOf(ws.id)).period_end as Date).getTime() - Date.now();
    await ws.passes(left / DAY + 0.01);
    for (const id of [ws.id, ws.old]) {
      await rig.mock.endPeriod(id);
      await isOwed(ws);
    }
    expect(await ws.status()).toMatchObject({ payOpensDays: 14 });
  });

  it('after the last day it is still asked for, and never to end at once', async () => {
    const ws = await refused();
    await ws.passes((Date.parse(ws.day) - Date.now()) / DAY + 3);
    await rig.mock.endPeriod(ws.id);
    rig.mock.state.refuseUnpaidEnd = false;
    // At Stripe an `unpaid` one goes on from period to period; the end of a period that runs is no end at once.
    const [item] = atStripe(rig, ws.old).items.data;
    const end = Math.floor(Date.now() / 1000) + 5_000;
    Object.assign(item ?? {}, { current_period_start: end - 30 * 86_400, current_period_end: end });
    await ws.sweep();
    const { status, cancel_at: at } = atStripe(rig, ws.old);
    expect(status).toBe('unpaid');
    expect((at as number) - Date.now() / 1000).toBeGreaterThan(3500);
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
    await isOwed(ws);
  });

  it('closed by staff it stays closed for that reason, and is asked for all the same', async () => {
    const ws = await refused();
    await platformSql(
      `update platform.alerts set resolved_at = now(), params = params || '{"resolvedBy":"staff"}'
        where subject_id = $1`,
      [ws.tenantId],
    );
    const states = async () => (await ws.alerts()).map((a) => a.resolved);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    expect(await states()).toEqual([true]);
    // Another reason is news; the first one afterwards is not, though the second stood between.
    const update = onStripe('update', () => Promise.reject(noAnswer()));
    await ws.passes(1);
    await ws.sweep();
    expect(await states()).toEqual([true, false]);
    update.mockRestore();
    await platformSql(
      'update platform.alerts set resolved_at = now() where subject_id = $1 and resolved_at is null',
      [ws.tenantId],
    );
    await ws.passes(1);
    await ws.sweep();
    expect(await states()).toEqual([true, true]);
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    await ws.sweep();
    await isDone(ws, 2);
  });
});

describe('Stripe gives no answer', () => {
  /** Cancelled while the request for the older one, and the look after it, fail; `did`: Stripe did it. */
  async function silent(did: boolean, event: boolean): Promise<Owing> {
    const ws = await owing();
    quiet();
    let asked = false;
    const spies = [
      onStripe('update', async (real, id) => {
        if (id !== ws.old) return real();
        asked = true;
        if (did) await (event ? real() : rig.hold(real));
        throw noAnswer();
      }),
      onStripe('retrieve', (real, id) =>
        id === ws.old && asked ? Promise.reject(noAnswer()) : real(),
      ),
    ];
    expect(await ws.cancel()).toMatchObject({ status: 200, data: { endsAt: ws.day } });
    for (const spy of spies) spy.mockRestore();
    expect(await ws.alerts()).toMatchObject([{ resolved: false, params: { reason: 'no_answer' } }]);
    expect(await ws.onRecord()).toEqual([ws.id]);
    return ws;
  }

  it('it did nothing: it is asked the next day', async () => {
    const ws = await silent(false, false);
    noEnd(ws);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    await isDone(ws);
    await isOwed(ws);
  });

  it('it did it, and no event says so: it is read the next day, and not set again', async () => {
    const ws = await silent(true, false);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 0 });
    await isDone(ws);
  });

  it('it did it, and its event says so: ten minutes later it is on record, and Stripe is asked nothing', async () => {
    const ws = await silent(true, true);
    await ws.sweep();
    expect(await ws.wish()).not.toBeNull();
    await ws.passes(11 / 1440);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    await isDone(ws);
  });

  it('one after the other: the customer waits for the first one only, and both are wished', async () => {
    const ws = await owing();
    const second = `sub_${unique('older')}`;
    const sub = structuredClone(atStripe(rig, ws.old));
    Object.assign(sub, { id: second });
    rig.mock.state.subscriptions.set(second, sub);
    await saveSubscription(ws.tenantId, 'standard', subscriptionFields(sub as never));
    quiet();
    const asked: string[] = [];
    onStripe('update', (real, id) => {
      if (id === ws.id) return real();
      asked.push(id);
      return Promise.reject(noAnswer());
    });
    expect((await ws.cancel()).status).toBe(200);
    expect(asked).toHaveLength(1);
    const open = await platformSql(
      `select params ->> 'subscriptionId' as sub from platform.alerts
        where subject_id = $1 and resolved_at is null`,
      [ws.tenantId],
    );
    expect(open.map((a) => a.sub).sort()).toEqual([ws.old, second].sort());
  });
});

describe('the end of the one that runs', () => {
  /** The press fails, since Stripe gave no answer for the one that runs; `did`: it did it all the same. */
  async function failed(did: boolean): Promise<Owing> {
    const ws = await owing();
    quiet();
    let asked = false;
    const spies = [
      onStripe('update', async (real, id) => {
        expect(id).toBe(ws.id);
        asked = true;
        if (did) await real();
        throw noAnswer();
      }),
      onStripe('retrieve', (real) => (asked ? Promise.reject(noAnswer()) : real())),
    ];
    expect((await ws.cancel()).status).toBe(500);
    for (const spy of spies) spy.mockRestore();
    noEnd(ws);
    expect(await ws.alerts()).toEqual([]);
    return ws;
  }

  it('its answer is lost and he does not press again: the older one gets its end all the same', async () => {
    const ws = await failed(true);
    expect((await ws.status()).endsAt).toBe(ws.day);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 1 });
    expect(atStripe(rig, ws.old).cancel_at).not.toBeNull();
    expect(await ws.wish()).toBeNull();
    expect(await ws.onRecord()).toEqual([ws.old]);
    await isOwed(ws);
  });

  it('it was not set: the older one is read once, asked for nothing, and wished no more', async () => {
    const ws = await failed(false);
    expect((await ws.status()).endsAt).toBeUndefined();
    await ws.passes(11 / 1440);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 0 });
    expect(await ws.wish()).toBeNull();
    noEnd(ws);
    expect(await ws.alerts()).toEqual([]);
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
  });
});

describe('it is wished no more between two tries', () => {
  it.each<[string, (ws: Owing) => Promise<unknown>]>([
    ['the cancellation is taken back', (ws) => ws.resume()],
    ['the debt is paid', (ws) => rig.mock.payOpen(ws.old)],
    ['Stripe ended it', (ws) => rig.mock.cancel(ws.old)],
    [
      'its workspace was deleted',
      (ws) =>
        platformSql('delete from auth.subscription where stripe_subscription_id = $1', [ws.old]),
    ],
  ])('%s: no try after it, and the alert is closed', async (_, happens) => {
    const ws = await refused();
    await happens(ws);
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    expect(await ws.wish()).toBeNull();
    const [alert, ...more] = await ws.alerts();
    expect(more).toEqual([]);
    expect(alert).toMatchObject({ resolved: true });
    expect(alert?.params).not.toHaveProperty('resolvedBy');
    expect(await ws.onRecord()).toEqual([ws.id]);
  });

  it('taking it back closes the alert at once; cancelled again it is wished again', async () => {
    const ws = await refused();
    expect((await ws.resume()).status).toBe(200);
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
    expect(await ws.wish()).toBeNull();
    await isOwed(ws);
    expect((await ws.cancel()).status).toBe(200);
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true, false]);
  });

  it('taking it back fails half way, and he does not press again: the older one gets its end again', async () => {
    const ws = await owing();
    quiet();
    expect((await ws.cancel()).status).toBe(200);
    const update = onStripe('update', (real, id) =>
      id === ws.id ? Promise.reject(noAnswer()) : real(),
    );
    expect((await ws.resume()).status).toBe(500);
    update.mockRestore();
    noEnd(ws);
    expect((await ws.status()).endsAt).toBe(ws.day);
    await ws.passes(1);
    await ws.sweep();
    expect(atStripe(rig, ws.old).cancel_at).not.toBeNull();
    expect(await ws.wish()).toBeNull();
    expect((await ws.resume()).status).toBe(200);
    noEnd(ws);
    expect(await ws.alerts()).toEqual([]);
  });

  it.each<[string, (ws: Owing) => Promise<unknown>]>([
    ['paid', (ws) => rig.mock.payOpen(ws.old)],
    ['over', (ws) => rig.mock.cancel(ws.old)],
  ])('it is %s at Stripe and no event told us: read, and asked for nothing', async (_, happens) => {
    const ws = await refused();
    await rig.hold(() => happens(ws));
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 0 });
    expect(await ws.wish()).toBeNull();
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
  });

  it('another plan runs by now: the older one is not set to end beside it', async () => {
    const ws = await refused();
    const next = `sub_${unique('next')}`;
    const sub = structuredClone(atStripe(rig, ws.id));
    Object.assign(sub, { id: next, cancel_at: null, cancel_at_period_end: false });
    await saveSubscription(ws.tenantId, 'standard', subscriptionFields(sub as never));
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    noEnd(ws);
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
  });
});

describe('at the same time', () => {
  /** A day later, with a Stripe that agrees. */
  async function due(): Promise<Owing> {
    const ws = await refused();
    rig.mock.state.refuseUnpaidEnd = false;
    await ws.passes(1);
    return ws;
  }

  it('two runs: it is set once, on record once', async () => {
    const ws = await due();
    expect(await requests(ws.old, () => Promise.all([ws.sweep(), ws.sweep()]))).toEqual({
      retrieve: 1,
      update: 1,
    });
    await isDone(ws);
  });

  it.each([1, 2, 3])('a run beside a press (%i): one end, on record once', async () => {
    const ws = await due();
    const lastDay = (await ws.status()).endsAt;
    const [, press] = await Promise.all([
      ws.sweep(),
      ws.call('billing.cancel', { endsAt: lastDay }),
    ]);
    expect(press.status).toBe(200);
    // What the press found done is finished by a later sweep.
    await ws.passes(11 / 1440);
    await ws.sweep();
    await isDone(ws);
  });

  it('it is taken back while the request is under way: the end is taken back too', async () => {
    const ws = await due();
    const update = onStripe('update', async (real, id) => {
      if (id === ws.old) {
        update.mockRestore();
        expect((await ws.resume()).status).toBe(200);
      }
      return real();
    });
    await ws.sweep();
    expect(atStripe(rig, ws.old).cancel_at).not.toBeNull();
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
    await ws.sweep();
    expect(atStripe(rig, ws.old).cancel_at).not.toBeNull();
    // Stripe refuses that at first: we hear of it, and it is tried again.
    const no = onStripe('update', () =>
      Promise.reject(
        new (stripeClient().errors.StripeInvalidRequestError)({
          message: 'no',
          type: 'invalid_request_error',
          statusCode: 400,
        } as never),
      ),
    );
    const report = vi.fn();
    await ws.passes(11 / 1440);
    await ws.sweep({ report });
    expect(report).toHaveBeenCalledTimes(1);
    no.mockRestore();
    await ws.passes(11 / 1440);
    await ws.sweep();
    noEnd(ws);
    expect(await ws.wish()).toBeNull();
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
    await isOwed(ws);
    // What the sweep took back is on record, so the next end of it is too, whoever set it.
    const takenBack = (await auditOf(ws.tenantId)).filter((r) => r.action === 'billing.resume');
    expect(
      takenBack
        .map((r) => (r.detail as { subscriptionIds: string[] }).subscriptionIds.join())
        .sort(),
    ).toEqual([ws.id, ws.old].sort());
    expect(await ws.onRecord()).toEqual([ws.id, ws.old].sort());
    rig.mock.state.refuseUnpaidEnd = true;
    const { cancelEndsAt } = await ws.status();
    expect((await ws.call('billing.cancel', { endsAt: cancelEndsAt })).status).toBe(200);
    rig.mock.state.refuseUnpaidEnd = false;
    const byStaff = Math.ceil(Date.parse(cancelEndsAt as string) / 1000) + 86_400;
    await rig.hold(() => stripeClient().subscriptions.update(ws.old, { cancel_at: byStaff }));
    await ws.passes(1);
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 1, update: 0 });
    expect(await ws.wish()).toBeNull();
    expect(await ws.onRecord()).toEqual([ws.id, ws.id, ws.old, ws.old].sort());
  });

  it('it is set while it is taken back, before the other goes on again: both go on', async () => {
    const ws = await due();
    const update = onStripe('update', async (real, id) => {
      if (id === ws.id) {
        update.mockRestore();
        await ws.sweep();
        expect(atStripe(rig, ws.old).cancel_at).not.toBeNull();
      }
      return real();
    });
    expect((await ws.resume()).status).toBe(200);
    noEnd(ws);
    expect(atStripe(rig, ws.id)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
    expect((await ws.alerts()).map((a) => a.resolved)).toEqual([true]);
    await isOwed(ws);
  });

  const dies = async () => {
    throw new Error('the process died');
  };
  it.each<[string, Partial<PlatformApi>, number]>([
    ['before our row says it', { billing_subscription_save: dies }, 1],
    ['before the wish is gone', { billing_end_wish_settled: dies }, 11 / 1440],
  ])(
    'the run dies after Stripe did it, %s: the next one does the rest',
    async (_, platform, later) => {
      const ws = await due();
      await rig.hold(() => ws.sweep({ platform }));
      expect(await ws.wish()).not.toBeNull();
      expect((await ws.alerts()).map((a) => a.resolved)).toEqual([false]);
      await ws.passes(later);
      expect((await requests(ws.old, () => ws.sweep())).update).toBe(0);
      await isDone(ws);
    },
  );
});

describe('what it costs', () => {
  it('without such a debt: no question more, no wish, no alert', async () => {
    const t = await paidTenant(rig, 2);
    all.push(t.tenantId);
    const app = testApp().as(await signInAs(t.ownerEmail, t.host), t.host);
    const { cancelEndsAt } = (await app.call('billing.status')).data as { cancelEndsAt: string };
    const { subscriptionId: id, tenantId } = t;
    const cancel = () => app.call('billing.cancel', { endsAt: cancelEndsAt });
    // Read, asked, and read again since its own event was faster than the answer: as before this step.
    expect(await requests(id, cancel)).toEqual({ retrieve: 2, update: 1 });
    expect(await requests(id, () => sweep([tenantId]))).toEqual({ retrieve: 0, update: 0 });
    const resume = () => app.call('billing.resume');
    expect(await requests(id, resume)).toEqual({ retrieve: 2, update: 1 });
    expect(
      await platformSql('select 1 from platform.alerts where subject_id = $1', [tenantId]),
    ).toEqual([]);
  });

  /** `count` more of the workspace that are wished to end, each due; Stripe holds them as the older one. */
  async function many(ws: Owing, count: number) {
    await platformSql(
      `with made as (
         insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats, period_end)
         select gen_random_uuid(), 'standard', $1::uuid, 'sub_many' || n || '_' || $3::text, null,
                'unpaid', 1, now() - interval '5 days'
           from generate_series(1, $2::int) n returning stripe_subscription_id as id)
       insert into platform.billing_end_wishes (stripe_subscription_id, last_day, tried_at)
       select id, now() + interval '20 days', now() - interval '2 days' from made`,
      [ws.tenantId, count, unique('x')],
    );
  }
  const left = (ms: number): Budget => ({ remainingMs: () => ms, expired: () => false });

  it('many of them: 20 requests a run, the longest not tried first, none without the time for both', async () => {
    const ws = await refused();
    await many(ws, 25);
    const asked: string[] = [];
    onStripe('retrieve', async (_, id) => ({ ...structuredClone(atStripe(rig, ws.old)), id }));
    onStripe('update', async (_, id) => {
      asked.push(id);
      throw new (stripeClient().errors.StripeInvalidRequestError)({
        message: 'no',
        type: 'invalid_request_error',
        statusCode: 400,
      } as never);
    });
    expect(await ws.sweep({ budget: left(12_999) })).toMatchObject({ asked: 0 });
    // What is late for others comes first, and leaves too little here.
    await platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, seats, period_end, cancel_at_period_end)
       select gen_random_uuid(), 'standard', $1::uuid, 'sub_late' || n || '_' || $2::text, 'active', 1,
              now() - interval '1 day', true from generate_series(1, 19) n`,
      [ws.tenantId, unique('x')],
    );
    expect(await ws.sweep()).toMatchObject({ asked: 19 });
    expect(asked).toEqual([]);
    await platformSql(
      `delete from auth.subscription where reference_id = $1::uuid and stripe_subscription_id like 'sub_late%'`,
      [ws.tenantId],
    );
    for (const tried of [10, 20, 25]) {
      expect((await ws.sweep()).asked).toBeLessThanOrEqual(END_QUESTIONS);
      expect(new Set(asked).size).toBe(tried);
      expect(asked).toHaveLength(tried);
    }
    expect(await ws.sweep()).toMatchObject({ asked: 0 });
  });

  it('a Stripe that hangs: one question, and the run ends in its time', async () => {
    const ws = await refused();
    await many(ws, 5);
    const silent: Server = createServer(() => {});
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    const start = Date.now();
    try {
      const stripe = createStripeClient({ mockUrl: url });
      expect(await ws.sweep({ stripe })).toMatchObject({ asked: 1 });
    } finally {
      silent.closeAllConnections();
      await new Promise((done) => silent.close(done));
    }
    expect(Date.now() - start).toBeLessThan(8_000);
  }, 20_000);
});
