// The job `notifications.cleanup` (docs/design/part-07.md 4.1): a schedule runs it daily per
// tenant, and one run deletes, in one `ctx.commit` of at most 1,000 rows, what no one needs:
// notifications older than 180 days; push subscriptions that failed 10 times or more; and the
// rows of users who are no longer members in `notifications`, `push_subscriptions`,
// `notification_prefs` and `notification_users`. The member list is read once per run from the
// sign-in library (`listTenantMembers`); when it is empty or cannot be read, nothing is deleted
// by membership in that run. A full slice returns `again`, so the next run goes on.
import type { Json, TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { listTenantMembers } from '../auth/members.ts';

export const NOTIFICATIONS_CLEANUP_JOB = 'notifications.cleanup';
/** The most rows one run deletes. */
export const CLEANUP_SLICE = 1000;
/** Notifications older than this many days are deleted (the same for every tenant). */
export const NOTIFICATION_RETENTION_DAYS = 180;
/** A push subscription with this many failures or more is deleted. */
export const PUSH_FAILURES_MAX = 10;

const DAY_MS = 86_400_000;

/** What one run deleted, per rule. */
export interface CleanupCounts {
  /** Notifications older than the retention. */
  old: number;
  /** Push subscriptions with too many failures. */
  failedPush: number;
  /** Notifications of former members. */
  notifications: number;
  /** Push subscriptions of former members. */
  pushSubscriptions: number;
  /** Preferences of former members. */
  prefs: number;
  /** Settings rows (`notification_users`) of former members. */
  users: number;
}

/** The user ids of the tenant's members, or null when the list is empty or cannot be read. */
async function memberIds(tenantId: string): Promise<string[] | null> {
  try {
    const members = await listTenantMembers(tenantId);
    const ids = members.map((m) => m.userId).filter((id) => typeof id === 'string' && id !== '');
    return ids.length > 0 ? ids : null;
  } catch {
    // The sign-in store did not answer: no one is taken for a former member.
    return null;
  }
}

/** Deletes in one transaction, rule after rule, until the slice is used up. */
async function deleteSlice(
  tx: TenantWriteTx,
  cutoff: Date,
  members: string[] | null,
): Promise<CleanupCounts> {
  let left = CLEANUP_SLICE;
  const run = async (sql: string, params: unknown[]): Promise<number> => {
    if (left <= 0) return 0;
    const rows = await tx.query(sql, [tx.tenantId, ...params, left]);
    left -= rows.length;
    return rows.length;
  };
  const counts: CleanupCounts = {
    old: 0,
    failedPush: 0,
    notifications: 0,
    pushSubscriptions: 0,
    prefs: 0,
    users: 0,
  };
  counts.old = await run(
    `delete from tenant.notifications
      where tenant_id = $1::uuid
        and id in (select id from tenant.notifications
                    where tenant_id = $1::uuid and created_at < $2::timestamptz
                    limit $3)
      returning 1`,
    [cutoff.toISOString()],
  );
  counts.failedPush = await run(
    `delete from tenant.push_subscriptions
      where tenant_id = $1::uuid
        and id in (select id from tenant.push_subscriptions
                    where tenant_id = $1::uuid and failures >= $2
                    limit $3)
      returning 1`,
    [PUSH_FAILURES_MAX],
  );
  if (members === null) return counts;
  counts.notifications = await run(
    `delete from tenant.notifications
      where tenant_id = $1::uuid
        and id in (select id from tenant.notifications
                    where tenant_id = $1::uuid and not (user_id = any($2::uuid[]))
                    limit $3)
      returning 1`,
    [members],
  );
  counts.pushSubscriptions = await run(
    `delete from tenant.push_subscriptions
      where tenant_id = $1::uuid
        and id in (select id from tenant.push_subscriptions
                    where tenant_id = $1::uuid and not (user_id = any($2::uuid[]))
                    limit $3)
      returning 1`,
    [members],
  );
  counts.prefs = await run(
    `delete from tenant.notification_prefs
      where tenant_id = $1::uuid
        and (user_id, kind) in (select user_id, kind from tenant.notification_prefs
                                 where tenant_id = $1::uuid and not (user_id = any($2::uuid[]))
                                 limit $3)
      returning 1`,
    [members],
  );
  counts.users = await run(
    `delete from tenant.notification_users
      where tenant_id = $1::uuid
        and user_id in (select user_id from tenant.notification_users
                         where tenant_id = $1::uuid and not (user_id = any($2::uuid[]))
                         limit $3)
      returning 1`,
    [members],
  );
  return counts;
}

const totalOf = (c: CleanupCounts): number =>
  c.old + c.failedPush + c.notifications + c.pushSubscriptions + c.prefs + c.users;

/**
 * One run of `notifications.cleanup` at `now` (default: the current time; the tests' clock): one
 * slice of at most 1,000 deleted rows, `again` when the slice was full.
 */
export async function cleanupRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * DAY_MS);
  const members = await memberIds(ctx.tenantId);
  const counts = await ctx.commit<CleanupCounts>({
    actor: ctx.actor,
    action: 'notification.cleanup',
    object: { kind: 'notification', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => deleteSlice(tx, cutoff, members),
    audit: (c): Json => ({ ...c }),
    events: (c) => [{ topic: 'notification.cleanup', payload: { deleted: totalOf(c) } }],
  });
  return totalOf(counts) >= CLEANUP_SLICE ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines `notifications.cleanup` and its daily schedule, unless this process knows it already. */
export function registerNotificationsCleanupJob(): void {
  if (jobByName(NOTIFICATIONS_CLEANUP_JOB)) return;
  const job = defineJob({
    name: NOTIFICATIONS_CLEANUP_JOB,
    queue: 'bulk',
    feature: 'notifications.inbox',
    handler: (ctx) => cleanupRun(ctx),
  });
  defineSchedule({ name: NOTIFICATIONS_CLEANUP_JOB, job, everySeconds: 86400 });
}
