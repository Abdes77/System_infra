// T02BS13, the volume of `records.index.fill`: 100,000 records of one type written by plain SQL
// as the migrator, a field flagged, and the job run to the end once by `runJobsUntilIdle()` (the
// worker's path) and once, for a second field, through `drainOnce` (drain mode). Every run stays
// under the runner's 20 seconds (measured per handler call) and every record with a value has its
// entry. A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts).
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import { drainOnce } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  RECORD_INDEX_FILL_JOB,
  type RecordIndexFillRun,
  registerRecordIndexFillJob,
} from '../../src/jobs/records-index-fill.ts';
import {
  dropTenants,
  entriesAndExpected,
  type FillTenant,
  fillTenant,
  flagIndexed,
  insertRecords,
  stateOf,
} from './records-index-fill-support.ts';

const RECORDS = 100_000;
const RUN_LIMIT_MS = 20_000;

const runs: RecordIndexFillRun[] = [];
let t: FillTenant;
let scratch: ScratchQueue;

beforeAll(async () => {
  resetJobs();
  registerRecordIndexFillJob({
    // Past the 60-second rule at once.
    now: () => new Date(Date.now() + 61_000),
    onRun: (run) => void runs.push(run),
  });
  registerServerJobs();
  scratch = await scratchQueue({ retryDelay: 0 });
  t = await fillTenant();
  await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  await insertRecords(t, RECORDS);
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  await scratch?.drop();
  if (t) await dropTenants([t.tenantId]);
  resetJobs();
}, 120_000);

const expectAll = async (fieldId: string, withValue: number) => {
  expect(await stateOf(t, fieldId)).toMatchObject({ ready: true });
  const { entries, expected } = await entriesAndExpected(t, fieldId);
  expect(entries.length).toBe(withValue);
  expect(entries).toEqual(expected);
};

describe('records.index.fill with 100,000 records', () => {
  it('fills a field to the end through runJobsUntilIdle, every run under 20 seconds', async () => {
    runs.length = 0;
    await flagIndexed(t, [t.fields.n1]);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId], maxPasses: 1_000 });
    const outcomes = ran.filter((r) => r.job === RECORD_INDEX_FILL_JOB).map((r) => r.outcome);
    expect(outcomes.at(-1)).toBe('done');
    expect(outcomes).not.toContain('failed');
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(Math.max(...runs.map((r) => r.ms))).toBeLessThan(RUN_LIMIT_MS);
    expect(runs.reduce((n, r) => n + r.fill.records, 0)).toBe(RECORDS);
    // Every fifth record has no value of `n1`.
    await expectAll(t.fields.n1, (RECORDS * 4) / 5);
  }, 150_000);

  it('fills a field to the end through drainOnce, every run under 20 seconds', async () => {
    runs.length = 0;
    await flagIndexed(t, [t.fields.n2]);
    for (let i = 0; i < 40 && !(await stateOf(t, t.fields.n2))?.ready; i++) {
      const pass = await drainOnce({
        budgetMs: 30_000,
        role: 'client',
        kind: 'worker',
        queues: ['interactive', 'automation', 'bulk', 'pdf'],
        dispatch: true,
        workerIds: [],
        schema: scratch.schema,
        databaseIds: ['main'],
        tenantIds: [t.tenantId],
        superviseIntervalSeconds: 1,
      });
      expect(pass.failed).toBe(0);
    }
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(runs.at(-1)?.fill.done).toBe(true);
    expect(runs.reduce((n, r) => n + r.fill.records, 0)).toBe(RECORDS);
    expect(Math.max(...runs.map((r) => r.ms))).toBeLessThan(RUN_LIMIT_MS);
    await expectAll(t.fields.n2, RECORDS);
  }, 150_000);
});
