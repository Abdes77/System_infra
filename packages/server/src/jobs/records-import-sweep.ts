// The job `records.import.sweep` (docs/design/part-06.md 2.11 and 4.2, "Jobs"; step T06CS06): once
// a day per tenant, the imports of the run's tenant are tidied, so the raw cells of a CSV file are
// never kept longer than 7 days and an import's row is kept 30 days after it finished:
// - an import still `queued` or `running` 7 days after `created_at` (its tenant lost `records.csv`,
//   or its event failed after the last attempt) becomes `failed`, with `finished_at` and the error
//   `{ row: 0, field: null, message: 'expired' }`;
// - the chunks of every import created more than 7 days ago are deleted, whatever its status;
// - imports that finished more than 30 days ago are deleted, with any chunks left of them.
// All of it is one `ctx.commit` (action `records.import.sweep`), made only when there is something
// to do. It reads nothing of the event: the tenant is the one of the run, and every statement
// names it. The job runs under the feature `core`, so a tenant that lost `records.csv` is swept
// too (a schedule runs a job only for tenants with its feature).
import type { TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, jobByName } from '@erp/jobs';

export const RECORDS_IMPORT_SWEEP_JOB = 'records.import.sweep';
/** Once a day per tenant. */
export const RECORDS_IMPORT_SWEEP_EVERY_SECONDS = 86_400;
/** After this many days an unfinished import fails and every import's chunks are deleted. */
export const IMPORT_CHUNKS_KEEP_DAYS = 7;
/** An import's row is deleted this many days after it finished. */
export const IMPORT_KEEP_DAYS = 30;

const DAY_MS = 86_400_000;

export interface RecordsImportSweepOptions {
  /** The time of the sweep; default now. */
  now?: () => Date;
}

export type ImportSweepCounts = {
  /** Imports set `failed` because they did not finish within 7 days. */
  expired: number;
  /** Imports whose chunks were deleted (7 days after `created_at`). */
  emptied: number;
  /** Imports deleted 30 days after `finished_at`. */
  deleted: number;
};

/** What the sweep would do now: the counts, read without a write. */
async function due(
  ctx: JobContext,
  chunksBefore: Date,
  rowsBefore: Date,
): Promise<ImportSweepCounts> {
  const [row] = await ctx.db.read((tx) =>
    tx.query<ImportSweepCounts>(
      `select
         (select count(*)::int from tenant.imports
           where tenant_id = $1::uuid and status in ('queued','running')
             and created_at < $2::timestamptz) as expired,
         (select count(distinct c.import_id)::int from tenant.import_chunks c
           where c.tenant_id = $1::uuid
             and not exists (select 1 from tenant.imports i
                              where i.tenant_id = c.tenant_id and i.id = c.import_id
                                and i.created_at >= $2::timestamptz)) as emptied,
         (select count(*)::int from tenant.imports
           where tenant_id = $1::uuid and finished_at < $3::timestamptz) as deleted`,
      [tx.tenantId, chunksBefore.toISOString(), rowsBefore.toISOString()],
    ),
  );
  return row ?? { expired: 0, emptied: 0, deleted: 0 };
}

async function sweep(
  tx: TenantWriteTx,
  now: Date,
  chunksBefore: Date,
  rowsBefore: Date,
): Promise<ImportSweepCounts> {
  const expired = await tx.query(
    `update tenant.imports
        set status = 'failed', finished_at = $2::timestamptz,
            errors = case when jsonb_array_length(errors) < 100
                          then errors || '[{"row":0,"field":null,"message":"expired"}]'::jsonb
                          else errors end
      where tenant_id = $1::uuid and status in ('queued','running')
        and created_at < $3::timestamptz
      returning id`,
    [tx.tenantId, now.toISOString(), chunksBefore.toISOString()],
  );
  const deleted = await tx.query(
    `delete from tenant.imports
      where tenant_id = $1::uuid and finished_at < $2::timestamptz
      returning id`,
    [tx.tenantId, rowsBefore.toISOString()],
  );
  // The chunks of an import older than 7 days, and those of no import: deleted just now.
  const emptied = await tx.query(
    `delete from tenant.import_chunks c
      where c.tenant_id = $1::uuid
        and not exists (select 1 from tenant.imports i
                         where i.tenant_id = c.tenant_id and i.id = c.import_id
                           and i.created_at >= $2::timestamptz)
      returning import_id`,
    [tx.tenantId, chunksBefore.toISOString()],
  );
  return {
    expired: expired.length,
    emptied: new Set(emptied.map((r) => (r as { import_id: string }).import_id)).size,
    deleted: deleted.length,
  };
}

/**
 * The handler of `records.import.sweep` (see the top of this file). Resolves to what it did; a
 * second run the same day finds nothing and commits nothing.
 */
export async function sweepImports(
  ctx: JobContext,
  options: RecordsImportSweepOptions = {},
): Promise<ImportSweepCounts> {
  const now = (options.now ?? (() => new Date()))();
  const chunksBefore = new Date(now.getTime() - IMPORT_CHUNKS_KEEP_DAYS * DAY_MS);
  const rowsBefore = new Date(now.getTime() - IMPORT_KEEP_DAYS * DAY_MS);
  const todo = await due(ctx, chunksBefore, rowsBefore);
  if (todo.expired === 0 && todo.emptied === 0 && todo.deleted === 0) return todo;
  return ctx.commit({
    actor: ctx.actor,
    action: RECORDS_IMPORT_SWEEP_JOB,
    object: { kind: 'import', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => sweep(tx, now, chunksBefore, rowsBefore),
    // Counts only.
    audit: (counts) => ({ ...counts }),
    events: (counts) => [{ topic: 'records.import.swept', payload: { ...counts } }],
  });
}

/** Defines the sweep and its daily schedule, unless this process knows it already. */
export function registerRecordsImportSweepJob(options: RecordsImportSweepOptions = {}): void {
  if (jobByName(RECORDS_IMPORT_SWEEP_JOB)) return;
  const job = defineJob({
    name: RECORDS_IMPORT_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: async (ctx) => {
      await sweepImports(ctx, options);
    },
  });
  defineSchedule({
    name: RECORDS_IMPORT_SWEEP_JOB,
    job,
    everySeconds: RECORDS_IMPORT_SWEEP_EVERY_SECONDS,
  });
}
