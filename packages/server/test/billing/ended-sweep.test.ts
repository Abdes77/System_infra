// TUI26S02a: the end of a subscription that no event told us (autobuild/SPEC.md D5, D6, D9). The billing
// sweep asks Stripe about the ends and renewals that are late and goes once through Stripe's own list; the
// day a subscription is cancelled to is kept from the events. Nobody is shut because Stripe is silent, and
// a silent Stripe holds up no notice. Stripe is the stand-in, no live call; days pass by moving back every
// time that is known of a workspace (`ended-support.ts`). The cursor of the pass is one for the whole
// database, so here it lies in memory; where a function of the database has to see it, it is written and
// taken back within one transaction.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type EndToCheck, type PlatformApi, platformApi, type SubscriptionSaved } from '@erp/db';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import {
  askAboutEnds,
  askAboutSubscription,
  END_QUESTIONS,
  ENDS_PASS_CURSOR,
} from '../../src/billing/ask-end.ts';
import { onBillingEvent } from '../../src/billing/events.ts';
import { billingChanges, createStripeClient, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import type { Budget } from '../../src/cron.ts';
import { unique } from '../request-path/support.ts';
import {
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  noticesOf,
  platformSql,
  setBilling,
  storedOf,
  sweepClock,
} from './advance-support.ts';
import {
  atStripe,
  DAY,
  daysPass,
  endOf,
  holdOf,
  inFourteenDays,
  rowOf,
  stateOf,
} from './ended-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  type PaidTenant,
  paidTenant,
  planKeyOf,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
let clock: Awaited<ReturnType<typeof sweepClock>>;
let release: (() => Promise<void>) | undefined;
/** Every workspace of the file: the sweep is narrowed to those a test names. */
const all: string[] = [];

beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
}, 60_000);
beforeAll(async () => {
  release = await holdSweep();
  clock = await sweepClock();
}, 120_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  // Late ends that stay would be handed to every sweep after this file.
  try {
    await platformSql(
      `delete from auth.subscription where reference_id = any(
         array(select jsonb_array_elements_text($1::text::jsonb))::uuid[])`,
      [JSON.stringify(all)],
    );
  } finally {
    await release?.();
  }
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

async function workspace(): Promise<PaidTenant & { id: string }> {
  const made = await paidTenant(rig);
  all.push(made.tenantId);
  return { ...made, id: made.subscriptionId };
}
const passes = (t: { tenantId: string; id: string }, days: number) =>
  daysPass(rig, t.tenantId, [t.id], days);
const periodEnd = (id: string) =>
  new Date((atStripe(rig, id).items.data[0]?.current_period_end as number) * 1000);
/** What happens at Stripe in `work` is told by no event. */
const lost = (work: () => Promise<unknown>) => rig.hold(work);

interface Sweep {
  platform?: Partial<PlatformApi>;
  stripe?: Stripe;
  budget?: Budget;
  report?: (error: unknown, info: { requestId: string }) => void;
}
async function sweep(own: string[], how: Sweep = {}) {
  const result = await runBillingAdvance(how.budget ?? FULL_BUDGET, {
    now: () => clock.next(),
    platform: { ...narrowedPlatform(own), ...how.platform },
    memory: billingAdvanceMemory(),
    stripe: how.stripe ?? rig.stripe,
    report: how.report ?? (() => {}),
  });
  if (!result) throw new Error('the sweep did not run');
  return result;
}
/** The asking of a run alone, without the walk over the whole test database that comes before it. */
const ask = (own: string[], how: Sweep = {}) =>
  askAboutEnds(how.budget ?? FULL_BUDGET, {
    api: { ...narrowedPlatform(own), ...how.platform },
    deps: { stripe: how.stripe ?? rig.stripe, report: how.report ?? (() => {}) },
    now: () => new Date(),
  });
const away = () =>
  new rig.stripe.errors.StripeConnectionError({ message: 'away', type: 'api_error' });
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
const retrieve = () => vi.spyOn(rig.stripe.subscriptions, 'retrieve');

describe('an end whose event was lost', () => {
  /** Cancelled to the end of its period, which came `days` ago; no event said that it came. */
  async function endedUnheard(days: number) {
    const t = await workspace();
    await rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: true });
    await lost(() => rig.mock.endPeriod(t.id));
    // The row still has the end of the whole period, as before `endPeriod` moved it.
    const end = periodEnd(t.id);
    await platformSql(
      'update auth.subscription set period_end = $2, cancel_at = $2 where stripe_subscription_id = $1',
      [t.id, end],
    );
    await passes(t, days);
    return { ...t, end: periodEnd(t.id) };
  }

  it('Stripe says canceled: shut from the stored day, not from today, and stored so by the same run', async () => {
    const t = await endedUnheard(3);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    const result = await sweep([t.tenantId]);
    expect(result).toMatchObject({ asked: 1, ended: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled', ended_at: t.end });
    expect(await stateOf(t.tenantId)).toMatchObject({
      state: 'shut',
      stage: 'shut',
      shutAt: t.end,
    });
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(result.advanced).toEqual([
      { tenantId: t.tenantId, fromState: 'active', toState: 'shut' },
    ]);
    expect(await storedOf(t.tenantId)).toEqual({ state: 'shut', status: 'active' });
    // It is over: nothing is late any more.
    expect(await sweep([t.tenantId])).toMatchObject({ asked: 0, ended: 0 });
  });

  it('Stripe says active with a new period: open, and the row is corrected', async () => {
    const t = await workspace();
    await passes(t, 34);
    await lost(() => rig.mock.renew(t.id, 'paid'));
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 0 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'active', period_end: periodEnd(t.id) });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(await ask([t.tenantId])).toMatchObject({ asked: 0 });
  });

  it('a cancellation that was taken back unheard: open, and no end is planned any more', async () => {
    const t = await workspace();
    await rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: true });
    await lost(() => rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: false }));
    await passes(t, 31);
    await lost(() => rig.mock.renew(t.id, 'paid'));
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 0 });
    expect(await rowOf(t.id)).toMatchObject({ cancel_at_period_end: false, cancel_at: null });
    expect(await endOf(t.tenantId)).toMatchObject({ endsAt: null });
  });

  it('no answer: open, asked again by the next run, and reported once a day, with ids only', async () => {
    const t = await endedUnheard(1);
    quiet();
    const asked = retrieve().mockRejectedValue(away());
    const report = vi.fn();
    const run = async () => {
      const before = await rowOf(t.id);
      expect(await ask([t.tenantId], { report })).toEqual({ asked: 1, ended: 0 });
      expect(await rowOf(t.id)).toEqual(before);
      expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
      return report.mock.calls.length;
    };
    const later = (hours: number) => passes(t, hours / 24);
    expect([await run(), await run()]).toEqual([0, 0]);
    await later(23);
    // More than a day since the first question without an answer.
    expect(await run()).toBe(0);
    await later(2);
    expect([await run(), await run()]).toEqual([1, 1]);
    await later(25);
    expect([await run(), await run()]).toEqual([2, 2]);
    expect(asked).toHaveBeenCalledTimes(7);
    for (const [error, info] of report.mock.calls) {
      expect((error as Error).message).toBe(
        `billing: subscription ${t.id} of workspace ${t.tenantId} could not be asked about (error)`,
      );
      expect(info).toEqual({ requestId: 'billing:ends' });
    }
    asked.mockRestore();
    expect(await ask([t.tenantId], { report })).toMatchObject({ asked: 1, ended: 1 });
    expect(report).toHaveBeenCalledTimes(2);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', shutAt: periodEnd(t.id) });
  });

  it('the event arrives while the sweep reads: the newer state stays', async () => {
    const t = await workspace();
    await passes(t, 34);
    await lost(() => rig.mock.renew(t.id, 'paid'));
    const { subscriptions } = rig.stripe;
    const real = subscriptions.retrieve.bind(subscriptions);
    retrieve().mockImplementationOnce((async (id: string) => {
      const older = structuredClone(await real(id));
      // Told by its event, before the older answer is worked on.
      await rig.mock.cancel(t.id);
      return older;
    }) as never);
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 0 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled', period_end: periodEnd(t.id) });
  });

  it('no stored end and the period over by 2 days: not asked; by 4 days: asked, and an end nobody told gets 14 days', async () => {
    const t = await workspace();
    await passes(t, 32);
    const asked = retrieve();
    expect(await ask([t.tenantId])).toMatchObject({ asked: 0 });
    expect(asked).not.toHaveBeenCalled();
    await lost(() => rig.mock.cancel(t.id));
    await passes(t, 2);
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect(inFourteenDays((await endOf(t.tenantId)).openUntil)).toBe(true);
    await passes(t, 14.1);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
  });

  it('a period we had not heard of either: the 14 days are counted for its end, not for the day of the cancellation', async () => {
    const t = await workspace();
    await passes(t, 34);
    // Renewed four days ago, cancelled at once two days ago; that period runs for 5 days more.
    const now = Math.floor(Date.now() / 1000);
    const item = atStripe(rig, t.id).items.data[0];
    Object.assign(item ?? {}, {
      current_period_start: now - 4 * 86_400,
      current_period_end: now + 5 * 86_400,
    });
    Object.assign(atStripe(rig, t.id), {
      status: 'canceled',
      canceled_at: now - 2 * 86_400,
      ended_at: now - 2 * 86_400,
    });
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 1 });
    const end = await endOf(t.tenantId);
    expect(end.endedAt).toEqual(new Date((now + 5 * 86_400) * 1000));
    expect(inFourteenDays(end.openUntil)).toBe(true);
  });

  it('an end to come that nobody told: the 14 days hold also when it comes a little later, or is moved by a day', async () => {
    for (const moved of [0, 1]) {
      const t = await workspace();
      // Its period ends in two days; the day it is cancelled to lies in the next one.
      await passes(t, 28);
      const day = Math.floor(Date.now() / 1000) + 3 * 86_400;
      await lost(() => rig.stripe.subscriptions.update(t.id, { cancel_at: day }));
      expect(await askAboutSubscription(platformApi(), { stripe: rig.stripe }, t.id)).toBe(
        'corrected',
      );
      const { openUntil } = await endOf(t.tenantId);
      expect(inFourteenDays(openUntil)).toBe(true);
      if (moved) await rig.stripe.subscriptions.update(t.id, { cancel_at: day + 86_400 });
      expect((await endOf(t.tenantId)).openUntil).toEqual(openUntil);
      await passes(t, 3 + moved);
      // Stripe ends it some moments after the day it named.
      await rig.mock.endPeriod(t.id);
      const over = atStripe(rig, t.id);
      over.ended_at = (over.ended_at as number) + 30;
      await rig.post(buildEvent('customer.subscription.updated', over));
      expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
      await passes(t, 9);
      expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
      await passes(t, 2.1);
      expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
    }
  });

  it('Stripe gave up charging it (`unpaid`) beside one that ended long ago: 14 days, not shut at once', async () => {
    const t = await workspace();
    await passes(t, 34);
    const old = {
      ...structuredClone(atStripe(rig, t.id)),
      ...{ id: `sub_${unique('old')}`, status: 'canceled', metadata: {} },
    };
    const long = Math.floor(Date.now() / 1000) - 300 * 86_400;
    Object.assign(old, { canceled_at: long, ended_at: long });
    Object.assign(old.items.data[0] ?? {}, { current_period_end: long });
    await saveSubscription(t.tenantId, 'standard', subscriptionFields(old as never));
    Object.assign(atStripe(rig, t.id), { status: 'unpaid' });
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect(inFourteenDays((await endOf(t.tenantId)).openUntil)).toBe(true);
  });

  it('Stripe has the customer and no such subscription: it is ended, open for 14 days when no end was stored', async () => {
    const t = await workspace();
    await passes(t, 34);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    rig.mock.state.subscriptions.delete(t.id);
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled', ended_at: expect.any(Date) });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect(inFourteenDays((await endOf(t.tenantId)).openUntil)).toBe(true);
  });

  it('two runs at once: each end is found once, and each is shut from its own day', async () => {
    const list = [];
    for (const days of [1, 2, 3, 4, 5]) list.push(await endedUnheard(days));
    const api = narrowedPlatform(list.map((t) => t.tenantId));
    const runs = await Promise.all([ask([], { platform: api }), ask([], { platform: api })]);
    expect(runs.reduce((sum, r) => sum + r.ended, 0)).toBe(list.length);
    for (const t of list) {
      expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', shutAt: t.end });
      expect(await holdOf(t.tenantId)).toBeNull();
    }
  });

  it('a second paid subscription keeps the workspace open', async () => {
    const t = await endedUnheard(3);
    const beside = {
      ...structuredClone(atStripe(rig, t.id)),
      ...{ id: `sub_${unique('beside')}`, status: 'active', metadata: {} },
      ...{ cancel_at: null, cancel_at_period_end: false, canceled_at: null, ended_at: null },
    };
    const item = beside.items.data[0];
    if (item) item.current_period_end = Math.floor(Date.now() / 1000) + 20 * 86_400;
    rig.mock.state.subscriptions.set(beside.id, beside);
    await saveSubscription(t.tenantId, 'standard', subscriptionFields(beside as never));
    expect(await ask([t.tenantId])).toMatchObject({ asked: 1, ended: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect(await rowOf(beside.id)).toMatchObject({ status: 'active' });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect(await endOf(t.tenantId)).toMatchObject({ endsAt: null, endedAt: null });
  });

  it('the stand-in ends the period and its event arrives: shut at once', async () => {
    const t = await workspace();
    await rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: true });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    const res = await fetch(`${rig.mock.url}/mock/subscriptions/${t.id}/period-end`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', shutAt: periodEnd(t.id) });
  });
});

