// T11AS08: the job `lifecycle.sweep` (docs/design/part-11.md 2.8), run through `lifecycleSweepRun`
// with the context the runner gives. A run deletes, in batches of 1,000 within its time, rows of
// the old outbox older than 14 days that are processed or failed (`attempts >= 10`) and rows of
// `jobs_done` older than 15 days whose event is in neither outbox table; it keeps everything else.
// Each batch that deleted rows is one commit (audit `lifecycle.sweep`, event `lifecycle.swept`
// with the counts); a run with nothing to sweep writes no audit row and no event; `again` while
// rows remain. Another tenant's rows are never touched. Under `pnpm test:logs-v2` the commits
// write to the v2 tables; the counts below read both.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { configureJobs, type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UNITS_EXPIRE_BATCH } from '../../src/automations/retention.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  LIFECYCLE_SWEEP_JOB,
  lifecycleSweepRun,
  SWEEP_BATCH,
} from '../../src/jobs/lifecycle-sweep.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

let t: TestTenant;
let other: TestTenant;

/** The context of one run, as the runner gives it; its commits through commitChange. */
function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: LIFECYCLE_SWEEP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${LIFECYCLE_SWEEP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

/** Runs `sql` in the tenant as the admin role, committed. */
async function inTenant<T>(tt: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', tt.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tt.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as T[];
  });
}

interface OldRow {
  ageDays: number;
  attempts?: number;
  processed: boolean;
}
/** Rows of the old outbox; their ids. */
async function oldOutbox(tt: TestTenant, rows: OldRow[]): Promise<string[]> {
  const ids = rows.map(() => newId());
  await inTenant(
    tt,
    `insert into tenant.outbox (tenant_id, id, topic, payload, created_at, available_at, attempts, processed_at)
     select $1::uuid, r.id, 'sweeptest.x', '{}'::jsonb, r.at, r.at, r.attempts,
            case when r.processed then r.at end
       from unnest($2::uuid[], $3::timestamptz[], $4::int[], $5::boolean[]) as r(id, at, attempts, processed)`,
    [
      tt.tenantId,
      ids,
      rows.map((r) => ago(r.ageDays)),
      rows.map((r) => r.attempts ?? 0),
      rows.map((r) => r.processed),
    ],
  );
  return ids;
}
/** Rows of jobs_done for `outboxIds`, done `ageDays` ago. */
async function jobsDone(tt: TestTenant, outboxIds: string[], ageDays: number): Promise<void> {
  await inTenant(
    tt,
    `insert into tenant.jobs_done (tenant_id, outbox_id, job, done_at)
     select $1::uuid, i, 'sweeptest.job', $3::timestamptz from unnest($2::uuid[]) as i`,
    [tt.tenantId, outboxIds, ago(ageDays)],
  );
}
/**
 * The statistics of the two tables, taken now. Beside other files the server may have taken them
 * a moment before this tenant's rows were written: the planner then expects none of them and
 * compares every row of one table with every row of the other, past the transaction's 10 s limit.
 */
const takeStatistics = (): Promise<void> =>
  withConn('migrator', t.target, async (c) => {
    await c.query('analyze tenant.outbox, tenant.jobs_done');
  });
/** One row of outbox_v2 (today's part); its id. */
async function v2Event(tt: TestTenant): Promise<string> {
  const id = newId();
  await inTenant(
    tt,
    `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, processed_at)
     values ($1::uuid, $2::uuid, 'sweeptest.x', '{}'::jsonb, now())`,
    [tt.tenantId, id],
  );
  return id;
}

const outboxIds = async (tt: TestTenant) =>
  (
    await inTenant<{ id: string }>(
      tt,
      `select id::text as id from tenant.outbox where topic = 'sweeptest.x'`,
    )
  )
    .map((r) => r.id)
    .sort();
const doneIds = async (tt: TestTenant) =>
  (
    await inTenant<{ id: string }>(
      tt,
      `select outbox_id::text as id from tenant.jobs_done where job = 'sweeptest.job'`,
    )
  )
    .map((r) => r.id)
    .sort();
/** The audit details of the sweep's commits, in both audit tables, oldest first. */
const audits = (tt: TestTenant) =>
  inTenant<{ detail: unknown }>(
    tt,
    `select detail from (select id, detail from tenant.audit_log where action = 'lifecycle.sweep'
                         union all
                         select id, detail from tenant.audit_log_v2 where action = 'lifecycle.sweep') a
      order by id`,
  );
/** The payloads of the sweep's events, in both outbox tables, oldest first. */
const events = (tt: TestTenant) =>
  inTenant<{ payload: unknown }>(
    tt,
    `select payload from (select id, payload from tenant.outbox where topic = 'lifecycle.swept'
                          union all
                          select id, payload from tenant.outbox_v2 where topic = 'lifecycle.swept') e
      order by id`,
  );
