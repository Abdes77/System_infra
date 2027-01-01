/**
 * The prepaid money of a workspace that was cancelled goes back 7 days after its end, though it is only
 * shut and not closed (step TUI26S04c, decision D14), through the real schedules, queue and runner; the
 * races and the deaths of a process through the jobs themselves. `workspace_end` goes by the time of the
 * database, so the subscription is dated against that; the days until the money goes back pass on the
 * clocks of the process and of the stand-in.
 * `B100` is a budget of 310.00: 220.00 for the 22 days that are left on 10 December.
 */
import { AUDIT_LOG_SOURCE, getTenantDb, type PlatformApi, platformApi } from '@erp/db';
import type { Queue } from '@erp/db/queue';
import { closeConnections, restoreProcessEnv, scratchQueue, withConn } from '@erp/db/testing';
import { type RunOutcome, runJob, runSchedules, syncSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import {
  CLOSEOUT_JOB,
  FUNDS_JOB,
  registerFundsJobs,
  runCloseout,
  runFunds,
} from '../../../src/advertising/funds/job.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { subscriptionFields } from '../../../src/billing/index.ts';
import { type SubscriptionFields, saveSubscription } from '../../../src/billing/store.ts';
import { unique } from '../../request-path/support.ts';
import {
  Crash,
  chargesOf,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  fundingOf,
  fundsRig,
  jobContext,
  ledgerRows,
  leftOf,
  moneyBackAt,
  overdueSince,
  payableNow,
  refundRows,
  START,
  switchOff,
  wentBack,
  whileAt,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

const B100 = 31_000;
const B200 = 62_000;
const REST = 22_000;
const DAY_MS = 86_400_000;
/** 28 December: the charge for January is due. */
const RENEWAL = 18;
const SCHEDULES = [CLOSEOUT_JOB, FUNDS_JOB];

let rig: FundsRig;
let scratch: Awaited<ReturnType<typeof scratchQueue>>;
let queue: Queue;
/** Every workspace of the file, to take its subscriptions away again. */
const all: string[] = [];

const platformRows = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  rig = await fundsRig();
  process.env.STRIPE_MOCK_URL = rig.mock.url;
  delete process.env.STRIPE_SECRET_KEY;
  resetJobs();
  registerFundsJobs();
  scratch = await scratchQueue({ retryDelay: 0 });
  queue = scratch.queue;
}, 120_000);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  await rig.setClock(START);
  for (const name of ['log', 'error'] as const) vi.spyOn(console, name).mockReturnValue();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  // A subscription that stays would be looked at by the sweeps of other files.
  await platformRows(
    `delete from auth.subscription where reference_id = any(
       array(select jsonb_array_elements_text($1::text::jsonb))::uuid[])`,
    [JSON.stringify(all)],
  );
  await scratch?.drop();
  await closeJobsHarness();
  resetJobs();
  await rig.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// ---- The days of the money: the process and the stand-in ----

async function toDay(days: number, seconds = 0): Promise<void> {
  const at = new Date(START.getTime() + days * DAY_MS + seconds * 1000);
  vi.setSystemTime(at);
  await rig.setClock(at);
}
const inDays = (days: number) => new Date(START.getTime() + days * DAY_MS);

// ---- The subscription: the time of the database ----

/** So many days from now, by the database, in whole seconds as Stripe says them. */
async function dbDay(days: number): Promise<Date> {
  const [row] = await platformRows(
    `select date_trunc('second', now()) + $1::int * interval '24 hours' as at`,
    [days],
  );
  return row?.at as Date;
}

async function save({ tenantId }: FundsTenant, fields: SubscriptionFields): Promise<void> {
  if (!(await saveSubscription(tenantId, rig.planKey, fields))) {
    throw new Error('the subscription was not saved');
  }
}

