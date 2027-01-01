// The delegation rule of roles held by people: `members.*` when a role is given, taken or offered in
// an invitation, `portalUsers.invite` and `.update` when a portal role is given or taken, and the
// sign-in instance when an invitation is accepted (./auth/instance.ts). Also where an administrator
// decides which roles others get later: the default roles of a sign-on connection, the map of the
// directory's groups and a token of the directory feed (./procedures/signin-sso.ts). And where no role
// changes hands but what one gives does: a member's units and groups, a group's members and a unit's
// parent (./procedures/org.ts, `withMoves`), by hand or by the map of the directory's groups.
// Publishing a role is judged elsewhere (`roleDelegationIssues` of `@erp/config`).
import { effectiveConfig, isMemberRole, isPortalRole, type RoleAudience } from '@erp/config';
import {
  holdPublishedVersion,
  loadConfigInput,
  publishedVersionIn,
  rolesOf,
  toSchemaView,
} from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import {
  covers,
  coversMovedMember,
  coversPlacedRole,
  grantsOf,
  type OpenedField,
  type OrgChange,
  openedBeyond,
  type RoleDef,
  type RolePlaces,
  type UserAttributes,
  usesRoleVars,
} from '@erp/permissions';
import {
  attributesIn,
  getUserRoleIds,
  lockOrg,
  lockRoleAssignments,
  type OrgJudge,
  type RoleChange,
} from '@erp/permissions/server';
import { type AccessPolicy, effectivePolicy } from '@erp/records/model';
import { openingsIn } from './role-openings.ts';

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
   * `actorRoleIds` does not cover, by path; and one with the message `field_opened` per field that a
   * role added, which they do cover, opens beside another (permissions.md §2.17). `audience`: who the roles are handed to or taken from.
   * A role of the other audience is judged as one that is no longer live: handing it out is
   * refused, taking it away needs no rights (it gave nothing). The actor is a member whatever the
   * audience: a portal role among their ids counts for nothing. A role of members that something of
   * the configuration names is covered only by who has the same by their own roles (`openingsIn`).
   */
  uncovered(
    actorRoleIds: readonly string[],
    change: { before: readonly string[]; after: readonly string[] },
    audience?: RoleAudience,
    /** Where the member is, for a role over their units, groups or colleagues; absent: anywhere. */
    places?: ChangePlaces,
    /** More roles that the member may hold beside those of the change. */
    beside?: readonly string[],
  ): ValidationIssue[];
  /** The live member roles a rule of which names a unit, group or colleagues variable. */
  movable: ReadonlySet<string>;
  /**
   * Whether the holder of `actorRoleIds` may make `changes` to the units, groups or colleagues of a
   * member who holds `heldRoleIds` (`coversMovedMember`, permissions.md §2.15).
   */
  mayMove(
    actorRoleIds: readonly string[],
    heldRoleIds: readonly string[],
    changes: ReadonlySet<OrgChange>,
  ): boolean;
}

/** The places of a change of roles: for a role that is given and for one that is taken away. */
export interface ChangePlaces {
  given: RolePlaces;
  taken: RolePlaces;
}
const ANYWHERE: ChangePlaces = { given: 'anywhere', taken: 'anywhere' };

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

function ruleOf(loaded: Published): Delegation {
  let delegation = delegations.get(loaded);
  if (!delegation) {
    delegation = delegationIn(loaded);
    delegations.set(loaded, delegation);
  }
  return delegation;
}

