// The job `print.outputs.cleanup` (design part 10, 2.19, 2.20 and 4.2 "Jobs"): a schedule runs it
// daily per tenant. One run takes at most 1,000 rows of `tenant.print_outputs`, by three rules,
// and returns `again` when it changed a full slice (as `notifications-cleanup.ts`):
//
// - outputs `done` past `expires_at` and not attached to a record: the bytes first, then the
//   rows. `objectStore().remove` of each file, then one `ctx.commit` sets `deleted_at` on their
//   `file_objects` rows (kind `print_output` or `report_export`) and the state `expired`. A removal that fails leaves its row `done`, so
//   the next run tries again; a row is never `expired` while its bytes may still be stored;
// - `failed` rows that still hold a `file_id` (a run may have written the object before it
//   failed, or a stuck run was failed below): the bytes removed, the `file_objects` row (if any)
//   gets `deleted_at`, and the row's `file_id` is cleared, so the next run skips it;
// - `queued` and `running` rows created more than one hour ago: `failed` with `print_timeout`
//   (a `running` one that holds a `file_id` is taken by the rule above in a later run).
//
// Attached outputs are left alone: their file is an ordinary attachment of the record (2.21).
// `print.outputAttach` (T10AS07) runs in three steps (`print/outputs.ts`); a crash between them is
// repaired here, before the rules above see the row:
// - a `done`, unattached output whose file is kind `attachment` held by nobody (a crash after
//   the first step) gets the kind `print_output` back, once that step is more than an hour old
//   (an attach still under way is never undone under it), and is an ordinary output again. A file
//   a module took meanwhile (`files/take.ts`) is the module's and stays as it is;
// - an unattached output whose file a record claimed (a crash after the second step) gets
//   `attached_at`: it is attached, never expired or removed.
// The expired and failed rules never take an output whose file is kind `attachment`.
// Every statement names the run's tenant; nothing of another tenant is read or changed.
import type { Json, TenantReadTx, TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { ATTACHMENT_KIND, PRINT_OUTPUT_KIND, REPORT_EXPORT_KIND } from '../print/outputs.ts';

export const PRINT_OUTPUTS_CLEANUP_JOB = 'print.outputs.cleanup';
/** The most rows one run changes. */
export const OUTPUTS_CLEANUP_SLICE = 1000;
/** A `queued` or `running` row older than this many seconds is failed with `print_timeout`. */
export const OUTPUT_STUCK_SECONDS = 3600;
/** The error code of a row whose job never ended. */
export const PRINT_TIMEOUT_CODE = 'print_timeout';
/** An attach whose first step is older than this many seconds and held by no record is undone. */
export const ATTACH_STUCK_SECONDS = 3600;

/** The kinds of a made file: a print's PDF and a report's export, removed alike. */
const MADE_FILE_KINDS: readonly string[] = [PRINT_OUTPUT_KIND, REPORT_EXPORT_KIND];

/** What one run changed, per rule. */
export interface OutputsCleanupCounts {
  /** `done` rows past their expiry, now `expired`. */
  expired: number;
  /** `failed` rows whose file was removed. */
  failedFiles: number;
  /** `queued`/`running` rows failed with `print_timeout`. */
  timedOut: number;
  /** Outputs whose file an attach left kind `attachment` without a record: kind put back. */
  attachUndone: number;
  /** Outputs whose file a record claimed without `attached_at`: now attached. */
  attachDone: number;
}

interface WithFile {
  id: string;
  fileId: string | null;
}

interface Candidates {
  expired: WithFile[];
  failed: WithFile[];
  stuck: string[];
  /** Outputs whose attach stopped after its first step. */
  undo: WithFile[];
  /** Outputs whose attach stopped after the record claimed the file. */
  claimed: WithFile[];
}

/** The output's file is no attachment (in an attach, or claimed by a record). */
const NOT_ATTACHING = `not exists (
  select 1 from tenant.file_objects f
   where f.tenant_id = o.tenant_id and f.id = o.file_id and f.kind = '${ATTACHMENT_KIND}')`;

const withFile = (rows: Record<string, unknown>[]): WithFile[] =>
  rows.map((r) => ({
    id: String(r.id),
    fileId: r.file_id === null || r.file_id === undefined ? null : String(r.file_id),
  }));

/** The rows of the three rules, at most `OUTPUTS_CLEANUP_SLICE` in all, in one read. */
async function candidatesIn(tx: TenantReadTx, now: Date): Promise<Candidates> {
  let left = OUTPUTS_CLEANUP_SLICE;
  const at = now.toISOString();
  const undo = withFile(
    await tx.query(
      `select o.id::text as id, o.file_id::text as file_id from tenant.print_outputs o
         join tenant.file_objects f on f.tenant_id = o.tenant_id and f.id = o.file_id
        where o.tenant_id = $1::uuid and o.state = 'done' and o.attached_at is null
          and f.kind = $2 and f.record_id is null and f.attached_at is null
          and f.created_at < $3::timestamptz - make_interval(secs => $4::int)
        order by o.created_at, o.id
        limit $5`,
      [tx.tenantId, ATTACHMENT_KIND, at, ATTACH_STUCK_SECONDS, left],
    ),
  );
  left -= undo.length;
  const claimed =
    left > 0
      ? withFile(
          await tx.query(
            `select o.id::text as id, o.file_id::text as file_id from tenant.print_outputs o
               join tenant.file_objects f on f.tenant_id = o.tenant_id and f.id = o.file_id
              where o.tenant_id = $1::uuid and o.attached_at is null
                and f.kind = $2 and f.record_id is not null
              order by o.created_at, o.id
              limit $3`,
            [tx.tenantId, ATTACHMENT_KIND, left],
          ),
        )
      : [];
  left -= claimed.length;
  const expired =
    left > 0
      ? withFile(
          await tx.query(
            `select o.id::text as id, o.file_id::text as file_id from tenant.print_outputs o
              where o.tenant_id = $1::uuid and o.state = 'done' and o.attached_at is null
                and o.expires_at < $2::timestamptz and ${NOT_ATTACHING}
              order by o.expires_at, o.id
              limit $3`,
            [tx.tenantId, at, left],
          ),
        )
      : [];
  left -= expired.length;
  const failed =
    left > 0
      ? withFile(
          await tx.query(
            `select o.id::text as id, o.file_id::text as file_id from tenant.print_outputs o
              where o.tenant_id = $1::uuid and o.state = 'failed' and o.file_id is not null
                and ${NOT_ATTACHING}
              order by o.created_at, o.id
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
  return { expired, failed, stuck, undo, claimed };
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
  found: Candidates,
  expired: WithFile[],
  failed: WithFile[],
  now: Date,
): Promise<OutputsCleanupCounts> {
  const { stuck } = found;
  const counts: OutputsCleanupCounts = {
    expired: 0,
    failedFiles: 0,
    timedOut: 0,
    attachUndone: 0,
    attachDone: 0,
  };
  if (found.undo.length > 0) {
    // Each guarded as read: still unclaimed, still the file of a done, unattached output.
    const rows = await tx.query(
      `update tenant.file_objects f set kind = $3
         from tenant.print_outputs o
        where f.tenant_id = $1::uuid and f.id = any($2::uuid[]) and f.kind = $4
          and f.record_id is null and f.attached_at is null
          and f.created_at < $5::timestamptz - make_interval(secs => $6::int)
          and o.tenant_id = f.tenant_id and o.file_id = f.id and o.state = 'done'
          and o.attached_at is null
        returning 1`,
      [
        tx.tenantId,
        fileIdsOf(found.undo),
        PRINT_OUTPUT_KIND,
        ATTACHMENT_KIND,
        now.toISOString(),
        ATTACH_STUCK_SECONDS,
      ],
    );
    counts.attachUndone = rows.length;
  }
  if (found.claimed.length > 0) {
    const rows = await tx.query(
      `update tenant.print_outputs o set attached_at = now()
        where o.tenant_id = $1::uuid and o.id = any($2::uuid[]) and o.attached_at is null
          and exists (
            select 1 from tenant.file_objects f
             where f.tenant_id = o.tenant_id and f.id = o.file_id and f.kind = $3
               and f.record_id is not null)
        returning 1`,
      [tx.tenantId, found.claimed.map((r) => r.id), ATTACHMENT_KIND],
    );
    counts.attachDone = rows.length;
  }
  const removedFiles = [...fileIdsOf(expired), ...fileIdsOf(failed)];
  if (removedFiles.length > 0) {
    await tx.query(
      `update tenant.file_objects set deleted_at = now()
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = any($3::text[])
          and deleted_at is null`,
      [tx.tenantId, removedFiles, MADE_FILE_KINDS],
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

const totalOf = (c: OutputsCleanupCounts): number =>
  c.expired + c.failedFiles + c.timedOut + c.attachUndone + c.attachDone;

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
  const repairs = found.undo.length + found.claimed.length;
  if (expired.length + failed.length + found.stuck.length + repairs === 0) return;
  const counts = await ctx.commit<OutputsCleanupCounts>({
    actor: ctx.actor,
    action: 'print.outputs.cleanup',
    object: { kind: 'print_output', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => applySlice(tx, found, expired, failed, now),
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
