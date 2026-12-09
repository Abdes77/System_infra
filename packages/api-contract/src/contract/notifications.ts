// `notifications`: the caller's own inbox (docs/design/part-07.md 2.4, 4.1). A notification
// stores identifiers only; `title` and `body` are built for the caller when the list is read,
// under the caller's permissions, so a record the caller may not read gives a neutral title and
// null `typeId`, `recordId` and `link`. Every procedure works on the caller's rows only.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const inbox = { feature: 'notifications.inbox', scope: 'tenant' } as const;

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

const changed = z.object({ changed: z.number().int() });

export const notifications = {
  /**
   * The caller's notifications that are neither archived nor email-only, newest first, at most
   * `limit` (default 25); `cursor` is the `nextCursor` of the page before. `unread` counts the
   * caller's unread notifications up to 100.
   */
  list: procedure(inbox)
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
  markRead: procedure(inbox)
    .input(
      z.object({
        ids: z.array(z.string()).max(NOTIFICATION_IDS_MAX).optional(),
        all: z.boolean().optional(),
        read: z.boolean(),
      }),
    )
    .output(changed),
  /** Archives the caller's notifications of `ids`; they leave the list. */
  archive: procedure(inbox)
    .input(z.object({ ids: z.array(z.string()).max(NOTIFICATION_IDS_MAX) }))
    .output(changed),
  /** Creates a `system.test` notification for the caller ("send me a test"). */
  test: procedure(inbox).output(z.object({ ok: z.literal(true) })),
};
