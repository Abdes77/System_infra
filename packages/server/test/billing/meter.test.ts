// T06DS02a: the report job `billing-meter` (autobuild/archive/T06D/steps/T06D-contract.md sections 2 and 5;
// Q6.49, Q6.51). The use beyond the allowance goes to Stripe once an hour, each token once, wherever
// a process ends and however the use grows meanwhile. The use grows between the runs of every case,
// and what counts is the stand-in's sum per customer and month, not what the job says it did. After
// every case: the stand-in could count every event it was sent, no subscription has two items of
// the meter, and no log line holds an amount or a customer id.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findMeter,
  METER_AFTER_CURSOR,
  METER_CURSOR,
  METER_REPORT_JOB,
  meterReportJob,
  meterReportMemory,
  reportMeterEvent,
} from '../../src/billing/index.ts';
import { type Budget, jobs } from '../../src/cron.ts';
import {
  FULL_BUDGET,
  HOUR,
  type MeterTenant,
  type MeterWorld,
  MINUTE,
  meterWorld,
  monthOf,
  ON,
  Points,
  startOf,
} from './meter-support.ts';

let w: MeterWorld;
/** The lines the job logged: event and fields. */
let logged: [string, Record<string, unknown> | undefined][];
const linesOf = (event: string) => logged.filter(([e]) => e === event).map(([, f]) => f);

beforeEach(async () => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((event, fields) => {
    logged.push([event, fields]);
  });
  w = await meterWorld();
});
afterEach(async () => {
  try {
    expect(w.mock.state.meterErrors).toEqual([]);
    for (const t of w.tenants()) expect(w.items(t).length).toBeLessThanOrEqual(1);
    for (const [event, fields = {}] of logged) {
      expect(event).toMatch(/^meter\.[a-z_]+$/);
      expect(['tenantId', 'code', 'planKey', 'month']).toEqual(
        expect.arrayContaining(Object.keys(fields)),
      );
      expect(JSON.stringify(fields)).not.toMatch(/cus_|sub_/);
      for (const value of Object.values(fields)) expect(typeof value).toBe('string');
    }
  } finally {
    await w.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});

const pendingOf = async (t: MeterTenant) => (await w.rows(t))[0]?.pending ?? null;

describe('the hourly pass', () => {
  it('is in the cron list directly after the billing sweep', () => {
    const names = jobs.map((j) => j.name);
    expect(names.indexOf(METER_REPORT_JOB)).toBe(names.indexOf('billing-advance') + 1);
  });

  it('three passes in a row report the growth; within the hour none begins', async () => {
    const t = await w.tenant(await w.plan(), 150);
    expect(await w.pass()).toEqual({ began: true, ended: true, tenants: 1, events: 1, failed: 0 });
    expect(w.sum(t)).toBe(50);

    await w.use(t, 180);
    const sent = w.requests.length;
    for (const minutes of [1, 20, 38]) {
      w.time.t += minutes * MINUTE;
      expect(await w.run()).toBeNull();
    }
    expect(w.requests).toHaveLength(sent);
    expect(w.sum(t)).toBe(50);

    w.time.t += MINUTE;
    expect(await w.run()).toMatchObject({ began: true, ended: true });
    expect(w.sum(t)).toBe(80);

    await w.use(t, 260);
    await w.pass();
    expect(w.sum(t)).toBe(160);
    expect(w.steps(t)).toEqual([0, 50, 80]);
    expect(logged).toEqual([]);
  });

  it('nothing due: no request to Stripe', async () => {
    const t = await w.tenant(await w.plan({ 'ai.tokens_month': 100 }), 150);
    expect(await w.pass()).toMatchObject({ ended: true, tenants: 0 });
    await w.use(t, 900);
    await w.pass();
    expect(w.requests).toEqual([]);
    expect(await w.rows(t)).toEqual([]);
  });
});

describe('a process that ends in between', () => {
  for (const duplicate of ['drop', 'refuse']) {
    it(`after the claim, after the send, and an answer lost after the event was kept (a repeat: ${duplicate})`, async () => {
      await w.control('/mock/meter-events/config', { duplicate });
      const t = await w.tenant(await w.plan(), 150);

      await w.dies('after meter_claim');
      expect(await pendingOf(t)).toBe(50);
      expect(w.sum(t)).toBe(0);
      await w.use(t, 170);
      await w.pass();
      // The repeat carries the 50 of the claim; the growth is an event of its own.
      expect(w.sum(t)).toBe(70);
      expect(w.steps(t)).toEqual([0, 50]);

      await w.use(t, 200);
      await w.dies('before meter_reported');
      expect(w.sum(t)).toBe(100);
      await w.use(t, 230);
      await w.pass();
      expect(w.sum(t)).toBe(130);
      expect(w.steps(t)).toEqual([0, 50, 70, 100]);

      await w.use(t, 300);
      await w.control('/mock/meter-events/fail', { customer: t.customer, mode: 'after' });
      expect(await w.pass()).toMatchObject({ failed: 1 });
      expect(linesOf('meter.failed')).toEqual([{ tenantId: t.id, code: 'StripeAPIError' }]);
      expect(w.sum(t)).toBe(200);
      expect(await pendingOf(t)).toBe(200);
      await w.use(t, 345);
      await w.pass();
      expect(w.sum(t)).toBe(245);
      expect(w.steps(t)).toEqual([0, 50, 70, 100, 130, 200]);
      expect(w.mock.state.meterRepeats).toBe(2);
      expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 245, pending: null }]);
    });
  }

  it('the same three a day later: Stripe has forgotten the identifiers and its sum decides', async () => {
    const t = await w.tenant(await w.plan(), 150);

    // After the claim: the sum is `reported`, so it is sent again.
    await w.dies('after meter_claim');
    await w.dayPasses(t);
    await w.use(t, 170);
    await w.pass();
    expect(w.sum(t)).toBe(70);

    // After the send: the sum is the pending total, so nothing is sent for it.
    await w.use(t, 200);
    await w.dies('before meter_reported');
    await w.dayPasses(t);
    await w.use(t, 230);
    await w.pass();
    expect(w.sum(t)).toBe(130);

    // An answer that got lost.
    await w.use(t, 300);
    await w.control('/mock/meter-events/fail', { customer: t.customer, mode: 'after' });
    await w.pass();
    await w.dayPasses(t);
    await w.use(t, 345);
    await w.pass();
    expect(w.sum(t)).toBe(245);
    expect(w.steps(t)).toEqual([0, 50, 70, 100, 130, 200]);
    expect(w.mock.state.meterRepeats).toBe(0);
    expect(linesOf('meter.unresolved')).toEqual([]);
  });

  it('a sum that fits neither total sends nothing and stays for staff; other tenants go on', async () => {
    const plan = await w.plan();
    const t = await w.tenant(plan, 150);
    const other = await w.tenant(plan, 150);
    await w.pass();
    await w.use(t, 200);
    await w.dies('after meter_claim');
    const event = {
      eventName: 'ai_tokens',
      customerId: t.customer,
      value: 7,
      identifier: 'by-hand',
      timestamp: Math.floor(Date.now() / 1000),
    };
    await reportMeterEvent(event, { stripe: w.plain });
    // Younger than a day the identifier still protects the repeat, whatever the sum is; a day
    // later the sum is asked for.
    await w.dayPasses(t);
    await w.use(t, 260);
    await w.use(other, 260);
    for (const passes of [1, 2]) {
      await w.pass();
      expect(w.sum(t)).toBe(57);
      expect(linesOf('meter.unresolved')).toEqual(
        Array(passes).fill({ tenantId: t.id, month: monthOf() }),
      );
    }
    expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 50, pending: 100 }]);
    expect(w.sum(other)).toBe(160);
  });

  it('before meter_open: the process that goes on with the pass opens the rows', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.dies('before meter_open');
    expect(await w.rows(t)).toEqual([]);
    expect(await w.cursor(METER_AFTER_CURSOR)).toMatch(/^[0-]+$/);
    w.time.t += MINUTE;
    expect(await w.run()).toMatchObject({ began: false, ended: true, tenants: 1, events: 1 });
    expect(w.sum(t)).toBe(50);
  });

  it('in the middle of a pass: another process notes the limits and goes on after the last finished tenant', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 5; i += 1) await w.tenant(plan, 150);
    const [first, second, third, ...rest] = w.tenants() as [MeterTenant, MeterTenant, MeterTenant];
    // The third claim of the pass is the third tenant's.
    let claims = 0;
    const points = new Points('the third claim');
    const dying = w.stopping(points);
    const claim = dying.platform?.meter_claim as MeterWorld['platform']['meter_claim'];
    w.time.t += HOUR + 1_000;
    void w.run({
      ...dying,
      platform: {
        ...(dying.platform as MeterWorld['platform']),
        meter_claim: async (...args) => {
          const answer = await claim(...args);
          claims += 1;
          if (claims === 3) await points.reach('the third claim');
          return answer;
        },
      },
    });
    await points.reached;
    expect([w.sum(first), w.sum(second), w.sum(third)]).toEqual([50, 50, 0]);
    expect(await w.cursor(METER_AFTER_CURSOR)).toBe(second.id);

    for (const t of w.tenants()) await w.use(t, 190);
    // A process that looked an hour ago, a minute after the pass began.
    const memory = { lastLookAt: w.time.t - HOUR };
    w.time.t += MINUTE;
    const asked: unknown[] = [];
    const result = await w.run({
      memory,
      platform: {
        ...w.platform,
        meter_open: async () => {
          asked.push('meter_open');
        },
        meter_due: (limit, after) => {
          asked.push(after);
          return w.platform.meter_due(limit, after);
        },
      },
    });
    expect(result).toEqual({ began: false, ended: true, tenants: 3, events: 4, failed: 0 });
    expect(asked).toEqual(['meter_open', second.id, w.tenants()[4]?.id]);
    expect(await w.cursor(METER_AFTER_CURSOR)).toBe('');
    expect([third, ...rest].map((t) => w.sum(t))).toEqual([90, 90, 90]);
    expect([w.sum(first), w.sum(second)]).toEqual([50, 50]);

    // The hour still counts from the start of the pass.
    w.time.t += MINUTE;
    expect(await w.run()).toBeNull();
    await w.pass();
    expect(w.tenants().map((t) => w.sum(t))).toEqual([90, 90, 90, 90, 90]);
  });
});

