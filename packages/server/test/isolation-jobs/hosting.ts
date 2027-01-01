// The job `on.hosting.move_scheduled` (docs/design/part-30.md 2.22): the handler
// `hostingMoveScheduled` mails the admins of the event's tenant about the window of its move. The
// payload names no tenant; A's event and the same event carrying B's and C's tenant, user and
// invitation ids beside it mail A's admins only, about A. Each event is of its own move, so each
// sends its own mail. The window lies ahead of now: a passed one would send nothing.
import { newId } from '@erp/db/id';
import { adminMail, markStart } from './staff-access.ts';
import type { JobInputs } from './types.ts';

/** When the current case wrote its events. */
let since = '';

export const jobs: JobInputs = {
  'on.hosting.move_scheduled': {
    events: ({ b, c }) => {
      since = new Date().toISOString();
      const windowAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      const event = (beside: { [key: string]: string }) => ({
        topic: 'hosting.move_scheduled',
        payload: { moveId: newId(), windowAt, expectedMinutes: 7, ...beside },
      });
      return markStart([
        event({}),
        event({ tenantId: b.tenantId, userId: b.ownerId }),
        event({ tenantId: c.tenantId, userId: c.ownerId, invitationId: c.invitationId }),
      ]);
    },
    produced: async (ids) => {
      const mail = await adminMail(ids);
      // Control: all three events were mailed to A's owner.
      const own = mail.filter(
        (m) =>
          m.to.toLowerCase() === ids.a.ownerEmail.toLowerCase() &&
          m.sentAt >= since &&
          m.text.includes('read-only for about 7 minutes'),
      );
      if (own.length !== 3) {
        throw new Error(`on.hosting.move_scheduled: A's owner got ${own.length} mails, not 3`);
      }
      return mail;
    },
  },
};
