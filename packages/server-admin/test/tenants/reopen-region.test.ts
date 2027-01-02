// `tenants.reopen` of a workspace another region serves, on two real databases (`twoRegions()`, review
// of the merge of main e7da8fba17, findings 1 and 2). The staff process is the EU's: it may not open the
// database of `na` as the client role. The staff task of the opening sends the events by the reach of the
// database, which knows no region, so the customer's own go out too (the repair of finding TS6B-F22 of
// autobuild/FINDINGS.md). reopen-events.test.ts
// holds the order of the two halves, reopen.test.ts everything within one region.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { psql } from '../../../db/test/dated/scratch.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';

const CLIENT_TOPIC = 'test.waits';
const STAFF_TOPIC = 'job.staff.waits';
let regions: TwoRegions;

beforeAll(async () => {
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
    vi.stubEnv(name, value);
  }
}, SCRATCH_TIMEOUT_MS);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeConnections();
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

type Tenant = Awaited<ReturnType<TwoRegions['createTenant']>>;

/** The topics of the tenant's pointers in its own database, as the queue sees them. */
const pointers = async (t: Tenant): Promise<string[]> => {
  const rows = await withConn('dispatch', t.target, (c) =>
    c.query<{ topic: string }>(
      `select topic from jobs.due where tenant_id = $1::uuid and topic = any($2::text[])
        order by topic`,
      [t.tenantId, [CLIENT_TOPIC, STAFF_TOPIC]],
    ),
  );
  return rows.map((r) => r.topic);
};
/** How many events of `topic` stand open in the database of `region`, past row security. */
const openEvents = (region: 'eu' | 'na', { tenantId }: Tenant, topic: string): number =>
  Number(
    psql(
      `select count(*) from (select tenant_id, topic, processed_at from tenant.outbox_v2
         union all select tenant_id, topic, processed_at from tenant.outbox) o
        where tenant_id = '${tenantId}' and topic = '${topic}' and processed_at is null`,
      region === 'na' ? regions.naDatabase : regions.euDatabase,
    ),
  );

/** A closed workspace of `region` with one open event of each kind, whose pointers are gone. */
async function closedWithWaitingEvents(region: 'eu' | 'na') {
  const t = await regions.createTenant(region);
  const { tenantId } = t;
  await commitChange(getTenantDb(tenantId, 'admin'), {
    actor: { userId: null, staffId: newId(), requestId: 'reopen-region' },
    action: 'reopentest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [
      { topic: CLIENT_TOPIC, payload: {} },
      { topic: STAFF_TOPIC, payload: {} },
    ],
  });
  // The queue took the pointers and skipped the jobs of a closed workspace.
  await withConn('dispatch', t.target, (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]),
  );
  expect(await pointers(t)).toEqual([]);
  const [row] = await regions.sql<{ closed_at: Date }>(
    'platform',
    `update platform.tenants set status = 'closed', closed_at = now()
      where id = $1::uuid returning closed_at`,
    [tenantId],
  );
  if (!row) throw new Error('the workspace was not closed');
  return { t, expectedClosedAt: row.closed_at.toISOString() };
}

it.each([
  ['na', [STAFF_TOPIC, CLIENT_TOPIC]],
  ['eu', [STAFF_TOPIC, CLIENT_TOPIC]],
] as const)(
  'a workspace of %s opens, and its waiting events are sent: %j',
  async (region, sent) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const owner = await signInStaff('owner');
    const { t, expectedClosedAt } = await closedWithWaitingEvents(region);
    const { tenantId } = t;
    const input = { tenantId, expectedClosedAt, reason: 'They asked us to go on' };
    const res = await staffApp().call('tenants.reopen', input, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ id: tenantId, status: 'active' });

    // The events are sent by a staff task, which the answer does not wait for.
    await passesEnded();
    expect(await pointers(t)).toEqual(sent);
    // Sent, not done: no queue runs here, so the customer's own event stands open in the workspace's database.
    expect(openEvents(region, t, CLIENT_TOPIC)).toBe(1);
    expect(log.mock.calls).toEqual([]);
  },
);
