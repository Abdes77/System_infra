// The jobs `on.domains.expired`, `on.domains.failing` and `on.domains.deactivated` (track T01A,
// docs/design/part-01.md 2.7; the portal scope of T20ES03b, docs/design/part-20.md 2.23; the site
// scope of TWS1): each handler mails the admins of the event's tenant about the hostname the event
// carries (the domain job writes it from the tenant's own custom domain, portal address or website
// address, the last two with `scope: 'portal'` or `scope: 'site'`). A's event names a hostname of
// A; the same event carrying B's and C's tenant, user and invitation ids beside it reads nothing of
// B or C: the admins are those of A, and only A's owner gets mail. Each job gets the workspace, the
// portal and the site events.
import { adminMail, markStart } from './staff-access.ts';
import type { JobCaseEvent, JobCaseIds, JobInputs } from './types.ts';

/** A's event about `hostname`, and the same event carrying B's and C's ids beside it. */
const eventsAbout = (
  topic: string,
  { b, c }: JobCaseIds,
  hostname: string,
  scope: { scope?: 'portal' | 'site' },
): JobCaseEvent[] => {
  const deactivatesAt = '2026-01-03T00:00:00.000Z';
  return [
    { topic, payload: { hostname, deactivatesAt, ...scope } },
    {
      topic,
      payload: { hostname, deactivatesAt, ...scope, tenantId: b.tenantId, userId: b.ownerId },
    },
    {
      topic,
      payload: {
        hostname,
        deactivatesAt,
        ...scope,
        tenantId: c.tenantId,
        invitationId: c.invitationId,
      },
    },
  ];
};

const events = (topic: string) => (ids: JobCaseIds) =>
  markStart([
    ...eventsAbout(topic, ids, `crm.${ids.a.subdomain}.example`, {}),
    ...eventsAbout(topic, ids, `help.${ids.a.subdomain}.example`, { scope: 'portal' }),
    ...eventsAbout(topic, ids, `www.${ids.a.subdomain}.example`, { scope: 'site' }),
  ]);

export const jobs: JobInputs = {
  'on.domains.expired': { events: events('domains.expired'), produced: adminMail },
  'on.domains.failing': { events: events('domains.failing'), produced: adminMail },
  'on.domains.deactivated': { events: events('domains.deactivated'), produced: adminMail },
};
