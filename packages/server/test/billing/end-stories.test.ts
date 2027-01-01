// TUI26S03b: random stories of a workspace that is shut for the debt of an older `unpaid` subscription beside the
// one it runs on: he presses, takes it back, buys, changes the plan, renews, pays the debt, and days go by. Through
// the whole app and the events of the stand-in, no live call; Stripe's answers are lost or its events told late,
// twice and in any order now and then. Held against D2, D3 and D18 of autobuild/SPEC.md:
//   - whoever paid is not shut before the last day he paid for, nor before the 14 days a payment opens it for, until
//     something runs again that has no planned end;
//   - the debt is owed, and `billing.status` says so, until it is paid; the older one never ends beside a plan
//     that runs; and paying it opens the workspace at any time.
// The seeds are fixed. `ERP_SLOW_TESTS=1` runs 640 of them instead of 32. Who buys after the older one ended with its debt
// is an open question (D18 c): no story does that.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { stripeClient } from '../../src/billing/index.ts';
import { holdSweep } from './advance-support.ts';
import { atStripe, clockOf, DAY, rowOf, stateOf } from './ended-support.ts';
import { forget, lastPeriod, type Owing, owing, saysNo, silent } from './older-support.ts';
import { type BillingRig, billingRig, ensureStandardPlan, testPlan } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const STORIES = process.env.ERP_SLOW_TESTS === '1' ? 640 : 32;
const BATCHES = 8;
const STEPS = 9;
const CURRENT = ['active', 'trialing', 'past_due'];
const HOUR = 1 / 24;
/** The sweep asks again after 10 minutes. */
const TEN_MINUTES = 11 / 1440;

let rig: BillingRig;
let yearly: string;
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  yearly = await testPlan(rig, 'stories', { unitAmount: 90_000, interval: 'year' });
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
  rig.held.splice(0);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

const generator = (start: number) => () => {
  let a = start;
  start = (start + 0x6d2b79f5) | 0;
  a = Math.imul(start ^ (start >>> 15), 1 | start);
  a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
  return ((a ^ (a >>> 14)) >>> 0) / 4_294_967_296;
};

type Action = 'press' | 'take back' | 'buy' | 'change' | 'renew' | 'pay' | 'end' | 'wait';
const seen: Partial<Record<Action | 'lost' | 'refused' | 'late events', number>> = {};

const nowS = () => Date.now() / 1000;
const periodOf = (id: string) => atStripe(rig, id).items.data[0]?.current_period_end as number;
const plannedEnd = (id: string): number | null => {
  const sub = atStripe(rig, id);
  return sub.cancel_at ?? (sub.cancel_at_period_end ? periodOf(id) : null);
};

