// Isolation entry of the job `limits.measure` (packages/server/src/jobs/limits-measure.ts, step
// T06CS04; see README.md). The job is scheduled every 15 minutes; here it is started by its queued
// topic `job.limits.measure` of tenant A, once with an empty payload (a schedule gives it none)
// and once each naming B's and C's tenant ids. The job reads nothing of the event: it measures the
// tenant it runs for. So that the run measures and does not end at once, `prepare` gives A a
// `records.count` limit in A's own `platform.tenant_overrides` row (high, so no request of A is
// ever refused by it) and removes A's measured values of today, and keeps B's and C's usage rows
// of today. What it produced: A's measured rows of today (which must exist again: the control),
// and every usage row of B and C of today that is new or changed since `prepare` (none may be).
import { newId } from '@erp/db/id';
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

const measure: JobInputs = {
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

// The jobs of a started CSV import, in packages/server/src/jobs/records-import.ts and
// records-import-sweep.ts (step T06CS06). `records.import` runs on its topic `job.records.import`:
// A's event names A's own import: the world seeds it `running` with one chunk whose cell is A's
// sentinel; `prepare` gives its header the short key of the shared type's name field, so the run
// writes the row. The others name B's import and C's tenant id in place of A's import. The import
// is read in A only, so B's and C's ids find nothing. What it produced is A's import as the run
// left it, which must be `done` with one created record (the control). `records.import.sweep`
// runs on its topic with an empty payload (a schedule gives it none) and with B's and C's ids: it
// reads nothing of the event. `prepare` gives A an import created 8 days ago, still `queued`,
// with a chunk; the run must fail it and delete the chunk (the control), and touch nothing of B
// or C.
const IMPORT_TOPIC = 'job.records.import';
const SWEEP_TOPIC = 'job.records.import.sweep';
/** A's stale import of the sweep case. */
let staleImportId = '';

/** Runs `fn` on the tenant's rows as the migrator, the tenant set. */
const onTenant = <T>(
  tenantId: string,
  fn: (q: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> =>
  withConn('migrator', 'tenant', async (conn) => {
    await conn.query('select set_config($1, $2, false)', ['app.tenant_id', tenantId]);
    return fn((text, params) => conn.query(text, params as unknown[]));
  });

const imports: JobInputs = {
  'records.import': {
    prepare: async ({ a }) => {
      await onTenant(a.tenantId, (q) =>
        q(
          `update tenant.imports set header = '["x_name"]'::jsonb
            where tenant_id = $1::uuid and id = $2::uuid`,
          [a.tenantId, a.importId],
        ),
      );
    },
    events: ({ a, b, c }) => [
      { topic: IMPORT_TOPIC, payload: { importId: a.importId } },
      { topic: IMPORT_TOPIC, payload: { importId: b.importId } },
      { topic: IMPORT_TOPIC, payload: { importId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const rows = await onTenant(a.tenantId, (q) =>
        q(
          `select status, rows, created, updated, failed, errors,
                  (select count(*)::int from tenant.import_chunks k
                    where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
             from tenant.imports i
            where tenant_id = $1::uuid and id = $2::uuid`,
          [a.tenantId, a.importId],
        ),
      );
      const [row] = rows;
      if (row?.status !== 'done' || row.created !== 1 || row.chunks !== 0) {
        throw new Error(`records.import left A's import as ${JSON.stringify(row ?? null)}`);
      }
      return rows;
    },
  },
  'records.import.sweep': {
    prepare: async ({ a }) => {
      staleImportId = newId();
      await onTenant(a.tenantId, async (q) => {
        await q(
          `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by,
                                       created_at)
           values ($1::uuid, $2::uuid, $3::uuid, 'create', '["x_name"]'::jsonb, 1, $4::uuid,
                   now() - interval '8 days')`,
          [a.tenantId, staleImportId, a.sharedTypeId, a.ownerId],
        );
        await q(
          `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
           values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
          [
            a.tenantId,
            staleImportId,
            JSON.stringify([{ commandId: newId(), cells: [`${a.subdomain} stale`] }]),
          ],
        );
      });
    },
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { importId: b.importId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const rows = await onTenant(a.tenantId, (q) =>
        q(
          `select status, finished_at is not null as finished,
                  (select count(*)::int from tenant.import_chunks k
                    where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
             from tenant.imports i
            where tenant_id = $1::uuid and id = $2::uuid`,
          [a.tenantId, staleImportId],
        ),
      );
      const [row] = rows;
      if (row?.status !== 'failed' || row.finished !== true || row.chunks !== 0) {
        throw new Error(`records.import.sweep left A's stale import as ${JSON.stringify(row)}`);
      }
      return rows;
    },
  },
};

export const jobs: JobInputs = { ...measure, ...imports };
