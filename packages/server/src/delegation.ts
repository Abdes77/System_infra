// The delegation rule of roles held by people: `members.*` when a role is given, taken or offered in
// an invitation, and the sign-in instance when an invitation is accepted (./auth/instance.ts). Also
// where an administrator decides which roles others get later: the default roles of a sign-on
// connection, the map of the directory's groups and a token of the directory feed
// (./procedures/signin-sso.ts).
// Publishing a role is judged elsewhere (`roleDelegationIssues` of `@erp/config`).
import { effectiveConfig } from '@erp/config';
import { loadConfigInput, publishedVersionIn, rolesOf, toSchemaView } from '@erp/config/server';
import type { TenantDb, ValidationIssue } from '@erp/db';
import { covers, grantsOf } from '@erp/permissions';
import { getUserRoleIds, type RoleChange } from '@erp/permissions/server';

/**
 * The delegation rule where roles are handed out (design part 12, 2.13): the live roles of the
 * tenant's **published** configuration (never a preview or a draft), expanded. The actor is the
 * member of the request (a support session is its member), or the one who made an invitation.
 */
export interface Delegation {
  /** The published version the roles are of. */
  version: number;
  /** The live roles whose grants hold `manageMembers` (`customize` does not imply it). */
  managers: string[];
  /**
   * One `exceeds_own_rights` issue (`roleIds.<id>`) per role added or removed that the holder of
   * `actorRoleIds` does not cover, by path.
   */
  uncovered(
    actorRoleIds: readonly string[],
    change: { before: readonly string[]; after: readonly string[] },
  ): ValidationIssue[];
}

export async function delegationOf(tenantId: string): Promise<Delegation> {
  const loaded = await loadConfigInput(tenantId);
  const effective = effectiveConfig({ layers: loaded.layers, doc: loaded.doc });
  let schema: ReturnType<typeof toSchemaView> | undefined;
  const schemaOf = () => {
    schema ??= toSchemaView(effective);
    return schema;
  };
  const liveIds = effective.objects.filter((o) => o.kind === 'role').map((o) => o.id);
  const roles = new Map(rolesOf(effective, liveIds, schemaOf).map((r) => [r.id, r]));
  return {
    version: loaded.version,
    managers: [...roles.values()].filter((r) => grantsOf([r]).manageMembers).map((r) => r.id),
    uncovered(actorRoleIds, { before, after }) {
      const actorRoles = actorRoleIds.flatMap((id) => roles.get(id) ?? []);
      const covered = (id: string, isGone: boolean): boolean => {
        const role = roles.get(id);
        // A role that is no longer live gives nothing: taking it away needs no rights; handing
        // it out is refused (fail closed; the known-role check normally refused it already).
        return role === undefined ? isGone : covers(actorRoles, role).ok;
      };
      const added = after.filter((id) => !before.includes(id) && !covered(id, false));
      const removed = before.filter((id) => !after.includes(id) && !covered(id, true));
      return [...new Set([...added, ...removed])]
        .sort()
        .map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));
    },
  };
}

/** What the member `userId` does not cover, by the roles they hold now (`Delegation.uncovered`). */
export async function coverageOf(
  db: TenantDb,
  userId: string,
): Promise<(change: { before: readonly string[]; after: readonly string[] }) => ValidationIssue[]> {
  const delegation = await delegationOf(db.tenantId);
  const held = await getUserRoleIds(db, userId);
  return (change) => delegation.uncovered(held, change);
}

/** A publish came between the reads of a role write and its lock. */
class ConfigMoved extends Error {}
/** How often a role write starts again because of that before it gives up. */
const PUBLISH_TRIES = 5;

/**
 * Runs a role write judged by the published configuration as it is under the lock of role
 * assignments: `write` gets the rule, loaded before the lock (nothing waits for a second connection
 * of the tenant's database while it is held), and calls `stillPublished` in its `decide`. When
 * another version was published meanwhile, nothing is written and `write` runs again.
 */
export async function withDelegation<T>(
  tenantId: string,
  write: (
    delegation: Delegation,
    stillPublished: (change: Pick<RoleChange, 'tx'>) => Promise<void>,
  ) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= PUBLISH_TRIES; attempt += 1) {
    const delegation = await delegationOf(tenantId);
    try {
      return await write(delegation, async ({ tx }) => {
        if ((await publishedVersionIn(tx)) !== delegation.version) throw new ConfigMoved();
      });
    } catch (error) {
      if (!(error instanceof ConfigMoved)) throw error;
    }
  }
  throw new Error('the configuration kept changing while roles were written');
}
