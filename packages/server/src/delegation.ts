// The delegation rule of roles held by people: `members.*` when a role is given, taken or offered in
// an invitation, `portalUsers.invite` and `.update` when a portal role is given or taken, and the
// sign-in instance when an invitation is accepted (./auth/instance.ts). Also where an administrator
// decides which roles others get later: the default roles of a sign-on connection, the map of the
// directory's groups and a token of the directory feed (./procedures/signin-sso.ts).
// Publishing a role is judged elsewhere (`roleDelegationIssues` of `@erp/config`).
import { effectiveConfig, isMemberRole, isPortalRole, type RoleAudience } from '@erp/config';
import {
  holdPublishedVersion,
  loadConfigInput,
  publishedVersionIn,
  rolesOf,
  toSchemaView,
} from '@erp/config/server';
import { AUDIT_LOG_SOURCE, type TenantDb, type TenantWriteTx, type ValidationIssue } from '@erp/db';
import { covers, grantsOf } from '@erp/permissions';
import { getUserRoleIds, type RoleChange } from '@erp/permissions/server';
import { effectivePolicy } from '@erp/records/model';

/**
 * The delegation rule where roles are handed out (design part 12, 2.13): the live roles of the
 * tenant's **published** configuration (never a preview or a draft), expanded. The actor is the
 * member of the request (a support session is its member), or the one who made an invitation.
 */
export interface Delegation {
  /** The published version the roles are of. */
  version: number;
  /**
   * The live roles whose grants hold `manageMembers` (`customize` does not imply it); never a
   * portal role, which no member holds.
   */
  managers: readonly string[];
  /** The ids of the live roles a member may hold. */
  memberRoles: ReadonlySet<string>;
  /** The ids of the live portal roles (design part 20, 2.10): no member is given one. */
  portalRoles: ReadonlySet<string>;
  /**
   * One `exceeds_own_rights` issue (`roleIds.<id>`) per role added or removed that the holder of
   * `actorRoleIds` does not cover, by path. `audience`: who the roles are handed to or taken from.
   * A role of the other audience is judged as one that is no longer live: handing it out is
   * refused, taking it away needs no rights (it gave nothing). The actor is a member whatever the
   * audience: a portal role among their ids counts for nothing.
   */
  uncovered(
    actorRoleIds: readonly string[],
    change: { before: readonly string[]; after: readonly string[] },
    audience?: RoleAudience,
  ): ValidationIssue[];
}

type Published = Awaited<ReturnType<typeof loadConfigInput>>;
/**
 * The rule of a loaded stack, made once per stack object: `loadConfigInput` keeps one per tenant
 * and published version and asks the database for that version each time, so a publish, a rollback
 * or another tenant is another object and never reads this one's rule. Reading the whole stack
 * again for every role write cost more than the write itself. Every request of the tenant shares
 * it, so nobody can change it (`delegationIn` freezes it).
 */
const delegations = new WeakMap<Published, Delegation>();

export const delegationOf = async (tenantId: string): Promise<Delegation> =>
  ruleOf(await loadConfigInput(tenantId));

/** The rule of a published stack that is loaded already. */
export function ruleOf(loaded: Published): Delegation {
  let delegation = delegations.get(loaded);
  if (!delegation) {
    delegation = delegationIn(loaded);
    delegations.set(loaded, delegation);
  }
  return delegation;
}

/** A set that refuses to be changed: freezing alone leaves a `Set` open to `add` and `delete`. */
function frozenSet(ids: readonly string[]): ReadonlySet<string> {
  const refuse = () => {
    throw new TypeError('the kept delegation rule cannot be changed');
  };
  return Object.freeze(
    Object.defineProperties(new Set(ids), {
      add: { value: refuse },
      delete: { value: refuse },
      clear: { value: refuse },
    }),
  );
}

/**
 * The rule of a stack as if it were published. For a stack that is not (an install, before it writes
 * the version: `./industry/install.ts`) nothing is kept.
 */