/** Buys a plan at the stand-in; it runs, and was paid 20 days ago for 30. */
async function buy(tenant: FundsTenant): Promise<SubscriptionFields> {
  const price = await rig.control<{ id: string }>('/mock/prices', {
    lookup_key: unique('ended'),
    unit_amount: 1_000,
  });
  const { id } = await rig.stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: tenant.customer,
    line_items: [{ price: price.id, quantity: 1 }],
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/cancel',
  });
  const { subscription } = await rig.mock.pay(id);
  const fields: SubscriptionFields = {
    ...subscriptionFields(await rig.stripe.subscriptions.retrieve(String(subscription))),
    periodStart: await dbDay(-20),
    periodEnd: await dbDay(10),
  };
  await save(tenant, fields);
  return fields;
}

/** Cancelled to the end of the period, which is 10 days away. */
const cancelled = async (fields: SubscriptionFields): Promise<SubscriptionFields> => ({
  ...fields,
  cancelAtPeriodEnd: true,
  cancelAt: fields.periodEnd,
  canceledAt: await dbDay(-2),
});

/** The period a subscription was cancelled to ended yesterday. Answers that moment. */
async function end(tenant: FundsTenant, fields: SubscriptionFields): Promise<Date> {
  await save(tenant, await cancelled(fields));
  await rig.mock.cancel(fields.stripeSubscriptionId);
  const endedAt = await dbDay(-1);
  await save(tenant, {
    ...(await cancelled(fields)),
    status: 'canceled',
    periodStart: await dbDay(-31),
    periodEnd: endedAt,
    cancelAt: endedAt,
    endedAt,
  });
  // A clock that was written only now would say that it is gone only since now.
  await platformRows(
    'update platform.tenant_billing set clock_event_at = $2 where tenant_id = $1::uuid',
    [tenant.tenantId, endedAt],
  );
  return endedAt;
}

const goneAt = async ({ tenantId }: FundsTenant) =>
  (await platformApi().workspace_end(tenantId)).goneAt;
const stageOf = async ({ tenantId }: FundsTenant) =>
  (await platformApi().billing_state(tenantId)).stage;

/** Cancelled and over since yesterday: shut, and its status is `active`. */
async function endAll(tenant: FundsTenant, fields: SubscriptionFields): Promise<void> {
  const endedAt = await end(tenant, fields);
  expect(await goneAt(tenant)).toEqual(endedAt);
  expect(await stageOf(tenant)).toBe('shut');
  expect((await platformApi().tenant_runtime(tenant.tenantId))?.status).toBe('active');
}

/** Bought again: open, with another subscription. */
async function buyAgain(tenant: FundsTenant): Promise<void> {
  await buy(tenant);
  expect(await goneAt(tenant)).toBeNull();
  expect(await stageOf(tenant)).toBe('ok');
}

// ---- Tenants ----

const set = (tenant: FundsTenant, budgetMinor: number) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());

/** A customer with a plan, 220.00 of prepaid money and a budget that is renewed. */
async function customer() {
  const tenant = await rig.tenant();
  all.push(tenant.tenantId);
  const plan = await buy(tenant);
  expect(await set(tenant, B100)).toMatchObject({ paid: true });
  return { tenant, plan };
}
/** The same, cancelled and over. */
async function ended(): Promise<FundsTenant> {
  const { tenant, plan } = await customer();
  await endAll(tenant, plan);
  return tenant;
}
/** A raise to 200 whose payment fails: an open invoice that is due for another try. */
async function raiseUnpaid(tenant: FundsTenant): Promise<void> {
  await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
  expect(await set(tenant, B200)).toMatchObject({ paid: false });
}

// ---- Runs ----