/**
 * Every point between two awaits, one after another, with the most rows a tenant can have: the
 * previous month unreported under plan A, the running month under plan B (a swap of the item).
 * `at(tenant, point)` starts the process that stops there and returns when its part is over.
 */
async function everyPoint(
  parity: number,
  at: (t: MeterTenant, point: number, points: Points, first: Promise<unknown>) => Promise<void>,
): Promise<string[]> {
  const a = await w.plan();
  const b = await w.plan();
  const none = await w.plan({}, false);
  for (let point = parity; ; point += 2) {
    const t = await w.tenant(a, 110);
    await w.pass();
    await w.use(t, 150);
    await w.monthEnds(t);
    await w.changePlan(t, b);
    await w.use(t, 130);
    w.time.t += HOUR + 1_000;
    const points = new Points(point);
    const first = w.run(w.stopping(points));
    const stands = await Promise.race([points.reached.then(() => true), first.then(() => false)]);
    if (!stands) {
      expect([w.sum(t, 1), w.sum(t)]).toEqual([50, 30]);
      return points.seen;
    }
    await w.use(t, 175);
    await at(t, point, points, first);
    const where = `${point}: ${points.seen[point]}`;
    expect([where, w.sum(t, 1), w.sum(t)]).toEqual([where, 50, 90]);
    expect([where, w.steps(t, 1)[0], w.items(t)]).toEqual([where, 0, [`${b}.ai`]]);
    expect(await w.rows(t)).toMatchObject([
      { reported: 90, pending: null },
      { reported: 50, pending: null },
    ]);
    // Out of the way of the next point.
    await w.changePlan(t, none);
  }
}

const EVERY = [
  'job_cursor_get',
  'job_cursor_set',
  'meter_open',
  'meter_due',
  'GET /v1/billing/meters',
  'GET /v1/prices',
  'GET /v1/subscriptions/:id',
  'POST /v1/subscription_items/:id',
  'meter_item_noted',
  'meter_claim',
  'POST /v1/billing/meter_events',
  'meter_reported',
];

describe('every point between two awaits', () => {
  for (const [parity, when] of ['before', 'after'].entries()) {
    it(`the process ends ${when} each of its calls`, { timeout: 30_000 }, async () => {
      const seen = await everyPoint(parity, async (t) => {
        await w.pass();
        await w.use(t, 190);
        await w.pass();
      });
      expect(new Set(seen)).toEqual(new Set(EVERY.flatMap((c) => [`before ${c}`, `after ${c}`])));
      expect(linesOf('meter.unresolved')).toEqual([]);
    });

    it(`the process stands still ${when} each of its calls while a second one runs`, {
      timeout: 30_000,
    }, async () => {
      await everyPoint(parity, async (t, _point, points, first) => {
        // The second one goes on with the pass, or finds that it need not.
        w.time.t += MINUTE;
        await w.run();
        await w.use(t, 190);
        points.release();
        await first;
        await w.pass();
      });
      expect(logged).toEqual([]);
    });
  }
});

describe('two runs at the same time', () => {
  it('each with its own memory, from the same cursor: each token once', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 3; i += 1) await w.tenant(plan, 150);
    for (const [round, use] of [150, 190, 260, 400].entries()) {
      for (const t of w.tenants()) await w.use(t, use);
      w.time.t += HOUR + 1_000;
      // Both have read the cursors before either begins.
      let waiting = 0;
      let open = () => {};
      const both = new Promise<void>((done) => {
        open = done;
      });
      const platform = {
        ...w.platform,
        job_cursor_get: async (name: string) => {
          const cursor = await w.platform.job_cursor_get(name);
          if (name === METER_CURSOR) {
            waiting += 1;
            if (waiting === 2) open();
            await both;
          }
          return cursor;
        },
      };
      const grow = Promise.all(w.tenants().map((t) => w.use(t, use + 5)));
      const results = await Promise.all([w.run({ platform }), w.run({ platform })]);
      await grow;
      expect(results.map((r) => r?.began)).toEqual([true, true]);
      await w.pass();
      expect([round, ...w.tenants().map((t) => w.sum(t))]).toEqual([
        round,
        ...Array(3).fill(use + 5 - 100),
      ]);
    }
  });
});