export function delegationIn(loaded: Pick<Published, 'version' | 'layers' | 'doc'>): Delegation {
  const effective = effectiveConfig({ layers: loaded.layers, doc: loaded.doc });
  let schema: ReturnType<typeof toSchemaView> | undefined;
  const schemaOf = () => {
    schema ??= toSchemaView(effective);
    return schema;
  };
  const live = effective.objects.filter((o) => o.kind === 'role');
  const liveIds = live.map((o) => o.id);
  const roles = rolesOf(effective, liveIds, schemaOf, 'any');
  const portalRoles = frozenSet(live.filter((o) => isPortalRole(o.body)).map((o) => o.id));
  const memberRoles = frozenSet(live.filter((o) => isMemberRole(o.body)).map((o) => o.id));
  const rolesFor = (ids: ReadonlySet<string>) =>
    new Map(roles.filter((r) => ids.has(r.id)).map((r) => [r.id, r]));
  const byAudience = { members: rolesFor(memberRoles), portal: rolesFor(portalRoles) };
  const managers = [...byAudience.members.values()]
    .filter((r) => grantsOf([r]).manageMembers)
    .map((r) => r.id);
  return Object.freeze<Delegation>({
    version: loaded.version,
    managers: Object.freeze(managers),
    memberRoles,
    portalRoles,
    uncovered(actorRoleIds, { before, after }, audience = 'members') {
      const actorRoles = actorRoleIds.flatMap((id) => byAudience.members.get(id) ?? []);
      const covered = (id: string, isGone: boolean): boolean => {
        const role = byAudience[audience].get(id);
        // A role that is no longer live, or is of the other audience, gives nothing: taking it
        // away needs no rights; handing it out is refused (fail closed; the known-role check and
        // `portal_role` normally refused it already).
        if (role === undefined) return isGone;
        return covers(actorRoles, role, {
          linked: audience === 'portal',
          applied: (policy) => [effectivePolicy(policy, schemaOf())],
        }).ok;
      };
      const added = after.filter((id) => !before.includes(id) && !covered(id, false));
      const removed = before.filter((id) => !after.includes(id) && !covered(id, true));
      return [...new Set([...added, ...removed])]
        .sort()
        .map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));
    },
  });
}

/** The role ids a member holds, read in the transaction `tx` (`RoleChange.roleIdsOf` in any write). */
export async function memberRoleIdsIn(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userId: string,
): Promise<string[]> {
  const rows = await tx.query<{ role_id: string }>(
    `select role_id::text as role_id from tenant.user_roles
      where tenant_id = $1::uuid and user_id = $2::uuid order by role_id`,
    [tx.tenantId, userId],
  );
  return rows.map((r) => r.role_id);
}

/**
 * How far back `rolesHeldSince` looks. Months of the audit log are dropped once they ended more
 * than 13 months ago (`ARCHIVE_AFTER_MONTHS` of `@erp/server-admin`), so a year of it is whole.
 */
export const ROLE_HISTORY_DAYS = 365;

/** What each change of a member's roles replaced and wrote since the version began, in no order. */
export async function roleChangesSince(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userId: string,
  version: number,
): Promise<{ before: string[]; after: string[] }[]> {
  const rows = await tx.query<{ before: unknown; after: unknown }>(
    `select a.detail -> 'before' as before, a.detail -> 'after' as after from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'roles.assign'
        and a.object_kind = 'user' and a.object_id = $2
        and a.at >= (select v.created_at from tenant.config_versions v
                      where v.tenant_id = $1::uuid and v.version = $3::int)`,
    [tx.tenantId, userId, version],
  );
  const ids = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  return rows.map(({ before, after }) => ({ before: ids(before), after: ids(after) }));
}

/** The roles every one of these changes found the member with; `now` when there is none. */
export const heldThroughout = (
  changes: readonly { before: readonly string[] }[],
  now: readonly string[],
): string[] => {
  const [first, ...more] = changes;
  return [...(first?.before ?? now)].filter((id) => more.every((c) => c.before.includes(id)));
};

/**
 * The roles a member held when the configuration version `version` began, as the audit log tells:
 * `setUserRoles`, the only writer of role assignments, notes the roles before each change. Given
 * are the roles that every change since found them with, in no order, so one that was given since,
 * also by two changes at once, does not count. One that only the last change took away does: they
 * held it at the time. What they hold now is for the caller to judge. Null where the log cannot tell: the
 * version is unknown or older than `days`. A role given by who holds members is judged by the
 * version published when its transaction began or a later one (`withDelegation`), so a change that
 * was judged by `version` is never older than it here.
 */
