// The job `formula.reconcile` (step T07DS08; docs/design/part-07.md 2.22, 4.7 "Jobs"): defined
// once on queue `automation` with feature `core`, started by every `config.published`. It compares
// every `save` formula of the published schema by its hash with `tenant.computed_fields`: a new or
// changed hash sets the row `filling` from the start and queues `formula.recalc { typeId }` in the
// same change; a field that lost its formula, or is gone, loses its row and keeps its values; a
// publish that changes no formula writes and queues nothing. Every case runs on both storage
// settings (`pnpm test:legacy` runs the legacy layout) with a tenant of its own.
import { configureJobs, jobByName, registeredJobs, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { SchemaView } from '@erp/records';
import { formulaHash, plansOf } from '@erp/records/formula/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { FORMULA_RECALC_JOB, registerFormulaRecalcJob } from '../../src/jobs/formula-recalc.ts';
import {
  FORMULA_RECONCILE_JOB,
  reconcileFormulas,
  registerFormulaReconcileJob,
} from '../../src/jobs/formula-reconcile.ts';
import {
  auditOf,
  type Case,
  contextOf,
  corePlan,
  dropTenants,
  eventsOf,
  insertRecords,
  newCase,
  publishEvent,
  STORAGES,
  type Storage,
  schemaWith,
  statesOf,
  storedOf,
} from './records-formula-support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

describe('the job formula.reconcile', () => {
  it('is defined once on queue automation with feature core, on config.published; formula.recalc on queue bulk', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerFormulaReconcileJob();
    registerFormulaRecalcJob();
    const reconcile = jobByName(FORMULA_RECONCILE_JOB);
    expect(reconcile).toMatchObject({ queue: 'automation', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === FORMULA_RECONCILE_JOB)).toHaveLength(1);
    expect(subscribersOf('config.published')).toContain(reconcile);
    const recalc = jobByName(FORMULA_RECALC_JOB);
    expect(recalc).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === FORMULA_RECALC_JOB)).toHaveLength(1);
    expect(subscribersOf(`job.${FORMULA_RECALC_JOB}`)).toEqual([recalc]);
    for (const topic of ['record.created', 'record.updated', 'formula.values.changed']) {
      expect(subscribersOf(topic)).not.toContain(recalc);
      expect(subscribersOf(topic)).not.toContain(reconcile);
    }
    resetJobs();
  });
});

let planKey: string;
const tenants: string[] = [];
const cases = new Map<string, Case>();
const schemaOf = async (tenantId: string): Promise<SchemaView> =>
  cases.get(tenantId)?.current ?? { types: [] };

beforeAll(async () => {
  planKey = await corePlan();
}, 60_000);

afterAll(async () => {
  await dropTenants(tenants);
  await closeJobsHarness();
  resetJobs();
}, 120_000);

async function make(storage: Storage): Promise<Case> {
  const k = await newCase(planKey, storage);
  tenants.push(k.tenant.tenantId);
  cases.set(k.tenant.tenantId, k);
  return k;
}
const run = (k: Case) => runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);
/** Runs the handler of `formula.reconcile` for a publish of `schema`, as the runner would. */
async function reconcile(k: Case, schema: SchemaView): Promise<void> {
  k.current = schema;
  await reconcileFormulas(
    contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 2, source: 'publish' }),
    { schemaOf },
  );
}
const hashOf = (schema: SchemaView, fieldId: string) =>
  formulaHash(plansOf(schema), fieldId) as string;
const recalcJobs = (k: Case) => eventsOf(k, `job.${FORMULA_RECALC_JOB}`);

