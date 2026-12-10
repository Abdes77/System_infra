// The job `print.outputs.cleanup` (design part 10, 2.19, 2.20 and 4.2 "Jobs"): a schedule runs it
// daily per tenant. One run takes at most 1,000 rows of `tenant.print_outputs`, by three rules,
// and returns `again` when it changed a full slice (as `notifications-cleanup.ts`):
//
// - outputs `done` past `expires_at` and not attached to a record: the bytes first, then the
//   rows. `objectStore().remove` of each file, then one `ctx.commit` sets `deleted_at` on their
//   `file_objects` rows and the state `expired`. A removal that fails leaves its row `done`, so
//   the next run tries again; a row is never `expired` while its bytes may still be stored;
// - `failed` rows that still hold a `file_id` (a run may have written the object before it
//   failed, or a stuck run was failed below): the bytes removed, the `file_objects` row (if any)
//   gets `deleted_at`, and the row's `file_id` is cleared, so the next run skips it;
// - `queued` and `running` rows created more than one hour ago: `failed` with `print_timeout`
//   (a `running` one that holds a `file_id` is taken by the rule above in a later run).
//
// Attached outputs are left alone: their file is an ordinary attachment of the record (2.21).
// Every statement names the run's tenant; nothing of another tenant is read or changed.
import type { Json, TenantReadTx, TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { PRINT_OUTPUT_KIND } from '../print/outputs.ts';

export const PRINT_OUTPUTS_CLEANUP_JOB = 'print.outputs.cleanup';
/** The most rows one run changes. */
export const OUTPUTS_CLEANUP_SLICE = 1000;
/** A `queued` or `running` row older than this many seconds is failed with `print_timeout`. */
export const OUTPUT_STUCK_SECONDS = 3600;
/** The error code of a row whose job never ended. */
export const PRINT_TIMEOUT_CODE = 'print_timeout';

/** What one run changed, per rule. */
export interface OutputsCleanupCounts {
  /** `done` rows past their expiry, now `expired`. */
  expired: number;
  /** `failed` rows whose file was removed. */
  failedFiles: number;
  /** `queued`/`running` rows failed with `print_timeout`. */
  timedOut: number;
}

interface WithFile {
  id: string;
  fileId: string | null;
}

interface Candidates {
  expired: WithFile[];
  failed: WithFile[];
  stuck: string[];
}

const withFile = (rows: Record<string, unknown>[]): WithFile[] =>
  rows.map((r) => ({
    id: String(r.id),
    fileId: r.file_id === null || r.file_id === undefined ? null : String(r.file_id),
  }));

/** The rows of the three rules, at most `OUTPUTS_CLEANUP_SLICE` in all, in one read. */
async function candidatesIn(tx: TenantReadTx, now: Date): Promise<Candidates> {
  let left = OUTPUTS_CLEANUP_SLICE;
  const at = now.toISOString();
  const expired = withFile(
    await tx.query(
      `select id::text as id, file_id::text as file_id from tenant.print_outputs
        where tenant_id = $1::uuid and state = 'done' and attached_at is null
          and expires_at < $2::timestamptz
        order by expires_at, id
        limit $3`,
      [tx.tenantId, at, left],
    ),
  );
  left -= expired.length;
  const failed =
    left > 0
      ? withFile(
          await tx.query(
            `select id::text as id, file_id::text as file_id from tenant.print_outputs
              where tenant_id = $1::uuid and state = 'failed' and file_id is not null
              order by created_at, id
              limit $2`,
            [tx.tenantId, left],
          ),
        )
      : [];
  left -= failed.length;
  const stuck =
    left > 0
      ? (
          await tx.query(
            `select id::text as id from tenant.print_outputs
              where tenant_id = $1::uuid and state in ('queued', 'running')
                and created_at < $2::timestamptz - make_interval(secs => $3::int)
              order by created_at, id
              limit $4`,
            [tx.tenantId, at, OUTPUT_STUCK_SECONDS, left],
          )
        ).map((r) => String(r.id))
      : [];
  return { expired, failed, stuck };
}

/**
 * Removes the bytes of `rows` from the object store; answers the rows whose bytes are gone (a
 * row without a file counts as gone). A removal that fails, or no object store, keeps the row
 * out, so its state does not change in this run.
 */
async function removeBytes(tenantId: string, rows: WithFile[]): Promise<WithFile[]> {
  if (rows.length === 0) return [];
  const store = objectStore();
  const gone: WithFile[] = [];
  for (const row of rows) {
    if (row.fileId === null) {
      gone.push(row);
      continue;
    }
    if (!store) continue;
    try {
      await store.remove({ tenantId, fileId: row.fileId });
      gone.push(row);
    } catch {
      // The next run tries again.
    }
  }
  return gone;
}

const fileIdsOf = (rows: WithFile[]): string[] =>
  rows.flatMap((r) => (r.fileId === null ? [] : [r.fileId]));

/** The rows' changes in one transaction, each guarded by the state its rule read. */
async function applySlice(
  tx: TenantWriteTx,
  expired: WithFile[],
  failed: WithFile[],
  stuck: string[],
  now: Date,
): Promise<OutputsCleanupCounts> {
  const counts: OutputsCleanupCounts = { expired: 0, failedFiles: 0, timedOut: 0 };
  const removedFiles = [...fileIdsOf(expired), ...fileIdsOf(failed)];
  if (removedFiles.length > 0) {
    await tx.query(
      `update tenant.file_objects set deleted_at = now()
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $3
          and deleted_at is null`,
      [tx.tenantId, removedFiles, PRINT_OUTPUT_KIND],
    );
  }
  if (expired.length > 0) {
    const rows = await tx.query(
      `update tenant.print_outputs set state = 'expired'
        where tenant_id = $1::uuid and id = any($2::uuid[]) and state = 'done'
          and attached_at is null and expires_at < $3::timestamptz
        returning 1`,
      [tx.tenantId, expired.map((r) => r.id), now.toISOString()],
    );
    counts.expired = rows.length;
  }
  if (failed.length > 0) {
    const rows = await tx.query(
      `update tenant.print_outputs set file_id = null
        where tenant_id = $1::uuid and id = any($2::uuid[]) and state = 'failed'
          and file_id = any($3::uuid[])
        returning 1`,
      [tx.tenantId, failed.map((r) => r.id), fileIdsOf(failed)],
    );
    counts.failedFiles = rows.length;
  }
  if (stuck.length > 0) {
    const rows = await tx.query(
      `update tenant.print_outputs
          set state = 'failed', error = $3, finished_at = now()
        where tenant_id = $1::uuid and id = any($2::uuid[]) and state in ('queued', 'running')
          and created_at < $4::timestamptz - make_interval(secs => $5::int)
        returning 1`,
      [tx.tenantId, stuck, PRINT_TIMEOUT_CODE, now.toISOString(), OUTPUT_STUCK_SECONDS],
    );
    counts.timedOut = rows.length;
  }
  return counts;
}

const totalOf = (c: OutputsCleanupCounts): number => c.expired + c.failedFiles + c.timedOut;

/**
 * One run of `print.outputs.cleanup` at `now` (default: the current time; the tests' clock): one
 * slice of at most 1,000 rows, `again` when the slice was full.
 */
export async function printOutputsCleanupRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const now = options.now ?? new Date();
  const found = await ctx.db.read((tx) => candidatesIn(tx, now));
  // The bytes first: a row changes only once its file is gone from the store.
  const expired = await removeBytes(ctx.tenantId, found.expired);
  const failed = await removeBytes(ctx.tenantId, found.failed);
  if (expired.length + failed.length + found.stuck.length === 0) return;
  const counts = await ctx.commit<OutputsCleanupCounts>({
    actor: ctx.actor,
    action: 'print.outputs.cleanup',
    object: { kind: 'print_output', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => applySlice(tx, expired, failed, found.stuck, now),
    audit: (c): Json => ({ ...c }),
    events: (c) => [{ topic: 'print.outputs.cleanup', payload: { ...c } }],
  });
  return totalOf(counts) >= OUTPUTS_CLEANUP_SLICE ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines `print.outputs.cleanup` and its daily schedule, unless this process knows it already. */
export function registerPrintOutputsCleanupJob(): void {
  if (jobByName(PRINT_OUTPUTS_CLEANUP_JOB)) return;
  const job = defineJob({
    name: PRINT_OUTPUTS_CLEANUP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => printOutputsCleanupRun(ctx),
  });
  defineSchedule({ name: PRINT_OUTPUTS_CLEANUP_JOB, job, everySeconds: 86400 });
}