export async function rolesHeldSince(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userId: string,
  version: number,
  days: number = ROLE_HISTORY_DAYS,
): Promise<string[] | null> {
  const [began] = await tx.query<{ known: boolean }>(
    `select created_at > now() - make_interval(days => $3::int) as known
       from tenant.config_versions where tenant_id = $1::uuid and version = $2::int`,
    [tx.tenantId, version, days],
  );
  if (began?.known !== true) return null;
  const changes = await roleChangesSince(tx, userId, version);
  return heldThroughout(changes, await memberRoleIdsIn(tx, userId));
}

/**
 * The delegation rule and what one member does not cover of a change of members' roles, by the
 * roles they hold (`Delegation.uncovered`).
 */
export interface Coverage {
  delegation: Delegation;
  uncovered(change: { before: readonly string[]; after: readonly string[] }): ValidationIssue[];
}

/** A publish came between the reads of a role write and its lock. */
class ConfigMoved extends Error {}
/** How often a role write starts again because of that before it gives up. */
const PUBLISH_TRIES = 5;

/**
 * Runs a role write judged by the published configuration as it is under the lock of role
 * assignments: `write` gets the rule and the stack it is of, loaded before the lock (nothing waits
 * for a second connection of the tenant's database while it is held), and calls `stillPublished` in
 * its `decide`. When another version was published meanwhile, nothing is written and `write` runs
 * again.
 */
export async function withDelegation<T>(
  tenantId: string,
  write: (
    delegation: Delegation,
    stillPublished: (change: Pick<RoleChange, 'tx'>) => Promise<void>,
    stack: Published,
  ) => Promise<T>,
): Promise<T> {
  return untilSettled(tenantId, (stack) => {
    const stillPublished = async ({ tx }: Pick<RoleChange, 'tx'>) => {
      if ((await publishedVersionIn(tx)) !== stack.version) throw new ConfigMoved();
    };
    return write(ruleOf(stack), stillPublished, stack);
  });
}

/** Runs `write` with the published stack, again while it ends with `ConfigMoved`. */
async function untilSettled<T>(
  tenantId: string,
  write: (stack: Published) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= PUBLISH_TRIES; attempt += 1) {
    const stack = await loadConfigInput(tenantId);
    try {
      return await write(stack);
    } catch (error) {
      if (!(error instanceof ConfigMoved)) throw error;
    }
  }
  throw new Error('the configuration kept changing while roles were written');
}

/**
 * Runs a write that stores a role id for others to act with (a webhook endpoint, the default roles
 * of a sign-on connection, the map of the directory's groups), judged by the published stack, which
 * is loaded before its transaction. `write` awaits `hold` there before it writes: a publish that
 * comes then waits until the write has ended, and when one came since the stack was loaded nothing
 * is written and `write` runs again with the new one. Not for a write that takes the lock of role
 * assignments: a publish takes that one after the version (`withDelegation`).
 */
export const holdingPublished = <T>(
  tenantId: string,
  write: (stack: Published, hold: (tx: TenantWriteTx) => Promise<void>) => Promise<T>,
): Promise<T> =>
  untilSettled(tenantId, (stack) =>
    write(stack, async (tx) => {
      if ((await holdPublishedVersion(tx)) !== stack.version) throw new ConfigMoved();
    }),
  );

/**
 * `holdingPublished` for what the member `userId` covers. `write` gets their coverage by the roles
 * they held before, for a refusal ahead of the transaction, and `inside`, which it awaits there
 * before it writes and which decides: by the roles they hold there, on the version held.
 */
export const withCoverage = <T>(
  db: TenantDb,
  userId: string,
  write: (before: Coverage, inside: (tx: TenantWriteTx) => Promise<Coverage>) => Promise<T>,
): Promise<T> =>
  holdingPublished(db.tenantId, async (stack, hold) => {
    const delegation = ruleOf(stack);
    const by = (held: readonly string[]): Coverage => ({
      delegation,
      uncovered: (change) => delegation.uncovered(held, change),
    });
    return write(by(await getUserRoleIds(db, userId)), async (tx) => {
      await hold(tx);
      return by(await memberRoleIdsIn(tx, userId));
    });
  });
