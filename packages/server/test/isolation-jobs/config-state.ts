// Isolation entry of `config.state.report` (packages/server/src/jobs/config-state-report.ts; see
// README.md). The job writes a platform table by a tenant id, and the function it calls trusts that
// id (docs/THREAT_MODEL.md, CF-8), so all rests on the job naming the tenant it runs for. B's and
// C's rows say version 0 before the case and theirs is higher, so a report for B or C made in A's
// run would replace the row and show as a change; the events name B's version, a version of B alone,
// and B's and C's ids. What the job produced is A's row, which must say what A has published.
import { getPublished } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { JobInputs } from './types.ts';

const forget = (tenantId: string) =>
  withConn('admin', 'platform', (c) =>
    c.query(`select platform_api.tenant_config_report($1::uuid, 0, '[]'::jsonb, null)`, [tenantId]),
  );

export const jobs: JobInputs = {
  'config.state.report': {
    setup: async ({ a, b, c }) => {
      for (const { tenantId } of [a, b, c]) await forget(tenantId);
    },
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: b.tenantId } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
      { topic: 'job.config.state.report', payload: { tenantId: b.tenantId } },
      { topic: 'job.config.state.report', payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const [row] = await withConn('admin', 'platform', (c) =>
        c.query<{ version: number; pins: unknown; reported_by: string }>(
          `select published_version as version, pins, reported_by
             from platform.tenant_config_state where tenant_id = $1::uuid`,
          [a.tenantId],
        ),
      );
      const own = await getPublished(getTenantDb(a.tenantId));
      const want = { version: own?.version, pins: own?.pins, reported_by: 'erp_client' };
      if (JSON.stringify(row) !== JSON.stringify(want)) {
        throw new Error("A's row does not say what A has published");
      }
      return row;
    },
  },
};
