// The durable timer of scheduled imports (docs/design/part-09.md 2.43, 4.6): each active schedule
// has one queued job, its next firing, whose time and outbox id its row holds. "Now" is the caller's
// `clockNow()` (`../workflows/clock.ts`).
//
// The locks are taken in one order everywhere: the event of the firing, the row of the schedule, the
// row of the connection. A running firing holds its event before it reads anything (`ctx.commit` of
// `@erp/jobs`), so a change that took the row first and then the event could deadlock with it.
import { OUTBOX_SOURCE, type TenantDb, type TenantWriteTx } from '@erp/db';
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

/**
 * Pauses the locked row; its queued firing, which finds no time in the row then, is left alone. A
 * manual firing pauses the schedule while it holds an event of its own: asking for that of the queued
 * firing under the row's lock could deadlock with a change that has it and waits for the row.
 */
export async function pauseRow(tx: TenantWriteTx, id: string): Promise<void> {
  await tx.query(
    `update tenant.import_schedules
        set status = 'paused', next_at = null, outbox_id = null, version = version + 1,
            updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
}

/**
 * `armSchedule` for a schedule nobody judged anew: one that is none any more (a time zone that is
 * gone) would never fire again, so it is paused with `invalid_schedule`. False then.
 */
export async function armOrPause(
  tx: TenantWriteTx,
  row: { id: string; schedule: ImportSchedule },
  now: Date,
): Promise<boolean> {
  try {
    await armSchedule(tx, row, now);
    return true;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  await setLastCode(tx, row.id, 'invalid_schedule');
  await pauseRow(tx, row.id);
  return false;
}

const setLastCode = (tx: TenantWriteTx, id: string, code: string) =>
  tx.query(
    `update tenant.import_schedules set last_code = $3
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, code],
  );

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

/** An outbox row with this many attempts failed for good (`failEvent` of `@erp/db`); it stays open. */
const FAILED_ATTEMPTS = 10;

/** An active schedule nothing will fire: the job its row names is done, gone or failed for good. */
export interface LostSchedule {
  id: string;
  outboxId: string | null;
  /** Whether the job failed for good. */
  failed: boolean;
}

/** The tenant's active schedules without a pending job (a read before a commit). */
export async function lostSchedules(db: TenantDb): Promise<LostSchedule[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; outbox_id: string | null; failed: boolean }>(
      `select s.id::text, s.outbox_id::text, o.id is not null as failed
         from tenant.import_schedules s
         left join ${OUTBOX_SOURCE} o
           on o.tenant_id = s.tenant_id and o.id = s.outbox_id and o.processed_at is null
        where s.tenant_id = $1::uuid and s.status = 'active'
          and (o.id is null or o.attempts >= ${FAILED_ATTEMPTS})
        order by s.id`,
      [tx.tenantId],
    ),
  );
  return rows.map((r) => ({ id: r.id, outboxId: r.outbox_id, failed: r.failed }));
}

/** What `armLost` did: the schedules armed, and those paused because they are none any more. */
export interface ArmedLost {
  armed: string[];
  paused: string[];
}

/** Arms the schedules `lostSchedules` found, from `now`; the last code of a failed one is `failed`. */
export async function armLost(
  tx: TenantWriteTx,
  lost: readonly LostSchedule[],
  now: Date,
): Promise<ArmedLost> {
  const done: ArmedLost = { armed: [], paused: [] };
  for (const { id, outboxId, failed } of lost) {
    const row = await lockSchedule(tx, id);
    if (row?.status !== 'active') continue;
    // Armed by somebody else since it was read: `lockSchedule` took that job away, so the same time
    // is armed again, also when it is due already.
    const armedSince = row.outboxId !== outboxId && row.nextAt !== null;
    const from = armedSince && row.nextAt ? new Date(row.nextAt.getTime() - 1) : now;
    if (failed && !armedSince) await setLastCode(tx, id, 'failed');
    ((await armOrPause(tx, row, from)) ? done.armed : done.paused).push(id);
  }
  return done;
}