describe('the end of a month', () => {
  it('use of the last hour is reported after it, inside the old month; the new month apart', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.use(t, 190);
    await w.monthEnds(t);
    await w.use(t, 130);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([90, 30]);
    expect(w.events(t).at(-2)?.timestamp).toBe(startOf() - 1);
    // Nothing more comes of the old month; the new one goes on.
    await w.use(t, 145);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([90, 45]);
    expect(w.steps(t)).toEqual([0, 30]);
  });

  it('a clock that is behind keeps the event inside the new month', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass({ clock: () => new Date(startOf() * 1000 - 2_000) });
    expect(w.events(t).map((e) => e.timestamp)).toEqual([startOf()]);
    await w.use(t, 160);
    await w.pass({ clock: () => new Date(startOf() * 1000 + 5_500) });
    expect(w.events(t).at(-1)?.timestamp).toBe(startOf() + 5);
    expect(w.sum(t)).toBe(60);
  });

  for (const point of ['after meter_claim', 'before meter_reported']) {
    for (const stale of [false, true]) {
      it(`a process ended "${point}" before midnight, repeated after it${stale ? ', a day later' : ''}`, async () => {
        const t = await w.tenant(await w.plan(), 150);
        await w.dies(point);
        await w.use(t, 175);
        await w.monthEnds(t);
        if (stale) await w.dayPasses(t);
        await w.use(t, 120);
        await w.pass();
        expect([w.sum(t, 1), w.sum(t)]).toEqual([75, 20]);
        expect(w.steps(t, 1)).toEqual([0, 50]);
        expect(w.steps(t)).toEqual([0]);
      });
    }
  }

  it('an old month whose sum fits neither total stays for staff; the running month goes on', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.dies('after meter_claim');
    await reportMeterEvent(
      {
        eventName: 'ai_tokens',
        customerId: t.customer,
        value: 7,
        identifier: 'by-hand',
        timestamp: Math.floor(Date.now() / 1000),
      },
      { stripe: w.plain },
    );
    await w.monthEnds(t);
    await w.dayPasses(t);
    await w.use(t, 130);
    await w.pass();
    await w.use(t, 145);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([7, 45]);
    expect(linesOf('meter.unresolved')).toEqual(
      Array(2).fill({ tenantId: t.id, month: monthOf(1) }),
    );
  });

  it('an allowance changed after midnight changes nothing for the old month', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.use(t, 190);
    await w.monthEnds(t);
    await w.use(t, 30);
    await w.limits(t, { 'ai.tokens_month': 20 });
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([90, 0]);
    await w.use(t, 40);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([90, 10]);
    await w.limits(t, { 'ai.tokens_month': 500 });
    await w.use(t, 60);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([90, 10]);
  });

  for (const priced of [true, false]) {
    it(`a plan changed after midnight, the new one ${priced ? 'with' : 'without'} a price: the old month first, at the old price`, async () => {
      const [a, b] = [await w.plan(), await w.plan(ON, priced)];
      const t = await w.tenant(a, 150);
      await w.pass();
      await w.use(t, 190);
      await w.monthEnds(t);
      await w.changePlan(t, b);
      await w.use(t, 130);
      /** The item's price when each event left. */
      const prices: string[][] = [];
      const stripe = w.stripeWith((call) => {
        if (call.endsWith('/meter_events')) prices.push(w.items(t));
      });
      // The first try at the old month fails: then the item is not swapped either.
      await w.control('/mock/meter-events/fail', { customer: t.customer, mode: 'before' });
      await w.pass({ stripe });
      expect(w.items(t)).toEqual([`${a}.ai`]);
      expect([w.sum(t, 1), w.sum(t)]).toEqual([50, 0]);

      await w.use(t, 140);
      await w.pass({ stripe });
      expect(w.sum(t, 1)).toBe(90);
      expect(w.sum(t)).toBe(priced ? 40 : 0);
      expect(prices).toEqual([[`${a}.ai`], [`${a}.ai`], ...(priced ? [[`${b}.ai`]] : [])]);
      expect(w.items(t)).toEqual([priced ? `${b}.ai` : `${a}.ai`]);
      expect(linesOf('meter.no_price')).toEqual(priced ? [] : [{ planKey: b }]);
    });
  }

  it('the price of the old plan is gone: its item is kept and the old month reported', async () => {
    const a = await w.plan();
    const t = await w.tenant(a, 150);
    await w.pass();
    await w.use(t, 190);
    await w.monthEnds(t);
    for (const price of w.mock.state.prices.values()) {
      if (price.lookup_key === `${a}.ai`) price.active = false;
    }
    await w.pass();
    expect(w.sum(t, 1)).toBe(90);
    expect(w.items(t)).toEqual([`${a}.ai`]);
  });

  it('a month under a plan without a price is not billed at the price of the next plan', async () => {
    const [a, b] = [await w.plan(ON, false), await w.plan()];
    const t = await w.tenant(a, 150);
    await w.pass();
    await w.monthEnds(t);
    await w.changePlan(t, b);
    for (const [use, sum] of [
      [130, 30],
      [160, 60],
    ] as const) {
      await w.use(t, use);
      await w.pass();
      expect([w.sum(t, 1), w.sum(t)]).toEqual([0, sum]);
    }
  });
});

