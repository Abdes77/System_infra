// `members`: the people of a workspace, their invitations and roles. Every procedure needs the
// grant `manageMembers` (checked by the request path before a handler runs). Members and
// invitations are reached through `../auth/` only; roles through `@erp/permissions/server`.
import { ForbiddenError, type TenantWriteTx, ValidationError, type ValidationIssue } from '@erp/db';
import { rolesPerUserLimit } from '@erp/permissions';
import { getUserRoleIds, removeOrgMember, setUserRoles } from '@erp/permissions/server';
import { recordChange } from '../auth/changes.ts';
import {
  cancelInvitation,
  cancelInvitations,
  clearLeftRoles,
  countSeats,
  findMember,
  type InvitationRow,
  invitationsInLastDay,
  invitationsOf,
  inviteMember,
  isMember,
  listInvitations,
  listMembers,
  MemberError,
  moveInvitation,
  NoInvitationRoom,
  NoMember,
  openInvitationsBy,
  removeMember,
  revokeInvitation,
  tenantMember,
  writeInvitationCancelled,
} from '../auth/index.ts';
import { seatsInForce } from '../billing/index.ts';
import { type Delegation, delegationOf, placesIn, withDelegation } from '../delegation.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  decidedByDirectory,
  directoryManaged,
  recomputeMembers,
  type TargetKind,
} from '../scim/mapping.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'members',
  place: 'settings',
  labelKey: 'shell:members.menu',
  icon: 'users',
  opens: { route: '/settings/members' },
  feature: 'core',
  right: 'manageMembers',
  order: 20,
});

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
 * One `portal_role` issue (path `roleIds`) for each of these distinct ids that is a portal role of
 * the published configuration (design part 20, 2.10): a member is never given one. Not judged by
 * `t.config`, the request's own look at the configuration, which may be older or a preview's.
 */
const portalRoleIssues = (
  delegation: Pick<Delegation, 'portalRoles'>,
  roleIds: readonly string[],
): ValidationIssue[] =>
  roleIds
    .filter((id) => delegation.portalRoles.has(id))
    .map(() => ({ path: 'roleIds', code: 'portal_role' }));

/**
 * The distinct role ids, sorted. Refuses a role id the tenant's configuration does not define, a
 * portal role, and more roles than the tenant's `roles.perUser` (an invitation carrying them could
 * not be accepted).
 * The one check of every procedure that decides which roles a member gets: `members.invite`,
 * `members.setRoles`, `signin.ssoSave` (the default roles of people a connection lets in) and
 * `signin.directoryMapSet` (the roles of a directory group), so a rule added here covers them all.
 */