/** Removes the rows of this file's topics (the old outbox, jobs_done). */
const clear = async (tt: TestTenant) => {
  await inTenant(tt, `delete from tenant.jobs_done where job = 'sweeptest.job'`);
  await inTenant(tt, `delete from tenant.outbox where topic = 'sweeptest.x'`);
};

beforeAll(async () => {
  t = await createTestTenant();
  other = await createTestTenant();
}, 60_000);

afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
  if (other) await purgeTenant(other.tenantId);
}, 30_000);

describe('lifecycle.sweep', () => {
  it('is registered on queue bulk with feature core and a daily schedule', () => {
    resetJobs();
    registerServerJobs();
    const job = jobByName(LIFECYCLE_SWEEP_JOB);
    expect(job?.queue).toBe('bulk');
    expect(job?.feature).toBe('core');
    const schedule = registeredSchedules().find((s) => s.name === LIFECYCLE_SWEEP_JOB);
    expect(schedule?.everySeconds).toBe(86400);
    resetJobs();
  });

  it('deletes only what is old and done; keeps the rest and every row of another tenant', async () => {
    const plant = async (tt: TestTenant) => {
      const [processed, failed, pending, recent] = await oldOutbox(tt, [
        { ageDays: 20, processed: true },
        { ageDays: 20, attempts: 10, processed: false },
        { ageDays: 20, attempts: 3, processed: false },
        { ageDays: 2, processed: true },
      ]);
      const gone = newId();
      const recentGone = newId();
      const inV2 = await v2Event(tt);
      await jobsDone(tt, [gone, inV2, pending as string], 20);
      await jobsDone(tt, [recentGone], 2);
      return { processed, failed, pending, recent, gone, recentGone, inV2 };
    };
    const mine = await plant(t);
    await plant(other);
    const otherBefore = { outbox: await outboxIds(other), done: await doneIds(other) };
    const auditsBefore = (await audits(t)).length;

    const result = await lifecycleSweepRun(runContext(t.tenantId));
    expect(result).toBeUndefined();
    expect(await outboxIds(t)).toEqual([mine.pending, mine.recent].sort());
    expect(await doneIds(t)).toEqual([mine.inV2, mine.pending, mine.recentGone].sort());
    const written = (await audits(t)).slice(auditsBefore);
    expect(written.map((a) => a.detail)).toEqual([{ outbox: 2, jobsDone: 1 }]);
    expect((await events(t)).map((e) => e.payload)).toEqual([{ outbox: 2, jobsDone: 1 }]);

    // The other tenant's rows are all there.
    expect({ outbox: await outboxIds(other), done: await doneIds(other) }).toEqual(otherBefore);
    expect(await audits(other)).toEqual([]);

    // Nothing left to sweep: no audit row, no event.
    expect(await lifecycleSweepRun(runContext(t.tenantId))).toBeUndefined();
    expect((await audits(t)).length).toBe(auditsBefore + 1);
    expect(await events(t)).toHaveLength(1);
    await clear(t);
    await clear(other);
  }, 60_000);

  it('a jobs_done row freed by the outbox delete goes in the same batch', async () => {
    const [processed] = await oldOutbox(t, [{ ageDays: 20, processed: true }]);
    await jobsDone(t, [processed as string], 20);
    const auditsBefore = (await audits(t)).length;
    expect(await lifecycleSweepRun(runContext(t.tenantId))).toBeUndefined();
    expect(await outboxIds(t)).toEqual([]);
    expect(await doneIds(t)).toEqual([]);
    expect((await audits(t)).slice(auditsBefore).map((a) => a.detail)).toEqual([
      { outbox: 1, jobsDone: 1 },
    ]);
    await clear(t);
  }, 60_000);

  it('2,500 sweepable rows take three batches and again twice', async () => {
    const outbox = await oldOutbox(
      t,
      Array.from({ length: 1500 }, () => ({ ageDays: 15, processed: true })),
    );
    await jobsDone(
      t,
      Array.from({ length: 1000 }, () => newId()),
      16,
    );
    await takeStatistics();
    const auditsBefore = (await audits(t)).length;
    const results = [];
    // A budget of 0: one batch per run.
    for (let i = 0; i < 4; i++) {
      results.push(await lifecycleSweepRun(runContext(t.tenantId), { budgetMs: 0 }));
    }
    expect(results).toEqual([
      { again: { afterSeconds: 1 } },
      { again: { afterSeconds: 1 } },
      undefined,
      undefined,
    ]);
    const details = (await audits(t)).slice(auditsBefore).map((a) => a.detail);
    expect(details).toEqual([
      { outbox: SWEEP_BATCH, jobsDone: 0 },
      { outbox: 500, jobsDone: 500 },
      { outbox: 0, jobsDone: 500 },
    ]);
    expect(outbox).toHaveLength(1500);
    expect(await outboxIds(t)).toEqual([]);
    expect(await doneIds(t)).toEqual([]);

    // With its own time, one run takes every batch.
    await oldOutbox(
      t,
      Array.from({ length: 2500 }, () => ({ ageDays: 15, processed: true })),
    );
    await takeStatistics();
    const before = (await audits(t)).length;
    expect(await lifecycleSweepRun(runContext(t.tenantId))).toBeUndefined();
    expect((await audits(t)).length - before).toBe(3);
    expect(await outboxIds(t)).toEqual([]);
  }, 120_000);
});