describe('the allowance and the overage change during the month', () => {
  it('lowered: only what is used after it is billed; raised: what was reported stays', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.limits(t, { 'ai.tokens_month': 80 });
    await w.use(t, 160);
    await w.pass();
    expect(w.sum(t)).toBe(60);
    await w.use(t, 180);
    await w.pass();
    expect(w.sum(t)).toBe(80);
    await w.limits(t, { 'ai.tokens_month': 200 });
    await w.use(t, 190);
    await w.pass();
    expect(w.sum(t)).toBe(80);
    // 120 are beyond the 200: the 20 that were exempt while it was 80 do not come on top of it.
    await w.use(t, 320);
    await w.pass();
    expect(w.sum(t)).toBe(120);
    expect(w.steps(t)).toEqual([0, 50, 60, 80]);
  });

  it('lowered and raised back, again and again: the allowance is used up once, every unit beyond it is billed', async () => {
    const [large, small] = [await w.plan({ ...ON, 'ai.tokens_month': 1000 }), await w.plan()];
    const t = await w.tenant(large, 1000);
    await w.pass();
    let use = 1000;
    for (let round = 0; round < 3; round += 1) {
      // To the small plan for a pass, and back: no unit was used meanwhile.
      await w.changePlan(t, small);
      await w.pass();
      await w.changePlan(t, large);
      await w.pass();
      expect(w.sum(t)).toBe(use - 1000);
      use += 400;
      await w.use(t, use);
      await w.pass();
      expect(w.sum(t)).toBe(use - 1000);
    }
    expect(w.sum(t)).toBe(1200);
  });

  it('lowered below the use, all of it inside the old allowance: nothing at first, then what is used beyond', async () => {
    const [large, small] = [await w.plan({ ...ON, 'ai.tokens_month': 1000 }), await w.plan()];
    const t = await w.tenant(large, 700);
    await w.pass();
    await w.changePlan(t, small);
    await w.pass();
    expect(w.sum(t)).toBe(0);
    await w.use(t, 900);
    await w.pass();
    expect(w.sum(t)).toBe(200);
  });

  it('switched on in mid-month: the use so far is free', async () => {
    const t = await w.tenant(await w.plan({ ...ON, 'ai.overage': 0 }), 900);
    await w.pass();
    await w.limits(t, { 'ai.overage': 1 });
    await w.pass();
    expect(w.sum(t)).toBe(0);
    await w.use(t, 1040);
    await w.pass();
    expect(w.sum(t)).toBe(40);
  });

  for (const [what, limits] of [
    ['its allowance was raised', { 'ai.tokens_month': 1000 }],
    ['its overage was removed', { 'ai.overage': 0 }],
  ] as const) {
    for (const point of ['after meter_claim', 'before meter_reported']) {
      for (const stale of [false, true]) {
        it(`a total pending when ${what} is settled (${point}${stale ? ', a day later' : ''})`, async () => {
          const t = await w.tenant(await w.plan(), 150);
          await w.dies(point);
          await w.limits(t, limits);
          await w.use(t, 190);
          if (stale) await w.dayPasses(t);
          await w.pass();
          expect(w.sum(t)).toBe(50);
          expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 50, pending: null }]);
          await w.use(t, 230);
          await w.pass();
          expect(w.sum(t)).toBe(50);
        });
      }
    }
  }

  for (const [what, limits] of [
    ['the allowance is raised', { 'ai.tokens_month': 1000 }],
    ['the overage is removed', { 'ai.overage': 0 }],
  ] as const) {
    it.each([
      ['10 minutes', 10 * MINUTE],
      ['55 minutes', 55 * MINUTE],
      ['3 hours', 3 * HOUR],
    ])(
      `a pass that stands still for %s while ${what}: use since then is not billed`,
      async (_, still) => {
        const plan = await w.plan();
        for (let i = 0; i < 2; i += 1) await w.tenant(plan, 150);
        const [first, t] = w.tenants() as [MeterTenant, MeterTenant];
        // The process ends when it is done with the first tenant only; then Stripe is down.
        let done = 0;
        const points = new Points('the first tenant is done');
        w.time.t += HOUR + 1_000;
        void w.run({
          platform: {
            ...w.platform,
            job_cursor_set: async (name, cursor) => {
              await w.platform.job_cursor_set(name, cursor);
              if (cursor === first.id) done += 1;
              if (done === 1) await points.reach('the first tenant is done');
            },
          },
        });
        await points.reached;
        const down = w.stripeWith(() => {
          throw new Error('down');
        });
        w.time.t += MINUTE;
        expect(await w.run({ stripe: down })).toMatchObject({ began: false, ended: false });
        expect(w.sum(t)).toBe(0);

        await w.limits(t, limits);
        await w.use(t, 700);
        w.time.t += still;
        expect(await w.run()).toMatchObject({ began: false, ended: true });
        // Raised: nothing is beyond it. Removed: what the pass saw when it began.
        expect(w.sum(t)).toBe('ai.overage' in limits ? 50 : 0);
        await w.pass();
        expect(w.sum(t)).toBe('ai.overage' in limits ? 50 : 0);
      },
    );
  }

  it('no outage: a tenant of the second slice, 5 minutes later, whose allowance was raised between', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 2; i += 1) await w.tenant(plan, 150);
    const [first, t] = w.tenants() as [MeterTenant, MeterTenant];
    w.time.t += HOUR + 1_000;
    const began = w.time.t;
    // The answer to the first event uses the slice up.
    const stripe = w.stripeWith((call) => {
      if (call.endsWith('/meter_events')) w.time.t += 5_000;
    });
    const budget: Budget = {
      remainingMs: () => Math.max(0, 20_000 - (w.time.t - began)),
      expired: () => false,
    };
    expect(await w.run({ stripe }, budget)).toMatchObject({ ended: false, tenants: 1 });
    expect([w.sum(first), w.sum(t)]).toEqual([50, 0]);
    await w.limits(t, { 'ai.tokens_month': 1000 });
    await w.use(t, 700);
    w.time.t += 5 * MINUTE;
    expect(await w.run()).toMatchObject({ began: false, ended: true });
    expect(w.sum(t)).toBe(0);
    await w.use(t, 1030);
    await w.pass();
    expect(w.sum(t)).toBe(30);
    expect(logged).toEqual([]);
  });

  it('raised between the page of meter_due and the claim: the claim decides, nothing is sent', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.use(t, 700);
    const platform: MeterWorld['platform'] = {
      ...w.platform,
      meter_due: async (...args) => {
        const rows = await w.platform.meter_due(...args);
        await w.limits(t, { 'ai.tokens_month': 680 });
        return rows;
      },
    };
    await w.pass({ platform });
    expect(w.sum(t)).toBe(50);
    expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 50, pending: null }]);
  });

  describe('the last hour of a month', () => {
    /** Half an hour before the running month ends, or two hours, by the clock of the events. */
    const before = (ms: number) => () => new Date(startOf(-1) * 1000 - ms);

    it('an allowance raised after the last pass is noted at the next look; use until midnight is inside it', async () => {
      const t = await w.tenant(await w.plan(), 150);
      await w.pass();
      expect(w.sum(t)).toBe(50);
      await w.limits(t, { 'ai.tokens_month': 1000 });
      await w.use(t, 700);
      w.time.t += MINUTE;
      const sent = w.requests.length;
      // No pass is due: it only notes.
      expect(await w.run({ clock: before(30 * MINUTE) })).toBeNull();
      expect(w.requests).toHaveLength(sent);
      await w.monthEnds(t);
      await w.pass();
      await w.pass();
      expect(w.sum(t, 1)).toBe(50);
    });

    it('only then: a look earlier in the month reads the cursors and nothing else', async () => {
      await w.pass();
      const noted = vi.fn(w.platform.meter_open);
      const platform = { ...w.platform, meter_open: noted };
      w.time.t += MINUTE;
      expect(await w.run({ platform, clock: before(2 * HOUR) })).toBeNull();
      expect(noted).not.toHaveBeenCalled();
      expect(await w.run({ platform, clock: before(1_000) })).toBeNull();
      expect(noted).toHaveBeenCalledTimes(1);
    });
  });

  it('a trial that becomes a paid plan in mid-month: its use is not billed, the paid use beyond the allowance is', async () => {
    const t = await w.tenant(await w.plan());
    await w.trial(t, true);
    await w.use(t, 900);
    await w.pass();
    await w.use(t, 950);
    await w.trial(t, false);
    await w.pass();
    expect(w.sum(t)).toBe(0);
    await w.use(t, 1050);
    await w.pass();
    expect(w.sum(t)).toBe(0);
    await w.use(t, 1080);
    await w.pass();
    expect(w.sum(t)).toBe(30);
  });

  it('overage ended in mid-month: billed up to the moment it ended', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.use(t, 180);
    // This pass sees the use and cannot report it.
    await w.control('/mock/meter-events/fail', { customer: t.customer, mode: 'before' });
    await w.pass();
    expect(w.sum(t)).toBe(50);
    // Used after that pass, before the change.
    await w.use(t, 190);
    await w.limits(t, { 'ai.overage': 0 });
    await w.use(t, 250);
    await w.pass();
    expect(w.sum(t)).toBe(90);
    await w.use(t, 300);
    await w.pass();
    expect(w.sum(t)).toBe(90);
    // Switched on again while the month runs: what was used meanwhile stays free, and what is used
    // from then on counts.
    await w.limits(t, { 'ai.overage': 1 });
    await w.use(t, 320);
    await w.pass();
    expect(w.sum(t)).toBe(110);
    await w.use(t, 345);
    await w.pass();
    expect(w.sum(t)).toBe(135);
    expect(w.steps(t)).toEqual([0, 50, 80, 90, 110]);
  });
});

