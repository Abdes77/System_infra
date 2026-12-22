// The speed target KD2 of computed fields (step T07DS14a; docs/design/part-07.md 9, KD rows;
// autobuild/SPEC.md "KPIs of this track"): the recalculation of 20,000 records with 3 `save`
// fields runs at least 1,000 records per second. The records are written with one SQL statement
// as the migrator (`insertRecords`), a publish adds the three formulas and its reconcile sets the
// fields `filling`; then the slices of `recalcComputed` (500 records each, `RECALC_PAGE_MAX`) are
// timed one after another until none is left, and the rate is the records over the sum of the
// slice times. A slice of `job` fields takes at most 100 records, so KD2 uses `save` fields only.
// `pnpm test` (and so `pnpm verify`) runs a short form on 1,000 records that proves the
// measurement works and prints its reading; with `COMPUTED_KPI=1` it measures 20,000 records,
// fails under its target and appends its row to docs/KPI_LOG.md (`KD_STEP`, default T07DS14a).
import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { RECALC_PAGE_MAX, recalcComputed, type SchemaView } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerFormulaRecalcJob } from '../../src/jobs/formula-recalc.ts';
import {
  FORMULA_RECONCILE_JOB,
  reconcileFormulas,
  registerFormulaReconcileJob,
} from '../../src/jobs/formula-reconcile.ts';
import {
  type Case,
  contextOf,
  corePlan,
  dropTenants,
  insertRecords,
  newCase,
  schemaWith,
  statesOf,
  storedOf,
} from '../background/records-formula-support.ts';

const FULL = process.env.COMPUTED_KPI === '1';
const STEP = process.env.KD_STEP || 'T07DS14a';
/** Records of the recalculated type. */
const RECORDS = FULL ? 20_000 : 1_000;

export const KD2_TARGET_PER_SECOND = 1_000;

const tenants: string[] = [];
const cases = new Map<string, Case>();
const schemaOf = async (tenantId: string): Promise<SchemaView> =>
  cases.get(tenantId)?.current ?? { types: [] };
let planKey: string;

beforeAll(async () => {
  resetJobs();
  registerFormulaReconcileJob({ schemaOf });
  registerFormulaRecalcJob({ schemaOf });
  planKey = await corePlan();
}, 60_000);

afterAll(async () => {
  await dropTenants(tenants);
  await closeJobsHarness();
  resetJobs();
}, 300_000);

/** Appends the KPI row of a full run to docs/KPI_LOG.md. */
function logRow(kpi: string, reading: string, met: boolean): void {
  const date = new Date().toISOString().slice(0, 10);
  const file = new URL('../../../../docs/KPI_LOG.md', import.meta.url);
  appendFileSync(
    file,
    `| ${date} | ${STEP} | ${kpi} | ${reading} | ${met ? 'target met' : 'target missed'} |\n`,
  );
}

describe(`KD2 (${FULL ? 'full' : 'short form'})`, () => {
  it('recalculates the records of a type with 3 save fields, in records per second', async () => {
    const k = await newCase(planKey, 'json');
    tenants.push(k.tenant.tenantId);
    cases.set(k.tenant.tenantId, k);
    const recs = await insertRecords(k, RECORDS);
    const { a, b, c } = k.ids;
    // The publish: the reconcile sets the three fields `filling` (run here by a direct call).
    k.current = schemaWith('json', k.ids, {
      a: 'number * 2',
      b: 'x_a + number',
      c: 'IF(x_b > 100, x_b - 100, 0)',
    });
    await reconcileFormulas(
      contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 2, source: 'publish' }),
      { schemaOf },
    );
    const filling = await statesOf(k);
    for (const id of [a, b, c]) expect(filling.get(id)?.state).toBe('filling');

    const ctx = { db: k.db, schema: k.current, requestId: 'test.kd2' };
    const slices: number[] = [];
    for (let more = true; more; ) {
      const started = performance.now();
      ({ more } = await recalcComputed(ctx, { typeId: k.type.id, limit: RECALC_PAGE_MAX }));
      slices.push(performance.now() - started);
      expect(slices.length).toBeLessThanOrEqual(RECORDS / RECALC_PAGE_MAX + 1);
    }

    // Every record got its three values and every field ended ready with all records done.
    const states = await statesOf(k);
    for (const id of [a, b, c]) {
      expect(states.get(id)).toMatchObject({ state: 'ready', done: RECORDS, total: RECORDS });
    }
    const values = await storedOf(k, [a, b, c]);
    expect(values).toEqual(
      recs.map((r) => ({ [a]: 2 * r.n, [b]: 3 * r.n, [c]: 3 * r.n > 100 ? 3 * r.n - 100 : 0 })),
    );

    const seconds = slices.reduce((sum, t) => sum + t, 0) / 1000;
    const rate = RECORDS / seconds;
    const reading = `${Math.round(rate)} records per second (${RECORDS} records, 3 save fields, ${slices.length} slices of ${RECALC_PAGE_MAX} in ${seconds.toFixed(2)} s)`;
    process.stdout.write(`KD2 ${reading}\n`);
    expect(Number.isFinite(rate)).toBe(true);
    if (FULL) {
      logRow('KD2', reading, rate >= KD2_TARGET_PER_SECOND);
      expect(rate, 'KD2 under its target').toBeGreaterThanOrEqual(KD2_TARGET_PER_SECOND);
    }
  }, 900_000);
});
