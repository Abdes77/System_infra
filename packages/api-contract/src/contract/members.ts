// `members`: the people of a workspace, their invitations and roles. Needs `manageMembers`.
// Role ids given to a member (`invite`, `setRoles`) are refused with `VALIDATION`, each at
// `roleIds`: `unknown_role` for an id the configuration does not define, `portal_role` for a role
// of the customer portal (one issue per id; no member holds one), `out_of_range` for too many; and
// then, at `roleIds.<id>`, `exceeds_own_rights` for a role the caller does not cover
// (one whose id opens a data source, a workflow or an approval that no role of theirs opens, too).
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'core', scope: 'tenant', grant: 'manageMembers' } as const;
/**
 * What makes room also works in a read-only or shut workspace, so that a company with more people than its
 * next offer allows can go on with it (`billing.takeOffer`).
 */
const makesRoom = { ...manage, lockExempt: true } as const;

export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  roleIds: z.array(z.string()),
  joinedAt: z.string(),
  /**
   * True for a member the company's directory (SCIM) manages: roles, units and groups of a kind
   * that `signin.directoryMapSet` maps are refused with `directory_managed` for them. Absent from
   * servers before T12E.
   */
  directoryManaged: z.boolean().optional(),
});
export const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  roleIds: z.array(z.string()),
  createdAt: z.string(),
  expiresAt: z.string(),
});
/** Members plus open invitations, and the seat limit; `null` without a limit. */
export const seatsSchema = z.object({ used: z.number().int(), limit: z.number().int().nullable() });

export const members = {
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({
      members: z.array(memberSchema),
      invitations: z.array(invitationSchema),
      seats: seatsSchema,
    }),
  ),
  /** `SEAT_LIMIT` when no seat is left; `VALIDATION` `portal_role` for a portal role. */
  invite: procedure({ ...manage, effect: 'change' })
    .input(z.object({ email: z.string(), roleIds: z.array(z.string()) }))
    .output(invitationSchema),
  revokeInvitation: procedure({ ...makesRoom, effect: 'change' })
    .input(z.object({ invitationId: z.string() }))
    .output(z.object({ id: z.string() })),
  remove: procedure({ ...makesRoom, effect: 'change' })
    .input(z.object({ userId: z.string() }))
    .output(z.object({ userId: z.string() })),
  /** `VALIDATION` `portal_role` for a portal role; one a member already has is taken as any role. */
  setRoles: procedure({ ...manage, effect: 'change' })
    .input(z.object({ userId: z.string(), roleIds: z.array(z.string()) }))
    .output(z.object({ userId: z.string(), roleIds: z.array(z.string()) })),
};
