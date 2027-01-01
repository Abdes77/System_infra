// The jobs that keep an error of one item and go on with the others (TS6D, merge 7; docs/design/
// part-30.md 2.21, Q30.56): when the database of the tenant refuses them because it is being moved,
// they end at once with that refusal, so that the runner queues them again without an attempt and
// tells nobody. The queue gives a job one attempt only: a refusal that used it would fail the job.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import {
  configureJobs,
  defineJob,
  type JobContext,
  type JobResult,
  type RunOutcome,
  runJob,
} from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureInvoice } from '../../src/advertising/funds/invoice.ts';
import { runCloseout, runFunds } from '../../src/advertising/funds/job.ts';
import {
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
} from '../../src/automations/index.ts';
import { automationsResultsRun } from '../../src/automations/results-job.ts';
import { sweepRun } from '../../src/personal/sweep.ts';
import {
  agreedTenant,
  chargesOf,
  claimedCharge,
  dueCharge,
  type FundsRig,
  type FundsTenant,
  fund,
  fundsRig,
  switchOff,
  withCall,
} from '../advertising/funds/support.ts';
import { planted, ZERO } from '../automations/support.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import {
  daysAgo,
  leaver,
  NOW,
  seedUsers,
  stateOf,
  sweepTenant,
  thingsPart,
} from '../personal/sweep-support.ts';
import { setHosting } from './support.ts';

let scratch: ScratchQueue;
let rig: FundsRig;
let errors: string[] = [];
const reported = vi.fn();
const refused = new Set<string>();

beforeAll(async () => {
  scratch = await scratchQueue({ retryLimit: 0, retryDelay: 0 });
  rig = await fundsRig();
}, 60_000);
afterAll(async () => {
  await rig?.close();
  await scratch?.drop();
  await closeConnections();
}, 60_000);
beforeEach(() => {
  errors = [];
  reported.mockReset();
  configureJobs({ report: reported });
  for (const name of ['log', 'warn'] as const) vi.spyOn(console, name).mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args.map(String).join(' '));
  });
});
afterEach(async () => {
  for (const tenantId of refused) await setHosting(tenantId, null);
  refused.clear();
  vi.restoreAllMocks();
  resetJobs();
  configureJobs({});
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
});

/** A job of the tenant that waits in the queue, and what a worker does with it. */
async function jobOf(tenantId: string, handler: (ctx: JobContext) => Promise<JobResult>) {
  const queue: Queue = scratch.queue;
  let runs = 0;
  const { name: job } = defineJob({
    name: `movingtest.${newId().replaceAll('-', '')}`,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => {
      runs += 1;
      return handler(ctx);
    },
  });
  await queue.send('bulk', { v: 1, job, tenantId, ref: null, n: 0 });
  return {
    runs: () => runs,
    /** Runs it now, whenever it was to begin; it must be there, with its one attempt unused. */
    async next(): Promise<RunOutcome> {
      await withConn('migrator', 'tenant', (c) =>
        c.query(
          `update ${scratch.schema}.job set start_after = now() - interval '1 second'
            where data ->> 'tenantId' = $1 and state < 'active'`,
          [tenantId],
        ),
      );
      const [found] = await queue.fetch('bulk', { batchSize: 1, tenantIds: [tenantId] });
      if (!found) throw new Error('no job waits');
      expect([found.attempt, found.lastAttempt]).toEqual([1, true]);
      return runJob(found, { queue, timeLimitMs: 60_000 });
    },
    /** The seconds until each of its waiting jobs begins. */
    waits: () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query<{ seconds: number }>(
          `select extract(epoch from start_after - now())::float8 as seconds
             from ${scratch.schema}.job
            where data ->> 'tenantId' = $1 and state < 'active' and name <> 'dead'`,
          [tenantId],
        ),
      ),
  };
}

/**
 * In the read-only window: `handler` ends with the refusal and waits 30 seconds, its handler is not
 * run again while the runner knows of the refusal, and nobody is told. Then the window ends.
 */
async function expectWaits(
  tenantId: string,
  handler: (ctx: JobContext) => Promise<JobResult>,
  untouched: () => Promise<unknown> | unknown,
): Promise<void> {
  const job = await jobOf(tenantId, handler);
  refused.add(tenantId);
  await setHosting(tenantId, 'read_only');
  const before = await untouched();
  for (let look = 0; look < 3; look += 1) {
    expect(await job.next()).toBe('again');
    const [wait, ...more] = await job.waits();
    expect(more).toEqual([]);
    expect(wait?.seconds).toBeGreaterThan(25);
    expect(wait?.seconds).toBeLessThanOrEqual(30);
  }
  expect(job.runs()).toBe(1);
  expect(await untouched()).toEqual(before);
  await setHosting(tenantId, null);
  expect(await job.next()).toBe('done');
  expect(job.runs()).toBe(2);
  expect(errors).toEqual([]);
  expect(reported).not.toHaveBeenCalled();
}

