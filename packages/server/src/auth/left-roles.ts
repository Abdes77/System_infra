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
// be no member. A link is made under the same lock by the roles its creator holds then, so nobody
// whose roles were taken makes another one.
// Used by `members.*`, by the acceptance of an invitation (./instance.ts) and by the directory feed.
import { type Actor, type TenantDb, type TenantWriteTx, writeAuditEntry } from '@erp/db';
import { setUserRoles } from '@erp/permissions/server';

/** The person, or the membership a role write is for, is gone: nothing is written. */
export class NoMember extends Error {}

/** Nothing to take: the person holds no roles and has no open link, or is a member. */
class NothingLeft extends Error {}

/** The links `$2` made in the tenant `$1` that are neither revoked nor expired. */
const OPEN_LINKS = `tenant_id = $1::uuid and created_by = $2::uuid
  and revoked_at is null and expires_at > now()`;

/** Whether the person made a link that is neither revoked nor expired. */
async function hasOpenLink(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userId: string,
): Promise<boolean> {
  const rows = await tx.query(`select 1 from tenant.portal_links where ${OPEN_LINKS} limit 1`, [
    tx.tenantId,
    userId,
  ]);
  return rows.length > 0;
}

/**
 * Revokes the public links `userId` made that are neither revoked nor expired, and answers how many.
 * For somebody who is no member, asked under the lock of role assignments, which `tx` holds: a
 * member's links are only suspended by a change of their roles. The number goes into one audit row
 * of its own, as the audit detail of `roles.assign` is fixed (permissions.md §7.3); no token and no
 * note does. The outbox entry of the change is `roles.assigned`.
 */
export async function revokeLinksOf(
  tx: TenantWriteTx,
  actor: Actor,
  userId: string,
): Promise<number> {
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
 * Takes every role of `userId` and ends the public links they made, unless they are a member; also
 * for somebody who has such links and no role any more. `isMemberNow` is asked under the lock of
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
      const anything = before.length > 0 || (await hasOpenLink(tx, userId));
      if (!anything || (await isMemberNow())) throw new NothingLeft();
      return { keepHeld: [], issues: [] };
    },
    alongside: async (tx) => {
      await revokeLinksOf(tx, actor, userId);
    },
  }).catch((error: unknown) => {
    if (!(error instanceof NothingLeft)) throw error;
  });
}
