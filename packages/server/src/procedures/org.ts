// `org`: the tenant's org units, the units and groups of each member, and the groups (design part
// 12, 4.3). The request path has already checked the feature `org.units` (else NOT_FOUND) and,
// for all but the two lists, the grant `manageMembers` (else FORBIDDEN) from each procedure's
// `meta`. The handlers call the store of `@erp/permissions/server`, check that the user ids they
// are given are members of this tenant, and map what the store refuses to the contract's codes.
//
// Membership is in the platform database and units and groups are in the tenant's, so no one
// transaction covers both. The two writes that name a user therefore check membership twice:
// before the write (someone who is no member: NOT_FOUND, nothing written) and after it. Only the
// second check closes the gap with `members.remove`, which ends the membership first and deletes
// the user's units and groups second: a removal that ended before the write found nothing to
// delete and is seen by the second check, which deletes what was just written; a removal the
// second check does not see has not ended the membership yet, so it deletes the rows itself.
//
// Units and groups give rights too, where a role's rule names them: each of the three writes that
// change whose they are is judged by the delegation rule (`withMoves`, permissions.md §2.15).
import { ValidationError } from '@erp/db';
import {
  getMembership,
  listGroups,
  listOrgUnits,
  OrgConflictError,
  removeOrgMember,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from '@erp/permissions/server';
import { findMember, listMembers, MemberError } from '../auth/index.ts';
import { holdsGrant } from '../context.ts';
import { withMoves } from '../delegation.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  directoryDecides,
  managedMoves,
  recomputeMembers,
  type TargetKind,
} from '../scim/mapping.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { refuseDirectoryManaged } from './members.ts';

registerShellEntries(
  {
    key: 'organisation',
    place: 'settings',
    labelKey: 'shell:organisation.menu',
    icon: 'network',
    opens: { route: '/settings/organisation' },
    feature: 'org.units',
    right: 'manageMembers',
    order: 30,
  },
  {
    key: 'groups',
    place: 'settings',
    labelKey: 'shell:userGroups.menu',
    icon: 'users-round',
    opens: { route: '/settings/groups' },
    feature: 'org.units',
    right: 'manageMembers',
    order: 40,
  },
);

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/**
 * Runs a handler and raises the contract error for what the store refused, or for what the
 * sign-in library refused when asked about members (the caller was removed while the request
 * ran), as `members.*` does.
 */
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
    if (error instanceof OrgConflictError) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

/**
 * Refuses (`directory_managed`, path `userIds`) a list that would add to the group, or take out of
 * it, a member whose groups the tenant's directory decides.
 */
async function refuseManagedMoves(
  t: TenantContext,
  groupId: string,
  userIds: readonly string[],
): Promise<void> {
  if ((await managedMoves(t, groupId, userIds)).length === 0) return;
  throw new ValidationError([{ path: 'userIds', code: 'directory_managed' }]);
}

export const org = {
  unitsList: impl.org.unitsList.handler(({ context, errors }) =>
    mapped(errors, async () => ({ units: await listOrgUnits(tenantContext(context).db) })),
  ),

  unitSave: impl.org.unitSave.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return withMoves(t.tenant.id, t.user.id, 'parentId', (judge) =>
        saveOrgUnit(t.db, t.actor, input, { limits: t.limits, judge }),
      );
    }),
  ),

  membershipGet: impl.org.membershipGet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // A user of another workspace is not one of this workspace's members: not found.
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      return getMembership(t.db, input.userId);
    }),
  ),

  membershipSet: impl.org.membershipSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        throw errors.NOT_FOUND();
      }
      // Units and groups the tenant's directory decides are not set by hand (`directory_managed`).
      const kinds: TargetKind[] = [
        'org_unit',
        ...(input.groupIds === undefined ? [] : ['user_group' as const]),
      ];
      await refuseDirectoryManaged(t, input.userId, kinds);
      const saved = await withMoves(t.tenant.id, t.user.id, 'userId', (judge) =>
        setMembership(t.db, t.actor, input.userId, input.units, {
          limits: t.limits,
          ...(input.groupIds !== undefined ? { groupIds: input.groupIds } : {}),
          judge,
        }),
      );
      // Removed while this request ran (see the head of this file): nothing of theirs stays.
      if (!(await findMember(t.headers, t.tenant.id, input.userId, t.auth))) {
        await removeOrgMember(t.db, t.actor, input.userId);
        throw errors.NOT_FOUND();
      }
      await refuseDirectoryManaged(t, input.userId, kinds, true);
      return { userId: input.userId, units: saved.units, groupIds: saved.groupIds };
    }),
  ),

  groupsList: impl.org.groupsList.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // Who is in which group is member administration; everyone else gets the count only.
      const withMembers = await holdsGrant(context, 'manageMembers');
      return { groups: await listGroups(t.db, { withMembers }) };
    }),
  ),

  groupSave: impl.org.groupSave.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return withMoves(t.tenant.id, t.user.id, 'archived', (judge) =>
        saveGroup(t.db, t.actor, input, { limits: t.limits, judge }),
      );
    }),
  ),

  groupMembersSet: impl.org.groupMembersSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const memberIds = async () =>
        new Set((await listMembers(t.headers, t.tenant.id, t.auth)).map((m) => m.userId));
      if (input.userIds.length > 0) {
        const members = await memberIds();
        if (input.userIds.some((id) => !members.has(id))) throw errors.NOT_FOUND();
      }
      await refuseManagedMoves(t, input.groupId, input.userIds);
      const userIds = await withMoves(t.tenant.id, t.user.id, 'userIds', (judge) =>
        setGroupMembers(t.db, t.actor, input.groupId, input.userIds, { judge }),
      );
      // Removed while this request ran (see the head of this file): nothing of theirs stays, the
      // other members of the group do, and the answer is the group as it now is.
      const still = userIds.length > 0 ? await memberIds() : new Set<string>();
      const gone = userIds.filter((id) => !still.has(id));
      for (const id of gone) await removeOrgMember(t.db, t.actor, id);
      if (await directoryDecides(t, 'user_group')) {
        // The write replaced the whole list, with it what a recomputation wrote since the check: what
        // the directory says is put back, and the caller hears of it when that is not their list.
        await recomputeMembers(t.db, t.actor, 'all', { auth: t.auth });
        await refuseManagedMoves(t, input.groupId, input.userIds);
      }
      return { groupId: input.groupId, userIds: userIds.filter((id) => still.has(id)) };
    }),
  ),
};
