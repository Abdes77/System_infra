// The job `workflows.leave` (docs/design/part-08.md 2.37): what becomes of the approvals somebody was
// asked for who has left the workspace. Payload `{ userId, approvalIds }`, queue `automation`, queued
// by the change that takes their roles and their open tasks (`clearLeftRoles`, ../auth/left-roles.ts).
// Each approval is settled in a change of its own (`settleLeft`, ../workflows/approvals.ts), which a
// second run finds done. What a job that failed for good left open, the daily `workflows.cleanup` settles. While the account is not open nothing is decided (`waits`), as an escalation
// waits then.
import { defineJob, type JobContext, jobByName } from '@erp/jobs';
import { WORKFLOWS_LEAVE_JOB } from '../auth/left-roles.ts';
import { listTenantMembers } from '../auth/members.ts';
import { tenantAdmins } from '../tenant-admins.ts';
import { settleLeft } from '../workflows/approvals.ts';

export { WORKFLOWS_LEAVE_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/**
 * Settles these approvals after `userId` left (null: nobody in particular), each by itself: one that
 * fails does not hold up the others, and its error is thrown at the end.
 */
export async function settleApprovals(
  ctx: Pick<JobContext, 'db' | 'actor' | 'signal'>,
  approvalIds: readonly string[],
  userId: string | null,
): Promise<void> {
  const { tenantId } = ctx.db;
  const [members, admins] = await Promise.all([
    listTenantMembers(tenantId),
    tenantAdmins(tenantId),
  ]);
  const told = {
    members: new Set(members.map((m) => m.userId)),
    admins: admins.map((a) => a.userId),
  };
  const failures: unknown[] = [];
  for (const approvalId of approvalIds) {
    ctx.signal.throwIfAborted();
    try {
      await settleLeft(ctx.db, ctx.actor, { approvalId, userId }, told);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
}

async function runLeave(ctx: JobContext): Promise<void> {
  const payload = ctx.event?.payload as { userId?: unknown; approvalIds?: unknown } | null;
  const userId = payload?.userId;
  const given = payload?.approvalIds;
  const approvalIds = Array.isArray(given) ? given.filter(isId) : [];
  if (!isId(userId) || approvalIds.length === 0) return;
  await settleApprovals(ctx, approvalIds, userId);
}

/** Defines the job `workflows.leave` once; a second call changes nothing. */
export function registerWorkflowsLeaveJob(): void {
  if (jobByName(WORKFLOWS_LEAVE_JOB)) return;
  defineJob({
    name: WORKFLOWS_LEAVE_JOB,
    queue: 'automation',
    feature: 'core',
    account: 'waits',
    handler: runLeave,
  });
}
