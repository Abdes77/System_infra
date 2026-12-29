// The warm-up of the K3 data set (T02AS20a): one sequential scan of the heap of
// `tenant.records` as the migrator, outside any app-role transaction. Runs against the test
// database (`erp_test`, migrated by the global setup); the heap there is small, but the scan
// and the page count are the same statements K3 runs on `erp_perf`.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { seqScanPages, warmRecords } from '../model.ts';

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

describe('K3 warm-up', () => {
  const url = process.env.MIGRATOR_TENANT_DATABASE_URL;
  if (!url) throw new Error('the test environment has no migrator URL');
  const sql = connect(url);
  afterAll(() => sql.end({ timeout: 5 }));

  it('reads every heap page of tenant.records as the migrator', async () => {
    const reading = await warmRecords(sql);
    expect(reading.heapPages).toBeGreaterThanOrEqual(0);
    expect(reading.pagesRead).toBeGreaterThanOrEqual(reading.heapPages);
    const [who] = await sql.unsafe(`select current_user as name`);
    expect(who?.name).toBe('erp_migrator');
  });

  it('leaves the planner settings of the session as they were', async () => {
    await warmRecords(sql);
    const [row] = await sql.unsafe(`select current_setting('enable_indexscan') as v`);
    expect(row?.v).toBe('on');
  });

  it('counts the pages of every sequential scan of the relation, workers included', () => {
    const plan = {
      'Node Type': 'Aggregate',
      Plans: [
        {
          'Node Type': 'Gather',
          'Shared Hit Blocks': 7,
          Plans: [
            {
              'Node Type': 'Seq Scan',
              'Relation Name': 'records',
              'Shared Hit Blocks': 3,
              'Shared Read Blocks': 4,
            },
            { 'Node Type': 'Seq Scan', 'Relation Name': 'other', 'Shared Read Blocks': 9 },
          ],
        },
      ],
    };
    expect(seqScanPages(plan, 'records')).toBe(7);
    expect(
      seqScanPages({ 'Node Type': 'Index Only Scan', 'Relation Name': 'records' }, 'records'),
    ).toBe(0);
  });
});