/** One round of the schedules, both due, and all their jobs with the continuations. */
async function round({ tenantId }: FundsTenant): Promise<Record<string, RunOutcome[]>> {
  await syncSchedules(queue, { scheduleNames: SCHEDULES });
  await withConn('dispatch', 'tenant', (c) =>
    c.query(
      `update jobs.schedules set next_run_at = now() - interval '1 second' where name = any($1)`,
      [SCHEDULES],
    ),
  );
  await runSchedules(queue, { tenantIds: [tenantId], scheduleNames: SCHEDULES });
  const ran: Record<string, RunOutcome[]> = {};
  for (let fetches = 0; fetches < 20; fetches += 1) {
    const jobs = await queue.fetch('automation', { batchSize: 20 });
    if (jobs.length === 0) return ran;
    for (const job of jobs) {
      const { job: name } = job.data as { job: string };
      ran[name] = [...(ran[name] ?? []), await runJob(job, { queue })];
    }
  }
  throw new Error('round: the jobs never end');
}
const BOTH = { [FUNDS_JOB]: ['done'], [CLOSEOUT_JOB]: ['done'] };
const CLOSEOUT_ONLY = { [CLOSEOUT_JOB]: ['done'] };

type Job = 'funds' | 'closeout';
/** One run of a job itself, without the queue. */
const run = (job: Job, { db }: FundsTenant, deps: FundsDeps = rig.deps()) =>
  job === 'funds'
    ? runFunds(jobContext(db), deps)
    : runCloseout({ ...jobContext(db), job: CLOSEOUT_JOB }, deps);

/** The process dies at this point of the closing job: nothing after it happens. */
async function dieAt(point: FundsPoint, { db }: FundsTenant): Promise<void> {
  const dying = new AbortController();
  const deps = rig.deps((reached) => {
    if (reached !== point) return;
    dying.abort();
    throw new Crash(point);
  });
  const ctx = { ...jobContext(db, dying.signal), job: CLOSEOUT_JOB };
  await expect(runCloseout(ctx, deps)).rejects.toThrow('(Crash)');
}

/** `deps` whose platform answers `workspace_end` by `answer`, which is told the number of the question. */
function endAnswers(
  answer: (asked: number, real: () => ReturnType<PlatformApi['workspace_end']>) => unknown,
) {
  const asked = { times: 0 };
  const real = platformApi();
  const platform = Object.assign(Object.create(real) as PlatformApi, {
    workspace_end: async (id: string) => {
      asked.times += 1;
      return answer(asked.times, () => real.workspace_end(id));
    },
  });
  return { asked, deps: { ...rig.deps(), platform } as FundsDeps };
}

// ---- What is so ----

const statesOf = async ({ db }: FundsTenant) =>
  (await chargesOf(db)).map(({ purpose, state, tries }) => [purpose, state, tries]);
