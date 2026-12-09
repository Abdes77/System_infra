// The job `on.staff_access.started` (track T01A, docs/design/part-01.md 2.10): the handler
// `staffAccessStarted` mails each admin of the tenant about a support sign-in, reading the
// `tenant.staff_access` row the event names through `getTenantDb` of the event's tenant. A's event
// names A's own row (written by the isolation world); the same event naming B's row, B's user or
// C's invitation finds no row in A and ends without a mail (the handler raises, so the run may
// end `again` or `failed`). What it produced: the mail of A's owner, and what B's and C's owners
// received since the case wrote its events (their sign-in codes of the world come before).
import { readFakeInbox } from '../../src/adapters/email.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

/** When the current case wrote its events (`events` is called right before the run). */
let since = '';
/** Marks the start of a case; returns its argument, so an `events` function can wrap its list. */
export const markStart = <T>(value: T): T => {
  since = new Date().toISOString();
  return value;
};

/** The mail of A's owner, and what B's and C's owners received since the case started. */
export const adminMail = async ({ a, b, c }: JobCaseIds) => {
  const others = [
    ...(await readFakeInbox(b.ownerEmail)),
    ...(await readFakeInbox(`owner.${c.subdomain}@example.test`)),
  ];
  return [...(await readFakeInbox(a.ownerEmail)), ...others.filter((m) => m.sentAt >= since)];
};

export const jobs: JobInputs = {
  'on.staff_access.started': {
    events: ({ a, b, c }) =>
      markStart([
        { topic: 'staff_access.started', payload: { id: a.staffAccessId } },
        { topic: 'staff_access.started', payload: { id: b.staffAccessId } },
        { topic: 'staff_access.started', payload: { id: b.ownerId } },
        { topic: 'staff_access.started', payload: { id: c.invitationId } },
      ]),
    produced: adminMail,
    outcomes: ['done', 'again', 'failed'],
  },
};
