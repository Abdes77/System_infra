/**
 * The money of a closed workspace goes back by itself (finding 1 of the merge review), through the
 * real schedule, queue and runner and the job as it is registered: its Stripe comes from the
 * environment and its time from the clock of the process, which stands where the stand-in's does.
 * `B100` is a budget of 310.00: 220.00 for the 22 days that are left on 10 December.
 */
import { AUDIT_LOG_SOURCE, closeTenantToChanges, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { closeConnections, restoreProcessEnv, scratchQueue, withConn } from '@erp/db/testing';
import { jobByName, type RunOutcome, runJob, runSchedules, syncSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveCharge } from '../../../src/advertising/funds/charges.ts';
import { settleFundsForDeletion } from '../../../src/advertising/funds/deletion.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import {
  CLOSEOUT_JOB,
  FUNDS_JOB,
  registerFundsJobs,
  runCloseout,
} from '../../../src/advertising/funds/job.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import { staffRefund } from '../../../src/advertising/funds/staff.ts';
import { stopFunds } from '../../../src/advertising/funds/stop.ts';
import { dropDeletions, LINE, plantDeletion, setStatus } from '../../tenant-payments/closing.ts';
import {
  change,
  chargesOf,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  fundingOf,
  fundsRig,
  invoicesAt,
  jobContext,
  ledgerRows,
  leftOf,
  moneyBackAt,
  payableNow,
  receivedOf,
  refundRows,
  START,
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
const DAY = 86_400;
const SCHEDULES = [CLOSEOUT_JOB, FUNDS_JOB];

let rig: FundsRig;
let scratch: Awaited<ReturnType<typeof scratchQueue>>;
let queue: Queue;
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
  await scratch?.drop();
  await closeJobsHarness();
  resetJobs();
  await rig.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** To this many days after `START`, for the process and the stand-in. */
async function toDay(days: number, seconds = 0): Promise<void> {
  const at = new Date(START.getTime() + (days * DAY + seconds) * 1000);
  vi.setSystemTime(at);
  await rig.setClock(at);
}
const inDays = (days: number) => new Date(START.getTime() + days * DAY * 1000);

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
const CLOSEOUT_ONLY = { [CLOSEOUT_JOB]: ['done'] };

const set = (tenant: FundsTenant, budgetMinor: number) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
async function started(): Promise<FundsTenant> {
  const tenant = await rig.tenant();
  expect(await set(tenant, B100)).toMatchObject({ paid: true });
  return tenant;
}
/** The same with an open invoice for a raise to 200. */
async function withUnpaid() {
  const tenant = await started();
  await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
  expect(await set(tenant, B200)).toMatchObject({ paid: false });
  const invoiceId = (await chargesOf(tenant.db)).at(-1)?.stripeInvoiceId as string;
  return { tenant, invoiceId };
}
const close = ({ tenantId }: FundsTenant) => setStatus(tenantId, 'closed');
const reopen = ({ tenantId }: FundsTenant) => setStatus(tenantId, 'active');
const endsOf = async ({ tenantId }: FundsTenant) =>
  (await eventsOf(tenantId)).filter(({ payload }) => payload.cause === 'ended').length;
/** Who ended collection, by the audit log of the tenant. */
const endedBy = ({ tenantId }: FundsTenant) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select actor_user_id as "user", actor_staff_id as staff, detail -> 'ended' as ended
        from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'advertising.funds.closed_ended'`,
      [tenantId],
    ),
  );
/** What was left went back once, and Stripe has the same as we. */
async function expectPaidBack(tenant: FundsTenant, medias: number[]) {
  const rows = await refundRows(tenant.db);
  expect(rows.map(({ state, mediaMinor }) => [state, mediaMinor])).toEqual(
    medias.map((minor) => ['done', minor]),
  );
  expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(medias.length);
  expect(await leftOf(tenant.db)).toBe(0);
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}
/** Everything of the money, here and at Stripe. */
const stateOf = async (tenant: FundsTenant) => ({
  funding: await fundingOf(tenant.db),
  charges: (await chargesOf(tenant.db)).map(({ syncedAt: _, ...row }) => row),
  ledger: await ledgerRows(tenant.db),
  refunds: (await refundRows(tenant.db)).map(({ syncedAt: _, ...row }) => row),
  invoices: await invoicesAt(rig.stripe, tenant.customer),
  back: moneyBackAt(rig, tenant.customer),
});

describe('the money of a closed workspace', () => {
  it('never stopped: collection ends at the next daily run, and 7 days later the rest goes back', async () => {
    const tenant = await started();
    await close(tenant);
    expect(await round(tenant)).toEqual(CLOSEOUT_ONLY);
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      wantedMinor: null,
      stoppedAt: START,
      refundAfter: inDays(7),
    });
    expect(await endedBy(tenant)).toEqual([{ user: null, staff: null, ended: true }]);
    await toDay(7, -1);
    await round(tenant);
    expect(await refundRows(tenant.db)).toEqual([]);
    await toDay(7);
    expect(await round(tenant)).toEqual(CLOSEOUT_ONLY);
    await expectPaidBack(tenant, [REST]);

    // More runs, also after the day on which a renewal would be due, change nothing.
    const after = await stateOf(tenant);
    for (const day of [7, 8, 20, 60]) {
      await toDay(day);
      expect(await round(tenant)).toEqual(CLOSEOUT_ONLY);
      expect(await stateOf(tenant)).toEqual(after);
    }
    expect(await endsOf(tenant)).toBe(1);
    expect(await endedBy(tenant)).toHaveLength(1);
  });

  it('a second run on the day of the closing changes nothing', async () => {
    const tenant = await started();
    await close(tenant);
    await round(tenant);
    const after = await stateOf(tenant);
    await round(tenant);
    expect(await stateOf(tenant)).toEqual(after);
    expect(await endedBy(tenant)).toHaveLength(1);
  });

  it.each([
    ['at once', true, 7],
    ['by itself', false, 30],
  ])(
    'stopped (%s), then closed in the same week: it goes back on the day of the stop',
    async (_what, refundNow, days) => {
      const tenant = await started();
      await stopFunds(tenant.db, tenant.actor(), { refundNow }, rig.deps());
      await toDay(3);
      await close(tenant);
      await round(tenant);
      expect(await fundingOf(tenant.db)).toMatchObject({
        stoppedAt: START,
        refundAfter: inDays(days),
      });
      expect(await endedBy(tenant)).toEqual([]);
      await toDay(days, -1);
      await round(tenant);
      expect(await refundRows(tenant.db)).toEqual([]);
      await toDay(days);
      await round(tenant);
      await expectPaidBack(tenant, [REST]);
    },
  );

  it('an open invoice becomes void, at Stripe too, and nothing is tried', async () => {
    const { tenant } = await withUnpaid();
    await close(tenant);
    await round(tenant);
    expect((await chargesOf(tenant.db)).map(({ state, tries }) => [state, tries])).toEqual([
      ['paid', 1],
      ['void', 1],
    ]);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    await toDay(7);
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
  });

  it('a first charge nobody paid becomes void, and nothing is due back', async () => {
    const tenant = await rig.tenant();
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
    expect(await set(tenant, B100)).toMatchObject({ paid: false });
    await close(tenant);
    await round(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    for (const day of [7, 8]) {
      await toDay(day);
      await round(tenant);
    }
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: null });
    expect(moneyBackAt(rig, tenant.customer)).toEqual({ refunds: [], notes: [] });
  });

  it.each([
    ['before the run reads it', false, 7],
    // Money that comes after the end has the day of every late payment: 30 days later.
    ['after it was read, so that only the void finds it', true, 30],
  ])(
    'an invoice paid meanwhile, %s, is booked and goes back with the rest',
    async (_what, isRead, days) => {
      const { tenant, invoiceId } = await withUnpaid();
      const raise = (await chargesOf(tenant.db)).at(-1)?.id as string;
      if (isRead) await change(tenant.db, (tx) => saveCharge(tx, raise, { syncedAt: rig.now() }));
      await close(tenant);
      await rig.control(`/mock/invoices/${invoiceId}/pay`);
      await round(tenant);
      expect((await receivedOf(tenant.db))[0]).toBe(2 * REST);
      expect(await fundingOf(tenant.db)).toMatchObject({
        renew: false,
        budgetMinor: null,
        refundAfter: inDays(days),
      });
      await toDay(days);
      await round(tenant);
      await expectPaidBack(tenant, [REST, REST]);
    },
  );

  it('spending is waited for, as after any stop', async () => {
    const tenant = await started();
    const spent = (day: string, spendMinor: number) =>
      change(tenant.db, (tx) =>
        bookSpend(tx, { accountId: 'act_1', day, spendMinor, currency: 'EUR' }),
      );
    await spent('2026-12-08', 2_000);
    await close(tenant);
    await round(tenant);
    await toDay(8);
    await round(tenant);
    expect(await refundRows(tenant.db)).toEqual([]);
    for (const day of ['2026-12-09', '2026-12-10', '2026-12-11']) await spent(day, 0);
    await round(tenant);
    await expectPaidBack(tenant, [REST - 2_000]);
  });

  it('a workspace that is open keeps its budget', async () => {
    const open = await started();
    expect(await round(open)).toEqual({ [FUNDS_JOB]: ['done'], [CLOSEOUT_JOB]: ['done'] });
    expect(await fundingOf(open.db)).toMatchObject({ renew: true, budgetMinor: B100 });
    expect(await endedBy(open)).toEqual([]);
  });

  it('a tenant that never used advertising: nothing is written', async () => {
    const tenant = await rig.tenant();
    await close(tenant);
    const before = await stateOf(tenant);
    await round(tenant);
    expect(await stateOf(tenant)).toEqual(before);
    expect(await endedBy(tenant)).toEqual([]);
  });
});

describe('a workspace that is opened again', () => {
  it('collection stays ended until a budget is set again, which takes what is left into account', async () => {
    const tenant = await started();
    await close(tenant);
    await round(tenant);
    await reopen(tenant);
    await toDay(1);
    await round(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: inDays(7) });
    expect(await invoicesAt(rig.stripe, tenant.customer)).toHaveLength(1);
    // The money of the first charge is still there: only what is missing is charged, here nothing.
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    expect((await receivedOf(tenant.db))[0]).toBe(REST);
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: true,
      stoppedAt: null,
      refundAfter: null,
    });
    await toDay(7);
    await round(tenant);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(await leftOf(tenant.db)).toBe(REST);
  });

  it('after the money went back a budget is charged anew, once', async () => {
    const tenant = await started();
    await close(tenant);
    await round(tenant);
    await toDay(7);
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
    await reopen(tenant);
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    // 15 of 31 days are left on 17 December.
    expect(await leftOf(tenant.db)).toBe(15_000);
    await round(tenant);
    expect(await leftOf(tenant.db)).toBe(15_000);
    expect(await refundRows(tenant.db)).toHaveLength(1);
  });

  it('opened, and a budget set, while the run is about to end collection: the order stands', async () => {
    const tenant = await started();
    await close(tenant);
    let asked = 0;
    // The second question of the run is the one of the end: closed still, and then all of it happens.
    const platform = Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => {
        const runtime = await platformApi().tenant_runtime(id);
        asked += 1;
        if (asked === 2) {
          await reopen(tenant);
          await toDay(0, 60);
          expect(await set(tenant, B200)).toMatchObject({ paid: true });
        }
        return runtime;
      },
    });
    const deps: FundsDeps = { ...rig.deps(), platform };
    await runCloseout({ ...jobContext(tenant.db), job: CLOSEOUT_JOB }, deps);
    expect(asked).toBeGreaterThanOrEqual(2);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: B200 });
    expect(await endsOf(tenant)).toBe(0);
  });
});

describe('beside staff and a deletion', () => {
  const staff = () => ({ userId: null, staffId: newId(), requestId: newId() });
  /** Closed, collection ended by the job, and the day has come. */
  async function due() {
    const tenant = await started();
    await close(tenant);
    await round(tenant);
    await toDay(7);
    return tenant;
  }

  it('staff pay back after collection ended, and are refused before', async () => {
    const tenant = await started();
    await close(tenant);
    await round(tenant);
    await toDay(6);
    await expect(staffRefund(tenant.db, staff(), rig.deps())).rejects.toMatchObject({
      code: 'spend_open',
    });
    await toDay(7);
    await staffRefund(tenant.db, staff(), rig.deps());
    await expectPaidBack(tenant, [REST]);
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
  });

  it('staff and the job at the same moment: once', async () => {
    const tenant = await due();
    await Promise.all([round(tenant), staffRefund(tenant.db, staff(), rig.deps())]);
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
  });

  it.each(['refund_booked', 'credit_note'] as const)(
    'the job runs while staff are at %s: once',
    async (point) => {
      const tenant = await due();
      await whileAt(
        point,
        (at) => staffRefund(tenant.db, staff(), rig.deps(at)),
        () => round(tenant),
      );
      await round(tenant);
      await expectPaidBack(tenant, [REST]);
    },
  );

  it('the job and the settling of a deletion at the same moment: one end, one refund', async () => {
    const tenant = await started();
    await close(tenant);
    const settle = () => settleFundsForDeletion(tenant.tenantId, rig.deps()).catch(() => {});
    await Promise.all([round(tenant), settle()]);
    expect(await fundingOf(tenant.db)).toMatchObject({ stoppedAt: START, refundAfter: inDays(7) });
    await toDay(7);
    await Promise.all([round(tenant), settle()]);
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
  });

  it('once a deletion began to remove rows no job comes', async () => {
    const tenant = await due();
    await plantDeletion(tenant.tenantId, 'running', LINE);
    expect(await round(tenant)).toEqual({});
    expect(await refundRows(tenant.db)).toEqual([]);
    await dropDeletions(tenant.tenantId);
    // Over again: the next round pays back.
    await round(tenant);
    await expectPaidBack(tenant, [REST]);
  });

  it('a deletion that closes the database while the run asks Stripe: a quiet end, and nothing moved', async () => {
    const { tenant } = await withUnpaid();
    await toDay(1);
    await close(tenant);
    const job = jobByName(CLOSEOUT_JOB);
    if (!job) throw new Error('the job is not registered');
    let reads = 0;
    const stripe = withCall(rig.stripe, 'invoices.retrieve', async (call, args) => {
      const answer = await call(...args);
      reads += 1;
      if (reads === 1) {
        await plantDeletion(tenant.tenantId, 'running', LINE);
        await closeTenantToChanges(tenant.tenantId);
      }
      return answer;
    });
    vi.spyOn(job, 'handler').mockImplementation((ctx) =>
      runCloseout(ctx, { ...rig.deps(), stripe }),
    );
    expect(await round(tenant)).toEqual({ [CLOSEOUT_JOB]: ['skipped'] });
    expect(reads).toBeGreaterThan(0);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, stoppedAt: null });
    expect(moneyBackAt(rig, tenant.customer)).toEqual({ refunds: [], notes: [] });
    await dropDeletions(tenant.tenantId);
  });
});
