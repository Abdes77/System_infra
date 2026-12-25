// Schedules of workflows (docs/design/part-08.md 2.31, 4.5): one row of
// `tenant.workflow_schedules` per published, enabled workflow with a `schedule` trigger, and one
// durable delayed job `workflows.fire` per row (an outbox row with `available_at` = `next_at`,
// which a rebuilt queue does not lose). No polling.
// - `scheduledWorkflows(effective)`: the workflows that must have a row, **whatever the feature
//   keys**: a key switched on after a publish needs no republish, because `startRun` refuses
//   `feature_off` at fire time and the fire job still arms the next time.
// - `armSchedules(tx, effective, now)` makes the rows equal to them: a new one gets its row and
//   its job; a row whose `rev` or `spec` changed has its job cancelled and is armed anew; an
//   unchanged row keeps its job while that job is pending, and is armed anew from `now` when its
//   job is gone or done (a tenant restore brings back rows whose job already ran, and sets aside
//   jobs written after its restore point: docs/design/part-38.md 2.6); a row of a workflow gone,
//   disabled or no longer on a schedule has its job cancelled and is deleted.
// - `fireSchedule(db, tx, …)` is the work of one fire job inside its commit.
// "Now" is `clockNow()` of `./clock.ts`; the time-zone arithmetic is `nextRunAt` of
// `@erp/workflow`.
import type { EffectiveConfig } from '@erp/config';
import { OUTBOX_SOURCE, type TenantDb, type TenantWriteTx } from '@erp/db';
import { cancelJob, enqueueJob } from '@erp/jobs';
import { canonicalJson, nextRunAt, type Trigger } from '@erp/workflow';
import type { RuntimeReader } from '../middleware/tenant-state.ts';
import { isStartable, type SkipReason, startRun } from './runs.ts';

/**
 * An outbox row with this many attempts failed for good (`failEvent` of `@erp/db`): it stays open,
 * and nothing will ever run it, so it counts as gone (review G, G1; as `import-schedules/arm.ts`).
 */
export const FAILED_ATTEMPTS = 10;

/** The job that arms the schedules after every `config.published`. */
export const WORKFLOWS_ARM_JOB = 'workflows.arm';
/** The job of one firing; payload `{ workflowId, at }` (`at` an ISO time). */
export const WORKFLOWS_FIRE_JOB = 'workflows.fire';

export type ScheduleTrigger = Extract<Trigger, { kind: 'schedule' }>;

/** A published workflow that must have a schedule row. */
export interface ScheduledWorkflow {
  workflowId: string;
  rev: number;
  trigger: ScheduleTrigger;
}

/** The next firing of `trigger` after `after`, or null when the trigger is not a valid one. */
function nextOf(trigger: ScheduleTrigger, after: Date): Date | null {
  try {
    return nextRunAt(trigger, after);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/**
 * The enabled workflows of a published configuration with a valid `schedule` trigger and a first
 * step, whatever the tenant's feature keys.
 */
export function scheduledWorkflows(effective: EffectiveConfig | null): ScheduledWorkflow[] {
  const out: ScheduledWorkflow[] = [];
  for (const object of effective?.objects ?? []) {
    if (object.kind !== 'workflow') continue;
    const body = object.body;
    if (!isStartable(body, 'schedule')) continue;
    const trigger = body.trigger;
    if (nextOf(trigger, new Date(0)) === null) continue;
    out.push({ workflowId: object.id, rev: object.rev, trigger });
  }
  return out;
}

type ScheduleRow = {
  workflow_id: string;
  rev: number;
  spec: unknown;
  outbox_id: string | null;
  /** Whether the row's job is an outbox row of the tenant not processed yet. */
  job_pending: boolean;
};

/** What `armSchedules` did: the workflows armed (new or changed), kept and removed. */
export interface ArmResult {
  armed: string[];
  kept: number;
  removed: string[];
}

/** Queues the fire job of `workflowId` for `at` in `tx`; resolves to its outbox id. */
function queueFire(tx: TenantWriteTx, workflowId: string, at: Date): Promise<string> {
  return enqueueJob(tx, WORKFLOWS_FIRE_JOB, { workflowId, at: at.toISOString() }, { runAt: at });
}

/** Whether the tenant has any schedule row (a cheap read before a commit). */
export async function hasScheduleRows(db: TenantDb): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query('select 1 from tenant.workflow_schedules where tenant_id = $1::uuid limit 1', [
      tx.tenantId,
    ]),
  );
  return rows.length > 0;
}

/**
 * Makes `tenant.workflow_schedules` of the transaction's tenant equal to the schedule workflows of
 * `effective` (rows locked for the transaction), with `now` the time the next firings follow.
 */
