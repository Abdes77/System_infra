// TAB2S05d: the part `revenue` of the fleet tick, against the Stripe stand-in (one for each case).
// The clock of every case stands in 2020: the end of a pass takes the person off every row paid
// more than 400 days before its clock, and no other test file has rows that old.
import { type PlatformApi, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  createStripeClient,
  EVENT_STRIPE_MS,
  REVENUE_BATCH,
  revenueOfEvent,
  type StripeClient,
} from '@erp/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type InvoiceInput,
  invoiceOf,
  linesOf,
} from '../../../server/test/billing/revenue-stories/shapes.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import {
  defaultFleetParts,
  FLEET_STOP_MARGIN_MS,
  type FleetPartReport,
  type FleetTickSummary,
  runFleetTick,
} from '../../src/fleet/tick.ts';
import { REVENUE_MIN_LEFT_MS, revenuePart } from '../../src/revenue/index.ts';

const reported = vi.hoisted(() => vi.fn<(error: unknown, info: { requestId: string }) => void>());
vi.mock('@erp/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/server')>()),
  reportError: reported,
}));

const RUN = newId().replaceAll('-', '').slice(-10);
let count = 0;
const sid = (kind: string) => `${kind}_${RUN}n${++count}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse('2020-03-10T03:00:00.000Z');
/** The clock `days` after the first pass of a case. */
const on = (days: number): Date => new Date(START + days * DAY);
const seconds = (at: Date): number => Math.floor(at.getTime() / 1000);

type StripeEvent = Awaited<ReturnType<StripeClient['events']['list']>>['data'][number];

let mock: StripeMock;
let stripe: StripeClient;
/** The cursor prefix of the case. */
let prefix: string;
/** `GET /v1/…` of every request to the stand-in. */
let calls: string[];

beforeEach(async () => {
  mock = await startStripeMock({ port: 0 });
  stripe = createStripeClient({ mockUrl: mock.url });
  prefix = sid('tab2');
  calls = [];
  stripe.on('request', (r: { method: string; path: string }) =>
    calls.push(`${r.method} ${decodeURIComponent(r.path)}`),
  );
  resetReportThrottle();
  reported.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await mock.close();
});
afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.revenue_entries where source_id like $1', [`%\\_${RUN}n%`]);
    await c.query('delete from platform.job_cursors where name like $1', [`tab2\\_${RUN}n%`]);
  });
});

async function plant(objects: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${mock.url}/mock/objects`, {
    method: 'POST',
    body: JSON.stringify(objects),
  });
  if (!res.ok) throw new Error(await res.text());
}

/** The workspace of a Stripe subscription, with the person who signed up for it. */
async function company(subscription = sid('sub')) {
  const { tenantId, subdomain } = await createTestTenant();
  const userId = newId();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $2, now())',
      [tenantId, subdomain],
    );
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1::uuid, 'testing', $2::uuid, $3, 'active')`,
      [newId(), tenantId, subscription],
    );
    await c.query(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at)
       values ($1::uuid, 'r@example.test', $2::uuid, 'Revenue', $3, 'testing', 1, 'provisioned',
               $4::uuid, '2020-01-01T00:00:00Z')`,
      [newId(), userId, `rev-${newId()}`, tenantId],
    );
  });
  return { tenantId, userId, subscription };
}

/** An event at Stripe that no webhook received. */
async function happened(type: string, object: { id: string }, at: Date): Promise<StripeEvent> {
  const event = { id: sid('evt'), object: 'event', type, created: seconds(at), data: { object } };
  await plant({ events: [event] });
  return event as unknown as StripeEvent;
}

/** An invoice paid at `at`, with its payment and charge, and its event. */
async function paid(subscription: string, at: Date, input: Partial<InvoiceInput> = {}) {
  const id = sid('in');
  const period = { from: at.toISOString(), to: new Date(at.getTime() + 30 * DAY).toISOString() };
  const full: InvoiceInput = {
    id,
    subscription,
    currency: 'eur',
    lines: [{ id: sid('il'), what: 'Seats', amount: 3000, period }],
    total: 3000,
    net: 3000,
    paid: 3000,
    paidAt: at.toISOString(),
    ...input,
  };
  const invoice = invoiceOf(full);
  const charge = { id: sid('ch'), created: seconds(at), payment_intent: sid('pi') };
  await plant({
    invoices: [invoice],
    lines: linesOf(full),
    charges: [charge],
    invoice_payments: [
      {
        id: sid('inpay'),
        created: seconds(at),
        invoice: id,
        status: 'paid',
        payment: { type: 'payment_intent', payment_intent: charge.payment_intent },
      },
    ],
  });
  return { id, charge, event: await happened('invoice.paid', invoice, at) };
}