export function checkRoles(
  t: TenantContext,
  delegation: Pick<Delegation, 'portalRoles'>,
  roleIds: readonly string[],
  errors: unknown,
): string[] {
  const { roleIds: distinct, issues } = knownRoles(t, roleIds);
  issues.push(...portalRoleIssues(delegation, distinct));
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

/** The number `members.list` shows: the request path's, up to 30 seconds old. */
const seatLimitOf = (t: TenantContext): number | null => t.limits.seats ?? null;

/** The user ids of the tenant's current members, read just before a role write (`last_admin`). */
async function memberIdsOf(t: TenantContext): Promise<string[]> {
  return (await listMembers(t.headers, t.tenant.id, t.auth)).map((m) => m.userId);
}

/**
 * Gives a member these roles as the member of the request, judged under the per-tenant lock of
 * role assignments (permissions.md §7.3), which a publish that takes `manageMembers` from a role
 * takes as well: the roles they hold, the roles the actor holds and the published version are read
 * there, so no assignment and no such publish falls between the judgment and the write
 * (`withDelegation`, ../delegation.ts). Refused: a portal role (`portal_role`, also one published
 * after the caller looked), a role
 * added or removed that the actor does not cover, and `last_admin`. Whether they are a member is
 * looked at there too (`NoMember`, ../auth/left-roles.ts). Answers the roles replaced (without
 * portal roles, which a member is not given back either), the roles held now and the membership
 * (the library's member id) they were written for.
 *
 * With a role taken go the open invitations this member made whose roles they no longer cover, in
 * the same transaction with an audit row each, unless `keepInvitations` (a removal, which may
 * still be refused, cancels them once it is done).
 */
async function assignRoles(
  t: TenantContext,
  userId: string,
  roleIds: readonly string[],
  options: { keepInvitations?: boolean } = {},
): Promise<{ before: readonly string[]; after: string[]; memberId: string }> {
  return withDelegation(t.tenant.id, async (delegation, stillPublished) => {
    const memberIds = await memberIdsOf(t);
    let before: readonly string[] = [];
    let memberId = '';
    const cancelled: string[] = [];
    try {
      const after = await setUserRoles(t.db, t.actor, userId, roleIds, {
        max: rolesPerUserLimit(t.limits),
        memberIds,
        decide: async (change) => {
          await stillPublished(change);
          const member = await tenantMember(t.tenant.id, userId, t.auth);
          if (!member) throw new NoMember();
          memberId = member.memberId;
          before = change.before;
          const actorRoleIds = await change.roleIdsOf(t.user.id);
          const portal = portalRoleIssues(delegation, roleIds);
          return {
            keepHeld: delegation.managers,
            issues:
              portal.length > 0
                ? portal
                : delegation.uncovered(
                    actorRoleIds,
                    { before, after: roleIds },
                    'members',
                    await placesIn(
                      change.tx,
                      delegation,
                      { actorId: t.user.id, userId },
                      { before, after: roleIds },
                      { lock: true },
                    ),
                  ),
          };
        },
        alongside: async (tx, change) => {
          if (options.keepInvitations || change.before.every((id) => change.after.includes(id))) {
            return;
          }
          for (const open of await uncoveredInvitations(t, tx, delegation, userId, change.after)) {
            if (!(await moveInvitation(open.id, 'pending', 'canceled', t.auth))) continue;
            cancelled.push(open.id);
            await writeInvitationCancelled(tx, t.actor, open);
          }
        },
      });
      const given = before.filter((id) => !delegation.portalRoles.has(id));
      return { before: given, after, memberId };
    } catch (error) {
      // Nothing was written here, so the invitations cancelled in the sign-in store are open again.
      for (const id of cancelled) await moveInvitation(id, 'canceled', 'pending', t.auth);
      throw error;
    }
  });
}

/** The open invitations `userId` made that name a role somebody holding `roleIds` does not cover. */
async function uncoveredInvitations(
  t: TenantContext,
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  delegation: Delegation,
  userId: string,
  roleIds: readonly string[],
): Promise<InvitationRow[]> {
  const open = await openInvitationsBy(t.tenant.id, userId, t.auth);
  const named = { before: [], after: open.flatMap((i) => i.roleIds) };
  const places = await placesIn(tx, delegation, { actorId: userId, userId: null }, named);
  return open.filter(
    (i) =>
      delegation.uncovered(roleIds, { before: [], after: i.roleIds }, 'members', places).length,
  );
}

/**
 * Cancels the open invitations of someone who is no member (any more) that name a role: they cover
 * none. Somebody who joined again meanwhile is judged by the roles they hold now. Each goes with
 * its audit row (../auth/changes.ts); one that a failure here leaves open gives nothing either,
 * because its acceptance asks again.
 */
async function clearInvitations(t: TenantContext, userId: string): Promise<void> {
  const member = await isMember(t.tenant.id, userId, t.auth);
  const roleIds = member ? await getUserRoleIds(t.db, userId) : [];
  const delegation = await delegationOf(t.tenant.id);
  const uncovered = await t.db.read((tx) =>
    uncoveredInvitations(t, tx, delegation, userId, roleIds),
  );
  for (const open of uncovered) {
    await cancelInvitation(t.tenant.id, t.actor, open, (from, to) =>
      moveInvitation(open.id, from, to, t.auth),
    );
  }
}

/**
 * Gives back the roles a refused removal took, unless they hold others by now or the membership the
 * roles were taken from has ended (both under the lock): removed meanwhile, they get nothing, also
 * when an invitation made them a member again. Without roles they could be moved by anybody who
 * manages members, so a role that the actor does not cover where they are now is not given back.
 */
async function giveBack(
  t: TenantContext,
  userId: string,
  taken: { before: readonly string[]; memberId: string },
) {
  const write = (roleIds: readonly string[]) =>
    withDelegation(t.tenant.id, async (delegation, stillPublished) => {
      let refused: string[] = [];
      await setUserRoles(t.db, t.actor, userId, roleIds, {
        decide: async (change) => {
          await stillPublished(change);
          const { before, tx } = change;
          const member = before.length > 0 ? null : await tenantMember(t.tenant.id, userId, t.auth);
          if (member?.memberId !== taken.memberId) throw new NoMember();
          const given = { before: [], after: roleIds };
          const who = { actorId: t.user.id, userId };
          const places = await placesIn(tx, delegation, who, given, { lock: true });
          const held = await change.roleIdsOf(t.user.id);
          const issues = delegation.uncovered(held, given, 'members', places);
          refused = issues.map((i) => i.path.replace('roleIds.', ''));
          return { keepHeld: [], issues };
        },
      }).catch((error: unknown) => {
        if (!(error instanceof ValidationError) || refused.length === 0) throw error;
      });
      return refused;
    });
  try {
    const refused = await write(taken.before);
    const rest = taken.before.filter((id) => !refused.includes(id));
    if (refused.length > 0 && rest.length > 0) await write(rest);
  } catch (error) {
    if (!(error instanceof NoMember)) throw error;
  }
}

/**
 * Takes every role of someone who is no member (any more) and ends the public links they made; a
 * member keeps both. The sign-in store is asked without the session of the request: whoever asked
 * may have signed out meanwhile.
 */
const clearRoles = (t: TenantContext, userId: string): Promise<void> =>
  clearLeftRoles(t.db, t.actor, userId, () => isMember(t.tenant.id, userId, t.auth));

/** Deletes the units and groups of someone who is no member (any more); a member keeps theirs. */
async function clearOrg(t: TenantContext, userId: string): Promise<void> {
  if (await isMember(t.tenant.id, userId, t.auth)) return;
  await removeOrgMember(t.db, t.actor, userId);
}

/**
 * `members.remove` of someone who is no member (any more). Roles, open links, units and groups in
 * their name are what a removal left behind when it failed between the two databases; asking again
 * ends them. An id that is no user id (another spelling of a member's id among them) has no rows: the
 * stores refuse it, which changes nothing. Answers NOT_FOUND.
 */
async function leftBehind(t: TenantContext, userId: string, errors: unknown): Promise<never> {
  const refused = (error: unknown) => {
    if (!(error instanceof ValidationError)) throw error;
  };
  await clearRoles(t, userId).catch(refused);
  await clearOrg(t, userId).catch(refused);
  await clearInvitations(t, userId).catch(refused);
  throw (errors as Raise).NOT_FOUND?.();
}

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
      const delegation = await delegationOf(t.tenant.id);
      const roleIds = checkRoles(t, delegation, input.roleIds, errors);
      // The acceptance (`afterAcceptInvitation`) asks again whether the inviter covers them then.
      const change = { before: [], after: roleIds };
      const joins = { actorId: t.user.id, userId: null };
      const exceeds = delegation.uncovered(
        await getUserRoleIds(t.db, t.user.id),
        change,
        'members',
        await t.db.read((tx) => placesIn(tx, delegation, joins, change)),
      );
      if (exceeds.length > 0) throw errors.VALIDATION({ data: { issues: exceeds } });
      // Read now, as the acceptance reads it: whoever is invited here can also join.
      const room = { seats: await seatsInForce(t.tenant.id), perDay: INVITATIONS_PER_DAY };
      const full = (reason: 'seats' | 'day', used: number, limit: number) =>
        reason === 'seats'
          ? errors.SEAT_LIMIT({ data: { used, limit } })
          : errors.VALIDATION({ data: { issues: [{ path: 'email', code: 'rate_limited' }] } });
      // A look before the library's own refusals (an address that is a member already). What decides
      // is `room`, asked again where the invitation is written.
      if (room.seats !== null) {
        const used = await countSeats(t.tenant.id, t.auth);
        if (used + 1 > room.seats) throw full('seats', used, room.seats);
      }
      const today = await invitationsInLastDay(t.tenant.id);
      if (today >= room.perDay) throw full('day', today, room.perDay);
      const made = await inviteMember(
        t.headers,
        t.tenant.id,
        input.email,
        roleIds,
        t.auth,
        room,
      ).catch((error: unknown) => {
        if (error instanceof NoInvitationRoom) throw full(error.reason, error.used, error.limit);
        throw error;
      });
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
      // The roles go first, under the lock, so that and `last_admin` are decided there: a refused
      // removal changes nothing, and a removal that fails after this leaves a member without
      // roles (asking again finishes it), never a non-member holding roles. A member without
      // roles goes the same way: only under the lock is it known that they hold none.
      let taken: Awaited<ReturnType<typeof assignRoles>>;
      try {
        taken = await assignRoles(t, input.userId, [], { keepInvitations: true });
      } catch (error) {
        if (error instanceof NoMember) return leftBehind(t, input.userId, errors);
        // `last_admin` names the member being removed, the one input of `remove`.
        if (error instanceof ValidationError) {
          const issues = error.issues.map((i) =>
            i.code === 'last_admin' ? { ...i, path: 'userId' } : i,
          );
          throw errors.VALIDATION({ data: { issues } });
        }
        throw error;
      }
      // An invitation they never used (they joined by single sign-on or through the directory) would
      // let them back in, with the roles it names. It goes once the removal is not refused and while
      // they are still a member: when the removal stops halfway, asking again finds no member and
      // would leave it open.
      const open = await invitationsOf(t.tenant.id, input.userId, t.auth);
      for (const { id, email } of await cancelInvitations(open, t.auth)) {
        await recordChange(t.tenant.id, t.actor, 'invitation.cancel', id, { email });
      }
      let removed: boolean;
      try {
        removed = await removeMember(t.headers, t.tenant.id, input.userId, t.auth);
      } catch (error) {
        // The sign-in library refused (the workspace's owner, or an actor who signed out or is no
        // member any more): the person stays a member, so the roles taken above are given back,
        // unless someone changed them meanwhile. Only while they are still a member: someone
        // removed meanwhile never gets roles back.
        if (
          error instanceof MemberError &&
          error.reason !== 'not_found' &&
          taken.before.length > 0
        ) {
          await giveBack(t, input.userId, taken);
        }
        throw error;
      }
      // Removed meanwhile by someone else: what is left in their name goes, as below.
      if (!removed) return leftBehind(t, input.userId, errors);
      // Roles somebody gave them between the two writes go too; from here on nobody can give any.
      // The public links they made end here, once the removal can no longer be refused.
      await clearRoles(t, input.userId);
      // So do their units and groups, whether or not the tenant has the feature `org.units`.
      await clearOrg(t, input.userId);
      // And the invitations they made and can no longer stand behind.
      await clearInvitations(t, input.userId);
      return { userId: input.userId };
    }),
  ),

  setRoles: impl.members.setRoles.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const wanted = checkRoles(t, await delegationOf(t.tenant.id), input.roleIds, errors);
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      await refuseDirectoryManaged(t, input.userId, ['role']);
      // Every role added and every role removed must be covered by the actor (design 2.13).
      try {
        const { after } = await assignRoles(t, input.userId, wanted);
        await refuseDirectoryManaged(t, input.userId, ['role'], true);
        return { userId: input.userId, roleIds: after };
      } catch (error) {
        // Removed while this waited for the lock.
        if (error instanceof NoMember) return leftBehind(t, input.userId, errors);
        throw error;
      }
    }),
  ),
};
