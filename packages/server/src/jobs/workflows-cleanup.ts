// The job `workflows.cleanup` (docs/design/part-08.md 2.43, 4.5): a schedule runs it daily per
// tenant, queue `bulk`, job feature `core` (always on, so a tenant whose `workflows.*` keys were
// switched off still sheds old rows). One run deletes, in one `ctx.commit` of at most 1,000 rows,
// rule after rule:
//   1. the step runs of runs that ended more than 90 days ago;
//   2. connector call records made more than 90 days ago;
//   3. the assignees, then the approvals, of runs that ended more than 90 days ago;
//   4. runs that ended more than 400 days ago and have no step run or approval left;
//   5. incoming-call receipts received more than a day ago;
//   6. usage rows of days more than 25 months ago;
//   7. definitions no remaining run names.
// A run that is not over (`running`, `waiting`, `paused`) is never touched, nor its step runs,
// approvals or definition. Times are compared in UTC against the engine's clock (`clockNow()`).
// Rule 7 races `startRun`, which inserts a run and then its definition `on conflict do nothing`:
// `startRun` holds `for key share` on the definition row until it commits; rule 7 locks the rows
// no run names `for update skip locked` (a held row is skipped) and then deletes those that a
// second `not exists` test, in a snapshot taken after the locks, still finds unnamed, so it never
// deletes the definition of a run being started or just committed. A full slice returns `again`.
import { commitChange, type Json, OUTBOX_SOURCE, type TenantWriteTx } from '@erp/db';
import {
  accountOpen,
  defineJob,
  defineSchedule,
  enqueueJob,
  type JobContext,
  type JobResult,
  jobByName,
} from '@erp/jobs';
import { clearLeftRoles } from '../auth/left-roles.ts';
import { isMember, listTenantMembers } from '../auth/members.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { clockNow } from '../workflows/clock.ts';
import { FAILED_ATTEMPTS, hasLostSchedule, WORKFLOWS_ARM_JOB } from '../workflows/schedules.ts';
import { settleApprovals } from './workflows-leave.ts';
import { failStepForGood, stepJobHooks } from './workflows-step.ts';

export const WORKFLOWS_CLEANUP_JOB = 'workflows.cleanup';
/** The most rows one run deletes, in all. */
export const WORKFLOWS_CLEANUP_SLICE = 1000;
/** Step runs (and approvals) of a run that ended more than this many days ago are deleted. */
export const STEP_RUN_RETENTION_DAYS = 90;
/** Connector call records older than this many days are deleted. */
export const CONNECTOR_CALL_RETENTION_DAYS = 90;
/** Runs that ended more than this many days ago are deleted. */
export const RUN_RETENTION_DAYS = 400;
/** Incoming-call receipts older than this many days are deleted. */
export const HOOK_RECEIPT_RETENTION_DAYS = 1;
/** Usage rows of days more than this many months ago are deleted. */
export const USAGE_RETENTION_MONTHS = 25;

const DAY_MS = 86_400_000;
/** The statuses of a run that is over: only these runs and their rows are ever deleted. */
const ENDED = `('done', 'failed', 'cancelled')`;

/** What one run deleted, per rule. */
export interface WorkflowsCleanupCounts {
  stepRuns: number;
  connectorCalls: number;
  assignees: number;
  approvals: number;
  runs: number;
  hookReceipts: number;
  usage: number;
  definitions: number;
}

/** The cut-off times of one run, in UTC. */
interface Cutoffs {
  stepRuns: string;
  calls: string;
  runs: string;
  receipts: string;
  /** The first day kept of `workflow_usage` (`yyyy-mm-dd`, UTC). */
  usageDay: string;
}

/** The cut-offs at `now`. */
export function cutoffsAt(now: Date): Cutoffs {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const today = now.toISOString().slice(0, 10);
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  // 25 months back; a day the month lacks (31 into a 30-day month) is its last day.
  const months = y * 12 + (m - 1) - USAGE_RETENTION_MONTHS;
  const year = Math.floor(months / 12);
  const month = months % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const usageDay = new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10);
  return {
    stepRuns: before(STEP_RUN_RETENTION_DAYS),
    calls: before(CONNECTOR_CALL_RETENTION_DAYS),
    runs: before(RUN_RETENTION_DAYS),
    receipts: before(HOOK_RECEIPT_RETENTION_DAYS),
    usageDay,
  };
}

