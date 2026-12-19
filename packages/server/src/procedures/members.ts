// `members`: the people of a workspace, their invitations and roles. Every procedure needs the
// grant `manageMembers` (checked by the request path before a handler runs). Members and
// invitations are reached through `../auth/` only; roles through `@erp/permissions/server`.
import { effectiveConfig } from '@erp/config';
import { loadConfigInput, rolesOf, toSchemaView } from '@erp/config/server';
import { ForbiddenError, ValidationError, type ValidationIssue } from '@erp/db';
import { covers, grantsOf, type RoleDef, rolesPerUserLimit } from '@erp/permissions';
import { getUserRoleIds, removeOrgMember, setUserRoles } from '@erp/permissions/server';
import {
  countSeats,
  findMember,
  invitationsInLastDay,
  inviteMember,
  listInvitations,
  listMembers,
  MemberError,
  removeMember,
  revokeInvitation,
} from '../auth/index.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The most invitations a workspace may send in 24 hours, revoked ones included (F-11). */
export const INVITATIONS_PER_DAY = 50;

const iso = (d: Date): string => d.toISOString();

/** The contract error for what the sign-in library or the role store refused; else rethrown. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof MemberError) {
      if (error.reason === 'forbidden') throw raise.FORBIDDEN?.();
      if (error.reason === 'not_found') throw raise.NOT_FOUND?.();
      throw raise.VALIDATION?.({
        data: { issues: [{ path: error.field, code: error.code }] },
      });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    if (error instanceof ForbiddenError) throw raise.FORBIDDEN?.();
    throw error;
  }
}

/**
 * The distinct role ids, sorted, and one `unknown_role` issue (path `roleIds`) for each that the
 * tenant's configuration does not define. The one known-role check of every procedure that takes
 * role ids (`members.invite`, `members.setRoles`, `offline.settingsSet`); each adds its own limit.
 */
export function knownRoles(
  t: Pick<TenantContext, 'config'>,
  roleIds: readonly string[],
): { roleIds: string[]; issues: ValidationIssue[] } {
  const known = new Set(t.config.roles.map((r) => r.id));
  const distinct = [...new Set(roleIds)].sort();
  const issues = distinct
    .filter((id) => !known.has(id))
    .map(() => ({ path: 'roleIds', code: 'unknown_role' }));
  return { roleIds: distinct, issues };
}

/**
 * The distinct role ids, sorted. Refuses a role id the tenant's configuration does not define
 * and more roles than the tenant's `roles.perUser` (an invitation carrying them could not be accepted).
 */
function checkRoles(t: TenantContext, roleIds: readonly string[], errors: unknown): string[] {
  const { roleIds: distinct, issues } = knownRoles(t, roleIds);
  if (distinct.length > rolesPerUserLimit(t.limits))
    issues.push({ path: 'roleIds', code: 'out_of_range' });
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } });
  return distinct;
}

const seatLimitOf = (t: TenantContext): number | null => t.limits.seats ?? null;

/**
 * The delegation rule as the request path reads it (design part 12, 2.13): the live roles of the
 * tenant's **published** configuration (never a preview or a draft), expanded, and the roles the
 * member of the request holds there, read from the database now (a support session is its member).
 */
interface Delegation {
  /** The live role of the published configuration with this id, expanded; undefined: none. */
  live(roleId: string): RoleDef | undefined;
  /** The live roles whose grants hold `manageMembers` (`customize` does not imply it). */
  managers: string[];
  /** One `exceeds_own_rights` issue (`roleIds.<id>`) per role the actor does not cover. */
  uncovered(roleIds: readonly string[], options?: { allowGone?: boolean }): ValidationIssue[];
}

async function delegationOf(t: TenantContext): Promise<Delegation> {
  const loaded = await loadConfigInput(t.tenant.id);
  const effective = effectiveConfig({ layers: loaded.layers, doc: loaded.doc });
  let schema: ReturnType<typeof toSchemaView> | undefined;
  const schemaOf = () => {
    schema ??= toSchemaView(effective);
    return schema;
  };
  const liveIds = effective.objects.filter((o) => o.kind === 'role').map((o) => o.id);
  const roles = new Map(rolesOf(effective, liveIds, schemaOf).map((r) => [r.id, r]));
  const actorRoles = rolesOf(effective, await getUserRoleIds(t.db, t.user.id), schemaOf);
  const live = (roleId: string) => roles.get(roleId);
  return {
    live,
    managers: [...roles.values()].filter((r) => grantsOf([r]).manageMembers).map((r) => r.id),
    uncovered(roleIds, options = {}) {
      return [...new Set(roleIds)]
        .sort()
        .filter((id) => {
          const role = live(id);
          // A role that is no longer live gives nothing: taking it away needs no rights; handing
          // it out is refused (fail closed; the known-role check normally refused it already).
          if (role === undefined) return !options.allowGone;
          return !covers(actorRoles, role).ok;
        })
        .map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));
    },
  };
}

/** The user ids of the tenant's current members, read just before a role write (`last_admin`). */
async function memberIdsOf(t: TenantContext): Promise<string[]> {
  return (await listMembers(t.headers, t.tenant.id, t.auth)).map((m) => m.userId);
}

/**
 * `members.remove` of someone who is no member (any more). Roles, units and groups in their name
 * are what a removal left behind when it failed between the two databases; asking again removes
 * them, or the person would get them back when invited again (an invitation that names no roles
 * keeps the roles held). An id that is no user id (another spelling of a member's id among them)
 * has no rows: the stores read none and refuse it, which changes nothing. Answers NOT_FOUND.
 */
