// `members`: the people of a workspace, their invitations and roles. Needs `manageMembers`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'core', scope: 'tenant', grant: 'manageMembers' } as const;

export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  roleIds: z.array(z.string()),
  joinedAt: z.string(),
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
  /** `SEAT_LIMIT` when no seat is left. */
  invite: procedure({ ...manage, effect: 'change' })
    .input(z.object({ email: z.string(), roleIds: z.array(z.string()) }))
    .output(invitationSchema),
  revokeInvitation: procedure({ ...manage, effect: 'change' })
    .input(z.object({ invitationId: z.string() }))
    .output(z.object({ id: z.string() })),
  remove: procedure({ ...manage, effect: 'change' })
    .input(z.object({ userId: z.string() }))
    .output(z.object({ userId: z.string() })),
  setRoles: procedure({ ...manage, effect: 'change' })
    .input(z.object({ userId: z.string(), roleIds: z.array(z.string()) }))
    .output(z.object({ userId: z.string(), roleIds: z.array(z.string()) })),
};
