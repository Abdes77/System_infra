// `org`: the tenant's org units, the units and groups of each member, and the groups (design part
// 12, 4.3). The request path has already checked the feature `org.units` (else NOT_FOUND) and,
// for all but the two lists, the grant `manageMembers` (else FORBIDDEN) from each procedure's
// `meta`. The handlers call the store of `@erp/permissions/server`, check that the user ids they
// are given are members of this tenant, and map what the store refuses to the contract's codes.
import { ValidationError } from '@erp/db';
import {
  getMembership,
  listGroups,
  listOrgUnits,
  OrgConflictError,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from '@erp/permissions/server';
import { findMember, listMembers } from '../auth/index.ts';
import { holdsGrant } from '../context.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Runs a store call and raises the contract error for what the store refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof OrgConflictError) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const org = {
  unitsList: impl.org.unitsList.handler(({ context, errors }) =>
    mapped(errors, async () => ({ units: await listOrgUnits(tenantContext(context).db) })),
  ),

  unitSave: impl.org.unitSave.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return saveOrgUnit(t.db, t.actor, input, { limits: t.limits });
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
      const saved = await setMembership(t.db, t.actor, input.userId, input.units, {
        limits: t.limits,
        ...(input.groupIds !== undefined ? { groupIds: input.groupIds } : {}),
      });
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
      return saveGroup(t.db, t.actor, input, { limits: t.limits });
    }),
  ),

  groupMembersSet: impl.org.groupMembersSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (input.userIds.length > 0) {
        const members = new Set(
          (await listMembers(t.headers, t.tenant.id, t.auth)).map((m) => m.userId),
        );
        if (input.userIds.some((id) => !members.has(id))) throw errors.NOT_FOUND();
      }
      const userIds = await setGroupMembers(t.db, t.actor, input.groupId, input.userIds);
      return { groupId: input.groupId, userIds };
    }),
  ),
};
