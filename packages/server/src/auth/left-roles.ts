// The roles in the name of someone who is no member (any more). The members of a workspace are in
// the sign-in store and their roles in the tenant's own database, so no one transaction writes both.
// What holds instead, all of it decided under the lock of role assignments (`setUserRoles`):
//   1. a role is written only to somebody the sign-in store then shows as a member
//      (`members.setRoles`), and what belongs to one membership (the roles an accepted invitation
//      carries, the roles a refused removal gives back) only while that very membership lasts;
//   2. a removal, once the membership is gone, takes what is left. It always waits for the lock, so
//      it finds every write that still saw the member, and every later one is refused by 1;
//   3. somebody about to become a member starts without roles: the same clearing runs before an
//      invitation is accepted, so what a removal cut short left behind is never handed back.
//      (An invitation is only made for somebody who is no member then.)
// One way in writes them the other way round: a first single sign-on (../sso/membership.ts) and the
// directory's map for somebody who joins by it (../scim/mapping.ts) give the roles just before the
// membership, so that a failure in between leaves no member without them. Those roles replace whatever
// was left, are written to nobody who is a member already, and go by 3 should the membership not follow.
// Asking the sign-in store fails closed: the write that asked is rolled back.
// The public links the person made (docs/design/part-20.md 4.6) end with their roles, by 2 and by 3
// and in a first single sign-on: `revokeLinksOf`, only under the lock and only once they are seen to
// be no member. Their open approval tasks go with the same write (`closeTasksOf`): what the others
// then make of each approval is decided by the job `workflows.leave` (../jobs/workflows-leave.ts),
// queued in that transaction. A link is made under the same lock by the roles its creator holds then, so nobody
// whose roles were taken makes another one.
// Used by `members.*`, by the acceptance of an invitation (./instance.ts) and by the directory feed.
import { type Actor, type TenantDb, type TenantWriteTx, writeAuditEntry } from '@erp/db';
import { enqueueJob } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';

/** The job that decides the approvals somebody who left was asked for. */
export const WORKFLOWS_LEAVE_JOB = 'workflows.leave';
/** The approvals one run of it looks at. */
const LEAVE_SLICE = 50;

/** The person, or the membership a role write is for, is gone: nothing is written. */
export class NoMember extends Error {}

/** Nothing to take: the person holds no roles and has no open link and no task, or is a member. */
class NothingLeft extends Error {}

/** The links `$2` made in the tenant `$1` that are neither revoked nor expired. */
const OPEN_LINKS = `tenant_id = $1::uuid and created_by = $2::uuid
  and revoked_at is null and expires_at > now()`;

/** The tasks of `$2` in the tenant `$1` that wait for a decision of theirs: `m` of the approval `a`. */
const OPEN_TASKS = `m.tenant_id = $1::uuid and m.user_id = $2::uuid and m.decision is null
  and a.tenant_id = m.tenant_id and a.id = m.approval_id and a.state = 'open'`;

/** Whether the person made a link that is neither revoked nor expired, or has a task open. */
async function hasOpenWork(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userId: string,
): Promise<boolean> {
  const [row] = await tx.query<{ found: boolean }>(
    `select exists (select 1 from tenant.portal_links where ${OPEN_LINKS})
         or exists (select 1 from tenant.workflow_approval_assignees m, tenant.workflow_approvals a
                     where ${OPEN_TASKS}) as found`,
    [tx.tenantId, userId],
  );
  return row?.found === true;
}

/**
 * Revokes the public links `userId` made that are neither revoked nor expired, and answers how many.
 * For somebody who is no member, asked under the lock of role assignments, which `tx` holds: a
 * member's links are only suspended by a change of their roles. The number goes into one audit row
 * of its own, as the audit detail of `roles.assign` is fixed (permissions.md §7.3); no token and no
 * note does. The outbox entry of the change is `roles.assigned`.
 */
async function revokeLinksOf(tx: TenantWriteTx, actor: Actor, userId: string): Promise<number> {
  const ended = await tx.query(
    `update tenant.portal_links set revoked_at = now() where ${OPEN_LINKS} returning id`,
    [tx.tenantId, userId],
  );
  if (ended.length > 0) {
    await writeAuditEntry(tx, {
      actor,
      action: 'portal.link.revoke',
      object: { kind: 'user', id: userId },
      detail: { userId, links: ended.length },
    });
  }
  return ended.length;
}

/**
 * Closes the approval tasks that wait for a decision of `userId`, and queues what has to be decided
 * then: for somebody who is no member, as `revokeLinksOf`. The task is taken away, so somebody who
 * is invited again does not find it; what they decided before stands. The number goes into one audit
 * row of its own.
 */
async function closeTasksOf(tx: TenantWriteTx, actor: Actor, userId: string): Promise<void> {
  const closed = await tx.query<{ id: string }>(
    `delete from tenant.workflow_approval_assignees m using tenant.workflow_approvals a
      where ${OPEN_TASKS} returning a.id::text as id`,
    [tx.tenantId, userId],
  );
  if (closed.length === 0) return;
  await writeAuditEntry(tx, {
    actor,
    action: 'approval.leave',
    object: { kind: 'user', id: userId },
    detail: { userId, approvals: closed.length },
  });
  const approvalIds = closed.map(({ id }) => id);
  for (let at = 0; at < approvalIds.length; at += LEAVE_SLICE) {
    const slice = approvalIds.slice(at, at + LEAVE_SLICE);
    await enqueueJob(tx, WORKFLOWS_LEAVE_JOB, { userId, approvalIds: slice });
  }
}

/** What somebody who is no member leaves behind besides roles: their links and their tasks. */
export async function endOpenWork(tx: TenantWriteTx, actor: Actor, userId: string): Promise<void> {
  await revokeLinksOf(tx, actor, userId);
  await closeTasksOf(tx, actor, userId);
}

/**
 * Takes every role of `userId`, ends the public links they made and closes their open approval tasks,
 * unless they are a member; also for somebody who has such links or tasks and no role any more. `isMemberNow` is asked under the lock of
 * role assignments, from the sign-in store and never through a session. The lock's holder waits for
 * a connection of the sign-in store only, for as long as a tenant transaction may last at most;
 * nobody waits for the lock inside a transaction of that store. There is no look without the lock
 * first: a write under way would be missed.
 */
export async function clearLeftRoles(
  db: TenantDb,
  actor: Actor,
  userId: string,
  isMemberNow: () => Promise<boolean>,
): Promise<void> {
  await setUserRoles(db, actor, userId, [], {
    decide: async ({ tx, before }) => {
      const anything = before.length > 0 || (await hasOpenWork(tx, userId));
      if (!anything || (await isMemberNow())) throw new NothingLeft();
      return { keepHeld: [], issues: [] };
    },
    alongside: async (tx) => {
      await endOpenWork(tx, actor, userId);
    },
  }).catch((error: unknown) => {
    if (!(error instanceof NothingLeft)) throw error;
  });
}