/** A run of the tenant that ended before `$2` (the alias `r`). */
const endedBefore = `r.tenant_id = $1::uuid and r.status in ${ENDED}
  and r.finished_at is not null and r.finished_at < $2::timestamptz`;

/** Deletes in one transaction, rule after rule, until the slice is used up. */
async function deleteSlice(tx: TenantWriteTx, cut: Cutoffs): Promise<WorkflowsCleanupCounts> {
  let left = WORKFLOWS_CLEANUP_SLICE;
  const run = async (sql: string, params: unknown[]): Promise<number> => {
    if (left <= 0) return 0;
    const rows = await tx.query(sql, [tx.tenantId, ...params, left]);
    left -= rows.length;
    return rows.length;
  };
  const counts: WorkflowsCleanupCounts = {
    stepRuns: 0,
    connectorCalls: 0,
    assignees: 0,
    approvals: 0,
    runs: 0,
    hookReceipts: 0,
    usage: 0,
    definitions: 0,
  };
  // Each delete names its rows by their address (`ctid`) in an array its subquery builds once
  // (an InitPlan), never by `in (select ... limit)`: that form is planned as a semi-join, and on
  // statistics that miss the tenant's rows (a table never analysed since they were written) the
  // planner re-runs the whole subquery for every row of the tenant, so 2,500 step runs took past
  // the transaction limit. The array is read and used in one statement, so one snapshot: no
  // address can move between the two; a row another transaction updates meanwhile is left for the
  // next run (its new version has another address).
  counts.stepRuns = await run(
    `delete from tenant.workflow_step_runs
      where tenant_id = $1::uuid
        and ctid = any(array(select s.ctid from tenant.workflow_step_runs s
                     join tenant.workflow_runs r on r.tenant_id = s.tenant_id and r.id = s.run_id
                    where s.tenant_id = $1::uuid and ${endedBefore}
                    limit $3))
      returning 1`,
    [cut.stepRuns],
  );
  counts.connectorCalls = await run(
    `delete from tenant.connector_calls
      where tenant_id = $1::uuid
        and ctid = any(array(select ctid from tenant.connector_calls
                    where tenant_id = $1::uuid and at < $2::timestamptz
                    limit $3))
      returning 1`,
    [cut.calls],
  );
  counts.assignees = await run(
    `delete from tenant.workflow_approval_assignees
      where tenant_id = $1::uuid
        and ctid = any(array(
          select x.ctid from tenant.workflow_approval_assignees x
            join tenant.workflow_approvals a on a.tenant_id = x.tenant_id and a.id = x.approval_id
            join tenant.workflow_runs r on r.tenant_id = a.tenant_id and r.id = a.run_id
           where x.tenant_id = $1::uuid and ${endedBefore}
           limit $3))
      returning 1`,
    [cut.stepRuns],
  );
  counts.approvals = await run(
    `delete from tenant.workflow_approvals
      where tenant_id = $1::uuid
        and ctid = any(array(select a.ctid from tenant.workflow_approvals a
                     join tenant.workflow_runs r on r.tenant_id = a.tenant_id and r.id = a.run_id
                    where a.tenant_id = $1::uuid and ${endedBefore}
                      and not exists (select 1 from tenant.workflow_approval_assignees x
                                       where x.tenant_id = a.tenant_id and x.approval_id = a.id)
                    limit $3))
      returning 1`,
    [cut.stepRuns],
  );
  counts.runs = await run(
    `delete from tenant.workflow_runs
      where tenant_id = $1::uuid
        and ctid = any(array(select r.ctid from tenant.workflow_runs r
                    where ${endedBefore}
                      and not exists (select 1 from tenant.workflow_step_runs s
                                       where s.tenant_id = r.tenant_id and s.run_id = r.id)
                      and not exists (select 1 from tenant.workflow_approvals a
                                       where a.tenant_id = r.tenant_id and a.run_id = r.id)
                    limit $3))
      returning 1`,
    [cut.runs],
  );
  counts.hookReceipts = await run(
    `delete from tenant.workflow_hook_receipts
      where tenant_id = $1::uuid
        and ctid = any(array(select ctid from tenant.workflow_hook_receipts
                                   where tenant_id = $1::uuid and received_at < $2::timestamptz
                                   limit $3))
      returning 1`,
    [cut.receipts],
  );
  counts.usage = await run(
    `delete from tenant.workflow_usage
      where tenant_id = $1::uuid
        and ctid = any(array(select ctid from tenant.workflow_usage
                     where tenant_id = $1::uuid and day < $2::date
                     limit $3))
      returning 1`,
    [cut.usageDay],
  );
  // Rule 7 in two statements. The first locks the definitions no run names `for update skip
  // locked`: one a start holds (its run not committed yet) is skipped. The second deletes the
  // locked rows that its own, later snapshot still finds unnamed: a start that committed between
  // the first statement's snapshot and its lock (its lock released, its run invisible to that
  // snapshot) is seen there and keeps its definition. A start that reaches a row after it was
  // locked waits for this transaction and writes the row again (`runs.ts`).
  if (left > 0) {
    const locked = await tx.query<{ workflow_id: string; hash: string }>(
      `select d.workflow_id::text as workflow_id, d.hash from tenant.workflow_definitions d
        where d.tenant_id = $1::uuid
          and not exists (select 1 from tenant.workflow_runs r
                           where r.tenant_id = d.tenant_id and r.workflow_id = d.workflow_id
                             and r.def_hash = d.hash)
        limit $2
          for update skip locked`,
      [tx.tenantId, left],
    );
    if (locked.length > 0) {
      const gone = await tx.query(
        `delete from tenant.workflow_definitions d
          where d.tenant_id = $1::uuid
            and (d.workflow_id, d.hash) in (select * from unnest($2::uuid[], $3::text[]))
            and not exists (select 1 from tenant.workflow_runs r
                             where r.tenant_id = d.tenant_id and r.workflow_id = d.workflow_id
                               and r.def_hash = d.hash)
          returning 1`,
        [tx.tenantId, locked.map((d) => d.workflow_id), locked.map((d) => d.hash)],
      );
      counts.definitions = gone.length;
    }
  }
  return counts;
}