describe('the limits change between two passes: use is judged by the limits it was made under', () => {
  it('beyond the allowance, then a plan without overage for a pass, and back, three times: all of it is billed', async () => {
    const [on, off] = [
      await w.plan({ ...ON, 'ai.tokens_month': 1000 }),
      await w.plan({ 'ai.tokens_month': 1000 }),
    ];
    const t = await w.tenant(on, 1000);
    await w.pass();
    for (const round of [1, 2, 3]) {
      await w.use(t, 1000 + round * 5000);
      await w.platform.tenant_set_plan(t.id, off);
      await w.pass();
      expect(w.sum(t)).toBe(round * 5000);
      await w.platform.tenant_set_plan(t.id, on);
      await w.pass();
      expect(w.sum(t)).toBe(round * 5000);
    }
    expect(w.steps(t)).toEqual([0, 5000, 10_000]);
  });

  it('overage switched on, a burst, a pass, off again, three times: each burst is billed', async () => {
    const [on, off] = [
      await w.plan({ ...ON, 'ai.tokens_month': 1000 }),
      await w.plan({ 'ai.tokens_month': 1000 }),
    ];
    const t = await w.tenant(off);
    // The allowance is used up while overage is on: nothing of it is free.
    await w.platform.tenant_set_plan(t.id, on);
    await w.use(t, 1000);
    for (const round of [1, 2, 3]) {
      await w.platform.tenant_set_plan(t.id, on);
      await w.use(t, 1000 + round * 5000);
      await w.pass();
      await w.platform.tenant_set_plan(t.id, off);
      await w.pass();
      expect(w.sum(t)).toBe(round * 5000);
    }
  });

  it('raised, used inside the raised allowance and lowered again within the hour: nothing is billed; what is used after it is', async () => {
    const [small, large] = [await w.plan(), await w.plan({ ...ON, 'ai.tokens_month': 1000 })];
    const t = await w.tenant(small, 100);
    await w.pass();
    await w.platform.tenant_set_plan(t.id, large);
    await w.use(t, 900);
    await w.platform.tenant_set_plan(t.id, small);
    await w.pass();
    expect(w.sum(t)).toBe(0);
    await w.use(t, 930);
    await w.pass();
    expect(w.sum(t)).toBe(30);
  });

  it('raised after the last look of a month: use until midnight is inside it', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.pass();
    await w.limits(t, { 'ai.tokens_month': 1000 });
    await w.use(t, 700);
    await w.monthEnds(t);
    await w.pass();
    await w.pass();
    expect(w.sum(t, 1)).toBe(50);
  });
});

describe('who is reported', () => {
  it('a restricted tenant is not, its pending total included, and is once it is active again', async () => {
    const plan = await w.plan();
    const [t, pending] = [await w.tenant(plan, 150), await w.tenant(plan, 100)];
    await w.pass();
    await w.use(pending, 130);
    await w.dies('after meter_claim');
    for (const x of [t, pending]) {
      await w.pastDue(x, 20);
      await w.use(x, 190);
    }
    const sent = w.requests.length;
    expect(await w.pass()).toMatchObject({ tenants: 0 });
    expect(w.requests).toHaveLength(sent);
    expect([w.sum(t), w.sum(pending)]).toEqual([50, 0]);
    for (const x of [t, pending]) {
      await w.pastDue(x, null);
      await w.use(x, 210);
    }
    await w.pass();
    expect([w.sum(t), w.sum(pending)]).toEqual([110, 110]);
    expect(w.steps(pending)).toEqual([0, 30]);
  });

  it('one whose calls fail and one with a subscription of another customer: the others are reported', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 4; i += 1) await w.tenant(plan, 150);
    const [failing, foreign, ...others] = w.tenants() as [MeterTenant, MeterTenant];
    const stranger = await w.plain.customers.create({ email: 'o@example.test' });
    await w.setCustomer(foreign, stranger.id);
    await w.control('/mock/meter-events/fail', { customer: failing.customer, mode: 'before' });
    expect(await w.pass()).toMatchObject({ ended: true, tenants: 4, events: 2, failed: 1 });
    expect(others.map((t) => w.sum(t))).toEqual([50, 50]);
    expect(linesOf('meter.failed')).toEqual([{ tenantId: failing.id, code: 'StripeAPIError' }]);
    expect(linesOf('meter.wrong_customer')).toEqual([{ tenantId: foreign.id }]);
    for (const t of w.tenants()) await w.use(t, 170);
    await w.pass();
    expect(others.map((t) => w.sum(t))).toEqual([70, 70]);
    expect(w.sum(failing)).toBe(70);
    expect(w.sum(foreign)).toBe(0);
    expect(w.sum({ customer: stranger.id })).toBe(0);
    expect(await w.rows(foreign)).toMatchObject([{ reported: 0, pending: null }]);
  });

  it('a platform function that fails for one tenant is thrown, and the next look goes on after it', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 3; i += 1) await w.tenant(plan, 150);
    const [first, ...others] = w.tenants() as [MeterTenant];
    const platform: MeterWorld['platform'] = {
      ...w.platform,
      meter_claim: (id, ...rest) =>
        id === first.id
          ? Promise.reject(new Error('no such row'))
          : w.platform.meter_claim(id, ...rest),
    };
    w.time.t += HOUR + 1_000;
    await expect(w.run({ platform })).rejects.toThrow('no such row');
    for (const t of w.tenants()) await w.use(t, 170);
    w.time.t += MINUTE;
    expect(await w.run({ platform })).toMatchObject({ began: false, ended: true, tenants: 2 });
    expect(others.map((t) => w.sum(t))).toEqual([70, 70]);
    await w.pass();
    expect(w.sum(first)).toBe(70);
  });
});

describe('the customer of the tenant changes during the month', () => {
  /** Another customer's subscription becomes the tenant's; answers its first customer. */
  async function moves(t: MeterTenant): Promise<{ customer: string }> {
    const before = { customer: t.customer };
    await w.newSubscription(t);
    return before;
  }

  for (const stale of [false, true]) {
    it(`a total was pending: the event goes to the customer it was claimed for${stale ? ', whose sum is asked for a day later' : ''}`, async () => {
      const t = await w.tenant(await w.plan(), 150);
      await w.pass();
      await w.use(t, 190);
      // One process ends before the event leaves; or it is kept and its answer is lost.
      await w.dies(stale ? 'before meter_reported' : 'after meter_claim');
      const before = await moves(t);
      if (stale) await w.dayPasses(t);
      await w.use(t, 260);
      await w.pass();
      expect(w.sum(before)).toBe(90);
      expect(w.sum(t)).toBe(70);
      expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 160, pending: null }]);
      expect(logged).toEqual([]);
    });
  }

  it("a stale total of the new customer is never sent again: its sum does not tell, though it equals the old one's", async () => {
    const plan = await w.plan();
    const [t, other] = [await w.tenant(plan, 150), await w.tenant(plan, 150)];
    await w.pass();
    const before = await moves(t);
    await w.use(t, 200);
    await w.use(other, 200);
    await w.control('/mock/meter-events/fail', { customer: t.customer, mode: 'after' });
    await w.pass();
    // The event was kept: 50 at each customer, and 50 is what the row has as `reported`.
    expect([w.sum(before), w.sum(t)]).toEqual([50, 50]);
    await w.dayPasses(t);
    for (const passes of [1, 2]) {
      await w.pass();
      expect([w.sum(before), w.sum(t)]).toEqual([50, 50]);
      expect(linesOf('meter.unresolved')).toEqual(
        Array(passes).fill({ tenantId: t.id, month: monthOf() }),
      );
    }
    expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 50, pending: 100 }]);
    expect(w.sum(other)).toBe(100);
  });
});

