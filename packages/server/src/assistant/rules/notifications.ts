// The rows of `notifications` (packages/api-contract/src/contract/notifications.ts).
// A notification is the caller's own; the workspace defaults are everybody's.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, mergeGrounds, refGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Notifications = TenantContract['notifications'];

defineRules('notifications', {
  defaultsGet: {
    class: 'read',
    about: 'Shows how the workspace notifies its members by default, per kind of notification.',
    words: ['alerts', 'settings', 'everybody'],
    grounds: 'none',
  },
  list: {
    class: 'read',
    about: "Lists the user's own notifications, newest first, with the unread count.",
    words: ['alerts', 'inbox', 'unread', 'new'],
    // The one about entries that wait quotes what strangers sent to the website, and of no record.
    grounds: groundsOf<Notifications['list']>((output) =>
      output.items.some(({ kind }) => kind === 'sites.entries_waiting')
        ? 'overflow'
        : mergeGrounds(
            ...output.items.map(({ typeId, recordId }) =>
              typeId === null || recordId === null ? {} : refGrounds({ typeId, recordId }),
            ),
          ),
    ),
  },
  prefsGet: {
    class: 'read',
    about:
      'Shows through which channels the user is notified, per kind, and when the daily summary comes.',
    words: ['alerts', 'email', 'push', 'preferences'],
    grounds: 'none',
  },
  archive: {
    class: 'write',
    about: "Archives some of the user's own notifications, which then leave the list.",
    words: ['hide', 'clear', 'alerts'],
    repeat: 'safe',
    ids: { ids: 'notification' },
  },
  // A second call with `all` would also mark what arrived after the first one.
  markRead: {
    class: 'write',
    about: "Marks the user's own notifications as read or unread, some or all.",
    words: ['seen', 'unread', 'alerts'],
    repeat: 'once',
    ids: { ids: 'notification' },
  },
  prefsSet: {
    class: 'write',
    about: 'Changes through which channels the user is notified and when the daily summary comes.',
    words: ['alerts', 'email', 'push', 'preferences', 'mute'],
    repeat: 'safe',
  },
  defaultsSet: {
    class: 'always',
    about: "Changes the workspace's notification defaults for everybody, and can lock a kind.",
    words: ['alerts', 'settings', 'lock'],
    repeat: 'safe',
  },
  test: {
    class: 'always',
    about: 'Sends the user a test notification, which can go out as email and push.',
    words: ['try', 'check', 'alerts'],
    repeat: 'once',
  },
});