/** How often collection ended because the workspace is over, by the audit log of the tenant. */
const overEnds = async ({ tenantId }: FundsTenant): Promise<number> => {
  const rows = await getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select 1 from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
         and action = 'advertising.funds.closed_ended' and detail -> 'ended' = 'true'::jsonb`,
      [tenantId],
    ),
  );
  return rows.length;
};
const COLLECTING = { renew: true, budgetMinor: B100, stoppedAt: null, refundAfter: null };

/** Collection ended on this day, once, and what is left is due 7 days later. */
async function expectEnded(tenant: FundsTenant, day = 0) {
  expect(await fundingOf(tenant.db)).toMatchObject({
    renew: false,
    budgetMinor: null,
    wantedMinor: null,
    stoppedAt: inDays(day),
    refundAfter: inDays(day + 7),
  });
  expect(await overEnds(tenant)).toBe(1);
  const told = await eventsOf(tenant.tenantId);
  expect(told.filter(({ payload }) => payload.cause === 'ended')).toHaveLength(1);
}
async function expectNothingBack(tenant: FundsTenant) {
  expect(await refundRows(tenant.db)).toEqual([]);
  expect(moneyBackAt(rig, tenant.customer)).toEqual({ refunds: [], notes: [] });
}
/** 220.00 went back in one refund, Stripe has the same as we, and `left` is there. */
async function expectPaidBack(tenant: FundsTenant, left = 0) {
  const rows = await refundRows(tenant.db);
  expect(rows.map(({ state, mediaMinor }) => [state, mediaMinor])).toEqual([['done', REST]]);
  const { refunds, notes } = moneyBackAt(rig, tenant.customer);
  expect([refunds.length, notes.length]).toEqual([1, 1]);
  expect(await leftOf(tenant.db)).toBe(left);
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}
/** Everything of the money, here and at Stripe. */
const moneyOf = async (tenant: FundsTenant) => ({
  funding: await fundingOf(tenant.db),
  charges: await statesOf(tenant),
  ledger: await ledgerRows(tenant.db),
  refunds: (await refundRows(tenant.db)).map(({ syncedAt: _, ...row }) => row),
  back: moneyBackAt(rig, tenant.customer),
  invoices: (await wentBack(rig, tenant)).stripes,
});

describe('cancelled and over, though only shut', () => {
  it('with the key: collection ends at the next daily run, and 7 days later the rest goes back, once', async () => {
    const tenant = await ended();
    expect(await round(tenant)).toEqual(BOTH);
    await expectEnded(tenant);
    await toDay(7, -1);
    expect(await round(tenant)).toEqual(BOTH);
    await expectNothingBack(tenant);
    await toDay(7);
    expect(await round(tenant)).toEqual(BOTH);
    await expectPaidBack(tenant);

    // More runs, also on the day on which a renewal would be due, change nothing.
    const after = await moneyOf(tenant);
    for (const day of [7, 8, RENEWAL, 60]) {
      await toDay(day);
      expect(await round(tenant)).toEqual(BOTH);
      expect(await moneyOf(tenant)).toEqual(after);
    }
    expect(after.charges).toEqual([['first', 'paid', 1]]);
    expect(await overEnds(tenant)).toBe(1);
  });

  it('without the key in the plan: the same 7 days, and not those of a key that went', async () => {
    const tenant = await ended();
    await switchOff(tenant);
    expect(await round(tenant)).toEqual(CLOSEOUT_ONLY);
    await expectEnded(tenant);
    expect((await ledgerRows(tenant.db)).map(([kind]) => kind)).toEqual(['received']);
    await toDay(7, -1);
    await round(tenant);
    await expectNothingBack(tenant);
    for (const day of [7, 8, 37]) {
      await toDay(day);
      expect(await round(tenant)).toEqual(CLOSEOUT_ONLY);
      await expectPaidBack(tenant);
    }
  });

  it('the key went first, then the workspace ended: 7 days from its end', async () => {
    const { tenant, plan } = await customer();
    await switchOff(tenant);
    await round(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    await toDay(3);
    await endAll(tenant, plan);
    await round(tenant);
    await expectEnded(tenant, 3);
    await toDay(10);
    await round(tenant);
    await expectPaidBack(tenant);
  });

  it('nothing is charged after the end: no try, no renewal, no new budget, and nothing stays payable', async () => {
    const { tenant, plan } = await customer();
    await raiseUnpaid(tenant);
    await endAll(tenant, plan);
    const before = await statesOf(tenant);
    await toDay(RENEWAL);
    // The job of every 15 minutes comes before the daily one.
    const pays: unknown[] = [];
    const stripe = withCall(rig.stripe, 'invoices.pay', (call, args) => {
      pays.push(args[0]);
      return call(...args);
    });
    const deps = { ...rig.deps(), stripe };
    await run('funds', tenant, deps);
    expect(await statesOf(tenant)).toEqual(before);
    await expect(set(tenant, B100)).rejects.toMatchObject({ code: 'account_not_open' });
    await run('closeout', tenant, deps);
    await expectEnded(tenant, RENEWAL);
    await run('funds', tenant, deps);
    expect(pays).toEqual([]);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', 1],
      ['raise', 'void', 1],
    ]);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    await toDay(RENEWAL + 7);
    await round(tenant);
    await expectPaidBack(tenant);
  });
});

describe('not over: collection goes on as before', () => {
  /** The charge for January is made and paid, and nothing goes back. */
  async function expectRenewed(tenant: FundsTenant) {
    expect(await round(tenant)).toEqual(BOTH);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    await toDay(RENEWAL);
    await round(tenant);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', 1],
      ['renewal', 'paid', 1],
    ]);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    expect(await overEnds(tenant)).toBe(0);
    await expectNothingBack(tenant);
  }

  it('cancelled, and its last paid day is still to come', async () => {
    const { tenant, plan } = await customer();
    await save(tenant, await cancelled(plan));
    expect((await platformApi().workspace_end(tenant.tenantId)).endsAt).toEqual(plan.periodEnd);
    expect(await goneAt(tenant)).toBeNull();
    await expectRenewed(tenant);
  });

  it('cancelled and ended, and in its 14 days', async () => {
    const { tenant, plan } = await customer();
    const endedAt = await end(tenant, plan);
    await platformApi().billing_end_hold(tenant.tenantId, endedAt);
    const { openUntil, endedAt: lastDay } = await platformApi().workspace_end(tenant.tenantId);
    expect(lastDay).toEqual(endedAt);
    expect(openUntil?.getTime()).toBeGreaterThan((await dbDay(13)).getTime());
    expect(await goneAt(tenant)).toBeNull();
    await expectRenewed(tenant);
  });

  it('cancelled and ended, and held without a day, for nobody was told yet', async () => {
    const { tenant, plan } = await customer();
    const endedAt = await end(tenant, plan);
    await platformRows(
      `insert into platform.tenant_billing (tenant_id, end_hold_for, end_hold_at, end_hold_until)
       values ($1::uuid, $2, now(), 'infinity')
       on conflict (tenant_id) do update set end_hold_for = excluded.end_hold_for,
         end_hold_at = excluded.end_hold_at, end_hold_until = excluded.end_hold_until`,
      [tenant.tenantId, endedAt],
    );
    expect(await platformApi().workspace_end(tenant.tenantId)).toMatchObject({
      endedAt,
      held: true,
      openUntil: null,
      goneAt: null,
    });
    await expectRenewed(tenant);
  });

  it('ended, and no day of it is known', async () => {
    const { tenant, plan } = await customer();
    await end(tenant, plan);
    await platformRows(
      `update auth.subscription set ended_at = null, cancel_at = null, period_end = null
        where reference_id = $1::uuid`,
      [tenant.tenantId],
    );
    expect(await platformApi().workspace_end(tenant.tenantId)).toMatchObject({
      dayUnknown: true,
      goneAt: null,
    });
    await expectRenewed(tenant);
  });

  it('closed by staff, its subscription over meanwhile, and opened and bought again before the daily run', async () => {
    const { tenant, plan } = await customer();
    await platformRows(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [tenant.tenantId],
    );
    await end(tenant, plan);
    await platformRows(
      `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
      [tenant.tenantId],
    );
    expect(await goneAt(tenant)).not.toBeNull();
    await buyAgain(tenant);
    await expectRenewed(tenant);
  });
});