class Story {
  readonly log: string[] = [];
  /** The debt was paid. */
  paid = false;
  /** The day a payment of the debt opens it until, while that stands (ms). */
  opened = 0;
  /** What Stripe did to the end of the older one. */
  changes = 0;
  /** A request about it failed since a day went by. */
  failed = false;
  private readonly ws: Owing;
  private readonly random: () => number;
  constructor(ws: Owing, random: () => number) {
    this.ws = ws;
    this.random = random;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)] as T;
  }
  running() {
    return this.ws.ids.filter((id) => CURRENT.includes(atStripe(rig, id).status));
  }
  goesOn() {
    return this.running().some((id) => plannedEnd(id) === null);
  }
  older() {
    return atStripe(rig, this.ws.old).status;
  }
  fits(): Action[] {
    const fits: Action[] = ['wait', 'wait'];
    const running = this.running();
    if (this.goesOn()) fits.push('press', 'press', 'press', 'renew', 'change');
    else if (running.length > 0) fits.push('take back', 'end', 'end', 'end', 'change');
    // (Who buys after it ended with its debt: D18 c.)
    else if (this.paid || this.older() !== 'canceled') {
      // (Nor who buys in the last minutes before that end: when Stripe does not take it back at once, there is no
      // time to ask again.)
      const end = plannedEnd(this.ws.old);
      if (this.paid || end === null || end > nowS() + 2400) fits.push('buy', 'buy', 'buy');
    }
    if (!this.paid) fits.push('pay');
    return fits;
  }

  /** What happened is told at once, or late, twice and in any order. */
  async told(work: () => Promise<unknown>) {
    if (this.random() < 0.6) return void (await work());
    seen['late events'] = (seen['late events'] ?? 0) + 1;
    await rig.hold(work);
    const events = rig.held.splice(0).map((e) => JSON.parse(e));
    const list = [...events, ...events].sort(() => this.random() - 0.5);
    for (const event of list) expect((await rig.post(event)).status).toBe(200);
  }
  async passes(days: number) {
    await this.ws.passes(days);
    if (this.opened) this.opened -= Math.round(days * 86_400) * 1000;
    this.goesByPeriods();
  }
  /** The older one goes on from period to period, as Stripe makes them. */
  goesByPeriods() {
    const { old } = this.ws;
    if (this.older() !== 'unpaid') return;
    lastPeriod(rig, old);
    const [item] = atStripe(rig, old).items.data;
    if (!item || plannedEnd(old) !== null) return;
    const period = 30 * 86_400;
    const over = Math.max(0, Math.floor((nowS() - item.current_period_start) / period));
    item.current_period_start += over * period;
    // (The stand-in remembers the whole period of one that was shortened by its day, which does not move.)
    item.current_period_end = item.current_period_start + period;
  }
  async sweep() {
    await this.passes(TEN_MINUTES);
    for (const id of this.running()) {
      if ((plannedEnd(id) ?? periodOf(id)) <= nowS()) await this.comes(id);
    }
    await this.ws.sweep();
  }

  /** `days` go by; what is due at Stripe comes on its day, and the sweep ran shortly before and after it. */
  async days(days: number) {
    let left = days;
    while (left > 0) {
      const { ws } = this;
      const due = ws.ids
        .filter((id) => [...CURRENT, 'unpaid'].includes(atStripe(rig, id).status))
        .map((id) => ({ id, at: ((plannedEnd(id) ?? periodOf(id)) - nowS()) / 86_400 }))
        .sort((a, b) => a.at - b.at)[0];
      if (!due || due.at > left) {
        await this.passes(left);
        left = 0;
      } else {
        const before = due.at - 0.6 * HOUR;
        if (before > 0) {
          // (What is due may be another one after that sweep.)
          await this.passes(before);
          await ws.sweep();
          left -= before;
          continue;
        }
        await this.passes(Math.max(due.at, 0) + 1 / 86_400);
        await this.comes(due.id);
        left -= Math.max(due.at, 0) + 1 / 86_400;
      }
      await this.sweep();
      if (days >= 1) this.failed = false;
      await this.holds(`${days} days`);
    }
  }
  /** The end or the renewal of one of them. */
  async comes(id: string) {
    const planned = plannedEnd(id);
    if (planned !== null && planned <= nowS()) {
      if (id === this.ws.old && !this.paid) {
        expect(this.running(), 'the older one ends beside a plan that runs').toEqual([]);
      }
      await this.told(() => rig.mock.endPeriod(id));
    } else if (planned === null && atStripe(rig, id).status === 'unpaid') {
      // (Its next period began with the time that passed.)
      await this.told(() => rig.mock.setQuantity(id, 2));
    } else if (planned === null) {
      await rig.mock.renew(id, 'paid');
      await this.told(() => rig.mock.setQuantity(id, 2));
    }
  }

  async act(action: Action) {
    const { ws } = this;
    switch (action) {
      case 'press': {
        const { cancelEndsAt } = await ws.status();
        const res = await ws.call('billing.cancel', { endsAt: cancelEndsAt });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        break;
      }
      case 'take back':
        // (Of the older one Stripe may give no answer: the press says so, and the sweep does the rest.)
        if ((await ws.resume()).status !== 200) expect(this.failed).toBe(true);
        break;
      case 'buy': {
        const res = await ws.call('billing.checkout', { planKey: 'standard', seats: 2 });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const session = await rig.mock.pay(
          (res.data as { url: string }).url.split('/').at(-1) as string,
        );
        ws.ids.push(session.subscription as string);
        break;
      }
      case 'change': {
        const [id] = this.running();
        const price = [...rig.mock.state.prices.values()].find((p) => p.lookup_key === yearly);
        const [item] = atStripe(rig, id as string).items.data;
        await this.told(() =>
          rig.stripe.subscriptions.update(id as string, {
            items: [{ id: item?.id as string, price: price?.id as string }],
          }),
        );
        break;
      }
      case 'renew': {
        const [id] = this.running();
        await this.days(Math.max((periodOf(id as string) - nowS()) / 86_400, 0) + 0.001);
        break;
      }
      case 'pay': {
        const over = this.running().length === 0;
        await this.told(() => rig.mock.payOpen(ws.old));
        this.paid = true;
        if (over) this.opened = Date.now() + 14 * DAY;
        break;
      }
      case 'end': {
        const last = Math.max(...this.running().map((id) => plannedEnd(id) as number));
        await this.days(Math.max((last - nowS()) / 86_400, 0) + 0.0001);
        break;
      }
      case 'wait':
        await this.days(this.pick([0.02, 0.1, 1, 6, 13, 25]));
    }
  }

  /** What has to be so at every moment. */
  async holds(after: string) {
    const { ws } = this;
    const why = `${this.log.join(', ')}; after ${after}`;
    if (this.goesOn()) this.opened = 0;
    const [state, clock, status] = await Promise.all([
      stateOf(ws.tenantId),
      clockOf(ws.tenantId),
      ws.status(),
    ]);
    if (!this.paid) {
      expect(clock, why).not.toBeNull();
      expect(status.pastDueSince, why).toEqual(expect.any(String));
      return;
    }
    expect(clock, why).toBeNull();
    const until = Math.max(
      this.opened,
      ...ws.ids.filter((id) => this.paidFor(id)).map(this.lastDay),
    );
    if (until > Date.now() + 60_000) expect(state?.stage, why).toBe('ok');
  }
  /** The period it is in, or ended in, was paid. */
  paidFor(id: string) {
    return id !== this.ws.old || this.paid;
  }
  lastDay = (id: string) => {
    const sub = atStripe(rig, id);
    return Math.min(periodOf(id), sub.ended_at ?? Number.POSITIVE_INFINITY) * 1000;
  };

  /** By now the end of the older one fits what runs. */
  async fitsIt() {
    if (this.older() !== 'unpaid') return;
    const why = this.log.join(', ');
    const at = plannedEnd(this.ws.old);
    if (this.goesOn()) expect(at, why).toBeNull();
    else if (this.running().length > 0) {
      const last = Math.max(...this.running().map((id) => plannedEnd(id) as number));
      expect(at, why).toBeGreaterThanOrEqual(last + 3600);
    }
    expect((await rowOf(this.ws.old)).cancel_at, why).toEqual(at && new Date(at * 1000));
  }

  async live() {
    const { ws } = this;
    for (let n = 0; n < STEPS; n += 1) {
      const action = this.pick(this.fits());
      seen[action] = (seen[action] ?? 0) + 1;
      const luck = this.random();
      // (Once it is paid it is the plan he runs on, and a press that fails there says so.)
      const fails = !this.paid && ['press', 'take back', 'buy', 'change'].includes(action);
      const kind = !fails || luck > 0.35 ? null : luck < 0.2 ? 'lost' : 'refused';
      this.log.push(kind ? `${action} (${kind})` : action);
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      let better = () => {};
      if (kind) {
        seen[kind] = (seen[kind] ?? 0) + 1;
        this.failed = true;
        better = kind === 'lost' ? silent(rig, ws, this.random() < 0.5) : this.refusing();
      }
      await this.act(action);
      this.goesByPeriods();
      const swept = ['wait', 'renew', 'end'].includes(action);
      if (!swept && this.random() < 0.7) await this.sweep();
      better();
      if (!swept) await this.sweep();
      errors.mockRestore();
      await this.holds(action);
      if (!this.failed) await this.fitsIt();
    }
    // One day later nothing that failed is left.
    await this.days(1.05);
    await this.sweep();
    await this.fitsIt();
    const rows = [...(await ws.onRecord()), ...(await ws.takenBack())];
    const named = rows.filter((ids) => ids.split(',').includes(ws.old)).length;
    expect(named, `rows of ${this.log.join(', ')}`).toBeLessThanOrEqual(this.changes);
    // Whatever happened: paying it opens the workspace.
    if (!this.paid) {
      this.log.push('pay');
      await this.act('pay');
      await this.holds('the last payment');
      expect((await stateOf(ws.tenantId))?.stage, this.log.join(', ')).toBe('ok');
    }
  }
  private refusing() {
    const { subscriptions } = stripeClient();
    const real = subscriptions.update.bind(subscriptions);
    const spy = vi
      .spyOn(subscriptions, 'update')
      .mockImplementation(((id: string, ...more: unknown[]) =>
        id === this.ws.old
          ? Promise.reject(saysNo())
          : (real as (...args: unknown[]) => unknown)(id, ...more)) as never);
    return () => spy.mockRestore();
  }
}

