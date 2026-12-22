// The durable timer of scheduled imports (docs/design/part-09.md 2.43, 4.6): each active schedule
// has one queued job, its next firing, whose time and outbox id its row holds. "Now" is the caller's
// `clockNow()` (`../workflows/clock.ts`).
//
// The locks are taken in one order everywhere: the event of the firing, the row of the schedule, the
// row of the connection. A running firing holds its event before it reads anything (`ctx.commit` of
// `@erp/jobs`), so a change that took the row first and then the event could deadlock with it.
import type { TenantWriteTx } from '@erp/db';
import { cancelJob, enqueueJob } from '@erp/jobs';
import { nextRunAt } from '@erp/workflow';
import type { ImportSchedule } from './definition.ts';
import { type ImportScheduleRow, lockScheduleRow } from './row.ts';

/** The job of a firing; payload `{ scheduleId, at }`, with `manual: true` from `runNow`. */
export const IMPORT_SCHEDULES_FIRE_JOB = 'import_schedules.fire';

/**
 * Queues the first firing after `now` and stores it in the row, which the transaction has locked or
 * just inserted; the job of the firing before it is the caller's (`lockSchedule`). A schedule that
 * is none, which `definitionIssues` refuses, throws a `RangeError`.
 */
export async function armSchedule(
  tx: TenantWriteTx,
  row: { id: string; schedule: ImportSchedule },
  now: Date,
): Promise<{ nextAt: Date; outboxId: string }> {
  const nextAt = nextRunAt({ kind: 'schedule', ...row.schedule }, now);
  const at = nextAt.toISOString();
  const outboxId = await enqueueJob(
    tx,
    IMPORT_SCHEDULES_FIRE_JOB,
    { scheduleId: row.id, at },
    { runAt: nextAt },
  );
  await tx.query(
    `update tenant.import_schedules set next_at = $3::timestamptz, outbox_id = $4::uuid
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, row.id, at, outboxId],
  );
  return { nextAt, outboxId };
}

const SAVEPOINT = 'import_schedule_row';

/**
 * Takes the queued firing away and locks the row; null when there is no such schedule. The row it
 * returns still names the job taken away: the caller arms the schedule again, clears `next_at` and
 * `outbox_id`, or deletes it.
 *
 * Waiting for the event of a running firing, or for another change, can end with a new job in the
 * row. Its event must not be asked for under the row's lock, so the row is let go (a rollback to the
 * savepoint) and the two are taken again in their order. Each turn means another transaction armed
 * the schedule in between, so this ends.
 */
export async function lockSchedule(
  tx: TenantWriteTx,
  id: string,
): Promise<ImportScheduleRow | null> {
  const [seen] = await tx.query<{ outbox_id: string | null }>(
    `select outbox_id::text from tenant.import_schedules
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  if (!seen) return null;
  let job = seen.outbox_id;
  for (;;) {
    if (job !== null) await cancelJob(tx, job);
    await tx.query(`savepoint ${SAVEPOINT}`);
    const row = await lockScheduleRow(tx, id);
    const settled = row === null || row.outboxId === null || row.outboxId === job;
    if (!settled) await tx.query(`rollback to savepoint ${SAVEPOINT}`);
    await tx.query(`release savepoint ${SAVEPOINT}`);
    if (settled) return row;
    job = row.outboxId;
  }
}
