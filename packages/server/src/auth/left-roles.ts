// The roles in the name of someone who is no member (any more). The members of a workspace are in
// the sign-in store and their roles in the tenant's own database, so no one transaction writes both:
// whoever writes roles looks afterwards whether the person is still a member, and whoever removes a
// member looks afterwards for roles; what either finds goes here. Used by `members.*` and by the
// acceptance of an invitation (./instance.ts).
import type { Actor, TenantDb } from '@erp/db';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';

/** The person is a member again. */
class MemberAgain extends Error {}

/**
 * Takes every role of `userId` unless they are a member. `isMemberNow` is asked under the lock of
 * role assignments, from the sign-in store and never through a session: somebody invited again gets
 * the invitation's roles only after they became a member, so roles that belong to a member are never
 * taken here. The lock's holder waits for the sign-in store's own connections only, which nobody who
 * waits for the lock holds.
 */
export async function clearLeftRoles(
  db: TenantDb,
  actor: Actor,
  userId: string,
  isMemberNow: () => Promise<boolean>,
): Promise<void> {
  if ((await getUserRoleIds(db, userId)).length === 0) return;
  await setUserRoles(db, actor, userId, [], {
    decide: async () => {
      if (await isMemberNow()) throw new MemberAgain();
      return { keepHeld: [], issues: [] };
    },
  }).catch((error: unknown) => {
    if (!(error instanceof MemberAgain)) throw error;
  });
}