describe('what the asking may cost', () => {
  // Later tests ask for the late ends of others: these rows would each be walked past.
  afterEach(() =>
    platformSql(
      `delete from auth.subscription where stripe_subscription_id like 'sub_late%' and reference_id = any(
         array(select jsonb_array_elements_text($1::text::jsonb))::uuid[])`,
      [JSON.stringify(all)],
    ),
  );
  /** `count` rows of the workspace, each with an end that is late; ids Stripe never had. */
  const plantLate = (tenantId: string, count: number, customer: string | null = null) =>
    platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
          period_start, period_end, cancel_at_period_end)
       select gen_random_uuid(), 'standard', $1::uuid, 'sub_late' || n || '_' || $3::text, $4::text,
              'active', 1, now() - interval '40 days', now() - n * interval '1 hour', true
         from generate_series(1, $2::int) n`,
      [tenantId, count, unique('x'), customer],
    );

  it('300 rows to check and a Stripe that hangs: the due notices still go out, and the run ends in its time', async () => {
    const [owing, late] = [await workspace(), await workspace()];
    await setBilling(owing.tenantId, { pastDueSince: new Date(Date.now() - 60_000) });
    await plantLate(late.tenantId, 300);
    let calls = 0;
    const silent: Server = createServer(() => {
      calls += 1;
    });
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    quiet();
    const start = Date.now();
    const remainingMs = () => Math.max(0, 20_000 - (Date.now() - start));
    try {
      const result = await sweep([owing.tenantId, late.tenantId], {
        stripe: createStripeClient({ mockUrl: url }),
        budget: { remainingMs, expired: () => remainingMs() === 0 },
      });
      expect(result.claimed.map((n) => [n.tenantId, n.kind])).toEqual([
        [owing.tenantId, 'payment_failed'],
      ]);
      // Without an answer the first question is the last one of the run.
      expect(result).toMatchObject({ handled: 1, failed: 0, asked: 1, ended: 0 });
      expect(calls).toBe(1);
      expect(remainingMs()).toBeGreaterThan(10_000);
    } finally {
      silent.closeAllConnections();
      await new Promise((done) => silent.close(done));
    }
    expect(await noticesOf(owing.tenantId)).toHaveLength(1);
    expect(await stateOf(late.tenantId)).toMatchObject({ state: 'active' });
  }, 30_000);

  it('no question begins with less than 8 seconds left, and a run asks 20 at most', async () => {
    const t = await workspace();
    await plantLate(t.tenantId, 25);
    const { items } = atStripe(rig, t.id);
    const same = async (id: string) => {
      const row = await rowOf(id);
      const at = (column: string) => Math.round((row[column] as Date).getTime() / 1000);
      return {
        ...structuredClone(atStripe(rig, t.id)),
        ...{ id, customer: null, cancel_at_period_end: true, cancel_at: at('period_end') },
        items: {
          data: [
            {
              ...structuredClone(items.data[0]),
              ...{ quantity: 1, current_period_start: at('period_start') },
              current_period_end: at('period_end'),
            },
          ],
        },
      };
    };
    const asked = retrieve().mockImplementation(same as never);
    const left = (...ms: number[]): Budget => {
      const next = () => (ms.length > 1 ? (ms.shift() as number) : (ms[0] as number));
      return { remainingMs: next, expired: () => false };
    };
    expect(await ask([t.tenantId], { budget: left(7999) })).toMatchObject({ asked: 0 });
    expect(asked).not.toHaveBeenCalled();
    expect(await ask([t.tenantId])).toMatchObject({ asked: END_QUESTIONS });
    const ids = asked.mock.calls.map(([id]) => id);
    expect(new Set(ids).size).toBe(20);
    // The five that waited longest are the first of the next run.
    await ask([t.tenantId]);
    const next = asked.mock.calls.slice(20, 25).map(([id]) => id);
    expect(ids).not.toEqual(expect.arrayContaining([next[0]]));
    expect(new Set([...ids, ...next]).size).toBe(25);
  });

  it('what fails for one row does not stop the next', async () => {
    const [t, bad] = [await workspace(), await workspace()];
    // Neither the subscription nor its customer is known: nothing can be said of that one.
    await plantLate(bad.tenantId, 3, 'cus_unknown');
    await passes(t, 34);
    await lost(() => rig.mock.cancel(t.id));
    quiet();
    const own = [t.tenantId, bad.tenantId];
    expect(await ask(own)).toMatchObject({ asked: 4, ended: 1 });
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect(await endOf(bad.tenantId)).toMatchObject({ endedAt: null });
  });

  it('an answer with nothing new: no save, the cached states stay, and so does a plan staff set', async () => {
    const t = await workspace();
    await passes(t, 34);
    const plan = await testPlan(rig, 'bystaff');
    await platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      t.tenantId,
      plan,
    ]);
    const token = async () => (await platformApi().billing_event_state('', t.id, new Date())).token;
    const before = { row: await rowOf(t.id), token: await token(), changes: billingChanges() };
    expect(await sweep([t.tenantId])).toMatchObject({ asked: 1, ended: 0, advanced: [] });
    expect({ row: await rowOf(t.id), token: await token(), changes: billingChanges() }).toEqual(
      before,
    );
    expect(await planKeyOf(t.tenantId)).toBe(plan);
    const [check] = await platformSql(
      `select answered_at >= asked_at as answered from platform.billing_end_checks
        where stripe_subscription_id = $1`,
      [t.id],
    );
    expect(check).toEqual({ answered: true });
  });

  it('a row of before the release holds the end of its period without the day: that is nothing new', async () => {
    const t = await workspace();
    await rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: true });
    await platformSql(
      'update auth.subscription set cancel_at = null where stripe_subscription_id = $1',
      [t.id],
    );
    const before = await rowOf(t.id);
    const asked = await askAboutSubscription(platformApi(), { stripe: rig.stripe }, t.id);
    expect(asked).toBe('nothing_new');
    expect(await rowOf(t.id)).toEqual(before);
  });
});

describe('the pass over Stripe’s list', () => {
  /** The sweep's platform with the place of the pass in memory. */
  const passAt = (own: string[], from: string | null) => {
    const real = narrowedPlatform(own);
    const pass = {
      place: from,
      places: [] as string[],
      platform: {
        job_cursor_get: async (name: string) =>
          name === ENDS_PASS_CURSOR ? pass.place : real.job_cursor_get(name),
        job_cursor_set: async (name: string, to: string) => {
          if (name !== ENDS_PASS_CURSOR) return real.job_cursor_set(name, to);
          pass.place = to;
          pass.places.push(to);
        },
      },
    };
    return pass;
  };
  const BEGUN = 'from:2026-12-30T00:00:00Z';
  const seconds = (days: number) => Math.floor(Date.now() / 1000) + Math.round(days * 86_400);

  /** A workspace with an organization and nothing else. */
  async function bare(): Promise<string> {
    const { tenantId } = await createTestTenant({ planKey: 'standard' });
    all.push(tenantId);
    await platformSql(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'E', $2, now())`,
      [tenantId, unique('ended')],
    );
    return tenantId;
  }

  it('250 subscriptions in three pages, over runs that stop in between: only the rows that lacked their end are touched, each has its 14 days, and done stays done', async () => {
    const own = await billingRig();
    try {
      const template = structuredClone(atStripe(rig, (await workspace()).id));
      const others = await bare();
      const lacking: { id: string; tenantId: string; day: Date }[] = [];
      const kept: string[] = [];
      const rows: object[] = [];
      for (let n = 0; n < 250; n += 1) {
        const id = `sub_${unique('pass')}`;
        // 24 on the first page and 12 on the last lack their end: more than one run may ask about.
        const lacks = n < 24 || n >= 238;
        const kind = lacks ? 'lacks' : ['period', 'day', 'runs', 'stranger'][n % 4];
        const end = seconds(3);
        const day = kind === 'day' || (lacks && n % 2 === 0) ? seconds(6) : end;
        const item = { ...structuredClone(template.items.data[0]), current_period_end: end };
        own.mock.state.subscriptions.set(id, {
          ...structuredClone(template),
          // The newest first, as Stripe lists them.
          ...{ id, created: template.created - n, metadata: {}, customer: 'cus_pass' },
          cancel_at: kind === 'runs' ? null : day,
          cancel_at_period_end: kind === 'period',
          items: { ...template.items, data: [item] },
        } as never);
        if (kind === 'stranger') continue;
        const tenantId = lacks ? await bare() : others;
        if (lacks) lacking.push({ id, tenantId, day: new Date(day * 1000) });
        else kept.push(id);
        rows.push({
          ...{ id, tenant: tenantId, period_end: end, at_period_end: kind === 'period' },
          cancel_at: kind === 'day' ? day : null,
        });
      }
      expect(lacking).toHaveLength(36);
      await platformSql(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, status, seats, period_end,
            cancel_at_period_end, cancel_at)
         select gen_random_uuid(), 'standard', x.tenant, x.id, 'active', 2, to_timestamp(x.period_end),
                x.at_period_end, to_timestamp(x.cancel_at)
           from jsonb_to_recordset($1::text::jsonb)
             as x(id text, tenant uuid, period_end int8, at_period_end bool, cancel_at int8)`,
        [JSON.stringify(rows)],
      );
      const written = () =>
        platformSql(
          `select stripe_subscription_id as id, xmin::text as written from auth.subscription
            where stripe_subscription_id = any(
              array(select jsonb_array_elements_text($1::text::jsonb))) order by 1`,
          [JSON.stringify(kept)],
        );
      const before = await written();

      const pass = passAt([], BEGUN);
      const list = vi.spyOn(own.stripe.subscriptions, 'list');
      const asked: number[] = [];
      while (pass.place !== 'done') {
        if (asked.length === 10) throw new Error(`the pass does not end: ${pass.places}`);
        asked.push((await sweep([], { platform: pass.platform, stripe: own.stripe })).asked);
      }
      // Stopped at the 21st that lacks its end, then a page from there, and so on to the last one.
      expect(asked).toEqual([20, 4, 0, 12]);
      expect(list.mock.calls.map(([params]) => params)).toEqual([
        { limit: 100 },
        { limit: 100, starting_after: pass.places[0] },
        { limit: 100, starting_after: pass.places[1] },
        { limit: 100, starting_after: pass.places[2] },
      ]);
      expect(await written()).toEqual(before);
      for (const { id, tenantId, day } of lacking) {
        expect(await rowOf(id)).toMatchObject({ status: 'active', cancel_at: day });
        const end = await endOf(tenantId);
        expect(end.endsAt).toEqual(day);
        expect(inFourteenDays(end.openUntil)).toBe(true);
      }
      expect(await holdOf(others)).toBeNull();
      expect(await sweep([], { platform: pass.platform, stripe: own.stripe })).toMatchObject({
        asked: 0,
      });
      expect(list).toHaveBeenCalledTimes(4);
      expect(pass.place).toBe('done');
    } finally {
      await own.close();
    }
  }, 60_000);

  it('waits for its time; without a cursor there is none; a place Stripe no longer knows starts it anew', async () => {
    const list = vi.spyOn(rig.stripe.subscriptions, 'list');
    for (const place of [null, 'done', `from:${new Date(Date.now() + 40 * DAY).toISOString()}`]) {
      const pass = passAt([], place);
      await ask([], { platform: pass.platform });
      expect(pass.places).toEqual([]);
    }
    expect(list).not.toHaveBeenCalled();

    const pass = passAt([], 'sub_gone');
    await ask([], { platform: pass.platform });
    expect(pass.place).toMatch(/^from:/);
    await ask([], { platform: pass.platform });
    expect(pass.place).toBe('done');
    expect(list.mock.calls.map(([params]) => params)).toEqual([
      { limit: 100, starting_after: 'sub_gone' },
      { limit: 100 },
    ]);
  });

  it('Stripe does not answer: the place stays; one row that fails is tried again, then holds up no other', async () => {
    const own = await billingRig();
    try {
      const [bad, good] = [await workspace(), await workspace()];
      const day = seconds(20);
      for (const [n, t] of [good, bad].entries()) {
        own.mock.state.subscriptions.set(t.id, {
          ...structuredClone(atStripe(rig, t.id)),
          ...{ cancel_at: day, created: 1_800_000_000 + n },
        } as never);
      }
      // Newer than both, so that neither is the first of the list.
      const first = structuredClone(atStripe(rig, good.id));
      Object.assign(first, { id: `sub_${unique('first')}`, created: 1_800_000_009 });
      own.mock.state.subscriptions.set(first.id, first);
      quiet();
      const pass = passAt([], BEGUN);
      const report = vi.fn();
      const run = () => ask([], { platform: pass.platform, stripe: own.stripe, report });

      const list = vi.spyOn(own.stripe.subscriptions, 'list').mockRejectedValueOnce(away());
      expect(await run()).toMatchObject({ asked: 0 });
      const once = vi.spyOn(own.stripe.subscriptions, 'retrieve').mockRejectedValueOnce(away());
      expect(await run()).toMatchObject({ asked: 1 });
      expect(pass.places).toEqual([first.id]);

      const real = own.stripe.subscriptions.retrieve.bind(own.stripe.subscriptions);
      once.mockRestore();
      vi.spyOn(own.stripe.subscriptions, 'retrieve').mockImplementation((async (id: string) => {
        if (id === bad.id) throw new Error('only this one');
        return real(id);
      }) as never);
      pass.place = BEGUN;
      expect(await run()).toMatchObject({ asked: 2 });
      expect(await rowOf(good.id)).toMatchObject({ cancel_at: new Date(day * 1000) });
      expect(pass.place, 'before the one that failed, which is named').toBe(
        `${first.id} again:${bad.id}`,
      );
      expect(report).not.toHaveBeenCalled();
      expect(await run()).toMatchObject({ asked: 1 });
      expect(pass.place).toBe('done');
      expect(report).toHaveBeenCalledTimes(1);
      expect(String(report.mock.calls[0]?.[0])).toContain(bad.tenantId);
      expect(list).toHaveBeenCalledTimes(4);
    } finally {
      await own.close();
    }
  });

  it('a row that fails once as the first of its page, where a run stopped, is not passed over', async () => {
    const own = await billingRig();
    try {
      const t = await workspace();
      const day = seconds(20);
      own.mock.state.subscriptions.set(t.id, {
        ...structuredClone(atStripe(rig, t.id)),
        cancel_at: day,
      } as never);
      quiet();
      const pass = passAt([], BEGUN);
      const report = vi.fn();
      const run = (platform: Partial<PlatformApi> = {}) =>
        ask([], { platform: { ...pass.platform, ...platform }, stripe: own.stripe, report });
      const billing_subscription_save = async () => {
        throw new Error('the database was away for a moment');
      };
      expect(await run({ billing_subscription_save })).toMatchObject({ asked: 1 });
      expect(pass.place).toBe(`${BEGUN} again:${t.id}`);
      expect(report).not.toHaveBeenCalled();
      expect(await run()).toMatchObject({ asked: 1 });
      expect(await rowOf(t.id)).toMatchObject({ cancel_at: new Date(day * 1000) });
      expect(pass.place).toBe('done');
    } finally {
      await own.close();
    }
  });

  it('an end that comes by its event before the pass reached the row: 14 days', async () => {
    const t = await workspace();
    await passes(t, 29.9);
    await rig.hold(() => rig.mock.cancel(t.id));
    const real = platformApi();
    /** The save as it is while the pass is open; no other transaction ever sees the cursor. */
    const save: PlatformApi['billing_subscription_save'] = (row, how) =>
      withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        try {
          // A database that held subscriptions when it was migrated has the row already.
          const [was] = await c.query(
            'select cursor from platform.job_cursors where name = $1 for update',
            [ENDS_PASS_CURSOR],
          );
          const put = (cursor: unknown) =>
            c.query(
              `insert into platform.job_cursors (name, cursor) values ($1, $2)
               on conflict (name) do update set cursor = excluded.cursor`,
              [ENDS_PASS_CURSOR, cursor],
            );
          await put(BEGUN);
          const [saved] = await c.query(
            `select platform_api.billing_subscription_save(
               $1::text::jsonb, $2::text, $3::text, $4::timestamptz, $5::boolean) as saved`,
            [JSON.stringify(row), how.planKey, how.token, how.asOf, how.beside],
          );
          if (was) await put(was.cursor);
          else
            await c.query('delete from platform.job_cursors where name = $1', [ENDS_PASS_CURSOR]);
          await c.query('commit');
          return saved?.saved as SubscriptionSaved;
        } catch (error) {
          await c.query('rollback');
          throw error;
        }
      });
    const event = buildEvent('customer.subscription.deleted', atStripe(rig, t.id));
    const platform = { ...real, billing_subscription_save: save };
    expect(await onBillingEvent(event as never, { stripe: rig.stripe, platform })).toBe(true);
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    expect(inFourteenDays((await endOf(t.tenantId)).openUntil)).toBe(true);
    await passes(t, 1);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  });
});

describe('`cancel_at` by the events', () => {
  it('to another day is kept, moved and taken back; an event without it changes nothing else in the row', async () => {
    const t = await workspace();
    const content = async () => {
      const { written: _, ...row } = await rowOf(t.id);
      return row;
    };
    const before = await content();
    const update = (params: Stripe.SubscriptionUpdateParams) =>
      rig.stripe.subscriptions.update(t.id, params);
    const day = (n: number) => Math.floor(Date.now() / 1000) + n * 86_400;
    for (const at of [day(80), day(50)]) {
      await update({ cancel_at: at });
      expect(await content()).toEqual({
        ...before,
        cancel_at: new Date(at * 1000),
        canceled_at: expect.any(Date),
      });
      expect(await endOf(t.tenantId)).toMatchObject({ endsAt: new Date(at * 1000) });
    }
    await update({ cancel_at: '' });
    expect(await content()).toEqual(before);
    expect(await endOf(t.tenantId)).toMatchObject({ endsAt: null });
    await rig.mock.setQuantity(t.id, 7);
    expect(await content()).toEqual({ ...before, seats: 7 });
  });
});

it('`billing_ends_to_check` is asked for one row at a time, so what the run does not come to is not noted', async () => {
  const t = await workspace();
  const limits: number[] = [];
  const none = async (_: string, limit: number): Promise<EndToCheck[]> => {
    limits.push(limit);
    return [];
  };
  await ask([t.tenantId], { platform: { billing_ends_to_check: none } });
  expect(limits).toEqual([1]);
});
