// `staffAccess`: every time a staff member signed in as one of the workspace's users (item 1.13,
// docs/REQUIREMENTS.md section 9, B5; docs/design/part-01.md 2.10 and 4.6). The rows are written by
// the support sign-in itself, before its session exists. Needs the grant `manageMembers`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const STAFF_ACCESS_LIMIT_DEFAULT = 50;
export const STAFF_ACCESS_LIMIT_MAX = 100;

/** One support sign-in: who of the staff, as which member, from when until when (ISO times). */
export const staffAccessItemSchema = z.object({
  id: z.string(),
  /** The staff member's display name; never an email address. */
  staffName: z.string(),
  userId: z.string(),
  /** The user's name (else email) as the sign-in library has it; empty for a deleted user. */
  userName: z.string(),
  startedAt: z.string(),
  expiresAt: z.string(),
});

export const staffAccess = {
  /**
   * Newest first. `cursor` is the `nextCursor` of the page before (null on the last page);
   * `limit` 1 to 100, default 50. `VALIDATION` (path `cursor`, code `invalid_cursor`) for a cursor
   * that names no row of this workspace.
   */
  list: procedure({ feature: 'core', scope: 'tenant', grant: 'manageMembers', effect: 'read' })
    .input(
      z
        .object({
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(STAFF_ACCESS_LIMIT_MAX).optional(),
        })
        .optional(),
    )
    .output(z.object({ items: z.array(staffAccessItemSchema), nextCursor: z.string().nullable() })),
};
