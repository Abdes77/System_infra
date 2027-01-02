// A procedure that needs a sign-in no older than 15 minutes, as the passkey routes do, calls this first.
import { STAFF_PASSKEY_FRESH_SECONDS } from '../auth/allow-list.ts';
import type { AdminContext } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Refuses a session signed in more than 15 minutes ago, and one that does not say when it was. */
export function assertFresh({ staff }: AdminContext, errors: unknown): void {
  const age = Date.now() - (staff.signedInAt?.getTime() ?? Number.NaN);
  if (age <= STAFF_PASSKEY_FRESH_SECONDS * 1000) return;
  throw (errors as Raise).SIGNIN_REQUIRED?.({ data: { reason: 'fresh' } });
}