const totalOf = (c: WorkflowsCleanupCounts): number =>
  c.stepRuns +
  c.connectorCalls +
  c.assignees +
  c.approvals +
  c.runs +
  c.hookReceipts +
  c.usage +
  c.definitions;

/** The most lost step runs one run closes. */
export const LOST_STEP_SLICE = 200;

/**
 * The daily pass for what a job killed outside its handler left behind (review G, G1 and G2),
 * when neither the handler nor the job's own `failed` could close it (the tenant's database was
 * away too): an open step run whose job failed for good ends its run `failed`,
 * `retries_exhausted`; a schedule row whose job is gone, done or failed for good is armed anew by
 * `workflows.arm`. Resolves to what it did; a tenant with nothing lost writes nothing.
 */
export async function closeLost(
  ctx: Pick<JobContext, 'db' | 'actor'>,
): Promise<{ steps: number; armed: boolean }> {
  const lost = await ctx.db.read((tx) =>
    tx.query<{ run_id: string; id: string; outbox_id: string }>(
      `select s.run_id::text as run_id, s.id::text as id, s.outbox_id::text as outbox_id
         from tenant.workflow_step_runs s
         join ${OUTBOX_SOURCE} o on o.tenant_id = s.tenant_id and o.id = s.outbox_id
        where s.tenant_id = $1::uuid and s.status in ('queued', 'running', 'waiting')
          and o.processed_at is null and o.attempts >= ${FAILED_ATTEMPTS}
        order by s.id limit ${LOST_STEP_SLICE}`,
      [tx.tenantId],
    ),
  );
  let steps = 0;
  for (const row of lost) {
    const ids = { runId: row.run_id, stepRunId: row.id, outboxId: row.outbox_id };
    if (await failStepForGood(ctx.db, ids)) steps++;
  }
  const armed = await hasLostSchedule(ctx.db);
  if (armed) {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'workflow.schedules.rearm',
      object: { kind: 'workflow', id: ctx.db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, WORKFLOWS_ARM_JOB, {}),
      audit: (): Json => ({}),
      events: () => [{ topic: 'workflow.schedules.rearm', payload: {} }],
    });
  }
  return { steps, armed };
}

