// Review G (autobuild/reviews/chain-f/G-concurrency.md), finding G3: a computed field whose
// `formula.recalc` job failed for good OUTSIDE its handler stayed `filling` for ever, and
// `formulas.retry` takes a `failed` field only. The job's own `failed` (`@erp/jobs` `failed.ts`)
// sets the field `failed`; a job killed with no runner at all is queued again by the daily run of
// `formula.reconcile` (`requeueLostRecalcs`).
import { failEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { jobByName, registeredSchedules, runFailedHook, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const outage = vi.hoisted(() => ({ on: false }));
vi.mock('@erp/db', async (orig) => {
  const real = await orig<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...a: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...a), {
        get: (t, k) =>
          outage.on && k === 'tenant_runtime'
            ? async () => {
                throw Object.assign(new Error('platform down'), { code: 'ECONNREFUSED' });
              }
            : Reflect.get(t, k),
      }),
  };
});

import { FORMULA_RECALC_JOB, registerFormulaRecalcJob } from '../../src/jobs/formula-recalc.ts';
import {
  FORMULA_RECONCILE_JOB,
  reconcileFormulas,
  registerFormulaReconcileJob,
  requeueLostRecalcs,
} from '../../src/jobs/formula-reconcile.ts';
import { rowsOf } from '../notifications/support.ts';
import {
  type Case,
  contextOf,
  corePlan,
  dropTenants,
  insertRecords,
  newCase,
  schemaWith,
  statesOf,
} from './records-formula-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const cur: { s: unknown } = { s: { types: [] } };
const schemaOf = async () => cur.s as never;
const made: string[] = [];
const actor = { userId: null, staffId: null, requestId: 'formula-failed' };

/** A tenant with three records and one stored formula set `filling`; resolves to its recalc event. */
async function filling(): Promise<{ k: Case; eventId: string }> {
  const k = await newCase(await corePlan(), 'json');
  made.push(k.tenant.tenantId);
  await insertRecords(k, 3);
  cur.s = schemaWith('json', k.ids, { a: 'number * 2' });
  await reconcileFormulas(
    contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 2, source: 'publish' }),
    { schemaOf },
  );
  const [ev] = await rowsOf<{ id: string }>(
    k.tenant.tenantId,
    "select id::text as id from tenant.outbox where topic = 'job.formula.recalc'",
    [],
  );
  if (!ev) throw new Error('no recalc event');
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'filling' });
  return { k, eventId: ev.id };
}

beforeAll(() => {
  resetJobs();
  registerFormulaReconcileJob({ schemaOf });
  registerFormulaRecalcJob({ schemaOf });
});

afterAll(async () => {
  outage.on = false;
  await closeJobsHarness();
  await dropTenants(made);
  resetJobs();
}, 60_000);

it('G3: a recalculation that failed for good before its handler sets the field failed', async () => {
  const { k } = await filling();
  outage.on = true;
  const ran = await runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
  outage.on = false;
  // The handler never started: every run of the job failed while the platform was away.
  const recalcs = ran.filter((r) => r.job === FORMULA_RECALC_JOB).map((r) => r.outcome);
  expect(recalcs.length).toBeGreaterThan(0);
  expect(recalcs.every((o) => o === 'failed')).toBe(true);
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'failed' });
}, 90_000);

it('G3: a recalculation killed with no runner is queued again by the daily pass and ends ready', async () => {
  const { k, eventId } = await filling();
  // What the consumer of `dead` does for an expired job when the job's `failed` could not run.
  await failEvent(k.db, eventId);
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'filling' });
  expect(await requeueLostRecalcs({ db: k.db, actor })).toEqual([k.type.id]);
  // A second pass finds the new job waiting and queues nothing.
  expect(await requeueLostRecalcs({ db: k.db, actor })).toEqual([]);
  await runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'ready' });
  expect(await requeueLostRecalcs({ db: k.db, actor })).toEqual([]);
}, 90_000);

it('G3: an old recalculation that failed for good leaves the field to the run of a newer publish; alone it sets it failed (review R5, SHOULD C)', async () => {
  const { k, eventId } = await filling();
  // A second publish with another formula, before the first recalculation ran.
  cur.s = schemaWith('json', k.ids, { a: 'number * 3' });
  await reconcileFormulas(
    contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 3, source: 'publish' }),
    { schemaOf },
  );
  const events = await rowsOf<{ id: string }>(
    k.tenant.tenantId,
    "select id::text as id from tenant.outbox where topic = 'job.formula.recalc' order by id",
    [],
  );
  expect(events).toHaveLength(2);
  const newer = events.find((e) => e.id !== eventId)?.id as string;
  const job = jobByName(FORMULA_RECALC_JOB);
  const hook = (id: string) =>
    job?.failed?.({
      job: FORMULA_RECALC_JOB,
      tenantId: k.tenant.tenantId,
      db: k.db,
      actor,
      event: {
        id,
        topic: 'job.formula.recalc',
        payload: { typeId: k.type.id },
        createdAt: new Date(),
      },
      code: 'expired',
      signal: new AbortController().signal,
    });
  await failEvent(k.db, eventId);
  await hook(eventId);
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'filling' });
  // The newer one failed for good too: nothing will fill the field any more.
  await failEvent(k.db, newer);
  await hook(newer);
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'failed' });
}, 90_000);

it('G3: with the newer event waiting, the field an old event left ends ready with the newer formula', async () => {
  const { k, eventId } = await filling();
  cur.s = schemaWith('json', k.ids, { a: 'number * 3' });
  await reconcileFormulas(
    contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 3, source: 'publish' }),
    { schemaOf },
  );
  await failEvent(k.db, eventId);
  await runFailedHook(
    {
      id: newId(),
      job: FORMULA_RECALC_JOB,
      tenantId: k.tenant.tenantId,
      ref: eventId,
      code: 'expired',
    },
    'client',
  );
  await runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'ready' });
}, 90_000);

it('G3: the daily schedule of formula.reconcile itself queues a lost recalculation again', async () => {
  expect(registeredSchedules().find((s) => s.job.name === FORMULA_RECONCILE_JOB)).toMatchObject({
    everySeconds: 86_400,
  });
  const { k, eventId } = await filling();
  await failEvent(k.db, eventId);
  const scheduled = {
    id: newId(),
    queue: 'automation',
    data: { v: 1, job: FORMULA_RECONCILE_JOB, tenantId: k.tenant.tenantId, ref: null, n: 0 },
    attempt: 1,
    lastAttempt: false,
    createdOn: new Date(),
  };
  const queue = {
    databaseId: 'main',
    send: async () => newId(),
    complete: async () => true,
    fail: async () => true,
  };
  expect(await runJob(scheduled as never, { queue: queue as never, role: 'client' })).toBe('done');
  // A second event beside the dead one, whose own pointer may still be delivered.
  const open = await rowsOf<{ id: string }>(
    k.tenant.tenantId,
    `select id::text as id from tenant.outbox
      where topic = 'job.formula.recalc' and processed_at is null and attempts = 0`,
    [],
  );
  expect(open.map((e) => e.id)).toHaveLength(1);
  expect(open[0]?.id).not.toBe(eventId);
  await runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
  expect((await statesOf(k)).get(k.ids.a)).toMatchObject({ state: 'ready' });
}, 90_000);