describe('shut for a debt: as before', () => {
  /** Shut by a debt of 45 days; `cancelled`: and its subscription ended yesterday, after it. */
  async function indebted(isCancelled: boolean): Promise<FundsTenant> {
    const { tenant, plan } = await customer();
    if (isCancelled) await end(tenant, plan);
    else await save(tenant, { ...plan, status: 'past_due' });
    expect(await overdueSince(tenant, 45)).toBe('shut');
    expect(await goneAt(tenant)).toBeNull();
    return tenant;
  }

  it.each([
    ['not cancelled', false],
    ['cancelled after the debt began', true],
  ])('%s: nothing is charged, nothing ends and nothing goes back', async (_what, isCancelled) => {
    const tenant = await indebted(isCancelled);
    const before = await moneyOf(tenant);
    for (const day of [0, 7, 8, RENEWAL]) {
      await toDay(day);
      expect(await round(tenant)).toEqual(BOTH);
      expect(await moneyOf(tenant)).toEqual(before);
    }
    expect(before.funding).toMatchObject(COLLECTING);
  });

  it.each([
    ['not cancelled', false],
    ['cancelled after the debt began', true],
  ])('%s, without the key: the days of a key that went', async (_what, isCancelled) => {
    const tenant = await indebted(isCancelled);
    await switchOff(tenant);
    await round(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    await toDay(7);
    await round(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: inDays(37) });
    expect(await overEnds(tenant)).toBe(0);
    await expectNothingBack(tenant);
  });
});

