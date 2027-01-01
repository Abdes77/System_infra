// The time in which a staff user may enrol an authenticator with the emailed code alone (docs/design/
// part-12.md 2.4). Until an authenticator is confirmed the mailbox is the only proof of who signs
// in, so that state must end by itself: it is open for `STAFF_ENROL_DAYS` after the staff user is
// added; afterwards somebody who may manage staff opens it again (`staffUsers.openEnrolment`), or
// `pnpm staff:owner` does on the database when nobody can sign in (docs/RUNBOOK.md).
//
// The end is stored per person (`staff."user".enrol_until`, migration 1290). No value is closed.

/**
 * Days a staff user has for enrolling. A constant: there is no registry of staff settings, and a
 * value staff could change would let whoever holds one account open the others. Three days let
 * somebody added on a Friday begin on Monday. The column's default (migration 1290) says the same.
 */
export const STAFF_ENROL_DAYS = 3;

/** The refusal's code; the sign-in page and the log know it. */
export const ENROLMENT_CLOSED = 'ENROLMENT_CLOSED';

/** Whether the emailed code alone may still lead to enrolling an authenticator. */
export function enrolmentOpen(
  user: { enrolUntil?: Date | string | null } | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!user?.enrolUntil) return false;
  // A time that cannot be read compares as false: closed.
  return new Date(user.enrolUntil).getTime() > now;
}