const sharedRuntime = runtimeReader();

/** Whether the tenant's account is open: as the runner asks it for a job that waits. */
async function mayDecide(tenantId: string): Promise<boolean> {
  const state = await (stepJobHooks.runtime ?? sharedRuntime).get(tenantId);
  return state !== null && accountOpen({ status: state.status, stage: state.billing.stage });
}

/**
 * The daily pass for the open approval tasks of people who are no members: of somebody who left while
 * the approval step was asking them, of a removal cut short, and of who left before their tasks went
 * with them. Each goes the way of a removal (`clearLeftRoles`). Then the open approvals nobody is asked
 * for any more: their `workflows.leave` failed for good. Resolves to how many people.
 */
export async function closeLeftTasks(
  ctx: Pick<JobContext, 'db' | 'actor' | 'signal'>,
): Promise<number> {
  const { tenantId } = ctx.db;
  const settled = await ctx.db.read((tx) =>
    tx.query<{ id: string }>(
      `select a.id::text as id from tenant.workflow_approvals a
        where a.tenant_id = $1::uuid and a.state = 'open' and not exists (
          select 1 from tenant.workflow_approval_assignees m
           where m.tenant_id = a.tenant_id and m.approval_id = a.id and m.decision is null)
        order by a.created_at limit ${LOST_STEP_SLICE}`,
      [tx.tenantId],
    ),
  );
  const open = settled.map((r) => r.id);
  const asked = await ctx.db.read((tx) =>
    tx.query<{ user_id: string }>(
      `select distinct m.user_id::text as user_id from tenant.workflow_approval_assignees m
         join tenant.workflow_approvals a on a.tenant_id = m.tenant_id and a.id = m.approval_id
        where m.tenant_id = $1::uuid and m.decision is null and a.state = 'open'`,
      [tx.tenantId],
    ),
  );
  const members = new Set(
    asked.length === 0 ? [] : (await listTenantMembers(tenantId)).map((m) => m.userId),
  );
  const left = asked.map((r) => r.user_id).filter((id) => !members.has(id));
  // What fails does not hold up the rest; its error is thrown at the end.
  const failures: unknown[] = [];
  const attempt = (work: Promise<void>) => work.catch((error: unknown) => failures.push(error));
  for (const userId of left) {
    await attempt(clearLeftRoles(ctx.db, ctx.actor, userId, () => isMember(tenantId, userId)));
  }
  // Nothing is decided while the account is not open, as `workflows.leave` waits then.
  if (open.length > 0 && (await mayDecide(tenantId))) {
    await attempt(settleApprovals(ctx, open, null));
  }
  if (failures.length > 0) throw failures[0];
  return left.length;
}

/**
 * One run of `workflows.cleanup` at the engine's clock: one slice of at most 1,000 deleted rows,
 * `again` in a minute when the slice was full.
 */
export async function workflowsCleanupRun(ctx: JobContext): Promise<JobResult> {
  await closeLost(ctx);
  const cut = cutoffsAt(clockNow());
  const counts = await ctx.commit<WorkflowsCleanupCounts>({
    actor: ctx.actor,
    action: 'workflow.cleanup',
    object: { kind: 'workflow', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => deleteSlice(tx, cut),
    audit: (c): Json => ({ ...c }),
    events: (c) => [{ topic: 'workflow.cleanup', payload: { deleted: totalOf(c) } }],
  });
  if (totalOf(counts) >= WORKFLOWS_CLEANUP_SLICE) return { again: { afterSeconds: 60 } };
  // Last: it asks the sign-in store, and the deletions do not wait for that.
  await closeLeftTasks(ctx);
}

/** Defines `workflows.cleanup` and its daily schedule, unless this process knows it already. */
export function registerWorkflowsCleanupJob(): void {
  if (jobByName(WORKFLOWS_CLEANUP_JOB)) return;
  const job = defineJob({
    name: WORKFLOWS_CLEANUP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => workflowsCleanupRun(ctx),
  });
  defineSchedule({ name: WORKFLOWS_CLEANUP_JOB, job, everySeconds: 86400 });
}
