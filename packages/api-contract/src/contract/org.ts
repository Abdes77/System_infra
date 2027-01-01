// `org`: the tenant's org units (branches, departments, teams), the units and groups of each
// member, and the groups (design part 12, 4.3). Feature `org.units`; the lists answer any member,
// everything else needs `manageMembers`. `kind` is a string, not an enum: adding a kind
// (`ORG_UNIT_KINDS` of `@erp/permissions`) must not change the contract.
//
// A role's rule may name the units, groups and colleagues of who holds it, so the writes that change
// them (`membershipSet`, `groupMembersSet`, `unitSave` with another parent; `unitSave` and `groupSave`
// of one that the company's directory gives, for its code or whether it is archived) are `VALIDATION`
// `exceeds_own_rights` (path `userId`, `userIds`, `parentId`, `archived`) when somebody's roles would then open
// what the caller may not see or do themselves on every record.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const read = { feature: 'org.units', scope: 'tenant' } as const;
const manage = { feature: 'org.units', scope: 'tenant', grant: 'manageMembers' } as const;

/** Units and groups in one `membershipSet`. */
export const ORG_MEMBERSHIP_ITEMS_MAX = 200;
/** User ids in one `groupMembersSet` (`ORG_GROUP_MEMBERS_MAX` of `@erp/permissions`). */
export const ORG_GROUP_USERS_MAX = 10000;

const nameSchema = z.record(z.string(), z.string());

export const orgUnitSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  kind: z.string(),
  code: z.string().nullable(),
  name: nameSchema,
  archived: z.boolean(),
  version: z.number().int(),
});
export const membershipUnitSchema = z.object({
  orgUnitId: z.string(),
  isPrimary: z.boolean(),
  includeBelow: z.boolean(),
});
export const userGroupSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: nameSchema,
  archived: z.boolean(),
  version: z.number().int(),
  memberCount: z.number().int(),
  /** Only for a member holding `manageMembers`. */
  memberIds: z.array(z.string()).optional(),
});

export const org = {
  unitsList: procedure({ ...read, effect: 'read' }).output(
    z.object({ units: z.array(orgUnitSchema) }),
  ),
  /** Without `id` a create; with `id` an update, which needs `version` (`CONFLICT` when stale). */
  unitSave: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string().optional(),
        parentId: z.string().nullable(),
        kind: z.string(),
        code: z.string().nullable().optional(),
        name: nameSchema,
        archived: z.boolean().optional(),
        version: z.number().int().optional(),
      }),
    )
    .output(orgUnitSchema),
  membershipGet: procedure({ ...manage, effect: 'read' })
    .input(z.object({ userId: z.string() }))
    .output(z.object({ units: z.array(membershipUnitSchema), groupIds: z.array(z.string()) })),
  /** Replaces the member's units; with `groupIds` also their groups, in the same change. */
  membershipSet: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        userId: z.string(),
        units: z
          .array(
            z.object({
              orgUnitId: z.string(),
              isPrimary: z.boolean().optional(),
              includeBelow: z.boolean().optional(),
            }),
          )
          .max(ORG_MEMBERSHIP_ITEMS_MAX),
        groupIds: z.array(z.string()).max(ORG_MEMBERSHIP_ITEMS_MAX).optional(),
      }),
    )
    .output(
      z.object({
        userId: z.string(),
        units: z.array(membershipUnitSchema),
        groupIds: z.array(z.string()),
      }),
    ),
  groupsList: procedure({ ...read, effect: 'read' }).output(
    z.object({ groups: z.array(userGroupSchema) }),
  ),
  /** Without `id` a create; with `id` an update, which needs `version` (`CONFLICT` when stale). */
  groupSave: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string().optional(),
        key: z.string(),
        name: nameSchema,
        archived: z.boolean().optional(),
        version: z.number().int().optional(),
      }),
    )
    .output(userGroupSchema),
  /** Replaces the members of a group. */
  groupMembersSet: procedure({ ...manage, effect: 'change' })
    .input(z.object({ groupId: z.string(), userIds: z.array(z.string()).max(ORG_GROUP_USERS_MAX) }))
    .output(z.object({ groupId: z.string(), userIds: z.array(z.string()) })),
};
