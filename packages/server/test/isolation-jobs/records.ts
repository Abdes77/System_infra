// Isolation entries of the record jobs (README.md here). `records.counts` is started by the
// topic `job.records.counts` (what `jobEvent`/`enqueueJob` write); its schedule runs the same
// handler. Its run for A counts A's records only and writes A's `tenant.record_counts` only: what
// it produced is A's table, which holds B's own type id when B's records were read, and whose
// counts must equal A's live records counted apart (so B's records of the type with the same id
// in every tenant would show as a wrong count).
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { recordTablesOf } from '@erp/records/testing';
import type { JobInputs } from './types.ts';

/** Plain SQL as the migrator with tenant `tenantId` set; read only. */
function asMigrator(tenantId: string, text: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await c.query(text, params);
    } finally {
      await c.query('rollback');
    }
  });
}

export const jobs: JobInputs = {
  'records.counts': {
    events: ({ b, c }) => [
      { topic: 'job.records.counts', payload: {} },
      { topic: 'job.records.counts', payload: { tenantId: c.tenantId } },
      // Last, so what a run of it wrote is what the case reads afterwards.
      { topic: 'job.records.counts', payload: { tenantId: b.tenantId, typeId: b.typeId } },
    ],
    produced: async ({ a }) => {
      const rows = await asMigrator(
        a.tenantId,
        `select tenant_id::text as tenant_id, type_id::text as type_id,
                live_count::text as live_count
           from tenant.record_counts order by type_id`,
      );
      const { records } = await recordTablesOf(getTenantDb(a.tenantId));
      const own = await asMigrator(
        a.tenantId,
        `select type_id::text as type_id, count(*)::text as live_count
           from ${records} where tenant_id = $1::uuid and deleted_at is null
          group by type_id order by type_id`,
        [a.tenantId],
      );
      const written = rows.map((r) => `${r.type_id}:${r.live_count}`);
      const counted = own.map((r) => `${r.type_id}:${r.live_count}`);
      if (JSON.stringify(written) !== JSON.stringify(counted)) {
        throw new Error(
          `A's record_counts (${written.join(', ')}) are not A's live records (${counted.join(', ')})`,
        );
      }
      if (rows.length === 0 || rows.some((r) => r.tenant_id !== a.tenantId)) {
        throw new Error("A's record_counts hold no row, or a row of another tenant");
      }
      return rows;
    },
  },
};
