// Isolation entry of the job `limits.measure` (packages/server/src/jobs/limits-measure.ts, step
// T06CS04; see README.md). The job is scheduled every 15 minutes; here it is started by its queued
// topic `job.limits.measure` of tenant A, once with an empty payload (a schedule gives it none)
// and once each naming B's and C's tenant ids. The job reads nothing of the event: it measures the
// tenant it runs for. So that the run measures and does not end at once, `prepare` gives A a
// `records.count` limit in A's own `platform.tenant_overrides` row (high, so no request of A is
// ever refused by it) and removes A's measured values of today, and keeps B's and C's usage rows
// of today. What it produced: A's measured rows of today (which must exist again: the control),
// and every usage row of B and C of today that is new or changed since `prepare` (none may be).
import { withConn } from '@erp/db/testing';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.limits.measure';
const MEASURED = ['seats', 'records', 'storage_bytes'];

interface UsageRow {
  tenant_id: string;
  metric: string;
  value: string;
}

const today = (): string => new Date().toISOString().slice(0, 10);

/** The usage rows of today of these tenants. */
const usageRows = (tenantIds: string[]): Promise<UsageRow[]> =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select tenant_id::text as tenant_id, metric, value::text as value
         from platform.usage_daily
        where tenant_id = any($1::uuid[]) and day = $2::date
        order by tenant_id, metric`,
      [tenantIds, today()],
    ),
  ) as Promise<UsageRow[]>;

const keyOf = (r: UsageRow): string => `${r.tenant_id}/${r.metric}=${r.value}`;

/** B's and C's usage rows of today as `prepare` found them. */
let othersBefore = new Set<string>();

export const jobs: JobInputs = {
  'limits.measure': {
    prepare: async ({ a, b, c }) => {
      await withConn('migrator', 'platform', async (conn) => {
        await conn.query(
          `insert into platform.tenant_overrides (tenant_id, limits)
           values ($1::uuid, jsonb_build_object('records.count', 1000000))
           on conflict (tenant_id) do update
             set limits = platform.tenant_overrides.limits
                          || jsonb_build_object('records.count', 1000000)`,
          [a.tenantId],
        );
        await conn.query(
          `delete from platform.usage_daily
            where tenant_id = $1::uuid and day = $2::date and metric = any($3::text[])`,
          [a.tenantId, today(), MEASURED],
        );
      });
      othersBefore = new Set((await usageRows([b.tenantId, c.tenantId])).map(keyOf));
    },
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a, b, c }) => {
      const rows = await usageRows([a.tenantId, b.tenantId, c.tenantId]);
      const ofA = rows.filter((r) => r.tenant_id === a.tenantId && MEASURED.includes(r.metric));
      // The control: the run measured A (it did not end at once for want of a quota).
      const written = ofA.map((r) => r.metric).sort();
      if (written.join() !== [...MEASURED].sort().join()) {
        throw new Error(
          `limits.measure wrote ${written.join() || 'nothing'} for A, not ${MEASURED}`,
        );
      }
      // A's rows hold A's tenant id only; every row of B or C written since `prepare` is a leak.
      const others = rows.filter((r) => r.tenant_id !== a.tenantId && !othersBefore.has(keyOf(r)));
      return { a: ofA.map((r) => ({ metric: r.metric, value: r.value })), others };
    },
  },
};