/** Counts each change that a request made to the end of the older one, whoever hears of it. */
function counting(story: Story, old: string): () => void {
  const { subscriptions } = stripeClient();
  const real = subscriptions.update.bind(subscriptions) as (...args: unknown[]) => Promise<unknown>;
  const end = () => {
    const { cancel_at, cancel_at_period_end } = atStripe(rig, old);
    return `${cancel_at} ${cancel_at_period_end}`;
  };
  const counted = async (...args: unknown[]) => {
    if (args[0] !== old) return real(...args);
    const was = end();
    try {
      return await real(...args);
    } finally {
      if (end() !== was) story.changes += 1;
    }
  };
  Object.assign(subscriptions, { update: counted });
  return () => void delete (subscriptions as { update?: unknown }).update;
}

describe('random stories of the end of an older subscription', () => {
  it.each(Array.from({ length: BATCHES }, (_, n) => n + 1))(
    'batch %i',
    async (batch) => {
      // For one batch at a time: every other file that runs the sweep waits for this lock.
      const release = await holdSweep();
      const all: string[] = [];
      try {
        for (let n = 0; n < STORIES / BATCHES; n += 1) {
          const seed = batch * 10_000 + n;
          const random = generator(seed);
          const ws = await owing(rig, all, random() < 0.5 ? 0 : 20);
          const story = new Story(ws, random);
          story.log.push(`seed ${seed}`);
          const done = counting(story, ws.old);
          try {
            await story.live();
          } finally {
            done();
          }
        }
      } finally {
        await forget(all).finally(release);
      }
    },
    900_000,
  );

  it('went through everything they are made of', () => {
    for (const what of [
      'press',
      'take back',
      'buy',
      'change',
      'renew',
      'pay',
      'end',
      'wait',
      'lost',
      'refused',
      'late events',
    ] as const) {
      expect(seen[what], what).toBeGreaterThan(2);
    }
  });
});
