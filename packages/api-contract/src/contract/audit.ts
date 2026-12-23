// `audit`: the workspace's own audit log (docs/design/part-12.md 2.28, 4.3; autobuild/SPEC.md
// Q12.84). Newest first, in pages; every staff touch of the workspace's data is in it with the
// staff member's id and display name. Record values the reader may not see now are cut from the
// detail. Needs the grant `manageMembers` and the feature `audit.log` (off unless granted).
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const AUDIT_LIMIT_DEFAULT = 50;
export const AUDIT_LIMIT_MAX = 100;

/** One row of the workspace's audit log. */
export const auditItemSchema = z.object({
  id: z.string(),
  /** ISO time (UTC). */
  at: z.string(),
  actorUserId: z.string().nullable(),
  /** Set when a staff member wrote the row (also in a support session, next to the user). */
  actorStaffId: z.string().nullable(),
  /** The staff member's display name, when one is known to the workspace; never an email. */
  staffName: z.string().nullable(),
  action: z.string(),
  objectKind: z.string(),
  objectId: z.string(),
  /**
   * What the row recorded. For a record (`objectKind` `record`), `changes` keeps only the fields
   * the reader may see now; a record or type the reader cannot read now gives `{}`.
   */
  detail: z.unknown(),
  requestId: z.string().nullable(),
});

export const audit = {
  /**
   * Newest first (`at`, then `id`). `cursor` is the `nextCursor` of the page before (null on the
   * last page); `limit` 1 to 100, default 50. `from`/`to` are ISO times (inclusive);
   * `actorUserId` a member's user id; `staffOnly` keeps the rows a staff member wrote.
   * `VALIDATION` `{ path, code }`: `invalid_date` (`from`, `to`), `invalid_cursor` (`cursor`),
   * `invalid_id` (`actorUserId`).
   */
  list: procedure({ feature: 'audit.log', scope: 'tenant', grant: 'manageMembers', effect: 'read' })
    .input(
      z
        .object({
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(AUDIT_LIMIT_MAX).optional(),
          from: z.string().optional(),
          to: z.string().optional(),
          actorUserId: z.string().optional(),
          action: z.string().max(200).optional(),
          objectKind: z.string().max(200).optional(),
          staffOnly: z.boolean().optional(),
        })
        .optional(),
    )
    .output(z.object({ items: z.array(auditItemSchema), nextCursor: z.string().nullable() })),
};
