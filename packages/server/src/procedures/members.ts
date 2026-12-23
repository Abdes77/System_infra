// `members`: the people of a workspace, their invitations and roles. Every procedure needs the
// grant `manageMembers` (checked by the request path before a handler runs). Members and
// invitations are reached through `../auth/` only; roles through `@erp/permissions/server`.
import { ForbiddenError, ValidationError, type ValidationIssue } from '@erp/db';
import { rolesPerUserLimit } from '@erp/permissions';
import { getUserRoleIds, removeOrgMember, setUserRoles } from '@erp/permissions/server';
import { recordChange } from '../auth/changes.ts';
import {
  cancelInvitations,
  countSeats,
  findMember,
  invitationsInLastDay,
  invitationsOf,
  inviteMember,
  listInvitations,
  listMembers,
  MemberError,
  removeMember,
  revokeInvitation,
} from '../auth/index.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  decidedByDirectory,
  directoryManaged,
  recomputeMembers,
  type TargetKind,
} from '../scim/mapping.ts';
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
 * The one check of every procedure that decides which roles a member gets: `members.invite`,
 * `members.setRoles`, `signin.ssoSave` (the default roles of people a connection lets in) and
 * `signin.directoryMapSet` (the roles of a directory group), so a rule added here covers them all.
 */
export function checkRoles(
  t: TenantContext,
  roleIds: readonly string[],
  errors: unknown,
): string[] {
  const { roleIds: distinct, issues } = knownRoles(t, roleIds);
  if (distinct.length > rolesPerUserLimit(t.limits))
    issues.push({ path: 'roleIds', code: 'out_of_range' });
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } });
  return distinct;
}

/**
 * Refuses (`directory_managed`, path `userId`) when the directory decides one of `kinds` for the
 * member. `written`: the caller has just written them, so what the directory says is put back first.
 * A caller asks before the write, and again after it: the map or the member's place in the directory
 * may have changed while the request ran, and a recomputation that ended before the write does not
 * see it.
 */
export async function refuseDirectoryManaged(
  t: TenantContext,
  userId: string,
  kinds: readonly TargetKind[],
  written = false,
): Promise<void> {
  for (const kind of kinds) {
    if ((await decidedByDirectory(t, kind, [userId])).length === 0) continue;
    if (written) {
      const who = { by: 'user_id', ids: [userId] } as const;
      await recomputeMembers(t.db, t.actor, who, { auth: t.auth });
    }
    throw new ValidationError([{ path: 'userId', code: 'directory_managed' }]);
  }
}

const seatLimitOf = (t: TenantContext): number | null => t.limits.seats ?? null;

export const members = {
  list: impl.members.list.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const [people, open, used, managed] = await Promise.all([
        listMembers(t.headers, t.tenant.id, t.auth),
        listInvitations(t.headers, t.tenant.id, t.auth),
        countSeats(t.tenant.id, t.auth),
        directoryManaged(t.db, t.features),
      ]);
      const withRoles = await Promise.all(
        people.map(async (m) => ({
          userId: m.userId,
          name: m.name,
          email: m.email,
          roleIds: await getUserRoleIds(t.db, m.userId),
          joinedAt: iso(m.joinedAt),
          directoryManaged: managed.has(m.userId),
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
      // An invitation they never used (they joined by single sign-on or through the directory) would
      // let them back in, with the roles it names. It goes while they are still a member: when the
      // removal stops halfway, asking again finds no member and would leave it open.
      if (await findMember(t.headers, t.tenant.id, input.userId, t.auth)) {
        const open = await invitationsOf(t.tenant.id, input.userId, t.auth);
        for (const { id, email } of await cancelInvitations(open, t.auth)) {
          await recordChange(t.tenant.id, t.actor, 'invitation.cancel', id, { email });
        }
      }
      // A user of another workspace is not one of this workspace's members: not found.
      if (!(await removeMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        // Roles, units and groups in the name of someone who is no member are what a removal
        // left behind when it failed between the two databases; asking again removes them, or
        // the person would get them back when invited again (an invitation that names no roles
        // keeps the roles held). An id that is no user id (another spelling of a member's id
        // among them) has no rows: the stores read none and refuse it, which changes nothing.
        if ((await getUserRoleIds(t.db, input.userId)).length > 0) {
          await setUserRoles(t.db, t.actor, input.userId, []);
        }
        await removeOrgMember(t.db, t.actor, input.userId).catch((error: unknown) => {
          if (!(error instanceof ValidationError)) throw error;
        });
        throw errors.NOT_FOUND();
      }
      // The roles go with the membership, so a person invited again starts with none.
      if ((await getUserRoleIds(t.db, input.userId)).length > 0) {
        await setUserRoles(t.db, t.actor, input.userId, []);
      }
      // So do their units and groups, whether or not the tenant has the feature `org.units`.
      await removeOrgMember(t.db, t.actor, input.userId);
      return { userId: input.userId };
    }),
  ),

  setRoles: impl.members.setRoles.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      checkRoles(t, input.roleIds, errors);
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      await refuseDirectoryManaged(t, input.userId, ['role']);
      const roleIds = await setUserRoles(t.db, t.actor, input.userId, input.roleIds, {
        max: rolesPerUserLimit(t.limits),
      });
      await refuseDirectoryManaged(t, input.userId, ['role'], true);
      return { userId: input.userId, roleIds };
    }),
  ),
};