// TSI1S07: the units of automations go 180 days after they began, after the logs, in the same time.
describe('lifecycle.sweep and the units of automations', () => {
  /** `count` units that began `ageDays` ago, written just now. */
  const plantUnits = (tt: TestTenant, key: string, ageDays: number, count = 1) =>
    inTenant(
      tt,
      `insert into tenant.automation_units (tenant_id, key, unit, number, runs, began_at)
       select $1::uuid, $2, 'd' || $3::text || '-' || n, 1, 1, $4::timestamptz
         from generate_series(1, $5::int) n`,
      [tt.tenantId, key, String(ageDays), ago(ageDays), count],
    );
  const unitsLeft = async (tt: TestTenant) =>
    (
      await inTenant<{ name: string }>(
        tt,
        `select key || ' ' || unit as name from tenant.automation_units order by 1`,
      )
    ).map((r) => r.name);
  const expired = async (tt: TestTenant) => {
    const audit = await inTenant<{ detail: unknown }>(
      tt,
      `select detail from (select id, action, detail from tenant.audit_log
                           union all select id, action, detail from tenant.audit_log_v2) a
        where action = 'automations.units.expire' order by id`,
    );
    const sent = await inTenant<{ payload: unknown }>(
      tt,
      `select payload from (select id, topic, payload from tenant.outbox
                            union all select id, topic, payload from tenant.outbox_v2) e
        where topic = 'automations.units.expired' order by id`,
    );
    expect(sent.map((e) => e.payload)).toEqual(audit.map((a) => a.detail));
    return audit.map((a) => a.detail);
  };

  it('deletes those older than 180 days, also of an automation nobody knows, in a change of its own', async () => {
    const [mine, theirs] = [await createTestTenant(), await createTestTenant()];
    for (const tt of [mine, theirs]) {
      await plantUnits(tt, 'sweep.one', 181);
      await plantUnits(tt, 'sweep.one', 179);
      await plantUnits(tt, 'sweep.two', 400);
    }
    await oldOutbox(mine, [{ ageDays: 20, processed: true }]);
    expect(await lifecycleSweepRun(runContext(mine.tenantId))).toBeUndefined();
    expect(await unitsLeft(mine)).toEqual(['sweep.one d179-1']);
    expect(await expired(mine)).toEqual([{ units: 2 }]);
    expect((await audits(mine)).map((a) => a.detail)).toEqual([{ outbox: 1, jobsDone: 0 }]);
    expect(await unitsLeft(theirs)).toHaveLength(3);

    // Nothing left: nothing is written. Two days later on the clock the last one goes.
    expect(await lifecycleSweepRun(runContext(mine.tenantId))).toBeUndefined();
    expect(await expired(mine)).toHaveLength(1);
    const now = new Date(Date.now() + 2 * DAY);
    expect(await lifecycleSweepRun(runContext(mine.tenantId), { now })).toBeUndefined();
    expect(await unitsLeft(mine)).toEqual([]);
  }, 60_000);

  it('takes 1,000 per change, after the logs, and again when the time is up', async () => {
    const mine = await createTestTenant();
    await plantUnits(mine, 'sweep.one', 200, UNITS_EXPIRE_BATCH + 500);
    await oldOutbox(
      mine,
      Array.from({ length: SWEEP_BATCH }, () => ({ ageDays: 15, processed: true })),
    );
    const again = { again: { afterSeconds: 1 } };
    const run = () => lifecycleSweepRun(runContext(mine.tenantId), { budgetMs: 0 });
    expect(await run()).toEqual(again);
    expect(await expired(mine)).toEqual([]);
    expect(await run()).toEqual(again);
    expect(await run()).toBeUndefined();
    expect(await expired(mine)).toEqual([{ units: UNITS_EXPIRE_BATCH }, { units: 500 }]);
    expect(await unitsLeft(mine)).toEqual([]);
  }, 60_000);
});