describe('something is missing', () => {
  it('no price, and a price on another meter: skipped, logged once a plan; the others are reported', async () => {
    const [none, wrong, good] = [await w.plan(ON, false), await w.plan(ON, false), await w.plan()];
    const other = await w.control<{ id: string }>('/mock/meters', { event_name: 'other' });
    await w.control('/mock/prices', {
      lookup_key: `${wrong}.ai`,
      unit_amount: 7,
      usage_type: 'metered',
      meter: other.id,
    });
    const skipped: MeterTenant[] = [];
    for (const plan of [none, wrong, none, wrong]) skipped.push(await w.tenant(plan, 150));
    const t = await w.tenant(good, 150);
    expect(await w.pass()).toMatchObject({ ended: true, tenants: 5, events: 1, failed: 0 });
    expect(linesOf('meter.no_price')).toEqual([{ planKey: none }]);
    expect(linesOf('meter.wrong_meter')).toEqual([{ planKey: wrong }]);
    for (const x of [...skipped, t]) await w.use(x, 180);
    await w.pass();
    expect(w.sum(t)).toBe(80);
    for (const x of skipped) {
      expect([w.sum(x), w.items(x)]).toEqual([0, []]);
      expect(await pendingOf(x)).toBeNull();
    }
    expect(linesOf('meter.no_price')).toHaveLength(2);
  });

  it('no meter: logged once, the pass ends, nothing is claimed', async () => {
    const plan = await w.plan();
    const [t, second] = [await w.tenant(plan, 150), await w.tenant(plan, 150)];
    await w.control('/mock/meters', { event_name: 'ai_tokens', active: false });
    expect(await w.pass({ pageSize: 1 })).toMatchObject({ ended: true, tenants: 0 });
    expect(linesOf('meter.no_meter')).toEqual([undefined]);
    expect(w.requests).toEqual(['GET /v1/billing/meters']);
    expect([await pendingOf(t), await pendingOf(second)]).toEqual([null, null]);
    await w.control('/mock/meters', { event_name: 'ai_tokens', active: true });
    await w.use(t, 170);
    await w.pass();
    expect([w.sum(t), w.sum(second)]).toEqual([70, 50]);
  });

  it('no Stripe key in a hosted environment: nothing claimed, nothing thrown; the pass goes on once there is one', async () => {
    const t = await w.tenant(await w.plan(), 150);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    const { platform } = w;
    w.time.t += HOUR + 1_000;
    const job = meterReportJob({
      now: () => new Date(w.time.t),
      platform,
      memory: meterReportMemory(),
    });
    await expect(job.run(t.id, FULL_BUDGET)).resolves.toBeUndefined();
    expect(linesOf('meter.failed')).toEqual([{ code: expect.any(String) }]);
    expect(w.requests).toEqual([]);
    expect(await w.rows(t)).toEqual([{ month: monthOf(), reported: 0, pending: null }]);
    vi.unstubAllEnvs();
    await w.use(t, 170);
    w.time.t += MINUTE;
    expect(await w.run()).toMatchObject({ began: false, ended: true });
    expect(w.sum(t)).toBe(70);
  });
});

describe('something at Stripe is set up in another way', () => {
  it('a meter that does not sum: the pass ends, nothing is claimed; staff is told which', async () => {
    const t = await w.tenant(await w.plan(), 150);
    await w.control('/mock/meters', { event_name: 'ai_tokens', formula: 'count' });
    expect(await w.pass()).toMatchObject({ ended: true, tenants: 0, events: 0 });
    expect(logged).toEqual([
      ['meter.wrong_setup', undefined],
      ['meter.no_meter', undefined],
    ]);
    expect(await pendingOf(t)).toBeNull();
    await w.control('/mock/meters', { event_name: 'ai_tokens', formula: 'sum' });
    await w.use(t, 170);
    await w.pass();
    expect(w.sum(t)).toBe(70);
  });

  it('a metered price billed by the year on seats billed by the month: no item, nothing reported, logged for each tenant; the others are reported', async () => {
    const [wrong, good] = [await w.plan(ON, false), await w.plan()];
    await w.control('/mock/prices', {
      lookup_key: `${wrong}.ai`,
      unit_amount: 7,
      interval: 'year',
      usage_type: 'metered',
    });
    const refused = [await w.tenant(wrong, 150), await w.tenant(wrong, 20)];
    const t = await w.tenant(good, 150);
    expect(await w.pass()).toMatchObject({ ended: true, tenants: 3, events: 1, failed: 0 });
    expect(linesOf('meter.wrong_interval')).toEqual(
      expect.arrayContaining(refused.map((r) => ({ tenantId: r.id, planKey: wrong }))),
    );
    expect(linesOf('meter.wrong_interval')).toHaveLength(2);
    for (const r of refused) {
      expect([w.sum(r), w.items(r), await pendingOf(r)]).toEqual([0, [], null]);
    }
    expect(w.sum(t)).toBe(50);
  });
});

describe('pages', () => {
  it('two tenants a page, five tenants: all reported', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 5; i += 1) await w.tenant(plan, 150);
    expect(await w.pass({ pageSize: 2 })).toMatchObject({ tenants: 5, events: 5 });
    for (const t of w.tenants()) await w.use(t, 170);
    await w.pass({ pageSize: 2 });
    expect(w.tenants().map((t) => w.sum(t))).toEqual([70, 70, 70, 70, 70]);
  });

  it('a last page that is exactly full, and a short one in the middle: all reported', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 4; i += 1) await w.tenant(plan, 150);
    const lengths: number[] = [];
    const watched = (short: number): MeterWorld['platform'] => ({
      ...w.platform,
      meter_due: async (limit, after) => {
        const rows = await w.platform.meter_due(lengths.length === short ? 1 : limit, after);
        lengths.push(rows.length);
        return rows;
      },
    });
    await w.pass({ pageSize: 2, platform: watched(-1) });
    expect(lengths.splice(0)).toEqual([2, 2, 0]);
    for (const t of w.tenants()) await w.use(t, 170);
    await w.pass({ pageSize: 2, platform: watched(1) });
    expect(lengths).toEqual([2, 1, 1, 0]);
    expect(w.tenants().map((t) => w.sum(t))).toEqual([70, 70, 70, 70]);
  });
});

