// The jobs `on.domains.expired`, `on.domains.failing` and `on.domains.deactivated` (track T01A,
// docs/design/part-01.md 2.7): each handler mails the admins of the event's tenant about the
// hostname the event carries (the domain job writes it from the tenant's own custom domain). A's
// event names a hostname of A; the same event carrying B's and C's tenant, user and invitation ids
// beside it reads nothing of B or C: the admins are those of A, and only A's owner gets mail.
import { adminMail, markStart } from './staff-access.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const events =
  (topic: string) =>
  ({ a, b, c }: JobCaseIds) => {
    const hostname = `crm.${a.subdomain}.example`;
    const deactivatesAt = '2026-01-03T00:00:00.000Z';
    return markStart([
      { topic, payload: { hostname, deactivatesAt } },
      { topic, payload: { hostname, deactivatesAt, tenantId: b.tenantId, userId: b.ownerId } },
      {
        topic,
        payload: { hostname, deactivatesAt, tenantId: c.tenantId, invitationId: c.invitationId },
      },
    ]);
  };

export const jobs: JobInputs = {
  'on.domains.expired': { events: events('domains.expired'), produced: adminMail },
  'on.domains.failing': { events: events('domains.failing'), produced: adminMail },
  'on.domains.deactivated': { events: events('domains.deactivated'), produced: adminMail },
};
