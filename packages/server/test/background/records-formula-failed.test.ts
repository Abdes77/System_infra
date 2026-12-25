// Review G (autobuild/reviews/chain-f/G-concurrency.md), finding G3: a computed field whose
// `formula.recalc` job failed for good OUTSIDE its handler stayed `filling` for ever, and
// `formulas.retry` takes a `failed` field only. The job's own `failed` (`@erp/jobs` `failed.ts`)
// sets the field `failed`; a job killed with no runner at all is queued again by the daily run of
// `formula.reconcile` (`requeueLostRecalcs`).
import { failEvent } from '@erp/db';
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