describe('the slice', () => {
  /** A stand-in that answers after a second, by the job's clock, and when each request left. */
  function slow() {
    const starts: number[] = [];
    let from = 0;
    let budgetMs = 0;
    const stripe = w.stripeWith(() => {
      const spent = w.time.t - from;
      expect(budgetMs - spent).toBeGreaterThanOrEqual(4_000);
      expect(spent).toBeLessThan(5_000);
      starts.push(spent);
      w.time.t += 1_000;
    });
    /** The budget of one cron call that begins now. */
    const cron = (ms: number): Budget => {
      from = w.time.t;
      budgetMs = ms;
      const began = from;
      return {
        remainingMs: () => Math.max(0, ms - (w.time.t - began)),
        expired: () => w.time.t - began >= ms,
      };
    };
    return { stripe, starts, cron };
  }

  it('no request starts with less than 4 s of budget left or after 5 s; the next cron call goes on', async () => {
    const [a, b] = [await w.plan(), await w.plan()];
    for (const plan of [a, b, a, b, a]) await w.tenant(plan, 150);
    const { stripe, starts, cron } = slow();
    const memory = meterReportMemory();
    const slices: number[][] = [];
    // The drain left more or less of the 20 seconds.
    for (const ms of [20_000, 6_000, 7_500, 8_000, 20_000, 20_000, 20_000, 20_000]) {
      await w.run({ stripe, memory }, cron(ms));
      slices.push(starts.splice(0));
      for (const t of w.tenants()) await w.use(t, 170);
      w.time.t += MINUTE;
    }
    expect(slices.slice(0, 4)).toEqual([
      [0, 1_000, 2_000, 3_000, 4_000],
      [0, 1_000, 2_000],
      [0, 1_000, 2_000, 3_000],
      [0, 1_000, 2_000, 3_000, 4_000],
    ]);
    expect(await w.cursor(METER_AFTER_CURSOR)).toBe('');
    await w.pass();
    expect(w.tenants().map((t) => w.sum(t))).toEqual([70, 70, 70, 70, 70]);
    expect(w.mock.state.meterRepeats).toBe(0);
  });

  /** `minutes` cron calls of one process, a full budget each, with `ms` a request. */
  async function minutesOf(minutes: number, ms: number): Promise<number[]> {
    const stripe = w.stripeWith(() => {
      w.time.t += ms;
    });
    const memory = meterReportMemory();
    const done: number[] = [];
    w.time.t += HOUR + 1_000;
    for (let i = 0; i < minutes; i += 1) {
      const began = w.time.t;
      const budget: Budget = {
        remainingMs: () => Math.max(0, 20_000 - (w.time.t - began)),
        expired: () => false,
      };
      const result = await w.run({ stripe, memory }, budget);
      if (result) done.push(result.tenants);
      w.time.t = began + MINUTE;
    }
    return done;
  }

  it.each([1_700, 2_000, 2_900])(
    'a slow Stripe, %d ms a request: every tenant is reported, and slices that finish none are logged',
    async (ms) => {
      const plans = [await w.plan(), await w.plan()];
      for (const plan of [...plans, plans[0] as string]) await w.tenant(plan, 150);
      const done = await minutesOf(20, ms);
      expect(w.tenants().map((t) => w.sum(t))).toEqual([50, 50, 50]);
      expect(w.requests.filter((r) => r === 'GET /v1/billing/meters')).toHaveLength(1);
      expect(w.requests.filter((r) => r === 'GET /v1/prices')).toHaveLength(2);
      const empty = done.filter((n) => n === 0).length;
      // The last slice only finds the end of the pass, unless the one before it had time for that.
      expect(linesOf('meter.slow').length).toBeGreaterThan(0);
      expect(empty - linesOf('meter.slow').length).toBeLessThanOrEqual(1);
      expect(linesOf('meter.slow')[0]).toEqual({ tenantId: w.tenants()[0]?.id });
    },
  );

  it('the ids are kept for the pass only: the next one asks again, also in the same process', async () => {
    const t = await w.tenant(await w.plan(), 150);
    const memory = meterReportMemory();
    for (const [passes, use] of [
      [1, 150],
      [2, 190],
    ] as const) {
      await w.use(t, use);
      await w.pass({ memory });
      expect(w.requests.filter((r) => r === 'GET /v1/billing/meters')).toHaveLength(passes);
      expect(w.requests.filter((r) => r === 'GET /v1/prices')).toHaveLength(passes);
    }
    expect(w.sum(t)).toBe(90);
  });

  /** The plan's metered price is replaced by a new one with its lookup key. */
  async function newPrice(plan: string): Promise<void> {
    for (const price of w.mock.state.prices.values()) {
      if (price.lookup_key === `${plan}.ai`) price.active = false;
    }
    await w.control('/mock/prices', {
      lookup_key: `${plan}.ai`,
      unit_amount: 9,
      usage_type: 'metered',
    });
  }
  const asked = (request: string) => w.requests.filter((r) => r === request).length;

  it('a pass that another process ended: its ids are not kept for the next pass', async () => {
    const plan = await w.plan();
    const t = await w.tenant(plan, 150);
    const memory = meterReportMemory();
    // This process found the meter and the price, and stands still; another one ends the pass (it
    // only settles what is pending, which needs no price).
    await w.dies('after meter_claim', { memory });
    w.time.t += MINUTE;
    expect(await w.run()).toMatchObject({ began: false, ended: true });
    expect([asked('GET /v1/billing/meters'), asked('GET /v1/prices')]).toEqual([2, 1]);
    await newPrice(plan);
    const price = [...w.mock.state.prices.values()].find(
      (p) => p.lookup_key === `${plan}.ai` && p.active,
    );
    await w.use(t, 190);
    await w.pass({ memory });
    expect([asked('GET /v1/billing/meters'), asked('GET /v1/prices')]).toEqual([3, 2]);
    expect(w.sum(t)).toBe(90);
    // The item has the price that is there now, not the one this process once found.
    const sub = await w.plain.subscriptions.retrieve(t.subscription);
    expect(sub.items.data.filter((i) => i.price.id === price?.id)).toHaveLength(1);
  });

  it('a pass open for more than an hour asks for the meter and the prices again', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 3; i += 1) await w.tenant(plan, 150);
    const ids = w.tenants().map((t) => t.id);
    const memory = meterReportMemory();
    // A slice has time for one tenant only.
    let left = 20_000;
    const platform: MeterWorld['platform'] = {
      ...w.platform,
      job_cursor_set: async (name, cursor) => {
        await w.platform.job_cursor_set(name, cursor);
        if (ids.includes(cursor)) left = 3_000;
      },
    };
    const budget: Budget = { remainingMs: () => left, expired: () => false };
    w.time.t += HOUR + 1_000;
    expect(await w.run({ platform, memory }, budget)).toMatchObject({ ended: false, tenants: 1 });
    // Within the hour the ids are kept.
    w.time.t += 59 * MINUTE;
    left = 20_000;
    expect(await w.run({ platform, memory }, budget)).toMatchObject({ ended: false, tenants: 1 });
    expect([asked('GET /v1/billing/meters'), asked('GET /v1/prices')]).toEqual([1, 1]);
    await newPrice(plan);
    w.time.t += 2 * MINUTE;
    expect(await w.run({ memory })).toMatchObject({ began: false, ended: true, tenants: 1 });
    expect([asked('GET /v1/billing/meters'), asked('GET /v1/prices')]).toEqual([2, 2]);
    expect(w.tenants().map((t) => w.sum(t))).toEqual([50, 50, 50]);
  });

  it('a slice whose time is gone before any request says so', async () => {
    await w.tenant(await w.plan(), 150);
    let left = 20_000;
    const platform: MeterWorld['platform'] = {
      ...w.platform,
      meter_open: async () => {
        await w.platform.meter_open();
        left = 3_000;
      },
    };
    w.time.t += HOUR + 1_000;
    const budget: Budget = { remainingMs: () => left, expired: () => false };
    expect(await w.run({ platform }, budget)).toMatchObject({ ended: false, tenants: 0 });
    expect(logged).toEqual([['meter.slow', undefined]]);
  });

  // In real time: the client sends a request whose connection was closed once more, half a second
  // later and with a whole timeout of its own.
  it('a request the client repeats is waited for 4 s in all, and the event counts once', async () => {
    const t = await w.tenant(await w.plan(), 90);
    await w.pass();
    await w.use(t, 150);
    let tries = 0;
    let end = () => {};
    const over = new Promise<void>((done) => {
      end = done;
    });
    const stripe = w.stripeWith(async (call) => {
      if (call !== 'POST /v1/billing/meter_events') return;
      tries += 1;
      if (tries === 1) {
        await new Promise((done) => setTimeout(done, 2_800));
        throw Object.assign(new Error('the connection was closed'), { code: 'ECONNRESET' });
      }
      // The repeat leaves, and is answered long after the job gave up.
      await over;
    });
    const began = Date.now();
    expect(await w.pass({ stripe })).toMatchObject({ ended: true, failed: 1 });
    expect(Date.now() - began).toBeLessThan(4_600);
    expect(tries).toBe(2);
    expect(linesOf('meter.failed')).toEqual([{ tenantId: t.id, code: 'call_timeout' }]);
    expect(await pendingOf(t)).toBe(50);
    end();
    await vi.waitFor(() => expect(w.sum(t)).toBe(50));
    await w.use(t, 170);
    await w.pass();
    await w.pass();
    expect(w.sum(t)).toBe(70);
    expect(w.mock.state.meterRepeats).toBe(1);
  }, 15_000);

  it('tenants that need no request end with the slice too', async () => {
    const none = await w.plan(ON, false);
    for (let i = 0; i < 8; i += 1) await w.tenant(none, 150);
    const { cron } = slow();
    // The database is what is slow: a second for each tenant's cursor.
    const platform: MeterWorld['platform'] = {
      ...w.platform,
      job_cursor_set: async (name, cursor) => {
        await w.platform.job_cursor_set(name, cursor);
        if (w.tenants().some((t) => t.id === cursor)) w.time.t += 1_000;
      },
    };
    const memory = meterReportMemory();
    expect(await w.run({ platform, memory }, cron(20_000))).toMatchObject({
      ended: false,
      tenants: 5,
    });
    expect(await w.cursor(METER_AFTER_CURSOR)).toBe(w.tenants()[4]?.id);
    w.time.t += MINUTE;
    expect(await w.run({ platform, memory }, cron(20_000))).toMatchObject({
      began: false,
      ended: true,
      tenants: 3,
    });
  });

  it('less than 6 s left at the start: nothing is read, and the next cron call may start', async () => {
    const t = await w.tenant(await w.plan(), 150);
    const memory = meterReportMemory();
    const read = vi.fn(w.platform.job_cursor_get);
    const platform = { ...w.platform, job_cursor_get: read };
    const low: Budget = { remainingMs: () => 5_999, expired: () => false };
    expect(await w.run({ memory, platform }, low)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(memory).toEqual({ lastLookAt: null });
    await w.use(t, 160);
    expect(await w.run({ memory, platform })).toMatchObject({ ended: true });
    expect(w.sum(t)).toBe(60);
  });

  it('the many calls of one cron call make one slice, and the next minute the next', async () => {
    const plan = await w.plan();
    for (let i = 0; i < 3; i += 1) await w.tenant(plan, 150);
    const { stripe, starts, cron } = slow();
    const read = vi.fn(w.platform.job_cursor_get);
    const job = meterReportJob({
      now: () => new Date(w.time.t),
      platform: { ...w.platform, job_cursor_get: read },
      stripe,
      memory: meterReportMemory(),
    });
    for (let minute = 1; minute <= 4; minute += 1) {
      const budget = cron(20_000);
      const began = w.time.t;
      for (const t of w.tenants()) await job.run(t.id, budget);
      expect(starts.splice(0).length).toBeLessThanOrEqual(5);
      // Both cursors, once a cron call.
      expect(read).toHaveBeenCalledTimes(2 * minute);
      for (const t of w.tenants()) await w.use(t, 150 + minute);
      w.time.t = began + MINUTE;
    }
    await w.pass();
    expect(w.tenants().map((t) => w.sum(t))).toEqual([54, 54, 54]);
  });
});

