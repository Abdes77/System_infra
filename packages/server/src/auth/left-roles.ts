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
// Asking the sign-in store fails closed: the write that asked is rolled back.
// Used by `members.*` and by the acceptance of an invitation (./instance.ts).
import type { Actor, TenantDb } from '@erp/db';
import { setUserRoles } from '@erp/permissions/server';

/** The person, or the membership a role write is for, is gone: nothing is written. */
export class NoMember extends Error {}

/** Nothing to take: the person holds no roles, or is a member. */
class NothingLeft extends Error {}

/**
 * Takes every role of `userId` unless they are a member. `isMemberNow` is asked under the lock of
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
    decide: async ({ before }) => {
      if (before.length === 0 || (await isMemberNow())) throw new NothingLeft();
      return { keepHeld: [], issues: [] };
    },
  }).catch((error: unknown) => {
    if (!(error instanceof NothingLeft)) throw error;
  });
}
