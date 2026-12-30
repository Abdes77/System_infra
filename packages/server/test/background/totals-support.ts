// What the tests of `totals.sync`, `totals.check` and `totals.plan` share (track TS9B): tenants with and without
// the feature `totals.rollups`, the jobs with the sample schema and a slice a test can shorten, runs
// started by an event, and a scratch queue on which a test runs a tenant's loop step by step.
import { commitChange, getTenantDb, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { QueueJob } from '@erp/db/queue';
import { createTestTenant, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { jobEvent, type RunOutcome, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type RecordStore, type RecordTypeDef } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll } from 'vitest';
import { ACTOR, inChange, sampleType } from '../../../records/test/rollup/support.ts';
import { registerServerJobs } from '../../src/index.ts';
import { registerTotalsCheckJob, type TotalsCheckOptions } from '../../src/jobs/totals-check.ts';
import { registerTotalsPlanJob } from '../../src/jobs/totals-plan.ts';
import {
  registerTotalsSyncJob,
  type TotalsRun,
  type TotalsSyncOptions,
} from '../../src/jobs/totals-sync.ts';
import type { PlanTenantOptions } from '../../src/totals/plan-tenant.ts';
import { dropTenants } from './records-index-fill-support.ts';

export const TYPE: RecordTypeDef = sampleType('json');

/** Read at every run: a test shortens the slice or moves the clock, and puts it back. */
export const seams: TotalsSyncOptions & TotalsCheckOptions & PlanTenantOptions = {};
/** Every run of `totals.sync` in this file, in order. */
export const runs: TotalsRun[] = [];

const suffix = newId().replaceAll('-', '').slice(-12);
const PLANS = { on: `totalson${suffix}`, off: `totalsoff${suffix}` };
const tenants: string[] = [];

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Registers the jobs and the two plans before the file's tests, and removes the tenants after. */
export function totalsJobs(): void {
  beforeAll(async () => {
    resetJobs();
    seams.schemaOf = async () => ({ types: [TYPE] });
    seams.onRun = (run) => void runs.push(run);
    // The test's options first; `registerServerJobs()` keeps these definitions.
    registerTotalsSyncJob(seams);
    registerTotalsCheckJob(seams);
    registerTotalsPlanJob(seams);
    registerServerJobs();
    for (const [plan, features] of [
      [PLANS.on, ['core', 'totals.rollups']],
      [PLANS.off, ['core']],
    ] as const) {
      await platformSql('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      for (const key of features) {
        await platformSql(
          'insert into platform.features (key) values ($1) on conflict do nothing',
          [key],
        );
        await platformSql(
          'insert into platform.plan_features (plan_key, feature_key) values ($1, $2)',
          [plan, key],
        );
      }
    }
  }, 60_000);
  afterAll(async () => {
    await closeJobsHarness();
    await dropTenants(tenants);
    resetJobs();
  }, 120_000);
}

export async function tenantWith(key: 'on' | 'off'): Promise<TenantDb> {
  const { tenantId } = await createTestTenant({ planKey: PLANS[key] });
  tenants.push(tenantId);
  return getTenantDb(tenantId);
}

/** Gives a tenant the feature `totals.rollups`, or takes it away. */
export const setKey = (db: TenantDb, key: 'on' | 'off') =>
  platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
    db.tenantId,
    PLANS[key],
  ]);

export const storeOf = (db: TenantDb): RecordStore =>
  createRecordStore({ db, schema: { types: [TYPE] }, policy: systemPolicy(), actor: ACTOR });

/** Runs `job` once, started by an event of the tenant; the event's id and what the runs ended with. */
export async function runByEvent(
  db: TenantDb,
  job: string,
): Promise<{ event: string; outcomes: RunOutcome[] }> {
  await commitChange(db, {
    actor: ACTOR,
    action: 'totalstest.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(job, {})],
  });
  const ran = (await runJobsUntilIdle({ tenantIds: [db.tenantId] })).filter((r) => r.job === job);
  return { event: String(ran[0]?.ref), outcomes: ran.map((r) => r.outcome) };
}