async function leftBehind(t: TenantContext, userId: string, errors: unknown): Promise<never> {
  if ((await getUserRoleIds(t.db, userId)).length > 0) {
    await setUserRoles(t.db, t.actor, userId, []);
  }
  await removeOrgMember(t.db, t.actor, userId).catch((error: unknown) => {
    if (!(error instanceof ValidationError)) throw error;
  });
  throw (errors as Raise).NOT_FOUND?.();
}

export const members = {
  list: impl.members.list.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const [people, open, used] = await Promise.all([
        listMembers(t.headers, t.tenant.id, t.auth),
        listInvitations(t.headers, t.tenant.id, t.auth),
        countSeats(t.tenant.id, t.auth),
      ]);
      const withRoles = await Promise.all(
        people.map(async (m) => ({
          userId: m.userId,
          name: m.name,
          email: m.email,
          roleIds: await getUserRoleIds(t.db, m.userId),
          joinedAt: iso(m.joinedAt),
        })),
      );
      return {
        members: withRoles,
        invitations: open.map((i) => ({
          id: i.id,
          email: i.email,
          roleIds: i.roleIds,
          createdAt: iso(i.createdAt),
          expiresAt: iso(i.expiresAt),
        })),
        seats: { used, limit: seatLimitOf(t) },
      };
    }),
  ),

  invite: impl.members.invite.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const roleIds = checkRoles(t, input.roleIds, errors);
      // The acceptance (`afterAcceptInvitation`) assigns these roles as checked here.
      const exceeds = (await delegationOf(t)).uncovered(roleIds);
      if (exceeds.length > 0) throw errors.VALIDATION({ data: { issues: exceeds } });
      const limit = seatLimitOf(t);
      if (limit !== null) {
        const used = await countSeats(t.tenant.id, t.auth);
        if (used + 1 > limit) throw errors.SEAT_LIMIT({ data: { used, limit } });
      }
      if ((await invitationsInLastDay(t.tenant.id)) >= INVITATIONS_PER_DAY) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'email', code: 'rate_limited' }] } });
      }
      const made = await inviteMember(t.headers, t.tenant.id, input.email, roleIds, t.auth);
      return {
        id: made.id,
        email: made.email,
        roleIds: made.roleIds,
        createdAt: iso(made.createdAt),
        expiresAt: iso(made.expiresAt),
      };
    }),
  ),

  revokeInvitation: impl.members.revokeInvitation.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (!(await revokeInvitation(t.headers, t.tenant.id, input.invitationId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      return { id: input.invitationId };
    }),
  ),

  remove: impl.members.remove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (input.userId === t.user.id) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'userId', code: 'self' }] } });
      }
      // A user of another workspace is not one of this workspace's members: not found.
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        return leftBehind(t, input.userId, errors);
      }
      // Removing a member takes all their roles: each live one must be covered (design 2.13).
      const delegation = await delegationOf(t);
      const held = await getUserRoleIds(t.db, input.userId);
      const exceeds = delegation.uncovered(held, { allowGone: true });
      if (exceeds.length > 0) throw errors.VALIDATION({ data: { issues: exceeds } });
      // The roles go first, under the lock, so `last_admin` is decided there: a refused removal
      // changes nothing, and a removal that fails after this leaves a member without roles
      // (asking again finishes it), never a non-member holding roles.
      if (held.length > 0) {
        try {
          await setUserRoles(t.db, t.actor, input.userId, [], {
            keepHeld: delegation.managers,
            memberIds: await memberIdsOf(t),
          });
        } catch (error) {
          // `last_admin` names the member being removed, the one input of `remove`.
          if (error instanceof ValidationError) {
            const issues = error.issues.map((i) =>
              i.code === 'last_admin' ? { ...i, path: 'userId' } : i,
            );
            throw errors.VALIDATION({ data: { issues } });
          }
          throw error;
        }
      }
      let removed: boolean;
      try {
        removed = await removeMember(t.headers, t.tenant.id, input.userId, t.auth);
      } catch (error) {
        // The sign-in library refused (the workspace's owner, say): the person stays a member,
        // so the roles taken above are given back, unless someone changed them meanwhile. Only
        // while they are still a member: someone removed meanwhile never gets roles back.
        if (error instanceof MemberError && error.reason !== 'not_found' && held.length > 0) {
          if (
            (await getUserRoleIds(t.db, input.userId)).length === 0 &&
            (await findMember(t.headers, t.tenant.id, input.userId, t.auth))
          ) {
            await setUserRoles(t.db, t.actor, input.userId, held);
          }
        }
        throw error;
      }
      // Removed meanwhile by someone else: what is left in their name goes, as below.
      if (!removed) return leftBehind(t, input.userId, errors);
      // So do their units and groups, whether or not the tenant has the feature `org.units`.
      await removeOrgMember(t.db, t.actor, input.userId);
      return { userId: input.userId };
    }),
  ),

  setRoles: impl.members.setRoles.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const wanted = checkRoles(t, input.roleIds, errors);
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      // Every role added and every role removed must be covered by the actor (design 2.13).
      const delegation = await delegationOf(t);
      const held = await getUserRoleIds(t.db, input.userId);
      const exceeds = [
        ...delegation.uncovered(wanted.filter((id) => !held.includes(id))),
        ...delegation.uncovered(
          held.filter((id) => !wanted.includes(id)),
          { allowGone: true },
        ),
      ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      if (exceeds.length > 0) throw errors.VALIDATION({ data: { issues: exceeds } });
      const roleIds = await setUserRoles(t.db, t.actor, input.userId, input.roleIds, {
        max: rolesPerUserLimit(t.limits),
        keepHeld: delegation.managers,
        memberIds: await memberIdsOf(t),
      });
      return { userId: input.userId, roleIds };
    }),
  ),
};