describe('the jobs of advertising money', () => {
  /** The client, whose calls to Stripe that the job makes are counted by name. */
  function counted(stripe: Stripe, calls: string[]): Stripe {
    const paths = [
      'invoices.create',
      'invoices.retrieve',
      'invoices.pay',
      'invoices.voidInvoice',
      'invoiceItems.create',
      'paymentMethods.list',
      'creditNotes.list',
      'refunds.list',
      'customers.retrieve',
      'subscriptions.retrieve',
    ] as const;
    return paths.reduce(
      (client, path) =>
        withCall(client, path, (call, args) => {
          calls.push(path);
          return call(...args);
        }),
      stripe,
    );
  }
  const stateOf = async ({ db }: FundsTenant) => (await chargesOf(db)).map(({ state }) => state);

  it('advertising.funds with a charge that is due: Stripe is not called in the window', async () => {
    const tenant = await agreedTenant(rig);
    await dueCharge(tenant, rig.now());
    const calls: string[] = [];
    const deps = { ...rig.deps(), stripe: counted(rig.stripe, calls) };
    await expectWaits(
      tenant.tenantId,
      (ctx) => runFunds(ctx, deps),
      async () => [[...calls], await chargesOf(tenant.db)],
    );
    expect(calls).toContain('invoices.pay');
    expect(await stateOf(tenant)).toEqual(['paid']);
  });

  it('advertising.funds with two open invoices: the refusal of the first ends the run', async () => {
    const tenant = await rig.tenant();
    await fund(tenant.db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
    for (const purpose of ['first', 'raise'] as const) {
      const charge = await claimedCharge(tenant, rig.now(), { purpose });
      await ensureInvoice(tenant.db, charge, rig.deps());
    }
    const read: unknown[] = [];
    const stripe = withCall(rig.stripe, 'invoices.retrieve', (call, args) => {
      read.push(args[0]);
      return call(...args);
    });
    const job = await jobOf(tenant.tenantId, (ctx) => runFunds(ctx, { ...rig.deps(), stripe }));
    refused.add(tenant.tenantId);
    await setHosting(tenant.tenantId, 'read_only');
    for (let look = 0; look < 3; look += 1) expect(await job.next()).toBe('again');
    expect(new Set(read).size).toBe(1);
    expect(job.runs()).toBe(1);
    expect(errors).toEqual([]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('advertising.funds-closeout with an unpaid charge: Stripe is not called in the window', async () => {
    const tenant = await rig.tenant();
    await dueCharge(tenant, rig.now());
    await switchOff(tenant);
    const calls: string[] = [];
    const deps = { ...rig.deps(), stripe: counted(rig.stripe, calls) };
    await expectWaits(
      tenant.tenantId,
      (ctx) => runCloseout(ctx, deps),
      async () => [[...calls], await chargesOf(tenant.db)],
    );
    expect(await stateOf(tenant)).toEqual(['void']);
  });
});

describe('automations.results', () => {
  it('with a figure that is due', async () => {
    const { tenantId } = await createTestTenant();
    await grantFeatures(tenantId, ['core']);
    const { key } = await planted(async (_db, units) =>
      units.flatMap((unit) => unit.due.map((figure) => ({ unit, figure, value: 1 }))),
    );
    const db = getTenantDb(tenantId);
    await inChange(db, (tx) =>
      tx.query(
        `insert into tenant.automation_units
           (tenant_id, key, unit, number, trial_id, runs, began_at, updated_at)
         values ($1::uuid, $2, 'u1', 1, $3::uuid, 1, now() - interval '30 hours',
                 now() - interval '30 hours')`,
        [tx.tenantId, key, ZERO],
      ),
    );
    const figures = () =>
      db.read((tx) =>
        tx.query<{ figures: object }>(
          'select figures from tenant.automation_units where tenant_id = $1::uuid',
          [tx.tenantId],
        ),
      );
    await expectWaits(tenantId, (ctx) => automationsResultsRun(ctx), figures);
    expect(await figures()).toMatchObject([{ figures: { opened: { value: 1 } } }]);
  });
});

describe('personal.sweep', () => {
  it('with a part that has something to delete', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member], { things: ['kept', 'lost'] });
    await expectWaits(
      t.tenantId,
      (ctx) => sweepRun(ctx, { now: NOW, parts: [thingsPart()] }),
      () => stateOf(t),
    );
    expect(await stateOf(t)).toMatchObject({ [t.member]: { things: ['kept'] } });
  });

  it('with a user to be forgotten', async () => {
    const t = await sweepTenant();
    const gone = await leaver(t, { goneSince: daysAgo(31), things: ['a', 'b'] });
    await expectWaits(
      t.tenantId,
      (ctx) => sweepRun(ctx, { now: NOW, parts: [thingsPart()] }),
      () => stateOf(t),
    );
    expect(await stateOf(t)).not.toHaveProperty(gone);
  });
});