describe('the metered item', () => {
  it('is added at the first pass, below the allowance; then no request until there is use to report', async () => {
    const [a, b] = [await w.plan(), await w.plan()];
    const t = await w.tenant(a, 20);
    await w.pass();
    expect(w.items(t)).toEqual([`${a}.ai`]);
    const sent = w.requests.length;
    for (const use of [40, 70, 100]) {
      await w.use(t, use);
      expect(await w.pass()).toMatchObject({ tenants: 0 });
    }
    await w.monthEnds(t);
    await w.use(t, 30);
    expect(await w.pass()).toMatchObject({ tenants: 0 });
    expect(w.requests).toHaveLength(sent);
    expect(w.events(t)).toEqual([]);

    await w.changePlan(t, b);
    await w.use(t, 60);
    await w.pass();
    expect(w.items(t)).toEqual([`${b}.ai`]);
    const swapped = w.requests.length;
    expect(
      w.requests.slice(sent).filter((r) => r.startsWith('POST /v1/subscription_items/')),
    ).toHaveLength(1);
    await w.use(t, 90);
    await w.pass();
    expect(w.requests).toHaveLength(swapped);

    await w.use(t, 125);
    await w.pass();
    expect([w.sum(t, 1), w.sum(t)]).toEqual([0, 25]);
    expect(w.items(t)).toEqual([`${b}.ai`]);
  });

  it('two items of the meter (put there by hand): nothing is reported, and staff is told', async () => {
    const plan = await w.plan();
    const t = await w.tenant(plan, 90);
    await w.pass();
    const meterId = (await findMeter('ai_tokens', { stripe: w.plain })) as string;
    expect(meterId).toMatch(/^mtr/);
    const price = (await w.plain.prices.list({ lookup_keys: [`${plan}.ai`] })).data[0]?.id ?? '';
    const second = await w.plain.subscriptionItems.create({ subscription: t.subscription, price });
    await w.use(t, 150);
    await w.pass();
    expect(w.sum(t)).toBe(0);
    expect(linesOf('meter.failed')).toEqual([{ tenantId: t.id, code: 'two_metered_items' }]);
    const items = w.mock.state.subscriptions.get(t.subscription).items.data;
    items.splice(
      items.findIndex((i: { id: string }) => i.id === second.id),
      1,
    );
    await w.use(t, 170);
    await w.pass();
    expect(w.sum(t)).toBe(70);
  });
});