export async function armSchedules(
  tx: TenantWriteTx,
  effective: EffectiveConfig | null,
  now: Date,
): Promise<ArmResult> {
  const wanted = new Map(scheduledWorkflows(effective).map((w) => [w.workflowId, w]));
  const rows = await tx.query<ScheduleRow>(
    `select s.workflow_id::text as workflow_id, s.rev, s.spec, s.outbox_id::text as outbox_id,
            exists (select 1 from ${OUTBOX_SOURCE} o
                     where o.tenant_id = s.tenant_id and o.id = s.outbox_id
                       and o.processed_at is null
                       and o.attempts < ${FAILED_ATTEMPTS}) as job_pending
       from tenant.workflow_schedules s where s.tenant_id = $1::uuid
      order by s.workflow_id for update of s`,
    [tx.tenantId],
  );
  const result: ArmResult = { armed: [], kept: 0, removed: [] };
  const existing = new Map(rows.map((r) => [r.workflow_id, r]));
  for (const row of rows) {
    if (wanted.has(row.workflow_id)) continue;
    if (row.outbox_id) await cancelJob(tx, row.outbox_id);
    await tx.query(
      'delete from tenant.workflow_schedules where tenant_id = $1::uuid and workflow_id = $2::uuid',
      [tx.tenantId, row.workflow_id],
    );
    result.removed.push(row.workflow_id);
  }
  for (const w of wanted.values()) {
    const row = existing.get(w.workflowId);
    const spec = canonicalJson(w.trigger);
    if (row?.job_pending && Number(row.rev) === w.rev && canonicalJson(row.spec) === spec) {
      result.kept++;
      continue;
    }
    const nextAt = nextOf(w.trigger, now);
    if (nextAt === null) continue; // unreachable: `scheduledWorkflows` kept valid triggers only
    if (row?.outbox_id) await cancelJob(tx, row.outbox_id);
    const outboxId = await queueFire(tx, w.workflowId, nextAt);
    await tx.query(
      `insert into tenant.workflow_schedules (tenant_id, workflow_id, rev, spec, next_at, outbox_id)
       values ($1::uuid, $2::uuid, $3::int, $4::jsonb, $5::timestamptz, $6::uuid)
       on conflict (tenant_id, workflow_id) do update
         set rev = excluded.rev, spec = excluded.spec, next_at = excluded.next_at,
             outbox_id = excluded.outbox_id`,
      [tx.tenantId, w.workflowId, w.rev, spec, nextAt.toISOString(), outboxId],
    );
    result.armed.push(w.workflowId);
  }
  return result;
}

/** Whether a schedule row of the tenant has no job that will fire it: gone, done or failed for good. */
export async function hasLostSchedule(db: TenantDb): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.workflow_schedules s
        where s.tenant_id = $1::uuid
          and not exists (select 1 from ${OUTBOX_SOURCE} o
                           where o.tenant_id = s.tenant_id and o.id = s.outbox_id
                             and o.processed_at is null and o.attempts < ${FAILED_ATTEMPTS})
        limit 1`,
      [tx.tenantId],
    ),
  );
  return rows.length > 0;
}

/** Whether the row of `workflowId` still waits for the firing `at` (a read before a commit). */
export async function scheduleDue(db: TenantDb, workflowId: string, at: Date): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.workflow_schedules
        where tenant_id = $1::uuid and workflow_id = $2::uuid and next_at = $3::timestamptz`,
      [tx.tenantId, workflowId, at.toISOString()],
    ),
  );
  return rows.length > 0;
}

/** What one fire did: nothing (the row no longer matches), or the run and the next time. */
export type FireResult =
  | { fired: false }
  | { fired: true; runId: string | null; skipped: SkipReason | null; nextAt: string | null };

/**
 * The firing `at` of `workflowId`, in `tx`: when the row still exists with `next_at` = `at`, starts
 * the run (trigger `{ kind: 'schedule', at }`, key `sch:<at ISO>`, nobody, depth 1), then arms the
 * next time from `now` (a missed time is not made up; never at or before `at`) and stores its job
 * and `last_fired_at`. A row that no longer matches: nothing.
 */
export async function fireSchedule(
  db: TenantDb,
  tx: TenantWriteTx,
  workflowId: string,
  at: Date,
  now: Date,
  options: { runtime?: RuntimeReader | undefined } = {},
): Promise<FireResult> {
  const [row] = await tx.query<{ spec: ScheduleTrigger }>(
    `select spec from tenant.workflow_schedules
      where tenant_id = $1::uuid and workflow_id = $2::uuid and next_at = $3::timestamptz
      for update`,
    [tx.tenantId, workflowId, at.toISOString()],
  );
  if (!row) return { fired: false };
  const started = await startRun(
    db,
    tx,
    { workflowId, trigger: { kind: 'schedule', at }, startedBy: null, depth: 1 },
    { runtime: options.runtime },
  );
  // A worker whose clock is behind the queue's could run the job before `at`: the next time
  // follows `at` then, so the same time is never armed twice.
  const from = now.getTime() > at.getTime() ? now : at;
  const nextAt = nextOf(row.spec, from);
  if (nextAt === null) {
    // A row armed from a trigger that no longer parses: it is taken away; the next publish arms
    // the workflow again if its trigger is valid by then.
    await tx.query(
      'delete from tenant.workflow_schedules where tenant_id = $1::uuid and workflow_id = $2::uuid',
      [tx.tenantId, workflowId],
    );
    return {
      fired: true,
      runId: 'runId' in started ? started.runId : null,
      skipped: 'skipped' in started ? started.skipped : null,
      nextAt: null,
    };
  }
  const outboxId = await queueFire(tx, workflowId, nextAt);
  await tx.query(
    `update tenant.workflow_schedules
        set next_at = $3::timestamptz, outbox_id = $4::uuid, last_fired_at = $5::timestamptz
      where tenant_id = $1::uuid and workflow_id = $2::uuid`,
    [tx.tenantId, workflowId, nextAt.toISOString(), outboxId, now.toISOString()],
  );
  return {
    fired: true,
    runId: 'runId' in started ? started.runId : null,
    skipped: 'skipped' in started ? started.skipped : null,
    nextAt: nextAt.toISOString(),
  };
}