describe('bought again within the 90 days', () => {
  it('a refund under way goes on, none is paid twice, and a new budget is a new agreement', async () => {
    const tenant = await ended();
    await round(tenant);
    await rig.control(`/mock/customers/${tenant.customer}/next-refund`, {
      pending: 'insufficient_funds',
    });
    await toDay(7);
    await round(tenant);
    const [waiting] = await refundRows(tenant.db);
    expect(waiting).toMatchObject({ state: 'waiting', mediaMinor: REST });

    await buyAgain(tenant);
    await toDay(8);
    await round(tenant);
    expect(await refundRows(tenant.db)).toMatchObject([{ id: waiting?.id, state: 'waiting' }]);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false });
    // 14 of 31 days are left on 18 December, and nothing of the money on its way pays for them.
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    expect(await fundingOf(tenant.db)).toMatchObject({ ...COLLECTING, agreedAt: inDays(8) });
    await rig.control(`/mock/refunds/${waiting?.stripeRefundId}/succeed`);
    for (const day of [9, 10]) {
      await toDay(day);
      await round(tenant);
      await expectPaidBack(tenant, 14_000);
    }
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', 1],
      ['first', 'paid', 1],
    ]);
  });

  it('before the money went back, without a new budget: it goes back on its day and nothing is renewed', async () => {
    const tenant = await ended();
    await round(tenant);
    await toDay(3);
    await buyAgain(tenant);
    await round(tenant);
    await expectNothingBack(tenant);
    for (const day of [7, 8, RENEWAL]) {
      await toDay(day);
      await round(tenant);
      await expectPaidBack(tenant);
    }
    expect(await statesOf(tenant)).toEqual([['first', 'paid', 1]]);
  });

  it('before the money went back, with a new budget: the money stays and is not charged again', async () => {
    const tenant = await ended();
    await round(tenant);
    await toDay(1);
    await buyAgain(tenant);
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    expect(await fundingOf(tenant.db)).toMatchObject({ ...COLLECTING, agreedAt: inDays(1) });
    await toDay(7);
    await round(tenant);
    await expectNothingBack(tenant);
    expect(await leftOf(tenant.db)).toBe(REST);
    // The order needs nothing more, so it is a charge of 0 that has no invoice and was never tried.
    expect((await chargesOf(tenant.db)).map((row) => [row.mediaMinor, row.tries])).toEqual([
      [REST, 1],
      [0, 0],
    ]);
    expect((await wentBack(rig, tenant)).stripes).toHaveLength(1);
  });

  it('before the daily run came: the budget goes on', async () => {
    const tenant = await ended();
    await buyAgain(tenant);
    await round(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    expect(await overEnds(tenant)).toBe(0);
  });

  it('while the run is under way, before it ends collection: it asks again, and the budget goes on', async () => {
    const tenant = await ended();
    const { asked, deps } = endAnswers(async (times, real) => {
      if (times === 2) await buyAgain(tenant);
      return real();
    });
    await run('closeout', tenant, deps);
    expect(asked.times).toBe(2);
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    expect(await overEnds(tenant)).toBe(0);
  });

  it('and a budget set between the answer and the lock: the order stands', async () => {
    const tenant = await ended();
    const { asked, deps } = endAnswers(async (times, real) => {
      const answer = await real();
      if (times === 2) {
        await buyAgain(tenant);
        await toDay(0, 60);
        expect(await set(tenant, B200)).toMatchObject({ paid: true });
      }
      return answer;
    });
    await run('closeout', tenant, deps);
    expect(asked.times).toBe(2);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: B200 });
    expect(await overEnds(tenant)).toBe(0);
    await expectNothingBack(tenant);
  });
});