/** The details of the tenant's audit rows of `action`, oldest first. */
export async function auditOf(db: TenantDb, action: string): Promise<Record<string, number>[]> {
  const rows = await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const found = await c.query<{ detail: Record<string, number> }>(
      `select detail from (
         select at, id, detail from tenant.audit_log where action = $1
          union all select at, id, detail from tenant.audit_log_v2 where action = $1) a
        order by at, id`,
      [action],
    );
    await c.query('rollback');
    return found;
  });
  return rows.map((r) => r.detail);
}

/** Changes stored data by hand, as a fault would. `$1` is the tenant, `$2` the rollup. */
export const spoil = (db: TenantDb, id: string, sql: string) =>
  inChange(db, (tx) => tx.query(sql, [tx.tenantId, id]));

/** A waiting job of the scratch queue: the number of its key and its delay when it was queued. */
export interface Waiting {
  id: string;
  n: number;
  delay: number;
}

/** A scratch queue on which the test runs one job of a tenant step by step, without the delays. */
export function loopQueue(job: string) {
  let scratch: ScratchQueue;
  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0 });
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);
  const sql = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query<T>(text.replaceAll('JOBS', `${scratch.schema}.job`), params),
    );
  const data = (db: TenantDb, n: number) => ({
    v: 1 as const,
    job,
    tenantId: db.tenantId,
    ref: null,
    n,
  });

  const waiting = async (db: TenantDb): Promise<Waiting[]> =>
    (
      await sql<{ id: string; n: number; delay: number }>(
        `select id::text as id, (data ->> 'n')::int as n,
                round(extract(epoch from start_after - created_on))::int as delay
           from JOBS where name = 'bulk' and state in ('created', 'retry')
            and data ->> 'tenantId' = $1 and data ->> 'job' = $2 order by start_after, id`,
        [db.tenantId, job],
      )
    ).map((r) => ({ id: r.id, n: Number(r.n), delay: Math.max(0, Number(r.delay)) }));

  /**
   * The waiting job as if fetched, its delay not waited for: another tenant's job is never taken
   * instead, and a second one of the tenant can run beside the first (a real fetch gives one).
   */
  const take = async (db: TenantDb, n: number): Promise<QueueJob> => {
    const [row] = await sql<{ id: string; created_on: Date }>(
      `update JOBS set state = 'active', started_on = now()
        where name = 'bulk' and state = 'created' and data ->> 'tenantId' = $1
          and (data ->> 'n')::int = $2 returning id::text as id, created_on`,
      [db.tenantId, n],
    );
    if (!row) throw new Error(`no waiting job ${n}`);
    return {
      id: row.id,
      queue: 'bulk',
      data: data(db, n) as unknown as Json,
      attempt: 1,
      lastAttempt: false,
      createdOn: new Date(row.created_on),
    } as QueueJob;
  };

  return {
    get scratch() {
      return scratch;
    },
    waiting,
    /** Queues the job as a schedule does (`n` 0); null when its key is taken. */
    start: (db: TenantDb, n = 0) => scratch.queue.send('bulk', data(db, n)),
    take,
    run: (fetched: QueueJob): Promise<RunOutcome> => runJob(fetched, { queue: scratch.queue }),
    /** Runs the tenant's next waiting job, whose delay is not waited for; null without one. */
    async next(db: TenantDb): Promise<{ outcome: RunOutcome; ms: number; delay: number } | null> {
      const [first] = await waiting(db);
      if (!first) return null;
      const fetched = await take(db, first.n);
      const began = Date.now();
      const outcome = await runJob(fetched, { queue: scratch.queue });
      return { outcome, ms: Date.now() - began, delay: first.delay };
    },
  };
}
