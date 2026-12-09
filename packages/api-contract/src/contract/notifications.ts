// `notifications`: the caller's own inbox (docs/design/part-07.md 2.4, 4.1). A notification
// stores identifiers only; `title` and `body` are built for the caller when the list is read,
// under the caller's permissions, so a record the caller may not read gives a neutral title and
// null `typeId`, `recordId` and `link`. Every procedure works on the caller's rows only.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const inbox = { feature: 'notifications.inbox', scope: 'tenant' } as const;
const customize = { ...inbox, grant: 'customize' } as const;

/** Notifications in one page of `list`. */
export const NOTIFICATIONS_LIMIT_MAX = 50;
export const NOTIFICATIONS_LIMIT_DEFAULT = 25;
/** Ids in one `markRead` or `archive`. */
export const NOTIFICATION_IDS_MAX = 100;
/** The unread count stops here (the bell shows "99+"). */
export const NOTIFICATIONS_UNREAD_MAX = 100;
/** Characters of a cursor. */
export const NOTIFICATIONS_CURSOR_MAX = 300;

export const notificationItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
  /** Who caused it; null for the system. `name` is `''` for someone no longer a member. */
  actor: z.object({ id: z.string(), name: z.string() }).nullable(),
  title: z.string(),
  body: z.string().nullable(),
  /** Null when the notification is about no record, or one the caller may not read. */
  typeId: z.string().nullable(),
  recordId: z.string().nullable(),
  /** The kind's own link, or null; the client builds a record link itself. */
  link: z.string().nullable(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;

/** Kinds in one `prefsSet` or `defaultsSet`. */
export const NOTIFICATION_KINDS_MAX = 100;
/** Characters of a kind key (the column's limit). */
export const NOTIFICATION_KIND_KEY_MAX = 60;
/** Characters of a time zone name. */
export const NOTIFICATION_TIME_ZONE_MAX = 64;
/** Characters of a language tag. */
export const NOTIFICATION_LOCALE_MAX = 35;

/** The email channel: none, one email per notification, or the daily summary. */
export const notificationEmailSchema = z.enum(['off', 'instant', 'digest']);
export type NotificationEmail = z.infer<typeof notificationEmailSchema>;

/** One kind as a settings page shows it: the effective channels and whether they are locked. */
export const notificationKindPrefSchema = z.object({
  key: z.string(),
  label: z.string(),
  inbox: z.boolean(),
  email: notificationEmailSchema,
  push: z.boolean(),
  locked: z.boolean(),
});
export type NotificationKindPref = z.infer<typeof notificationKindPrefSchema>;

const kindKey = z.string().min(1).max(NOTIFICATION_KIND_KEY_MAX);
/** A channel left out keeps its value; null clears it, so the next level decides. */
const prefWrite = z.object({
  key: kindKey,
  inbox: z.boolean().nullable().optional(),
  email: notificationEmailSchema.nullable().optional(),
  push: z.boolean().nullable().optional(),
});
const ok = z.object({ ok: z.literal(true) });

const changed = z.object({ changed: z.number().int() });

export const notifications = {
  /**
   * The caller's notifications that are neither archived nor email-only, newest first, at most
   * `limit` (default 25); `cursor` is the `nextCursor` of the page before. `unread` counts the
   * caller's unread notifications up to 100.
   */
  list: procedure({ ...inbox, effect: 'read' })
    .input(
      z.object({
        filter: z.enum(['all', 'unread']).optional(),
        cursor: z.string().max(NOTIFICATIONS_CURSOR_MAX).optional(),
        limit: z.number().int().min(1).max(NOTIFICATIONS_LIMIT_MAX).optional(),
      }),
    )
    .output(
      z.object({
        items: z.array(notificationItemSchema),
        nextCursor: z.string().nullable(),
        unread: z.number().int(),
      }),
    ),
  /**
   * Marks the caller's notifications of `ids`, or with `all` every listed one, read (`read:
   * true`) or unread. `changed` counts the caller's rows that changed; ids of anyone else change
   * nothing.
   */
  markRead: procedure({ ...inbox, effect: 'change' })
    .input(
      z.object({
        ids: z.array(z.string()).max(NOTIFICATION_IDS_MAX).optional(),
        all: z.boolean().optional(),
        read: z.boolean(),
      }),
    )
    .output(changed),
  /** Archives the caller's notifications of `ids`; they leave the list. */
  archive: procedure({ ...inbox, effect: 'change' })
    .input(z.object({ ids: z.array(z.string()).max(NOTIFICATION_IDS_MAX) }))
    .output(changed),
  /**
   * The caller's settings: per kind of a feature the tenant has, the channels that apply to the
   * caller (rule 2.5) and whether the workspace locked them; the hour and time zone of the daily
   * summary; whether email exists for the tenant; whether push is possible and its public key.
   */
  prefsGet: procedure({ ...inbox, effect: 'read' }).output(
    z.object({
      kinds: z.array(notificationKindPrefSchema),
      digestHour: z.number().int(),
      timeZone: z.string(),
      emailEnabled: z.boolean(),
      push: z.object({ enabled: z.boolean(), publicKey: z.string().nullable() }),
    }),
  ),
  /**
   * Writes the caller's own settings. A locked kind refuses the whole call (`VALIDATION`, code
   * `locked`); an unknown kind `unknown_kind`; an unknown time zone `invalid_time_zone`.
   */
  prefsSet: procedure({ ...inbox, effect: 'change' })
    .input(
      z.object({
        kinds: z.array(prefWrite).max(NOTIFICATION_KINDS_MAX).optional(),
        digestHour: z.number().int().min(0).max(23).optional(),
        timeZone: z.string().max(NOTIFICATION_TIME_ZONE_MAX).optional(),
        locale: z.string().max(NOTIFICATION_LOCALE_MAX).nullable().optional(),
      }),
    )
    .output(ok),
  /** The workspace defaults per kind (the kind's own default where the workspace set none). */
  defaultsGet: procedure({ ...customize, effect: 'read' }).output(
    z.object({ kinds: z.array(notificationKindPrefSchema) }),
  ),
  /** Writes the workspace defaults; `locked` makes a kind's channels the same for everyone. */
  defaultsSet: procedure({ ...customize, effect: 'change' })
    .input(
      z.object({
        kinds: z
          .array(prefWrite.extend({ locked: z.boolean().optional() }))
          .max(NOTIFICATION_KINDS_MAX),
      }),
    )
    .output(ok),
  /** Creates a `system.test` notification for the caller ("send me a test"). */
  test: procedure({ ...inbox, effect: 'change' }).output(z.object({ ok: z.literal(true) })),
};
