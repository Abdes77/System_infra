// The hourly pass of `automations.results` on two real databases (`twoRegions()`): the staff process is
// the EU's and has no login of the queue, and the job of a workspace of `na` waits in the queue of its
// own database, for the worker of its region. queue-results.test.ts holds everything within one region.
import { withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { queueResults } from '../../src/automations/queue-results.ts';

let regions: TwoRegions;
beforeAll(async () => {
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
    vi.stubEnv(name, value);
  }
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await closeConnections();
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

it('writes the event and its pointer in the database of the workspace, whatever its region', async () => {
  const tenants = [await regions.createTenant('eu'), await regions.createTenant('na')];
  for (const { tenantId } of tenants) {
    await regions.sql(
      'platform',
      `insert into platform.automation_totals
         (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
          touches, mosts, quiet, figures, due_at)
       values ('test.region', 1, $1::uuid, 1, $2::uuid, '2026-12-20', 1, 1, 1, 1, 0, 0, 0, '{}', '{}',
               '2026-12-24T07:00:00Z')`,
      [newId(), tenantId],
    );
  }
  const tenantIds = tenants.map((t) => t.tenantId);
  const now = new Date('2026-12-24T08:00:00.000Z');
  const ctx = { now, cursorPrefix: `tsi1r_${newId().slice(-10)}`, tenantIds };
  // As the fleet tick runs it: by the reach of each database (T12H).
  const pass = withTickReach(() => queueResults(ctx, () => 10_000));
  expect(await pass).toEqual({ queued: 2, failed: 0 });
  for (const { tenantId, target } of tenants) {
    const pointers = await withConn('dispatch', target, (c) =>
      c.query('select topic from jobs.due where tenant_id = $1::uuid', [tenantId]),
    );
    expect(pointers).toEqual([{ topic: 'job.automations.results' }]);
  }
});