/** What `opened` (`openedBeyond`) says of each change of a set of roles, every field once per role. */
function openedFields(
  opened: ReturnType<typeof openedBeyond>,
  rolesFor: (ids: readonly string[]) => RoleDef[],
  sets: readonly (readonly [readonly string[], readonly string[]])[],
  places: RolePlaces,
): OpenedField[] {
  const found = new Map<string, OpenedField>();
  for (const [before, after] of sets) {
    for (const o of opened(rolesFor(before), rolesFor(after), places)) {
      found.set(`${o.roleId} ${o.fieldId}`, o);
    }
  }
  return [...found.values()];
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

function delegationIn(loaded: Published): Delegation {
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
  const hasOpenings = openingsIn(effective);
  const rolesHeldBy = (ids: readonly string[]) =>
    [...new Set(ids)].flatMap((id) => byAudience.members.get(id) ?? []);
  const rolesOfAudience = (audience: RoleAudience) => (ids: readonly string[]) =>
    [...new Set(ids)].flatMap((id) => byAudience[audience].get(id) ?? []);
  const applied = (policy: AccessPolicy) => [effectivePolicy(policy, schemaOf())];
  const movable = [...byAudience.members.values()].filter((r) => usesRoleVars(r.rules));
  return Object.freeze<Delegation>({
    version: loaded.version,
    managers: Object.freeze(managers),
    memberRoles,
    portalRoles,
    uncovered(
      actorRoleIds,
      { before, after },
      audience = 'members',
      places = ANYWHERE,
      beside = [],
    ) {
      const actorRoles = rolesHeldBy(actorRoleIds);
      const covered = (id: string, isGone: boolean): boolean => {
        const role = byAudience[audience].get(id);
        // A role that is no longer live, or is of the other audience, gives nothing: taking it
        // away needs no rights; handing it out is refused (fail closed; the known-role check and
        // `portal_role` normally refused it already).
        if (role === undefined) return isGone;
        if (!covers(actorRoles, role, { linked: audience === 'portal', applied }).ok) return false;
        // The portal has neither data sources nor workflows to start or approve, and no units.
        return (
          audience === 'portal' ||
          (coversPlacedRole(
            actorRoles,
            role,
            isGone ? places.taken : places.given,
            rolesHeldBy([...(isGone ? before : after), ...beside]),
          ) &&
            hasOpenings(actorRoles, id))
        );
      };
      const added = after.filter((id) => !before.includes(id) && !covered(id, false));
      const removed = before.filter((id) => !after.includes(id) && !covered(id, true));
      const refused = new Set([...added, ...removed]);
      // What a role that is given opens beside each role that its holder keeps, or may hold besides.
      const given = after.filter((id) => !before.includes(id) && !refused.has(id));
      const opened = openedFields(
        openedBeyond(actorRoles, { linked: audience === 'portal', applied }),
        rolesOfAudience(audience),
        [[before, after], ...given.flatMap((id) => beside.map((b) => [[b], [b, id]] as const))],
        places.given,
      ).filter((o) => given.includes(o.roleId));
      const issues: ValidationIssue[] = [...refused].map((id) => ({
        path: `roleIds.${id}`,
        code: 'exceeds_own_rights',
      }));
      for (const { roleId, fieldId } of opened) {
        issues.push({
          path: `roleIds.${roleId}`,
          code: 'exceeds_own_rights',
          message: 'field_opened',
          ...(fieldId === undefined ? {} : { fieldId }),
        });
      }
      return issues.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    },
    movable: frozenSet(movable.map((r) => r.id)),
    mayMove: (actorRoleIds, heldRoleIds, changes) =>
      coversMovedMember(rolesHeldBy(actorRoleIds), rolesHeldBy(heldRoleIds), changes, {
        applied,
      }).ok,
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
  const changes = await tx.query<{ before: unknown }>(
    `select a.detail -> 'before' as before from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'roles.assign'
        and a.object_kind = 'user' and a.object_id = $2
        and a.at >= (select v.created_at from tenant.config_versions v
                      where v.tenant_id = $1::uuid and v.version = $3::int)`,
    [tx.tenantId, userId, version],
  );
  let held = await memberRoleIdsIn(tx, userId);
  for (const [at, { before }] of changes.entries()) {
    const then: unknown[] = Array.isArray(before) ? before : [];
    held = at === 0 ? then.map(String) : held.filter((id) => then.includes(id));
  }
  return held;
}

/**
 * The delegation rule and what one member does not cover of a change of members' roles, by the
 * roles they hold (`Delegation.uncovered`).
 */
export interface Coverage {
  delegation: Delegation;
  /** `places`: `joining` for roles that people get who join; absent: anywhere. */
  uncovered(
    change: { before: readonly string[]; after: readonly string[] },
    places?: ChangePlaces,
    beside?: readonly string[],
  ): ValidationIssue[];
  joining: ChangePlaces;
  /** `Delegation.mayMove` for anybody who may hold all of `heldRoleIds`. */
  mayMove(heldRoleIds: readonly string[], changes: ReadonlySet<OrgChange>): boolean;
}

/** The place of somebody who is no member yet. */
const NOWHERE: UserAttributes = {
  orgUnits: [],
  orgUnitsBelow: [],
  groups: [],
  colleagues: [],
  primaryOrgUnit: null,
};

/**
 * Where the member `userId` (null: somebody who joins) and the actor are while the roles of `change`
 * are given or taken. Read under the org lock with `lock`, which goes after the lock of role
 * assignments, so nobody is moved between this and the write; and only when a role of the change names
 * a unit, group or colleagues variable. While the map of the company's directory gives units or groups
 * a role that is given counts as given anywhere: the directory places its people later.
 */
export async function placesIn(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  delegation: Delegation,
  who: { actorId: string; userId: string | null },
  change: { before: readonly string[]; after: readonly string[] },
  { lock = false } = {},
): Promise<ChangePlaces> {
  if (![...change.before, ...change.after].some((id) => delegation.movable.has(id))) {
    return ANYWHERE;
  }
  if (lock) await lockOrg(tx);
  const places: RolePlaces = {
    mine: await attributesIn(tx, who.actorId),
    theirs: who.userId === null ? NOWHERE : await attributesIn(tx, who.userId),
    theirId: who.userId,
  };
  const placedLater = await tx.query(
    `select 1 from tenant.directory_group_map
      where tenant_id = $1::uuid and target_kind <> 'role' limit 1`,
    [tx.tenantId],
  );
  return { given: placedLater.length > 0 ? 'anywhere' : places, taken: places };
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
  return untilSettled(tenantId, (stack) =>
    write(ruleOf(stack), async ({ tx }) => {
      if ((await publishedVersionIn(tx)) !== stack.version) throw new ConfigMoved();
    }),
  );
}

/**
 * Runs a write of a member's units and groups, a group's members or a unit's parent, judged as a
 * role write is: under the lock of role assignments, by the published configuration as it is there
 * and by the roles the member `userId` holds there. `write` hands the judge to the store. Refused at
 * `path` (`exceeds_own_rights`) is one that changes which records anybody's roles give, when the
 * member does not hold those rights on every record (permissions.md §2.15). What the company's own
 * directory sends is written without it (./scim/mapping.ts): who saved its map was asked.
 */
export const withMoves = <T>(
  tenantId: string,
  userId: string,
  path: string,
  write: (judge: OrgJudge) => Promise<T>,
): Promise<T> =>
  withDelegation(tenantId, (delegation, stillPublished) =>
    write({
      async ahead(tx) {
        await lockRoleAssignments(tx);
        await stillPublished({ tx });
      },
      async judge({ tx, moved, resorted }) {
        if (delegation.movable.size === 0) return;
        const actorRoleIds = await memberRoleIdsIn(tx, userId);
        if (resorted && (await givenByDirectory(tx, resorted))) {
          // Whom the directory places by it, now or later, is not known: whoever holds a role.
          const kinds = MOVED_BY_TARGET[resorted.kind];
          if (!delegation.mayMove(actorRoleIds, await rolesOfAnybody(tx), new Set(kinds))) {
            throw new ValidationError([{ path, code: 'exceeds_own_rights' }]);
          }
        }
        for (const { userIds, changes } of await moved()) {
          for (const held of await roleSetsOf(tx, userIds, delegation.movable)) {
            if (delegation.mayMove(actorRoleIds, held, changes)) continue;
            throw new ValidationError([{ path, code: 'exceeds_own_rights' }]);
          }
        }
      },
    }),
  );

/** What the directory changes of a member by a target of each kind. */
export const MOVED_BY_TARGET: Readonly<
  Record<'role' | 'org_unit' | 'user_group', readonly OrgChange[]>
> = {
  role: [],
  org_unit: ['units', 'below', 'primary'],
  user_group: ['groups'],
};

/** Whether the map of the company's directory gives the unit or group. */
async function givenByDirectory(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  target: { kind: 'org_unit' | 'user_group'; id: string },
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.directory_group_map
      where tenant_id = $1::uuid and target_kind = $2 and target_id = $3::uuid limit 1`,
    [tx.tenantId, target.kind, target.id],
  );
  return rows.length > 0;
}

/** Every role that somebody holds, the directory gives, or a sign-on connection gives who joins. */
export async function rolesOfAnybody(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select role_id::text as id from tenant.user_roles where tenant_id = $1::uuid
     union
     select target_id::text from tenant.directory_group_map
      where tenant_id = $1::uuid and target_kind = 'role'
     union
     select unnest(default_role_ids)::text from tenant.sso_connections
      where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  return rows.map((r) => r.id);
}

/** The different sets of roles that those of `userIds` hold who hold one of `movable`. */
async function roleSetsOf(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  userIds: readonly string[],
  movable: ReadonlySet<string>,
): Promise<string[][]> {
  if (userIds.length === 0) return [];
  const rows = await tx.query<{ role_ids: string[] }>(
    `select distinct s.role_ids from (
       select array_agg(r.role_id::text order by r.role_id) as role_ids from tenant.user_roles r
        where r.tenant_id = $1::uuid and r.user_id = any($2::uuid[])
        group by r.user_id having bool_or(r.role_id = any($3::uuid[]))) s`,
    [tx.tenantId, userIds, [...movable]],
  );
  return rows.map((r) => r.role_ids);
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
    const by = (held: readonly string[], joining: ChangePlaces): Coverage => ({
      delegation,
      joining,
      uncovered: (change, places, beside) =>
        delegation.uncovered(held, change, 'members', places, beside),
      mayMove: (heldRoleIds, changes) => delegation.mayMove(held, heldRoleIds, changes),
    });
    const joiningIn = (tx: Pick<TenantWriteTx, 'query' | 'tenantId'>) =>
      placesIn(
        tx,
        delegation,
        { actorId: userId, userId: null },
        { before: [], after: [...delegation.movable] },
      );
    const before = by(await getUserRoleIds(db, userId), await db.read(joiningIn));
    return write(before, async (tx) => {
      await hold(tx);
      return by(await memberRoleIdsIn(tx, userId), await joiningIn(tx));
    });
  });