describe.each(STORAGES)('formula.reconcile on the %s storage', (storage) => {
  beforeAll(() => {
    resetJobs();
    registerFormulaReconcileJob({ schemaOf });
    registerFormulaRecalcJob({ schemaOf });
  });

  it('a publish that adds formulas sets their rows filling and queues formula.recalc in the same change', async () => {
    const k = await make(storage);
    const { a, b, text } = k.ids;
    const v1 = schemaWith(storage, k.ids, { a: 'number * 2', b: 'x_a + 1', text: '"N" & number' });
    await reconcile(k, v1);
    const states = await statesOf(k);
    expect([...states.keys()].sort()).toEqual([a, b, text].sort());
    for (const fieldId of [a, b, text]) {
      const row = states.get(fieldId);
      expect(row).toMatchObject({
        formula_hash: hashOf(v1, fieldId),
        state: 'filling',
        cursor: null,
        done: 0,
        total: null,
        error: null,
        finished_at: null,
      });
      expect(row?.started_at).toBeTruthy();
    }
    // One change: the audit row, the event and one queued recalculation for the type.
    const audits = await auditOf(k, 'formula.reconcile');
    expect(audits.map((x) => x.detail)).toEqual([
      { filling: expect.arrayContaining([a, b, text]), removed: [] },
    ]);
    expect((await recalcJobs(k)).map((e) => e.payload)).toEqual([{ typeId: k.type.id }]);
    expect(await eventsOf(k, 'formula.reconciled')).toHaveLength(1);
  }, 60_000);

  it('a publish that changes no formula writes and queues nothing; a changed formula starts its field again', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 3);
    const { a, b } = k.ids;
    const v1 = schemaWith(storage, k.ids, { a: 'number * 2', b: 'number + 1' });
    k.current = v1;
    await publishEvent(k);
    const ran = await run(k);
    expect(outcomes(ran, FORMULA_RECONCILE_JOB)).toEqual(['done']);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['done']);
    const ready = await statesOf(k);
    expect(ready.get(a)).toMatchObject({ state: 'ready', done: 3, total: 3 });

    // The same formulas again (another field's label, say): nothing written, nothing queued.
    await reconcile(k, v1);
    expect(await auditOf(k, 'formula.reconcile')).toHaveLength(1);
    expect(await recalcJobs(k)).toHaveLength(1);
    expect(await statesOf(k)).toEqual(ready);

    // `b` changes: its row starts again; `a` keeps its row.
    const v2 = schemaWith(storage, k.ids, { a: 'number * 2', b: 'number + 2' });
    await reconcile(k, v2);
    const states = await statesOf(k);
    expect(states.get(a)).toEqual(ready.get(a));
    expect(states.get(b)).toMatchObject({
      formula_hash: hashOf(v2, b),
      state: 'filling',
      cursor: null,
      done: 0,
      total: null,
      finished_at: null,
    });
    expect((await auditOf(k, 'formula.reconcile')).at(-1)?.detail).toEqual({
      filling: [b],
      removed: [],
    });
    expect(await recalcJobs(k)).toHaveLength(2);
    await run(k);
    expect(await storedOf(k, [b])).toEqual(recs.map((r) => ({ [b]: r.n + 2 })));
    expect((await statesOf(k)).get(b)).toMatchObject({ state: 'ready', done: 3 });
  }, 60_000);

  it('a removed formula drops its row and keeps the values; so does a removed field', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 3);
    const { a, b, c } = k.ids;
    k.current = schemaWith(storage, k.ids, { a: 'number * 2', b: 'number * 3', c: 'number * 4' });
    await publishEvent(k);
    await run(k);
    expect((await statesOf(k)).size).toBe(3);

    // `a` becomes a plain field, `b` a formula computed on read, `c` goes.
    await reconcile(
      k,
      schemaWith(storage, k.ids, { a: null, b: 'number + YEAR(TODAY())', c: undefined }),
    );
    expect([...(await statesOf(k)).keys()]).toEqual([]);
    expect((await auditOf(k, 'formula.reconcile')).at(-1)?.detail).toEqual({
      filling: [],
      removed: [a, b, c].sort(),
    });
    // Nothing queued for a removal, and the stored values stay as they were.
    expect(await recalcJobs(k)).toHaveLength(1);
    expect(await storedOf(k, [a, b, c])).toEqual(
      recs.map((r) => ({ [a]: 2 * r.n, [b]: 3 * r.n, [c]: 4 * r.n })),
    );
  }, 60_000);

  it('runs from config.published through the queue to ready, and reads nothing of the payload', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 2);
    const { a } = k.ids;
    k.current = schemaWith(storage, k.ids, { a: 'number * 7' });
    await publishEvent(k, 999);
    const ran = await run(k);
    expect(ran.every((r) => r.tenantId === k.tenant.tenantId)).toBe(true);
    expect(outcomes(ran, FORMULA_RECONCILE_JOB)).toEqual(['done']);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['done']);
    expect(await storedOf(k, [a])).toEqual(recs.map((r) => ({ [a]: 7 * r.n })));
    expect((await statesOf(k)).get(a)).toMatchObject({ state: 'ready', done: 2, total: 2 });
  }, 60_000);
});
