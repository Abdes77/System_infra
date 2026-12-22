// `portalSettings`: the tenant's customer portal, switched on and off by a member with
// `manageMembers`; `portalUsers`: the people outside the workspace invited to it (T20AS12)
// (docs/design/part-20.md 2.6, 4.4). Portal roles (`roleIds` in the inputs) come with T20B.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';

const manage = { feature: 'portal', scope: 'tenant', grant: 'manageMembers' } as const;

/** What a member can set; `title` null shows the tenant's name, `rememberDays` null offers no "stay signed in". */
export const portalSettingsSchema = z.object({
  enabled: z.boolean(),
  title: localizedTextSchema.nullable(),
  sessionHours: z.number().int().min(1).max(720),
  rememberDays: z.number().int().min(1).max(90).nullable(),
});

export const portalSettings = {
  /** No row yet: the defaults (off, no title, 12 hours, 30 days) with `version` 0. */
  get: procedure({ ...manage, effect: 'read' }).output(
    z.object({ settings: portalSettingsSchema, version: z.number().int(), portalUrl: z.string() }),
  ),
  /** `version` is the one `get` answered (0: no row yet); a stale one is `CONFLICT`. */
  set: procedure({ ...manage, effect: 'change' })
    .input(portalSettingsSchema.extend({ version: z.number().int().min(0) }))
    .output(z.object({ version: z.number().int() })),
};

/** The states of a portal user: invited until the first sign-in, then active; disabled by a member. */
export const PORTAL_USER_STATUSES = ['invited', 'active', 'disabled'] as const;
/** The longest name of a portal user (the table's check). */
export const PORTAL_USER_NAME_MAX = 100;
/** The most rows `portalUsers.list` answers at once. */
export const PORTAL_USERS_LIMIT_MAX = 100;

/** A record of the workspace a portal user is linked to (design 2.17). */
const recordRefSchema = z.object({ typeId: z.string().max(100), id: z.string().max(100) });
const idInput = z.object({ id: z.string().max(100) });

/**
 * One portal user. `record.label` is read through the caller's own record store: null when they
 * cannot read the record (or it is gone). `roleIds` is always `[]` until portal roles (T20B).
 */
export const portalUserRowSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  status: z.enum(PORTAL_USER_STATUSES),
  record: z.object({ typeId: z.string(), id: z.string(), label: z.string().nullable() }).nullable(),
  roleIds: z.array(z.string()),
  invitedAt: z.string(),
  activatedAt: z.string().nullable(),
  lastSignInAt: z.string().nullable(),
  version: z.number().int(),
});
export type PortalUserRow = z.infer<typeof portalUserRowSchema>;

export const portalUsers = {
  /**
   * Ordered by email. `cursor` is the `nextCursor` of the page before (null on the last page); one
   * that names no portal user of the workspace is `VALIDATION` (path `cursor`, code
   * `invalid_cursor`). `limit` 1 to 100, default 50. `search` matches the email or the name,
   * literally and ignoring case; `status` keeps one state.
   */
  list: procedure({ ...manage, effect: 'read' })
    .input(
      z
        .object({
          cursor: z.string().max(100).optional(),
          limit: z.number().int().min(1).max(PORTAL_USERS_LIMIT_MAX).optional(),
          search: z.string().max(200).optional(),
          status: z.enum(PORTAL_USER_STATUSES).optional(),
        })
        .optional(),
    )
    .output(z.object({ users: z.array(portalUserRowSchema), nextCursor: z.string().nullable() })),
  /**
   * Creates an `invited` portal user and sends the invitation. The address is trimmed and lower
   * cased. `VALIDATION`: `email` `invalid_email` or `taken`, `name` `required` or `too_long`,
   * `record` `unknown_record` (the caller cannot read it). `QUOTA_EXCEEDED` (402)
   * `{ key: 'portal.users', used, limit }`, after those checks, when limits are enforced and the
   * tenant holds as many portal users, whatever their status, as its ceiling: nothing is made or
   * sent.
   */
  invite: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        email: z.string().max(1000),
        name: z.string().max(1000),
        record: recordRefSchema.optional(),
      }),
    )
    .output(portalUserRowSchema),
  /**
   * Changes what is given; `record: null` unlinks. A new address ends the user's sessions and
   * codes. `NOT_FOUND`, `CONFLICT` (stale `version`), and the checks of `invite`.
   */
  update: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string().max(100),
        version: z.number().int().min(1),
        name: z.string().max(1000).optional(),
        email: z.string().max(1000).optional(),
        record: recordRefSchema.nullable().optional(),
      }),
    )
    .output(portalUserRowSchema),
  /** Status `disabled`; deletes the user's sessions and codes. */
  disable: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(portalUserRowSchema),
  /** Status `active` when the user has signed in before, else `invited`. */
  enable: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(portalUserRowSchema),
  /** Deletes the user with their sessions and codes. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(z.object({ removed: z.literal(true) })),
  /**
   * Sends the invitation again: only to an `invited` user (else `VALIDATION`, path `id`, code
   * `not_invited`), at most 5 invitations to the user in 24 hours (else code `rate_limited`).
   */
  resendInvitation: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(z.object({ sent: z.literal(true) })),
  /** Ends every session of the user; `ended` counts them. */
  sessionsEnd: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(z.object({ ended: z.number().int() })),
};