/** Puts a refund of the charge at Stripe, or changes the one of that id. */
async function refund(charge: string, status: string, id = sid('re')): Promise<string> {
  await plant({ refunds: [{ id, charge, amount: 1000, status, created: seconds(on(0)) }] });
  return id;
}

/** The stored rows of an object: source, amount, company and person. */
async function rowsOf(...sourceIds: string[]) {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select source, amount_minor::int as amount, tenant_id::text as tenant, user_id::text as person
         from platform.revenue_entries where source_id = any($1::text[]) order by source, line`,
      [sourceIds],
    ),
  );
  return rows as { source: string; amount: number; tenant: string; person: string | null }[];
}
const amounts = async (...ids: string[]) => (await rowsOf(...ids)).map((r) => r.amount);

interface TickInput {
  platform?: PlatformApi;
  db?: SqlRunner;
  budgetMs?: number;
  clock?: () => number;
}
/** One tick of the part alone. */
const tick = (now: Date, { platform, db, ...options }: TickInput = {}): Promise<FleetTickSummary> =>
  runFleetTick({
    budgetMs: 20_000,
    ...options,
    now,
    cursorPrefix: prefix,
    parts: [revenuePart({ stripe, ...(platform ? { platform } : {}), ...(db ? { db } : {}) })],
  });
/** One tick that ends without an error: the report of the part. */
async function pass(now: Date, input?: TickInput): Promise<FleetPartReport> {
  const summary = await tick(now, input);
  expect(summary.errors).toEqual([]);
  return summary.parts.revenue as FleetPartReport;
}
const cursor = () => readCursor(`${prefix}.revenue`);

/** Where the last list of events began, in days after the first pass. */
function readFrom(): number {
  const list = calls.filter((c) => c.includes('/v1/events?')).at(-1) ?? '';
  const [, gte] = /created\[gte\]=(\d+)/.exec(list) ?? [];
  return (Number(gte) * 1000 - START) / DAY;
}

describe('what a pass reads', () => {
  it('the daily reading makes good what the webhook missed', async () => {
    const mine = await company();
    const invoice = await paid(mine.subscription, on(-1));
    const back = await refund(invoice.charge.id, 'succeeded');
    await happened('charge.refunded', invoice.charge, on(-0.5));
    const dispute = { id: sid('du'), charge: invoice.charge.id, amount: 500, created: 1 };
    await plant({ disputes: [{ ...dispute, balance_transactions: [{ amount: -500 }] }] });
    await happened('charge.dispute.funds_withdrawn', dispute, on(-0.4));

    expect(await pass(on(0))).toEqual({
      ran: true,
      units: 3,
      detail: { read: 3, added: 3, open: 0, givenUp: 0, cleared: 0, done: 1 },
    });
    const owner = { tenant: mine.tenantId, person: mine.userId };
    expect(await rowsOf(invoice.id, back, dispute.id)).toEqual([
      { source: 'dispute', amount: -500, ...owner },
      { source: 'invoice', amount: 3000, ...owner },
      { source: 'refund', amount: -1000, ...owner },
    ]);

    // Once a day: a second tick of the day asks Stripe nothing.
    calls = [];
    expect(await pass(new Date(on(0).getTime() + 20 * HOUR))).toEqual({ ran: false, units: 0 });
    expect(calls).toEqual([]);
    // The next day finds the same events and stores nothing twice; the invoice is not asked for.
    expect((await pass(on(1))).detail).toMatchObject({ read: 3, added: 0, done: 1 });
    expect(await amounts(invoice.id, back, dispute.id)).toEqual([-500, 3000, -1000]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('an invoice that has rows is skipped before Stripe is asked', async () => {
    const { subscription } = await company();
    const invoice = await paid(subscription, on(-1));
    await revenueOfEvent({ stripe, platform: platformApi() }, invoice.event);
    calls = [];
    expect(await pass(on(0))).toMatchObject({ units: 0, detail: { read: 1, added: 0, done: 1 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/v1/events?');
  });

  it('the first pass reads 30 days, the next ones 3', async () => {
    const { subscription } = await company();
    const [old, within] = [await paid(subscription, on(-31)), await paid(subscription, on(-29))];
    expect((await pass(on(0))).detail).toMatchObject({ read: 1, added: 1, done: 1 });
    expect(readFrom()).toBe(-30);
    expect(await amounts(old.id)).toEqual([]);
    expect(await amounts(within.id)).toEqual([3000]);
    await pass(on(1));
    expect(readFrom()).toBe(-2);
  });

  it('an invoice paid long after it was made', async () => {
    const { subscription } = await company();
    await pass(on(0));
    const late = await paid(subscription, on(0.5));
    const invoice = { ...(late.event.data.object as object), created: seconds(on(-200)) };
    await plant({ invoices: [invoice] });
    expect((await pass(on(1))).detail).toMatchObject({ added: 1 });
    expect(await amounts(late.id)).toEqual([3000]);
  });

  it('250 events over three pages of the list', async () => {
    const { subscription } = await company();
    const events = Array.from({ length: 249 }, (_, i) => ({
      id: sid('evt'),
      type: 'invoice.paid',
      created: seconds(on(-1)) - i,
      data: { object: { id: sid('in'), parent: null } },
    }));
    await plant({ events });
    const oldest = await paid(subscription, on(-20));
    expect(await pass(on(0))).toMatchObject({
      units: 250,
      detail: { read: 250, added: 1, open: 0, done: 1 },
    });
    expect(calls.filter((c) => c.includes('/v1/events?'))).toHaveLength(3);
    expect(await amounts(oldest.id)).toEqual([3000]);
  });

  it('an invoice of many lines whose writing was cut off is completed', async () => {
    const { subscription } = await company();
    const period = { from: on(-1).toISOString(), to: on(29).toISOString() };
    const lines = Array.from({ length: REVENUE_BATCH + 1 }, () => ({
      id: sid('il'),
      what: 'Seat',
      amount: 100,
      period,
    }));
    const total = lines.length * 100;
    const invoice = await paid(subscription, on(-1), { lines, total, net: total, paid: total });
    const real = platformApi();
    const revenue_put = vi
      .fn(real.revenue_put)
      .mockImplementationOnce(real.revenue_put)
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'CONNECTION_CLOSED' }));
    const cut = await pass(on(0), { platform: { ...real, revenue_put } });
    expect(cut.detail).toMatchObject({ open: 1, done: 1 });
    expect(await amounts(invoice.id)).toHaveLength(REVENUE_BATCH);
    expect((await pass(on(1))).detail).toMatchObject({ added: 1, open: 0 });
    expect(await amounts(invoice.id)).toHaveLength(REVENUE_BATCH + 1);
  });
});

describe('events that stay open', () => {
  it('the first invoice of a new company: the webhook came before the company', async () => {
    const subscription = sid('sub');
    const first = await paid(subscription, on(-0.1));
    const webhook = await revenueOfEvent({ stripe, platform: platformApi() }, first.event);
    expect(webhook).toEqual({ added: 0, skipped: 'unknown_company' });
    const mine = await company(subscription);
    expect((await pass(on(0))).detail).toMatchObject({ added: 1, open: 0 });
    expect(await rowsOf(first.id)).toEqual([
      { source: 'invoice', amount: 3000, tenant: mine.tenantId, person: mine.userId },
    ]);
  });

  it('a company set up on day 5', async () => {
    const subscription = sid('sub');
    const first = await paid(subscription, on(-0.5));
    for (let day = 0; day < 5; day++) {
      expect((await pass(on(day))).detail).toMatchObject({ added: 0, open: 1, done: 1 });
    }
    expect(readFrom()).toBe(-0.5);
    await company(subscription);
    expect((await pass(on(5))).detail).toMatchObject({ added: 1, open: 0 });
    expect(readFrom()).toBe(-0.5);
    expect(await amounts(first.id)).toEqual([3000]);
    // Nothing is open any more: 3 days again.
    await pass(on(6));
    expect(readFrom()).toBe(3);
    expect(reported).not.toHaveBeenCalled();
  });

  it('a refund pending for ten days', async () => {
    const { subscription } = await company();
    const invoice = await paid(subscription, on(-2));
    const back = await refund(invoice.charge.id, 'pending');
    await happened('charge.refunded', invoice.charge, on(-1));
    for (let day = 0; day < 10; day++) {
      expect((await pass(on(day))).detail).toMatchObject({ open: 1, givenUp: 0 });
    }
    expect(await amounts(back)).toEqual([]);
    await refund(invoice.charge.id, 'succeeded', back);
    expect((await pass(on(10))).detail).toMatchObject({ added: 1, open: 0 });
    expect(await amounts(back)).toEqual([-1000]);
  });

  it('an event that fails for 30 days is reported once and given up', async () => {
    const { subscription } = await company();
    const bad = await paid(subscription, on(-0.5));
    const platform: PlatformApi = {
      ...platformApi(),
      revenue_put: () =>
        Promise.reject(Object.assign(new Error(`refused ${bad.id}`), { code: 'INVALID_BATCH' })),
    };
    for (let day = 0; day < 30; day++) {
      const { detail } = await pass(on(day), { platform });
      expect(detail).toMatchObject({ open: 1, givenUp: 0, done: 1 });
    }
    expect(reported).not.toHaveBeenCalled();
    // A later event that works is not held up by the bad one.
    const good = await paid(subscription, on(29.5));
    expect((await pass(on(30))).detail).toMatchObject({ added: 1, open: 0, givenUp: 1 });
    expect(await amounts(good.id)).toEqual([3000]);
    resetReportThrottle();
    expect((await pass(on(31), { platform })).detail).toMatchObject({ open: 0, givenUp: 0 });
    expect(reported).toHaveBeenCalledTimes(1);
    const error = reported.mock.calls[0]?.[0] as Error;
    expect(error.message).toBe(
      'revenue: invoice.paid could not be stored for 30 days (INVALID_BATCH)',
    );
    expect(await amounts(bad.id)).toEqual([]);
  });
});

describe('a worker that was away', () => {
  it('days without a worker are made good', async () => {
    const { subscription } = await company();
    await pass(on(0));
    const missed = [await paid(subscription, on(0.2)), await paid(subscription, on(5))];
    const { detail } = await pass(on(12));
    expect(detail).toMatchObject({ added: 2, done: 1 });
    expect(detail).not.toHaveProperty('gap');
    // From an hour before the last finished pass began.
    expect(readFrom()).toBeCloseTo(-1 / 24, 6);
    for (const { id } of missed) expect(await amounts(id)).toEqual([3000]);
  });

  it('45 days without a worker: 30 are read, and the gap is told', async () => {
    const { subscription } = await company();
    await pass(on(0));
    const lost = await paid(subscription, on(5));
    const found = await paid(subscription, on(16));
    expect((await pass(on(45))).detail).toMatchObject({ added: 1, gap: 15, done: 1 });
    expect(readFrom()).toBe(15);
    expect(await amounts(lost.id)).toEqual([]);
    expect(await amounts(found.id)).toEqual([3000]);
    expect((await pass(on(46))).detail).not.toHaveProperty('gap');
  });

  it('an open event that grew too old meanwhile is reported', async () => {
    await paid(sid('sub'), on(-1));
    expect((await pass(on(0))).detail).toMatchObject({ open: 1 });
    expect((await pass(on(29.5))).detail).toMatchObject({ open: 0, givenUp: 1 });
    expect(reported).toHaveBeenCalledTimes(1);
  });
});

/** A clock that moves only when a row is stored: `ms` for each event. */
function slowPlatform(ms: number) {
  let t = 0;
  const lefts: number[] = [];
  const real = platformApi();
  return {
    clock: () => t,
    lefts,
    platform: {
      ...real,
      async revenue_put(rows) {
        lefts.push(t);
        t += ms;
        return real.revenue_put(rows);
      },
    } satisfies PlatformApi,
  };
}

describe('one pass over several ticks and processes', () => {
  it('one event at a time: a budget that ends after three events, and the tick that goes on', async () => {
    const { subscription } = await company();
    const invoices = [];
    for (let i = 0; i < 7; i++) invoices.push(await paid(subscription, on(-1 - i)));
    expect(REVENUE_MIN_LEFT_MS).toBe(EVENT_STRIPE_MS + FLEET_STOP_MARGIN_MS);
    const added: unknown[] = [];
    // The second tick is on the next day: the pass goes on all the same.
    for (const now of [on(0), on(1), on(1)]) {
      const { clock, lefts, platform } = slowPlatform(3000);
      const summary = await tick(now, { budgetMs: 15_000, clock, platform });
      expect(summary.errors).toEqual([]);
      // With 15, 12 and 9 seconds left; never with 6.
      expect(lefts.every((spent) => 15_000 - spent >= REVENUE_MIN_LEFT_MS)).toBe(true);
      const { units, detail } = summary.parts.revenue as FleetPartReport;
      added.push([units, detail?.added, detail?.done, detail?.stopped, summary.stoppedEarly]);
      expect(await cursor()).toMatchObject({ holder: null, until: null, day: '2020-03-10' });
    }
    expect(added).toEqual([
      [3, 3, 0, 'budget', true],
      [3, 6, 0, 'budget', true],
      [1, 7, 1, undefined, false],
    ]);
    expect(calls.filter((c) => /\/v1\/invoices\/in_\w+$/.test(c))).toHaveLength(7);
    expect(await amounts(...invoices.map((i) => i.id))).toHaveLength(7);
    // The pass of the first day is done: that of the second day begins with the next tick.
    expect(await pass(on(1))).toMatchObject({ ran: true, detail: { added: 0, done: 1 } });
    expect(await cursor()).toMatchObject({ day: '2020-03-11' });
  });

  it('too little time claims nothing', async () => {
    const report = await pass(on(0), { budgetMs: REVENUE_MIN_LEFT_MS - 1, clock: () => 0 });
    expect(report).toEqual({ ran: false, units: 0, detail: { stopped: 'budget' } });
    expect(await cursor()).toBeNull();
    expect(calls).toEqual([]);
  });

  it('a kill between two events costs at most the event that was under way', async () => {
    const { subscription } = await company();
    const first = await paid(subscription, on(-1));
    const second = await paid(subscription, on(-2));
    const third = await paid(subscription, on(-3));
    const back = await refund(second.charge.id, 'succeeded');
    await happened('charge.refunded', second.charge, on(-1.5));
    // The process dies when the rows of the refund are stored and the cursor has not moved yet.
    const real = platformApi();
    let puts = 0;
    let dead = false;
    const platform: PlatformApi = {
      ...real,
      async revenue_put(rows) {
        const answer = await real.revenue_put(rows);
        dead = ++puts === 2;
        return answer;
      },
    };
    const db: SqlRunner = {
      query: (text, params) =>
        dead
          ? Promise.reject(new Error('killed'))
          : withConn('admin', 'platform', (c) => c.query(text, params)),
    };
    expect((await tick(on(0), { platform, db })).errors).toHaveLength(1);
    expect(await cursor()).toMatchObject({ read: 1, done: false, last: { id: first.event.id } });
    expect((await cursor())?.holder).toEqual(expect.any(String));

    // The lease of the dead process still stands, then it runs out.
    calls = [];
    expect(await pass(new Date(START + 60_000))).toEqual({ ran: false, units: 0 });
    expect(calls).toEqual([]);
    const { units, detail } = await pass(new Date(START + 120_000));
    // The refund again, without harm, and the third invoice; the second got its rows with the refund.
    expect({ units, detail }).toMatchObject({ units: 2, detail: { read: 4, added: 2, done: 1 } });
    expect(calls.filter((c) => c.endsWith(first.id))).toEqual([]);
    expect(await amounts(first.id, second.id, third.id, back)).toEqual([3000, 3000, 3000, -1000]);
  });

  it('two processes read one pass', async () => {
    const { subscription } = await company();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await paid(subscription, on(-1 - i))).id);
    const reports = await Promise.all([pass(on(0)), pass(on(0)), pass(on(0))]);
    expect(reports.filter((r) => r.ran)).toHaveLength(1);
    expect(calls.filter((c) => /\/v1\/invoices\/in_\w+$/.test(c))).toHaveLength(5);
    expect(await amounts(...ids)).toHaveLength(5);
  });

  it('Stripe out of reach leaves the pass where it is, and the next tick goes on', async () => {
    const { subscription } = await company();
    const invoice = await paid(subscription, on(-1));
    const reach = stripe;
    stripe = createStripeClient({ mockUrl: 'http://127.0.0.1:1' });
    expect((await tick(on(0))).errors).toHaveLength(1);
    expect(await cursor()).toMatchObject({ done: false, read: 0, holder: null });
    stripe = reach;
    expect((await pass(on(0))).detail).toMatchObject({ added: 1, done: 1 });
    expect(await amounts(invoice.id)).toEqual([3000]);
  });

  it('goes on by its time when Stripe dropped the last event done', async () => {
    const { subscription } = await company();
    const newer = await paid(subscription, on(-1));
    const older = await paid(subscription, on(-2));
    const { clock, platform } = slowPlatform(3000);
    expect(await pass(on(0), { budgetMs: 9000, clock, platform })).toMatchObject({ units: 1 });
    const { eventLog } = mock.state as unknown as { eventLog: Map<string, unknown> };
    expect(eventLog.delete(newer.event.id)).toBe(true);
    expect((await pass(on(0))).detail).toMatchObject({ added: 2, done: 1 });
    expect(await amounts(older.id)).toEqual([3000]);
  });
});

describe('no Stripe, no claim', () => {
  const NOTHING = { ran: false, units: 0, detail: { skipped: 'no_stripe' } };
  const run = () =>
    runFleetTick({ budgetMs: 20_000, now: on(0), cursorPrefix: prefix, parts: [revenuePart()] });

  it('no Stripe, no claim: neither a key nor the address of a stand-in, and a hosted process', async () => {
    for (const env of [
      { STRIPE_SECRET_KEY: '', STRIPE_MOCK_URL: '', APP_ENV: 'test' },
      { STRIPE_SECRET_KEY: '', STRIPE_MOCK_URL: '', APP_ENV: 'production' },
      { STRIPE_SECRET_KEY: '', STRIPE_MOCK_URL: mock.url, APP_ENV: 'production' },
    ]) {
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      const summary = await run();
      expect(summary).toMatchObject({ parts: { revenue: NOTHING }, errors: [] });
      expect(summary.stoppedEarly).toBe(false);
    }
    expect(await cursor()).toBeNull();
    expect(reported).not.toHaveBeenCalled();
  });

  it('runs against the stand-in it is pointed at, after the credits in the product tick', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    expect((await run()).parts.revenue).toMatchObject({ ran: true, detail: { done: 1 } });
    expect(defaultFleetParts().map((part) => part.name)).toEqual([
      'isolation',
      'rules',
      'credits',
      'revenue',
      'health',
      'sweep',
    ]);
  });
});

describe('the end of the person', () => {
  /** `n` rows of one object paid at `at`, each with a person. */
  const plantRows = (sourceId: string, at: Date, n = 1) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.revenue_entries (source, source_id, line, tenant_id, user_id,
           signed_up_at, amount_minor, currency, paid_at, period_from, period_to)
         select 'invoice', $1, 'il_' || i, null, $2::uuid, $3::timestamptz, 100, 'EUR',
                $3::timestamptz, $3::timestamptz, $3::timestamptz
           from generate_series(1, $4::int) i`,
        [sourceId, newId(), at.toISOString(), n],
      ),
    );
  const persons = async (sourceId: string) => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select count(user_id)::int as persons, count(signed_up_at)::int as signups
           from platform.revenue_entries where source_id = $1`,
        [sourceId],
      ),
    );
    return row;
  };

  it('the person is taken off after 400 days, and the time of the signup stays', async () => {
    const [old, young] = [sid('in'), sid('in')];
    await plantRows(old, new Date(on(-400).getTime() - 1000));
    await plantRows(young, new Date(on(-400).getTime() + 1000));
    expect((await pass(on(0))).detail).toMatchObject({ cleared: 1, done: 1 });
    expect(await persons(old)).toEqual({ persons: 0, signups: 1 });
    expect(await persons(young)).toEqual({ persons: 1, signups: 1 });
    expect((await pass(on(1))).detail).toMatchObject({ cleared: 1 });
    expect(await persons(young)).toEqual({ persons: 0, signups: 1 });
  });

  it('takes off 5,000 rows a slice while the budget lasts; the next tick goes on', async () => {
    const many = sid('in');
    await plantRows(many, on(-500), 5001);
    let spent = 0;
    const db: SqlRunner = {
      async query(text, params) {
        if (text.includes('set user_id = null')) spent = 9000;
        return withConn('admin', 'platform', (c) => c.query(text, params));
      },
    };
    const first = await pass(on(0), { budgetMs: 10_000, clock: () => spent, db });
    expect(first.detail).toMatchObject({ cleared: 5000, done: 0, stopped: 'budget' });
    expect(await persons(many)).toMatchObject({ persons: 1 });
    expect((await pass(on(0))).detail).toMatchObject({ cleared: 5001, done: 1 });
    expect(await persons(many)).toEqual({ persons: 0, signups: 5001 });
  });

  it('a failure there does not keep the next day from being read', async () => {
    const { subscription } = await company();
    const db: SqlRunner = {
      query: (text, params) =>
        text.includes('set user_id = null')
          ? Promise.reject(new Error('refused'))
          : withConn('admin', 'platform', (c) => c.query(text, params)),
    };
    expect((await tick(on(0), { db })).errors).toHaveLength(1);
    expect(await cursor()).toMatchObject({ done: true, holder: null });
    const invoice = await paid(subscription, on(0.5));
    expect((await tick(on(1), { db })).errors).toHaveLength(1);
    expect(await amounts(invoice.id)).toEqual([3000]);
  });
});