describe('two jobs at once, and a process that dies', () => {
  it('both jobs at the same moment: one end and one refund', async () => {
    const tenant = await ended();
    const both = () =>
      Promise.all(
        (['funds', 'closeout', 'funds', 'closeout'] as const).map((job) => run(job, tenant)),
      );
    await both();
    await expectEnded(tenant);
    await toDay(7);
    await both();
    await toDay(8);
    await round(tenant);
    await expectPaidBack(tenant);
  });

  it('the other job comes while the closing job has just ended collection', async () => {
    const tenant = await ended();
    await whileAt(
      'void_marked',
      (at) => run('closeout', tenant, rig.deps(at)),
      () => run('funds', tenant),
    );
    await expectEnded(tenant);
    await expectNothingBack(tenant);
  });

  it.each([
    ['funds', 'closeout', 'refund_booked'],
    ['funds', 'closeout', 'credit_note'],
    ['closeout', 'funds', 'refund_booked'],
    ['closeout', 'funds', 'credit_note'],
  ] as const)('%s pays back, and %s comes at %s: once', async (first, second, point) => {
    const tenant = await ended();
    await run('closeout', tenant);
    await toDay(7);
    await whileAt(
      point,
      (at) => run(first, tenant, rig.deps(at)),
      () => run(second, tenant),
    );
    await toDay(8);
    await round(tenant);
    await expectPaidBack(tenant);
  });

  it('dies after the stop and before the refund: ended once, paid back once, on the same day', async () => {
    const { tenant, plan } = await customer();
    await raiseUnpaid(tenant);
    await endAll(tenant, plan);
    await dieAt('void_marked', tenant);
    await expectEnded(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(1);
    await toDay(1);
    await round(tenant);
    await expectEnded(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    await expectNothingBack(tenant);
    await toDay(7);
    await round(tenant);
    await expectPaidBack(tenant);
  });

  it.each(['refund_booked', 'credit_note'] as const)(
    'dies at %s: the next run ends the same refund',
    async (point) => {
      const tenant = await ended();
      await round(tenant);
      await toDay(7);
      await dieAt(point, tenant);
      expect(await refundRows(tenant.db)).toHaveLength(1);
      await toDay(8);
      await round(tenant);
      await expectPaidBack(tenant);
    },
  );
});

describe('the question whether it is over', () => {
  const silent = () => Promise.reject(new Error('no answer'));

  it('no answer at the start of the run: it fails, and the next one ends collection', async () => {
    const tenant = await ended();
    const before = await moneyOf(tenant);
    await expect(run('closeout', tenant, endAnswers(silent).deps)).rejects.toThrow('no answer');
    expect(await moneyOf(tenant)).toEqual(before);
    await run('closeout', tenant);
    await expectEnded(tenant);
  });

  it('no answer before collection ends: the run fails, and the next one ends it', async () => {
    const tenant = await ended();
    const { deps } = endAnswers((times, real) => (times === 2 ? silent() : real()));
    await expect(run('closeout', tenant, deps)).rejects.toThrow(
      `${CLOSEOUT_JOB}: an item failed (Error)`,
    );
    expect(await fundingOf(tenant.db)).toMatchObject(COLLECTING);
    await run('closeout', tenant);
    await expectEnded(tenant);
  });

  it('a closed workspace, also one without a date, is over by its status alone', async () => {
    const { tenant } = await customer();
    await platformRows(
      `update platform.tenants set status = 'closed', closed_at = null where id = $1::uuid`,
      [tenant.tenantId],
    );
    expect(await goneAt(tenant)).toBeNull();
    const { asked, deps } = endAnswers(silent);
    await run('closeout', tenant, deps);
    expect(asked.times).toBe(0);
    await expectEnded(tenant);
  });
});
